from django.db import transaction
import json
import os
from contextlib import contextmanager
try:
    import fcntl
except ImportError:  # Local Windows development uses the process lock.
    fcntl = None
import logging
import sys
from datetime import date, datetime, time, timezone, timedelta
from pathlib import Path
from threading import Lock
from urllib.parse import quote
from urllib import error, request
from uuid import uuid4

from decouple import config


logger = logging.getLogger(__name__)

KCS_ORBIT_READ_TIMEOUT_SECONDS = config('KCS_ORBIT_READ_TIMEOUT_SECONDS', default=60, cast=int)

KCS_ORBIT_API_URL = config("KCS_ORBIT_API_URL", default="").rstrip("/")
KCS_ORBIT_API_KEY = config("KCS_ORBIT_API_KEY", default="")
KCS_ORBIT_ORGANIZATION_ID = config("KCS_ORBIT_ORGANIZATION_ID", default="")
KCS_ORBIT_TIMEOUT_SECONDS = config("KCS_ORBIT_TIMEOUT_SECONDS", default=5, cast=int)
OUTBOX_PATH = Path(__file__).resolve().parents[2] / "var" / "orbit-outbox.jsonl"
OUTBOX_FLUSH_BATCH_SIZE = 10

_outbox_lock = Lock()


def _running_tests() -> bool:
    return any(argument == 'test' or 'pytest' in argument.lower() for argument in sys.argv)


def orbit_sync_is_enabled() -> bool:
    # Django's test runner inherits the developer's local integration secrets.
    # Never let disposable test fixtures escape into the real shared registry.
    return not _running_tests() and bool(KCS_ORBIT_API_URL and KCS_ORBIT_API_KEY and KCS_ORBIT_ORGANIZATION_ID)


def _outbox_record(path: str, payload: dict, error_message: str, attempts: int = 0, record_id: str | None = None) -> dict:
    return {
        "id": record_id or str(uuid4()),
        "path": path,
        "payload": payload,
        "attempts": attempts,
        "lastError": error_message,
        "queuedAt": payload.get("occurredAt"),
    }


@contextmanager
def _outbox_file_lock():
    OUTBOX_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _outbox_lock, OUTBOX_PATH.with_suffix(".lock").open("a") as lock:
        if fcntl:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if fcntl:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def _append_outbox(record: dict) -> None:
    with _outbox_file_lock():
        with OUTBOX_PATH.open("a", encoding="utf-8") as stream:
            os.chmod(OUTBOX_PATH, 0o600)
            stream.write(json.dumps(record, ensure_ascii=True) + "\n")
            stream.flush()
            os.fsync(stream.fileno())


def _load_outbox_unlocked() -> list[dict]:
    if not OUTBOX_PATH.exists():
        return []
    records = []
    with OUTBOX_PATH.open("r", encoding="utf-8") as stream:
        for line in stream:
            if not line.strip():
                continue
            try:
                record = json.loads(line)
                if not isinstance(record, dict) or not record.get("id"):
                    raise ValueError("Invalid outbox record")
                records.append(record)
            except (json.JSONDecodeError, ValueError):
                logger.warning("Unreadable Orbit outbox record retained for recovery")
                records.append({"_invalidLine": line.rstrip("\n")})
    return records


def _load_outbox() -> list[dict]:
    with _outbox_file_lock():
        return _load_outbox_unlocked()


def _write_outbox_unlocked(records: list[dict]) -> None:
    temporary = OUTBOX_PATH.with_name(OUTBOX_PATH.name + "." + str(uuid4()) + ".tmp")
    try:
        with temporary.open("w", encoding="utf-8") as stream:
            os.chmod(temporary, 0o600)
            for record in records:
                stream.write((record["_invalidLine"] if "_invalidLine" in record else json.dumps(record, ensure_ascii=True)) + "\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, OUTBOX_PATH)
    finally:
        temporary.unlink(missing_ok=True)


def _write_outbox(records: list[dict]) -> None:
    with _outbox_file_lock():
        _write_outbox_unlocked(records)


def _complete_outbox_batch(snapshot: list[dict], remaining: list[dict]) -> None:
    # HTTP runs outside the file lock. Keep events appended while it was pending.
    ids = {record["id"] for record in snapshot if record.get("id")}
    retries = {record["id"]: record for record in remaining if record.get("id")}
    with _outbox_file_lock():
        latest = _load_outbox_unlocked()
        merged = []
        for record in latest:
            if record.get("id") not in ids:
                merged.append(record)
            elif record["id"] in retries:
                merged.append(retries[record["id"]])
        _write_outbox_unlocked(merged)


def _strip_empty_values(value):
    if isinstance(value, dict):
        return {
            key: cleaned
            for key, item in value.items()
            if (cleaned := _strip_empty_values(item)) is not None and cleaned != ""
        }

    if isinstance(value, list):
        return [_strip_empty_values(item) for item in value]

    return value


def _send_json(path: str, payload: dict) -> tuple[bool, str | None]:
    if not orbit_sync_is_enabled():
        return False, "Missing Orbit configuration"

    hydrated_payload = dict(payload)
    if not hydrated_payload.get("organizationId"):
        hydrated_payload["organizationId"] = KCS_ORBIT_ORGANIZATION_ID

    req = request.Request(
        url=f"{KCS_ORBIT_API_URL}{path}",
        data=json.dumps(_strip_empty_values(hydrated_payload)).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-api-key": KCS_ORBIT_API_KEY,
        },
        method="POST",
    )

    try:
        with request.urlopen(req, timeout=KCS_ORBIT_TIMEOUT_SECONDS) as response:
            if response.status not in (200, 201, 202):
                return False, f"Unexpected status {response.status}"
    except error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        return False, f"HTTP {exc.code}: {body}"
    except Exception as exc:  # pragma: no cover - defensive integration boundary
        return False, str(exc)

    return True, None


def _get_json(path: str) -> dict:
    if not orbit_sync_is_enabled():
        raise RuntimeError("Missing Orbit configuration")

    req = request.Request(
        url=f"{KCS_ORBIT_API_URL}{path}",
        headers={
            "x-api-key": KCS_ORBIT_API_KEY,
            "x-app-slug": "SAVANEX",
        },
        method="GET",
    )

    with request.urlopen(req, timeout=KCS_ORBIT_READ_TIMEOUT_SECONDS) as response:
        if response.status not in (200, 201):
            raise RuntimeError(f"Unexpected status {response.status}")
        return json.loads(response.read().decode("utf-8"))


def _request_json(method: str, path: str, payload: dict | None = None) -> dict:
    if not orbit_sync_is_enabled():
        raise RuntimeError("Missing Orbit configuration")

    req = request.Request(
        url=f"{KCS_ORBIT_API_URL}{path}",
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
        headers={
            "Content-Type": "application/json",
            "x-api-key": KCS_ORBIT_API_KEY,
            "x-app-slug": "SAVANEX",
        },
        method=method,
    )

    with request.urlopen(req, timeout=KCS_ORBIT_TIMEOUT_SECONDS) as response:
        body = response.read().decode("utf-8")
        if response.status not in (200, 201):
            raise RuntimeError(f"Unexpected status {response.status}")
        return json.loads(body) if body else {}


def flush_outbox(max_items: int = OUTBOX_FLUSH_BATCH_SIZE) -> int:
    if not orbit_sync_is_enabled():
        return 0

    records = _load_outbox()
    if not records:
        return 0

    remaining: list[dict] = []
    flushed = 0

    for index, record in enumerate(records):
        if "_invalidLine" in record:
            remaining.append(record)
            continue
        if index < max_items:
            success, error_message = _send_json(record["path"], record["payload"])
            if success:
                flushed += 1
                continue

            remaining.append(
                _outbox_record(
                    record["path"],
                    record["payload"],
                    error_message or "Unknown Orbit delivery error",
                    attempts=int(record.get("attempts", 0)) + 1,
                    record_id=record.get("id"),
                )
            )
            continue

        remaining.append(record)

    _complete_outbox_batch(records, remaining)
    return flushed


def _post_json(path: str, payload: dict) -> None:
    if _running_tests():
        return
    # Request handlers never drain a remote backlog or wait for Orbit HTTP.
    # Only committed source changes become eligible for the durable worker.
    record = _outbox_record(path, payload, "Queued for background synchronization")
    transaction.on_commit(lambda: _append_outbox(record))


def _contract_datetime(value: datetime | None) -> str:
    if value is None:
        value = datetime.now(timezone.utc)
    elif isinstance(value, date) and not isinstance(value, datetime):
        value = datetime.combine(value, time.min, tzinfo=timezone.utc)
    elif value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    else:
        value = value.astimezone(timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def _portrait_event_time(value, action):
    # Distinguish the explicit portrait event from its ordinary source snapshot,
    # without assigning a fresh timestamp to an old queued edit.
    if action and isinstance(value, datetime):
        value += timedelta(microseconds=1)
    return _contract_datetime(value)


def _compact(mapping: dict) -> dict:
    return {key: value for key, value in mapping.items() if value is not None and value != ""}


def _parent_external_id(parent) -> str:
    username = (getattr(parent, "username", "") or "").strip()
    if username.startswith("SAV-PAR-"):
        return username

    kcs_card_id = (getattr(parent, "kcs_card_id", "") or "").strip()
    if kcs_card_id:
        return kcs_card_id

    return str(parent.pk)


def sync_student(student) -> None:
    if student.parent_id:
        sync_parent(student.parent)

    from django.core.cache import cache
    placement=cache.get('savanex:official-placement:'+str(student.pk))
    canonical_class=placement.get('className') if placement and placement.get('sourceClassId')==student.current_class_id else None
    parent_external_id = _parent_external_id(student.parent) if student.parent_id else None
    metadata = {
        "parentExternalId": parent_external_id,
        "parentUsername": student.parent.username if student.parent_id else None,
    }

    portrait_action = getattr(student, '_registry_portrait_action', None) or getattr(student.user, '_registry_portrait_action', None)
    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": student.student_id,
        "sourceApp": "SAVANEX",
        "occurredAt": _portrait_event_time(max(student.updated_at, student.user.updated_at), portrait_action),
        "version": "1.0.0",
        "metadata": metadata,
        "payload": _compact({
            "firstName": student.user.first_name,
            "middleName": student.user.middle_name or None,
            "lastName": student.user.last_name,
            "accessCode": student.user.access_code,
            "gender": student.gender,
            "studentNumber": student.student_id,
            "classExternalId": str(student.current_class_id) if student.current_class_id else None,
            "className": canonical_class or (student.current_class.name if student.current_class_id else None),
            "parentExternalId": parent_external_id,
            "email": student.user.email or None,
            "phone": student.user.phone or None,
            "dateOfBirth": _contract_datetime(student.date_of_birth) if student.date_of_birth else None,
            "status": "ACTIVE" if student.is_active else "INACTIVE",
            "mustChangePassword": student.user.must_change_password,
            "photoData": student.user.photo_data or None,
            "photoSource": student.user.photo_source or None,
        }),
    }
    payload["metadata"] = {**payload.get("metadata", {}), "portraitProtocol": 2, **({"portraitAction": portrait_action} if portrait_action else {})}

    _post_json("/api/integration/ingest/savanex/students", payload)


def sync_parent(parent) -> None:
    metadata = {
        "childrenExternalIds": list(parent.children.filter(is_active=True).values_list("student_id", flat=True)),
        "username": parent.username,
    }

    portrait_action = getattr(parent, '_registry_portrait_action', None)
    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": _parent_external_id(parent),
        "sourceApp": "SAVANEX",
        "occurredAt": _portrait_event_time(getattr(parent, "updated_at", None), portrait_action),
        "version": "1.0.0",
        "metadata": metadata,
        "payload": _compact({
            "firstName": parent.first_name or None,
            "middleName": parent.middle_name or None,
            "lastName": parent.last_name or None,
            "fullName": parent.get_full_name() or parent.username,
            "accessCode": parent.access_code,
            "email": parent.email or None,
            "phone": parent.phone or None,
            "physicalAddress": parent.address or None,
            "mustChangePassword": parent.must_change_password,
            "photoData": parent.photo_data or None,
            "photoSource": parent.photo_source or None,
            "familyContacts": parent.family_contacts or [],
        }),
    }
    payload["metadata"] = {**payload.get("metadata", {}), "portraitProtocol": 2, **({"portraitAction": portrait_action} if portrait_action else {})}

    _post_json("/api/integration/ingest/savanex/parents", payload)


def sync_teacher(teacher, *, portrait_action=None) -> None:
    portrait_action = portrait_action or getattr(teacher, '_registry_portrait_action', None) or getattr(teacher.user, '_registry_portrait_action', None)
    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": teacher.teacher_id,
        "sourceApp": "SAVANEX",
        "occurredAt": _portrait_event_time(max(teacher.updated_at, teacher.user.updated_at), portrait_action),
        "version": "1.0.0",
        "payload": _compact({
            "fullName": teacher.user.get_full_name(),
            "firstName": teacher.user.first_name or None,
            "middleName": teacher.user.middle_name or None,
            "lastName": teacher.user.last_name or None,
            "accessCode": teacher.user.access_code,
            "email": teacher.user.email or None,
            "phone": teacher.user.phone or None,
            "physicalAddress": teacher.user.address or None,
            "employeeId": teacher.employee_id,
            "employeeType": teacher.employee_type,
            "gender": teacher.gender or None,
            "department": teacher.department or None,
            "jobTitle": teacher.job_title or None,
            "systemEntryDate": _contract_datetime(getattr(teacher, "created_at", None)),
            "engagementDate": _contract_datetime(teacher.hire_date) if teacher.hire_date else None,
            "contractType": teacher.contract_type or None,
            "employmentStatus": teacher.employment_status,
            "workLocation": teacher.work_location or None,
            "workEmail": teacher.work_email or None,
            "supervisorName": teacher.supervisor_name or None,
            "salaryGrade": teacher.salary_grade or None,
            "payFrequency": teacher.pay_frequency or None,
            "subject": teacher.specialization or None,
            "mustChangePassword": teacher.user.must_change_password,
            "photoData": teacher.user.photo_data or None,
            "photoSource": teacher.user.photo_source or None,
        }),
    }
    payload["metadata"] = {**payload.get("metadata", {}), "portraitProtocol": 2, **({"portraitAction": portrait_action} if portrait_action else {})}

    _post_json("/api/integration/ingest/savanex/teachers", payload)


def sync_class(class_instance) -> None:
    if class_instance.class_teacher_id:
        sync_teacher(class_instance.class_teacher)

    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": str(class_instance.pk),
        "sourceApp": "SAVANEX",
        "occurredAt": _contract_datetime(getattr(class_instance, "updated_at", None)),
        "version": "1.0.0",
        "payload": _compact({
            "name": class_instance.name,
            "gradeLevel": class_instance.level.name,
            "suffix": class_instance.name.replace(class_instance.level.name, "", 1).strip() if class_instance.name.startswith(class_instance.level.name) else None,
            "teacherExternalId": class_instance.class_teacher.teacher_id if class_instance.class_teacher else None,
        }),
    }
    _post_json("/api/integration/ingest/savanex/classes", payload)


def sync_grade(grade) -> None:
    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": str(grade.pk),
        "sourceApp": "SAVANEX",
        "occurredAt": _contract_datetime(getattr(grade, "created_at", None)),
        "version": "1.0.0",
        "payload": _compact({
            "studentExternalId": grade.student.student_id,
            "subject": grade.class_subject.subject.name,
            "score": float(grade.score),
            "maxScore": float(grade.max_score),
            "excellencePercentage": grade.excellence_percentage,
            "classicalEquivalentPercentage": grade.classical_equivalent_percentage,
            "term": grade.term,
        }),
    }
    _post_json("/api/integration/ingest/savanex/grades", payload)


def sync_attendance(attendance) -> None:
    payload = {
        "organizationId": KCS_ORBIT_ORGANIZATION_ID,
        "externalId": str(attendance.pk),
        "sourceApp": "SAVANEX",
        "occurredAt": _contract_datetime(getattr(attendance, "recorded_at", None)),
        "version": "1.0.0",
        "payload": _compact({
            "studentExternalId": attendance.student.student_id,
            "date": _contract_datetime(attendance.date),
            "status": attendance.status,
        }),
    }
    _post_json("/api/integration/ingest/savanex/attendance", payload)


def fetch_shared_directory() -> dict:
    return _get_json(
        f"/api/integration/read/shared-directory?organizationId={quote(KCS_ORBIT_ORGANIZATION_ID)}"
    )


def create_registry_entity(entity_type: str, payload: dict) -> dict:
    return _request_json(
        "POST",
        f"/api/integration/registry/{quote(entity_type)}",
        {**payload, "organizationId": KCS_ORBIT_ORGANIZATION_ID},
    )


def update_registry_entity(entity_type: str, identifier: str, payload: dict, identifier_type: str = "orbitId") -> dict:
    return _request_json(
        "PUT",
        f"/api/integration/registry/{quote(entity_type)}/{quote(identifier)}?organizationId={quote(KCS_ORBIT_ORGANIZATION_ID)}&identifierType={quote(identifier_type)}",
        _strip_empty_values(payload),
    )


def delete_registry_entity(entity_type: str, identifier: str, identifier_type: str = "orbitId") -> dict:
    return _request_json(
        "DELETE",
        f"/api/integration/registry/{quote(entity_type)}/{quote(identifier)}?organizationId={quote(KCS_ORBIT_ORGANIZATION_ID)}&identifierType={quote(identifier_type)}",
    )


def delete_student(student) -> None:
    try:
        delete_registry_entity("student", student.student_id, "externalId")
    except Exception as exc:  # pragma: no cover - defensive integration boundary
        logger.warning("Orbit student delete failed for %s: %s", student.student_id, exc)


def delete_parent(parent) -> None:
    try:
        delete_registry_entity("parent", _parent_external_id(parent), "externalId")
    except Exception as exc:  # pragma: no cover - defensive integration boundary
        logger.warning("Orbit parent delete failed for %s: %s", parent.pk, exc)
