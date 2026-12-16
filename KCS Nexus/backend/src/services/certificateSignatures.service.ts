import sharp from 'sharp'
import {z} from 'zod'
import {databaseActorId} from '../utils/databaseActor.js'
import {prisma} from '../config/prisma.js'
import {ApiError} from '../utils/api.js'
import {schoolAwardDefinitions,schoolAwardKinds} from '../utils/schoolAwards.js'
import {officialDocumentAuthorities,resolveDocumentAuthority} from './officialDocumentAuthority.service.js'

const roles=['st','principal','headOfSchool','administrator'] as const
const types=['completion','attendance','admission',...schoolAwardKinds] as const
const pair=z.enum(['administrator','headOfSchool','head_st','st_principal','principal_head','principal'])
type Role=typeof roles[number]
type Kind=typeof types[number]
type Pair=z.infer<typeof pair>
type Entry={name:string;image:string|null}
type Settings={people:Partial<Record<Role,Entry>>;rules:Partial<Record<Kind,Pair>>}
type Row={revision:number;settings:Settings}
export const signatureEdit=z.discriminatedUnion('action',[
 z.object({action:z.literal('upload'),revision:z.number().int().nonnegative(),role:z.enum(roles),name:z.string().trim().min(2).max(72).regex(/^[^<>\u0000-\u001F\u007F]+$/),image:z.string().min(32).max(2850000),authorized:z.literal(true)}).strict(),
 z.object({action:z.literal('remove'),revision:z.number().int().nonnegative(),role:z.enum(roles),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal('rule'),revision:z.number().int().nonnegative(),kind:z.enum(types),pair}).strict()
])
const diplomaKinds=new Set<Kind>(['diploma','high_school_honors','high_school_high_honors','academic_excellence_diploma'])
export const defaultPair=(kind:Kind):Pair=>kind==='attendance'?'administrator':diplomaKinds.has(kind)?'head_st':kind==='completion'||kind==='admission'||kind==='graduation'?'st_principal':'headOfSchool'
const authorityType=(kind:Kind)=>kind==='admission'?'admission_certificate':kind==='attendance'?'attendance_certificate':'completion_certificate'
const normalize=(s:string)=>s.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()
const models=[
 {kind:'completion',fr:'Certificat de réussite',en:'Certificate of completion'},
 {kind:'attendance',fr:'Attestation de fréquentation',en:'Certificate of attendance'},
 {kind:'admission',fr:'Certificat d’admission',en:'Certificate of admission'},
 ...schoolAwardDefinitions.map(({kind,fr,en})=>({kind,fr,en}))
] as const
export async function normalizeSignature(data:string){
 const match=/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data)
 if(!match)throw new ApiError(400,'SIGNATURE_IMAGE_INVALID')
 const bytes=Buffer.from(match[2],'base64')
 if(bytes.length>2*1024*1024)throw new ApiError(413,'SIGNATURE_IMAGE_TOO_LARGE')
 try{
  const source=sharp(bytes,{failOn:'error',limitInputPixels:12000000})
  const meta=await source.metadata()
  if(meta.format!==match[1]||(meta.pages??1)!==1||!meta.width||!meta.height||meta.width<32||meta.height<12)throw Error()
  const {data:rgba,info}=await source.rotate().resize({width:1200,height:520,fit:'inside',withoutEnlargement:true}).toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  // White scanner paper becomes transparent. Preserve existing anti-aliasing and blue or black ink.
  let marks=0
  for(let i=0;i<rgba.length;i+=4){
   const value=Math.min(rgba[i],rgba[i+1],rgba[i+2])
   if(value>226)rgba[i+3]=Math.round(rgba[i+3]*Math.max(0,247-value)/21)
   if(rgba[i+3]>60&&value<196)marks++
  }
  if(marks<18||marks>info.width*info.height*.9)throw Error()
  const png=await sharp(rgba,{raw:{width:info.width,height:info.height,channels:4}})
    .trim({background:'#ffffff00',threshold:8}).resize({width:960,height:300,fit:'inside',withoutEnlargement:true}).png({compressionLevel:8}).toBuffer()
  if(png.length>650*1024)throw Error()
  return 'data:image/png;base64,'+png.toString('base64')
 }catch{throw new ApiError(400,'SIGNATURE_IMAGE_INVALID')}
}

async function current(){
 const [row]=await prisma.$queryRaw<Row[]>`SELECT "revision","settings" FROM "CertificateSigners" WHERE "id"='school'`
 return row??{revision:0,settings:{people:{},rules:{}} as Settings}
}
export async function signatureStudio(){
 const [{revision,settings},authorities]=await Promise.all([current(),officialDocumentAuthorities()])
 const admin=await schoolAdministrator()
 const people={administrator:{name:admin.name,image:admin.image},...settings.people}
 return {revision,people,rolePairs,models:models.map(({kind,fr,en})=>({
  kind,fr,en,pair:settings.rules[kind]??defaultPair(kind),recommended:defaultPair(kind),
  principal:resolveDocumentAuthority(authorities,authorityType(kind))
 }))}
}
export async function editSignatures(actorId:string,payload:unknown){
 const change=signatureEdit.parse(payload)
 const image=change.action==='upload'?await normalizeSignature(change.image):null
 if(change.action==='upload'&&change.role==='principal'){
  const a=await officialDocumentAuthorities()
  if(!models.some(({kind})=>normalize(resolveDocumentAuthority(a,authorityType(kind)))===normalize(change.name)))
   throw new ApiError(409,'SIGNATURE_PRINCIPAL_MISMATCH')
 }
 await prisma.$transaction(async tx=>{
  await tx.$executeRaw`INSERT INTO "CertificateSigners" ("id","revision","settings") VALUES ('school',0,'{"people":{},"rules":{}}'::jsonb) ON CONFLICT ("id") DO NOTHING`
  const [row]=await tx.$queryRaw<Row[]>`SELECT "revision","settings" FROM "CertificateSigners" WHERE "id"='school' FOR UPDATE`
  if(row.revision!==change.revision)throw new ApiError(409,'SIGNATURE_REVISION_CHANGED')
  const {settings}=row
  if(change.action==='rule')settings.rules[change.kind]=change.pair
  else if(change.action==='remove')settings.people[change.role]={name:'',image:null}
  else settings.people[change.role]={name:change.name,image}
  await tx.$executeRaw`UPDATE "CertificateSigners" SET "settings"=${JSON.stringify(settings)}::jsonb, "revision"="revision"+1 WHERE "id"='school'`
  await tx.auditLog.create({data:{actorId,action:'CERTIFICATE_SIGNERS_UPDATED',targetType:'CertificateSigners',targetId:'school',
   metadata:{revision:row.revision+1,action:change.action,...(change.action==='rule'?{kind:change.kind,pair:change.pair}:{role:change.role})}}})
 })
 return signatureStudio()
}


async function schoolAdministrator(){
 const id=await databaseActorId('configured-superadmin')
 if(!id)return {name:'',image:null,seal:null}
 const row=await prisma.user.findUnique({where:{id},select:{firstName:true,middleName:true,lastName:true,signatureImage:true,officialSealImage:true}})
 return {name:row?[row.lastName,row.middleName,row.firstName].filter(Boolean).join(' '):'',image:row?.signatureImage??null,seal:row?.officialSealImage??null}
}

export const rolePairs={
 administrator:['administrator'],headOfSchool:['headOfSchool'],head_st:['headOfSchool','st'],
 st_principal:['st','principal'],principal_head:['principal','headOfSchool'],principal:['principal']
} as const
export async function resolveCertificateSigners(kind:Kind,authenticated:boolean){
 const [{settings},authorities,admin]=await Promise.all([current(),officialDocumentAuthorities(),schoolAdministrator()])
 const pair=settings.rules[kind]??defaultPair(kind)
 const principalName=resolveDocumentAuthority(authorities,authorityType(kind))
 const signatures=rolePairs[pair].map((role:Role)=>{
  const managed=settings.people[role]??(role==='administrator'?admin:undefined)
  const name=role==='principal'?principalName:managed?.name||''
  const image=managed&&normalize(managed.name)===normalize(name)?managed.image:null
  return {role,name,image:authenticated?image||null:null}
 })
 return {signers:signatures,principal:signatures.find(s=>s.role==='principal')??null,
  headOfSchool:signatures.find(s=>s.role==='headOfSchool')??null,seal:authenticated?admin.seal:null}
}
