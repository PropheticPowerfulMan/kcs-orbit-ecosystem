"""Trusted Nexus archival: preserve source identities and their independent access state."""
from django.core import signing
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from .registry_mirror import source_identity
from apps.users.models import User
from apps.teachers.models import Teacher
SALT = 'kcs-nexus-recoverable-registry-v1'
def _same_time(actual, value):
    return actual == parse_datetime(value)
def _flags(user, profile):
    return {'userActive': user.is_active, 'profileActive': getattr(profile, 'is_active', None), 'employmentStatus': getattr(profile, 'employment_status', None)}
def _original_flags(context):
    return {key: context[key] for key in ('userActive', 'profileActive', 'employmentStatus')}
def _archived_flags(profile):
    return {'userActive': False, 'profileActive': False if profile is not None else None, 'employmentStatus': Teacher.STATUS_INACTIVE if isinstance(profile, Teacher) else None}
@api_view(['POST'])
@permission_classes([AllowAny])
def registry_lifecycle_view(request):
    from .views import _trusted_nexus
    if not _trusted_nexus(request):
        return Response({'detail': 'Unauthorized.'}, status=401)
    action = request.data.get('action')
    if action == 'capture':
        kind = request.data.get('entityType')
        identity = request.data.get('identity')
        if kind not in ('parent', 'student', 'teacher') or not isinstance(identity, dict):
            return Response({'detail': 'Invalid identity.'}, status=400)
        user, profile = source_identity(identity, kind)
        if user is None:
            return Response({'sourceFound': False})
        if user.is_superuser:
            return Response({'detail': 'This administrative identity is protected.'}, status=403)
        context = {'version': 1, 'identityId': str(identity.get('id')), 'entityType': kind, 'userId': user.pk, 'role': user.role, 'profileId': profile.pk if profile is not None else None, **_flags(user, profile), 'beforeUserTime': user.updated_at.isoformat(), 'beforeProfileTime': profile.updated_at.isoformat() if profile is not None and hasattr(profile, 'updated_at') else None, 'archiveTime': timezone.now().isoformat()}
        return Response({'sourceFound': True, 'signedContext': signing.dumps(context, salt=SALT, compress=True)})
    if action not in ('archive', 'restore', 'preflight'):
        return Response({'detail': 'Invalid lifecycle action.'}, status=400)
    try:
        context = signing.loads(request.data.get('signedContext', ''), salt=SALT)
        if context.get('version') != 1:
            raise signing.BadSignature()
    except (signing.BadSignature, TypeError, ValueError):
        return Response({'detail': 'Invalid archive context.'}, status=400)
    with transaction.atomic():
        try:
            user = User.objects.select_for_update().get(pk=context['userId'])
        except User.DoesNotExist:
            return Response({'detail': 'The retained source account is unavailable.'}, status=409)
        if user.is_superuser or user.role != context['role']:
            return Response({'detail': 'Source account authority changed; administrative review is required.'}, status=409)
        kind = context['entityType']
        model = Teacher if kind == 'teacher' else None
        if kind == 'student':
            from apps.students.models import Student
            model = Student
        profile = model.objects.select_for_update().filter(pk=context['profileId'], user_id=user.pk).first() if model is not None else None
        if model is not None and profile is None:
            return Response({'detail': 'The retained source profile is unavailable.'}, status=409)
        flags = _flags(user, profile)
        original, archived = _original_flags(context), _archived_flags(profile)
        if action == 'archive' and flags == archived and _same_time(user.updated_at, context['archiveTime']) and (profile is None or not hasattr(profile, 'updated_at') or _same_time(profile.updated_at, context['archiveTime'])):
            return Response({'archived': True, 'alreadyApplied': True})
        if action in ('restore', 'preflight') and flags == original and not _same_time(user.updated_at, context['archiveTime']):
            return Response({'restored': True, 'alreadyApplied': True})
        expected_time = context['beforeUserTime'] if action == 'archive' else context['archiveTime']
        expected_profile = context['beforeProfileTime'] if action == 'archive' else context['archiveTime']
        expected_flags = original if action == 'archive' else archived
        if flags != expected_flags or not _same_time(user.updated_at, expected_time) or (profile is not None and hasattr(profile, 'updated_at') and not _same_time(profile.updated_at, expected_profile)):
            return Response({'detail': 'The source record changed after the archive snapshot. No access restriction was overwritten.'}, status=409)
        if action == 'preflight':
            return Response({'canRestore': True})
        target_flags = archived if action == 'archive' else original
        target_time = parse_datetime(context['archiveTime']) if action == 'archive' else timezone.now()
        User.objects.filter(pk=user.pk).update(is_active=target_flags['userActive'], updated_at=target_time)
        if profile is not None:
            patch = {'is_active': target_flags['profileActive']}
            if hasattr(profile, 'updated_at'):
                patch['updated_at'] = target_time
            if isinstance(profile, Teacher):
                patch['employment_status'] = target_flags['employmentStatus']
            model.objects.filter(pk=profile.pk).update(**patch)
        # No password, access code, role, payroll or academic record is changed.
        return Response({'archived': action == 'archive', 'restored': action == 'restore'})
