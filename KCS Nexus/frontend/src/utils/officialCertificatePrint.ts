import {certificateBook,certificatePage,certificateFonts} from './certificateSheet'
import {certificateNarrative} from './certificateNarrative'
import { showOfficialDocument } from './officialDocumentPreview'
import { certificateFilename } from './certificateFilename'
import QRCode from "qrcode";
import { academicRecordsAPI, schoolAwardsAPI } from "@/services/api";

export type CertificateStudent = {
  id: string;
  studentNumber?: string;
  grade?: string;
  dateOfBirth?: string|null;
  placeOfBirth?: string|null;
  section?: string;
  officialAvatar?: string | null;
  user?: {
    firstName?: string;
    middleName?: string | null;
    lastName?: string;
    avatar?: string | null;
  };
};

export async function printOfficialCertificate(
  student: CertificateStudent,
  academicYear: string,
  onBlocked: (message: string) => void,
  selectedLanguage?: "fr" | "en",
  authenticated = true,
) {
  const language =
    selectedLanguage ??
    (document.documentElement.lang.toLowerCase().startsWith("fr")
      ? "fr"
      : "en");
  const tr = (fr: string, en: string) => (language === "fr" ? fr : en);
  const printWindow = window.open("", "_blank", "width=1200,height=850");
  if (!printWindow)
    return onBlocked(
      tr(
        "Autorisez les fenêtres contextuelles pour générer le certificat.",
        "Allow pop-ups to generate the certificate.",
      ),
    );
  printWindow.document.write(
    `<p style="font:600 16px system-ui;color:#053665;padding:30px">${tr("Préparation sécurisée du certificat officiel…", "Securely preparing the official certificate…")}</p>`,
  );
  printWindow.document.close();
  void certificateFonts()
  const issuedAt = new Date();
  const name = [
    student.user?.lastName,
    student.user?.middleName,
    student.user?.firstName,
  ]
    .filter(Boolean)
    .join(" ");
  let signatures
  try {
    signatures=(await schoolAwardsAPI.printSignatures('completion',authenticated)).data.data
    if (!signatures?.signers?.length) throw new Error('SIGNATURES_UNAVAILABLE')
  } catch {
    printWindow.close()
    return onBlocked(tr('Signatures indisponibles. Réessayez avant d’imprimer.','Signatures unavailable. Retry before printing.'))
  }
  const canonical = JSON.stringify({
    signers:signatures.signers,authenticated,
    studentId: student.id,
    studentNumber: student.studentNumber,
    name,
    grade: student.grade,
    academicYear,
  });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  const fingerprint = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  const documentId = `KCS-CERT-${issuedAt.toISOString().slice(0, 10).replace(/-/g, "")}-${fingerprint.slice(0, 16)}`;
  try {
    await academicRecordsAPI.registerCertificateVerification({
      documentId,
      fingerprint,
      studentId: student.id,
      academicYear,
    });
  } catch {
    printWindow.close();
    return onBlocked(
      tr(
        "Le registre d’authenticité est indisponible. Le certificat n’a pas été émis.",
        "The authenticity registry is unavailable. The certificate was not issued.",
      ),
    );
  }
  const verificationUrl = `${window.location.origin}/verify/certificate?document=${encodeURIComponent(documentId)}&fingerprint=${encodeURIComponent(fingerprint)}`;
  const qr = await QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: "H",
    margin: 4,
    width: 1024,
    color: { dark: "#052F5F", light: "#FFFFFF" },
  });
  const grade = [student.grade, student.section].filter(Boolean).join(" ");
  const principal=signatures.principal ?? signatures.superAdministrator;
  const narrative=certificateNarrative({
    documentType:'completion',language,studentName:name,studentNumber:student.studentNumber,
    grade,academicYear,dateOfBirth:student.dateOfBirth,placeOfBirth:student.placeOfBirth,
    signatoryName:(principal??signatures.signers[0])?.name,signatoryRole:principal?.role??signatures.signers[0].role,issuedAt,
  });
  const page=certificatePage({
    name,documentId,fingerprint,qr,authenticated,language,kind:'completion',narrative,
    signers:signatures.signers,principal,headOfSchool:signatures.headOfSchool,seal:signatures.seal,
  });
  const html=await certificateBook([page],language,documentId);
  await showOfficialDocument(printWindow,html,{
    filename:certificateFilename({documentType:'completion',grade,academicYear,studentName:name}),
    language,onError:onBlocked,
  });
}
