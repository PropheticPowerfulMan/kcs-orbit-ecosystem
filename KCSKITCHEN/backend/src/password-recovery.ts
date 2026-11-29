import {Router} from 'express'
import rateLimit from 'express-rate-limit'
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import {z} from 'zod'
import {prisma} from './db.js'
import {env} from './config.js'
import {hashLocalPassword} from './local-password.js'
import {passwordPolicyIssues} from './password-policy.js'

export const passwordRecoveryRouter=Router()
const limiter=rateLimit({windowMs:15*60*1000,limit:12,standardHeaders:true,legacyHeaders:false})
const key=crypto.createHmac('sha256',env.JWT_SECRET).update('kcs-kitchen-local-password-recovery-v1').digest('hex')
const audience='kcs-kitchen-password-recovery'
const modeSchema=z.enum(['ADMIN','CASHIER'])
const generic={message:'If this local Kitchen account exists, a secure recovery link will be sent. / Si ce compte Kitchen local existe, un lien sécurisé sera envoyé.'}
const emailDigest=(email:string)=>crypto.createHash('sha256').update(email.toLowerCase()).digest('hex')

passwordRecoveryRouter.post('/forgot-password',limiter,async(req,res,next)=>{
 try{
  const input=z.object({identifier:z.string().trim().min(3).max(254),accessMode:modeSchema}).safeParse(req.body)
  if(!input.success)return res.json(generic)
  const {accessMode}=input.data,email=input.data.identifier.toLowerCase()
  const row=accessMode==='ADMIN'?await prisma.kitchenManagerCredential.findUnique({where:{email}}):await prisma.kitchenCashierAccount.findUnique({where:{email}})
  if(!row)return res.json(generic)
  if(accessMode==='CASHIER'&&!(row as any).isActive)return res.json(generic)
  if(accessMode==='ADMIN'){
   const access=await prisma.kitchenAccess.findUnique({where:{orbitPersonId:(row as any).orbitPersonId}})
   if(!access?.isActive||access.role!=='KITCHEN_ADMIN')return res.json(generic)
  }
  const token=jwt.sign({sub:row.id,mode:accessMode,version:row.version,email:emailDigest(row.email)},key,{audience,expiresIn:'30m',jwtid:crypto.randomUUID()})
  const link=env.FRONTEND_URL.replace(/\/$/,'')+'/#kitchenReset='+encodeURIComponent(token)+'&mode='+accessMode
  if(env.NEXUS_INTEGRATION_KEY){
   const response=await fetch(env.NEXUS_NOTIFICATION_URL,{method:'POST',headers:{'content-type':'application/json','x-api-key':env.NEXUS_INTEGRATION_KEY},body:JSON.stringify({eventId:crypto.randomUUID(),orbitPersonId:accessMode==='ADMIN'?(row as any).orbitPersonId:'kitchen-cashier:'+row.id,eventType:'PASSWORD_RECOVERY',channels:['EMAIL'],recipientEmail:row.email,title:'Kitchen · Secure password recovery / Récupération sécurisée',text:'A reset was requested for your local Kitchen '+accessMode.toLowerCase()+' account. / Une réinitialisation a été demandée pour votre compte Kitchen local.\n\n'+link+'\n\nValid for 30 minutes, one use only. Without your confirmation your password stays unchanged. Other accounts and application passwords are not changed.\nValable 30 minutes et une seule fois. Sans votre confirmation, votre mot de passe reste inchangé. Les autres comptes et applications ne sont pas modifiés.'}),signal:AbortSignal.timeout(15000)})
   if(!response.ok)console.warn('[kitchen] Recovery mail delivery not confirmed')
  }else console.warn('[kitchen] Recovery mail bridge is not configured')
  return res.json(generic)
 }catch(error){console.warn('[kitchen] Recovery request unavailable');return res.json(generic)}
})

passwordRecoveryRouter.post('/reset-password',limiter,async(req,res,next)=>{
 try{
  const input=z.object({token:z.string().min(32).max(2000),password:z.string().max(128)}).parse(req.body)
  let claim:jwt.JwtPayload
  try{const parsed=jwt.verify(input.token,key,{audience,algorithms:['HS256']});if(typeof parsed==='string')throw new Error();claim=parsed}catch{return res.status(400).json({message:'Invalid or expired Kitchen recovery link / Lien Kitchen invalide ou expiré'})}
  const mode=modeSchema.parse(claim.mode),id=String(claim.sub||'')
  const row=mode==='ADMIN'?await prisma.kitchenManagerCredential.findUnique({where:{id}}):await prisma.kitchenCashierAccount.findUnique({where:{id}})
  if(!row||row.version!==claim.version||emailDigest(row.email)!==claim.email||(mode==='CASHIER'&&!(row as any).isActive))return res.status(400).json({message:'This Kitchen recovery link is no longer valid / Ce lien Kitchen n’est plus valide'})
  const issues=passwordPolicyIssues(input.password,[row.email]);if(issues.length)return res.status(400).json({message:issues.join(' ')})
  const passwordHash=hashLocalPassword(input.password)
  await prisma.$transaction(async tx=>{
   if(mode==='ADMIN'){
    const access=await tx.kitchenAccess.findUnique({where:{orbitPersonId:(row as any).orbitPersonId}})
    if(!access?.isActive||access.role!=='KITCHEN_ADMIN')throw new Error('Local account inactive')
   }
   const where={id,version:row.version,passwordHash:row.passwordHash}
   const data={passwordHash,version:{increment:1}}
   const changed=mode==='ADMIN'?await tx.kitchenManagerCredential.updateMany({where,data}):await tx.kitchenCashierAccount.updateMany({where:{...where,isActive:true},data})
   if(changed.count!==1)throw new Error('Recovery link already consumed')
   await tx.auditLog.create({data:{actorId:mode==='ADMIN'?(row as any).nexusUserId:'kitchen-cashier:'+id,actorRole:mode==='ADMIN'?'KITCHEN_ADMIN':'CASHIER',action:'LOCAL_PASSWORD_RECOVERED',entityType:mode==='ADMIN'?'KitchenManagerCredential':'KitchenCashierAccount',entityId:id,newValue:{version:row.version+1,otherApplicationsUnchanged:true}}})
  })
  return res.json({message:'Kitchen password reset. You can sign in. / Mot de passe Kitchen réinitialisé. Vous pouvez vous connecter.'})
 }catch(error){return res.status(400).json({message:'Kitchen recovery could not be confirmed. Request a new link. / Réinitialisation Kitchen non confirmée. Demandez un nouveau lien.'})}
})
