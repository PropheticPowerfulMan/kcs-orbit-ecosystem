import {certificateBook,certificatePage,certificateFonts} from './certificateSheet'
import {certificateNarrative} from './certificateNarrative'
import { showOfficialDocument } from './officialDocumentPreview'
import { certificateFilename } from './certificateFilename'
import QRCode from "qrcode";
import { academicRecordsAPI } from "@/services/api";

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
  const canonical = JSON.stringify({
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
  let signatures: {
    principal?: { image?: string | null; name?: string } | null;
    headOfSchool?: { image?: string | null; name?: string } | null;
    superAdministrator?: { image?: string | null; name?: string } | null;
    officialSealImage?: string | null;
  } = {};
  try {
      signatures =
        (await academicRecordsAPI.officialSignatures(student.id,'completion_certificate')).data?.data ??
        {};
    } catch {
      /* Signature absence does not block certificate generation. */
    }

  const grade = [student.grade, student.section].filter(Boolean).join(" ");
  const principal=signatures.principal ?? signatures.superAdministrator;
  const narrative=certificateNarrative({
    documentType:'completion',language,studentName:name,studentNumber:student.studentNumber,
    grade,academicYear,dateOfBirth:student.dateOfBirth,placeOfBirth:student.placeOfBirth,
    signatoryName:principal?.name,issuedAt,
  });
  const page=certificatePage({
    name,documentId,fingerprint,qr,authenticated,language,kind:'completion',narrative,
    principal,headOfSchool:signatures.headOfSchool,seal:signatures.officialSealImage,
  });
  const html=await certificateBook([page],language,documentId);
  await showOfficialDocument(printWindow,html,{
    filename:certificateFilename({documentType:'completion',grade,academicYear,studentName:name}),
    language,onError:onBlocked,
  });
}
