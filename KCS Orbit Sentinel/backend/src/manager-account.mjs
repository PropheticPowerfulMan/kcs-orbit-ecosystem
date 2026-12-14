
import {scrypt,randomBytes,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {z} from 'zod';
import {fail,revision} from './security.mjs';
import {audit,execute} from './transactions.mjs';
const derive=promisify(scrypt),parameters={N:131072,r:8,p:1,maxmem:160*1024*1024};
let active=0;
async function key(password,salt){
 if(active>=2)fail('AUTH_BUSY','Sign-in is busy. Please retry shortly.',429,'La connexion est occupée. Réessayez dans un instant.');
 active++;try{return await derive(password,salt,64,parameters)}finally{active--}
}
export const strongPassword=z.string().min(16).max(128);
export async function hashManagerPassword(password){strongPassword.parse(password);const salt=randomBytes(24).toString('base64url');return 'scrypt-v1$'+salt+'$'+(await key(password,salt)).toString('hex')}
export async function verifyManagerPassword(password,stored){
 if(typeof password!=='string'||password.length>200||typeof stored!=='string')return false;
 const parts=stored.split('$');if(parts.length!==3||parts[0]!=='scrypt-v1'||!/^[A-Za-z0-9_-]{32}$/.test(parts[1])||!/^[a-f0-9]{128}$/.test(parts[2]))return false;
 const actual=await key(password,parts[1]),expected=Buffer.from(parts[2],'hex');return timingSafeEqual(actual,expected);
}
export const managerRef=account=>'asset-manager:'+account.id;
export const managerPublic=account=>account?({id:account.id,email:account.email,displayName:account.displayName,enabled:account.enabled,version:account.version,passwordChangedAt:account.passwordChangedAt,lockedUntil:account.lockedUntil}):null;
export function managerActor(account,organizationId){
 return{ref:managerRef(account),organizationId,identity:{reference:managerRef(account),name:account.displayName,email:account.email,role:'ASSET_MANAGER',effectiveRole:'asset-manager',isSuperAdministrator:false,localManager:true,orbitOrganizationId:organizationId},grants:['ASSET_MANAGER','SECURITY_OFFICER','FINANCE_OFFICER'].map(role=>({role,departmentIds:[]}))};
}
export function assertOwnerIdentity(identity){
 if(identity.isSuperAdministrator!==true||identity.effectiveRole!=='admin')fail('PATRIMOINE_RESTRICTED','Only the Super Administrator and the dedicated Assets manager may access this application.',403,'Cette application est réservée au Superadministrateur et au gestionnaire du patrimoine dédié.');
}
export async function managerSignIn(db,config,identifier,password){
 const account=await db.managerAccount.findUnique({where:{organizationId:config.organizationId}});
 if(!account||account.email!==identifier.trim().toLowerCase())return null;
 if(!account.enabled)fail('PATRIMOINE_RESTRICTED','This Assets manager access is disabled.',403,'Cet accès du gestionnaire du patrimoine est désactivé.');
 if(account.lockedUntil&&account.lockedUntil>new Date())fail('MANAGER_LOCKED','Too many unsuccessful attempts. Try again in 15 minutes or contact the Super Administrator.',429,'Trop de tentatives échouées. Réessayez dans 15 minutes ou contactez le Superadministrateur.');
 const matches=await verifyManagerPassword(password,account.passwordHash);
 if(!matches){
  await db.$transaction(async tx=>{
   await tx.$queryRawUnsafe('SELECT id FROM "ManagerAccount" WHERE id=$1::uuid FOR UPDATE',account.id);
   const current=await tx.managerAccount.findUnique({where:{id:account.id}});
   if(!current||current.credentialVersion!==account.credentialVersion)return;
   const failures=(current.lockedUntil&&current.lockedUntil<=new Date()?0:current.failedAttempts)+1;
   await tx.managerAccount.update({where:{id:account.id},data:{failedAttempts:failures,lockedUntil:failures>=8?new Date(Date.now()+15*60000):null}});
  });
  fail('AUTHENTICATION_FAILED','The email or password is incorrect.',401,'L’e-mail ou le mot de passe est incorrect.');
 }
 const current=await db.managerAccount.findUnique({where:{id:account.id}});
 if(!current?.enabled||current.credentialVersion!==account.credentialVersion)fail('SESSION_EXPIRED','Access changed. Sign in again.',401,'L’accès a changé. Reconnectez-vous.');
 await db.managerAccount.updateMany({where:{id:account.id,credentialVersion:account.credentialVersion},data:{failedAttempts:0,lockedUntil:null}});
 return current;
}
export async function availableManagerEmail(idp,email){const result=await idp.managerEmailAvailable(email);if(!result.available)fail('MANAGER_EMAIL_RESERVED','This email already belongs to an institutional account. Choose a separate Assets manager email.',409,'Cet e-mail appartient déjà à un compte institutionnel. Choisissez une adresse distincte pour le gestionnaire du patrimoine.');}
export const managerEdit=z.object({version:z.number().int().min(1),email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),displayName:z.string().trim().min(3).max(180),enabled:z.boolean(),newPassword:strongPassword.optional(),reason:z.string().trim().min(8).max(2000)}).strict();
export async function updateManagerAccount(db,idp,config,actor,body,operationKey){
 const before=await db.managerAccount.findUnique({where:{organizationId:actor.organizationId}});if(!before)fail('MANAGER_NOT_CONFIGURED','The dedicated manager has not been configured.',404,'Le gestionnaire dédié n’est pas encore configuré.');
 if(before.email!==body.email)await availableManagerEmail(idp,body.email);
 const passwordHash=body.newPassword?await hashManagerPassword(body.newPassword):undefined;
 const input={...body,newPassword:undefined,...(body.newPassword?{passwordProof:(await import('./security.mjs')).digest(body.newPassword+config.sessionKey)}:{})};
 return execute(db,actor,operationKey,{action:'MANAGER_ACCESS_UPDATED',input},async tx=>{
  const row=await tx.managerAccount.findUnique({where:{id:before.id}});revision(body.version,row.version);
  const after=await tx.managerAccount.update({where:{id:row.id,version:row.version},data:{email:body.email,displayName:body.displayName,enabled:body.enabled,...(passwordHash?{passwordHash,passwordChangedAt:new Date()}:{}),failedAttempts:0,lockedUntil:null,credentialVersion:{increment:1},version:{increment:1}}});
  const sessions=await tx.session.deleteMany({where:{organizationId:actor.organizationId,subjectRef:managerRef(row)}});
  await audit(tx,actor,{action:'MANAGER_ACCESS_UPDATED',resourceType:'MANAGER_ACCOUNT',resourceId:row.id,before:managerPublic(row),after:{...managerPublic(after),passwordChanged:Boolean(passwordHash),revokedSessions:sessions.count},reason:body.reason});
  return managerPublic(after);
 });
}
