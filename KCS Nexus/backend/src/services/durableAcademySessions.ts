import {createHash,randomBytes} from 'node:crypto'
import {prisma} from '../config/prisma.js'
import type {AcademyWorkspace as AcademicWorkspace} from '../utils/academyLibraryAccess.js'
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const stamp=(password:string|null)=>hash('academy-credential:'+String(password))
type Row={userId:string;workspace:AcademicWorkspace|null;expiresAt:Date;credentialStamp:string}
const valid=(v:unknown,session=false):v is string=>typeof v==='string'&&(session?/^nxacad_[A-Za-z0-9_-]{43}$/:/^[A-Za-z0-9_-]{43}$/).test(v)
// Only hashes are stored. Current grants are rechecked by readNexusAcademySession.
export const durableAcademySessions={
 async issue(id:string,workspace?:AcademicWorkspace,lifetimeMs=60000){
  const user=await prisma.user.findUnique({where:{id},select:{passwordHash:true}})
  if(!user)throw new Error('Academy account unavailable')
  const token=randomBytes(32).toString('base64url'),expires=new Date(Date.now()+Math.min(300000,Math.max(1000,lifetimeMs)))
  await prisma.$transaction(async tx=>{
   await tx.$executeRaw`DELETE FROM "NexusAcademyLaunchTicket" WHERE "expiresAt"<=CURRENT_TIMESTAMP`
   await tx.$executeRaw`DELETE FROM "NexusAcademySession" WHERE "expiresAt"<=CURRENT_TIMESTAMP`
   await tx.$executeRaw`INSERT INTO "NexusAcademyLaunchTicket" ("tokenHash","userId","workspace","credentialStamp","expiresAt") VALUES (${hash(token)},${id},${workspace??null},${stamp(user.passwordHash)},${expires})`
  })
  return token
 },
 async exchange(ticket:unknown){
  if(!valid(ticket))return null
  return prisma.$transaction(async tx=>{
   const rows=await tx.$queryRaw<Row[]>`DELETE FROM "NexusAcademyLaunchTicket" WHERE "tokenHash"=${hash(ticket)} AND "expiresAt">CURRENT_TIMESTAMP RETURNING "userId","workspace","expiresAt","credentialStamp"`
   const row=rows[0];if(!row)return null
   const user=await tx.user.findUnique({where:{id:row.userId},select:{passwordHash:true}})
   if(!user||stamp(user.passwordHash)!==row.credentialStamp)return null
   const token='nxacad_'+randomBytes(32).toString('base64url'),expires=new Date(Date.now()+8*60*60*1000)
   await tx.$executeRaw`INSERT INTO "NexusAcademySession" ("tokenHash","userId","workspace","credentialStamp","expiresAt") VALUES (${hash(token)},${row.userId},${row.workspace},${row.credentialStamp},${expires})`
   return {token,id:row.userId,workspace:row.workspace??undefined,expiresAt:expires.getTime()}
  })
 },
 async read(token:unknown){
  if(!valid(token,true))return null
  const rows=await prisma.$queryRaw<Row[]>`SELECT "userId","workspace","expiresAt","credentialStamp" FROM "NexusAcademySession" WHERE "tokenHash"=${hash(token)} AND "expiresAt">CURRENT_TIMESTAMP`
  const row=rows[0];if(!row)return null
  const user=await prisma.user.findUnique({where:{id:row.userId},select:{passwordHash:true}})
  if(!user||stamp(user.passwordHash)!==row.credentialStamp){await this.revoke(token);return null}
  return {id:row.userId,workspace:row.workspace??undefined,expiresAt:row.expiresAt.getTime()}
 },
 async revoke(token:unknown){if(valid(token,true))await prisma.$executeRaw`DELETE FROM "NexusAcademySession" WHERE "tokenHash"=${hash(token)}`}
}
