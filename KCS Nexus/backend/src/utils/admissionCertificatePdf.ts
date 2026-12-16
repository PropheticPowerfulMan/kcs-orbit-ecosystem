import {certificateNarrative} from './certificateNarrative.js'
import {renderCertificate} from './certificateArt.js'
import QRCode from 'qrcode'
import { createHash } from 'node:crypto'

type Child={firstName:string;middleName?:string|null;lastName:string;gradeApplying:string;studentNumber?:string;dateOfBirth?:string|Date|null;placeOfBirth?:string|null}
type Signature={name:string;image?:string|null}

export async function admissionCertificatePdf(input:{applicationNumber:string;academicYear:string;language:'fr'|'en';child:Child;includeAuthentication:boolean;signers?:(Signature & {role:string})[]; principal?:Signature|null;headOfSchool?:Signature|null;seal?:string|null}){
 const tr=(fr:string,en:string)=>input.language==='fr'?fr:en;const issued=new Date();const name=[input.child.lastName,input.child.middleName,input.child.firstName].filter(Boolean).join(' ')
 const fingerprint=createHash('sha256').update(JSON.stringify({application:input.applicationNumber,name,grade:input.child.gradeApplying,issued:issued.toISOString().slice(0,10)})).digest('hex').toUpperCase();const documentId=`KCS-ADM-${issued.toISOString().slice(0,10).replace(/-/g,'')}-${fingerprint.slice(0,16)}`
 const verifyUrl=`https://kinshasachristianschool.org/admissions/track/${encodeURIComponent(input.applicationNumber)}`;const qr=await QRCode.toBuffer(verifyUrl,{errorCorrectionLevel:'H',width:1024,margin:4})
 const narrative=certificateNarrative({documentType:'admission',language:input.language,studentName:name,studentNumber:input.child.studentNumber||input.applicationNumber,grade:input.child.gradeApplying,academicYear:input.academicYear,dateOfBirth:input.child.dateOfBirth,placeOfBirth:input.child.placeOfBirth,signatoryName:(input.principal??input.signers?.[0])?.name,signatoryRole:input.principal?'principal':input.signers?.[0]?.role,issuedAt:issued});

 const title=tr("CERTIFICAT OFFICIEL D’ADMISSION","OFFICIAL CERTIFICATE OF ADMISSION")
 const buffer=await renderCertificate({...input,name,title,qr,narrative,documentId,fingerprint})
 return {buffer,documentId,fingerprint}
}
