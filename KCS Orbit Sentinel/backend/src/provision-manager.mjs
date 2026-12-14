
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import client from '../generated/client/index.js';
import {configuration} from './server.mjs';
import {nexusIdentityProvider} from './identity.mjs';
import {hashManagerPassword,verifyManagerPassword,strongPassword,managerPublic,availableManagerEmail} from './manager-account.mjs';
import {audit} from './transactions.mjs';
const database=new URL(process.env.DATABASE_URL||'invalid:');
if(!/^asset_[a-z0-9_]+$/.test(database.pathname.slice(1))||!process.argv.includes('--apply')||!process.env.MANAGER_CREDENTIAL_FILE)throw Error('Explicit Assets-only provisioning and a private credential file are required');
const input=z.object({email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),displayName:z.string().trim().min(3).max(180),password:strongPassword}).strict().parse(JSON.parse(await readFile(process.env.MANAGER_CREDENTIAL_FILE,'utf8')));
const config=configuration(),idp=nexusIdentityProvider(config),db=new client.PrismaClient();
try{
 const existing=await db.managerAccount.findUnique({where:{organizationId:config.organizationId}});
 if(existing){
  if(existing.email!==input.email||!await verifyManagerPassword(input.password,existing.passwordHash))throw Error('A manager already exists. Use the Super Administrator account-management screen; provisioning never resets an existing account.');
  console.log(JSON.stringify({created:false,manager:managerPublic(existing)}));
 }else{
  await availableManagerEmail(idp,input.email);
  const passwordHash=await hashManagerPassword(input.password),actor={organizationId:config.organizationId,ref:'system:patrimoine-access-provisioning'};
  const result=await db.$transaction(async tx=>{
   const manager=await tx.managerAccount.create({data:{organizationId:config.organizationId,email:input.email,displayName:input.displayName,passwordHash}});
   const revoked=await tx.roleGrant.updateMany({where:{organizationId:config.organizationId,revokedAt:null},data:{revokedAt:new Date(),version:{increment:1}}});
   const sessions=await tx.session.deleteMany({where:{organizationId:config.organizationId}});
   const tickets=await tx.launchTicket.deleteMany({});
   const policy=await tx.policy.upsert({where:{id:config.organizationId},create:{id:config.organizationId},update:{}});
   await tx.policy.update({where:{id:config.organizationId},data:{settings:{...policy.settings,accessModel:'SUPERADMIN_AND_DEDICATED_MANAGER'},version:{increment:1}}});
   const after={manager:managerPublic(manager),revokedGrants:revoked.count,revokedSessions:sessions.count,removedLaunchTickets:tickets.count,sourceCredentialsChanged:false};
   await audit(tx,actor,{action:'PATRIMOINE_EXCLUSIVE_ACCESS_ENABLED',resourceType:'MANAGER_ACCOUNT',resourceId:manager.id,after,reason:'User authorized access only for the Super Administrator and a dedicated independent Assets manager'});
   return after;
  },{timeout:30000});
  console.log(JSON.stringify({created:true,...result}));
 }
}finally{await db.$disconnect()}
