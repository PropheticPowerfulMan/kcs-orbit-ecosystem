import {schoolAwardNarrative,type SchoolAwardPresentation} from './schoolAwards.js';
import {certificateNarrative} from './certificateNarrative.js';
import {renderCertificate} from './certificateArt.js';
import QRCode from "qrcode";
import { createHash } from "node:crypto";

type Signature = { name: string; image?: string | null };
export type OfficialCertificateInput = {
  studentId: string;
  studentNumber: string;
  studentName: string;
  dateOfBirth?:string|Date|null;
  placeOfBirth?:string|null;
  grade: string;
  academicYear: string;
  documentType: "completion" | "attendance" | "award";
  award?: SchoolAwardPresentation;
  issuedAt?: Date;
  language: "fr" | "en";
  includeAuthentication: boolean;
  signers?:(Signature & {role:string})[]; principal?: Signature | null;
  headOfSchool?: Signature | null;
  seal?: string | null;
};
export async function officialCertificatePdf(input: OfficialCertificateInput) {
  const tr = (fr: string, en: string) => (input.language === "fr" ? fr : en);
  const issued = input.issuedAt ?? new Date();
  if(input.documentType === "award" && !input.award) throw new Error("Award details are required");
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({ ...input, issued: issued.toISOString().slice(0, 10) }),
    )
    .digest("hex")
    .toUpperCase();
  const prefix = input.documentType === "award" ? "AWD" : input.documentType === "completion" ? "CERT" : "ATT";
  const documentId = `KCS-${prefix}-${issued.toISOString().slice(0, 10).replace(/-/g, "")}-${fingerprint.slice(0, 16)}`;
  const verificationUrl = `https://kinshasachristianschool.org/verify/certificate?document=${encodeURIComponent(documentId)}&fingerprint=${fingerprint}`;
  const qr = await QRCode.toBuffer(verificationUrl, {
    errorCorrectionLevel: "H",
    width: 1024,
    margin: 4,
  });
  const awardNarrative=input.documentType==="award"?schoolAwardNarrative({...input,award:input.award!,signatoryName:input.principal?.name,issuedAt:issued}):null;
  const title = awardNarrative?.title ?? (
    input.documentType === "completion"
      ? tr(
          "CERTIFICAT OFFICIEL DE RÉUSSITE",
          "OFFICIAL CERTIFICATE OF COMPLETION",
        )
      : tr("ATTESTATION DE FRÉQUENTATION", "CERTIFICATE OF ATTENDANCE"));

  const narrative=awardNarrative??certificateNarrative({
    ...input,documentType:input.documentType==='award'?'attendance':input.documentType,
    signatoryName:(input.principal??input.signers?.[0])?.name,signatoryRole:input.principal?'principal':input.signers?.[0]?.role,issuedAt:issued,
  });
  const buffer=await renderCertificate({
    ...input,kind:input.documentType==='award'?input.award!.kind:undefined,
    title,name:input.studentName,narrative,documentId,fingerprint,qr,
  });
  return {buffer,documentId,fingerprint};
}
