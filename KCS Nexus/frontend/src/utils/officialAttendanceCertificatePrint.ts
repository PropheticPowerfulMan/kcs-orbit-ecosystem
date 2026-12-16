import {certificateBook,certificatePage,certificateFonts} from './certificateSheet'
import {certificateNarrative} from './certificateNarrative'
import { showOfficialDocument } from './officialDocumentPreview'
import { attendanceBatchFilename } from './certificateFilename'
import QRCode from "qrcode";
import { academicRecordsAPI, schoolAwardsAPI } from "@/services/api";
import type { CertificateStudent } from "./officialCertificatePrint";

export async function printAttendanceCertificates(
  students: CertificateStudent[],
  academicYear: string,
  language: "fr" | "en",
  authenticated: boolean,
  onError: (value: string) => void,
) {
  const tr = (fr: string, en: string) => (language === "fr" ? fr : en);
  const popup = window.open("", "_blank", "width=1200,height=850");
  if (!popup)
    return onError(
      tr("Autorisez les fenêtres contextuelles.", "Allow pop-ups."),
    );
  popup.document.write(
    `<p style="padding:30px;font:600 16px system-ui;color:#053665">${tr("Préparation sécurisée des attestations…", "Securely preparing certificates…")}</p>`,
  );
  popup.document.close();
  void certificateFonts()
  let signatures
  try {
    signatures=(await schoolAwardsAPI.printSignatures('attendance',authenticated)).data.data
    if (!signatures?.signers?.length) throw new Error('SIGNATURES_UNAVAILABLE')
  } catch {
    popup.close()
    return onError(tr('Signatures indisponibles. Réessayez avant d’imprimer.','Signatures unavailable. Retry before printing.'))
  }
  const issued = new Date();
  const pages: string[] = [];
  for (const student of students) {
    const name = [
      student.user?.lastName,
      student.user?.middleName,
      student.user?.firstName,
    ]
      .filter(Boolean)
      .join(" ");
    const canonical = JSON.stringify({
      signers:signatures.signers,authenticated,
      type: "ATTENDANCE",
      studentId: student.id,
      studentNumber: student.studentNumber,
      name,
      academicYear,
      issued: issued.toISOString().slice(0, 10),
    });
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(canonical),
    );
    const fingerprint = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const documentId = `KCS-ATT-${issued.toISOString().slice(0, 10).replace(/-/g, "")}-${fingerprint.slice(0, 16)}`;
    await academicRecordsAPI.registerCertificateVerification({
      documentId,
      fingerprint,
      studentId: student.id,
      academicYear,
    });
    const verify = `${location.origin}/verify/certificate?document=${encodeURIComponent(documentId)}&fingerprint=${encodeURIComponent(fingerprint)}`;
    const qr = await QRCode.toDataURL(verify, {
      errorCorrectionLevel: "H",
      margin: 4,
      width: 1024,
    });

    const principal=signatures.principal??signatures.superAdministrator;
    const narrative=certificateNarrative({
      documentType:'attendance',language,studentName:name,studentNumber:student.studentNumber,
      grade:[student.grade,student.section].filter(Boolean).join(' '),academicYear,
      dateOfBirth:student.dateOfBirth,placeOfBirth:student.placeOfBirth,
      signatoryName:(principal??signatures.signers[0])?.name,signatoryRole:principal?.role??signatures.signers[0].role,issuedAt:issued,
    });
    pages.push(certificatePage({
      name,documentId,fingerprint,qr,authenticated,language,kind:'attendance',narrative,
      signers:signatures.signers,principal,headOfSchool:signatures.headOfSchool,seal:signatures.seal,
    },pages.length));
  }
  const html=await certificateBook(pages,language,tr('Attestations de fréquentation KCS','KCS Attendance Certificates'));
  await showOfficialDocument(popup, html, { filename: attendanceBatchFilename(students.map(student => ({ grade: [student.grade, student.section].filter(Boolean).join(' '), studentName: [student.user?.lastName, student.user?.middleName, student.user?.firstName].filter(Boolean).join(' ') })), academicYear, language), language, onError });
}
