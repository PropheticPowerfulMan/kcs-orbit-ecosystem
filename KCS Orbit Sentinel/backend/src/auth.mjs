import {Router} from 'express';
import {managerSignIn,managerActor,managerRef,managerPublic,assertOwnerIdentity,verifyManagerPassword,hashManagerPassword,strongPassword,availableManagerEmail} from './manager-account.mjs';
import {audit} from './transactions.mjs';import {z} from 'zod';
import {digest,token,seal,unseal,cookieToken,cookie,safeEqual,verifyOrigin,fail,uuid} from './security.mjs';
const workspaces=z.enum(['teacher','admin','staff','senior','discipline','superadmin','principal','student','parent']).optional();
export function createAuthentication({db,idp,config}){const router=Router(),attempts=new Map();

function limit(req,res,next){
 const now=Date.now(),keys=[{key:digest(req.ip+':global'),maximum:60},{key:digest(req.ip+':'+req.path+':'+String(req.body?.identifier||'').trim().toLowerCase()),maximum:12}];
 if(keys.some(({key,maximum})=>{const e=attempts.get(key);return e?.until>now&&e.count>=maximum})){res.set('Retry-After','900');return next(Object.assign(new Error('Too many sign-in attempts. / Trop de tentatives de connexion.'),{code:'AUTH_RATE_LIMITED',status:429}));}
 res.once('finish',()=>{if([400,401,403].includes(res.statusCode))for(const{key}of keys){if(attempts.size>5000)attempts.delete(attempts.keys().next().value);const e=attempts.get(key),row=e&&e.until>now?e:{count:0,until:now+900000};row.count++;attempts.set(key,row)}});next();
}
const handle=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
function device(req,res){let value=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('kcs_asset_device='))?.slice(17);if(!/^[A-Za-z0-9_-]{43}$/.test(value||'')){value=token();const url=new URL(config.publicUrl);res.append('Set-Cookie',`kcs_asset_device=${value}; Path=${url.pathname}; HttpOnly; SameSite=Lax; ${url.protocol==='https:'?'Secure; ':''}Max-Age=604800`);}return value;}

async function createSession(payload,identity){
 const subjectRef=payload.provider==='local-manager'?managerRef(identity):identity.reference;
 const actor=await actorFromSession({subjectRef},payload,identity),raw=token(),csrf=digest(raw+config.sessionKey),expiresAt=new Date(Date.now()+8*3600000);
 const row=await db.session.create({data:{id:digest(raw),subjectRef,organizationId:config.organizationId,identityToken:seal(JSON.stringify(payload),config.sessionKey),csrfHash:digest(csrf),expiresAt}});
 return{raw,csrf,expiresAt,row,actor};
}
async function actorFromSession(row,payload,verified){
 if(payload.provider==='local-manager'){
  const account=verified||await db.managerAccount.findUnique({where:{id:payload.accountId}});
  if(!account||!account.enabled||account.organizationId!==config.organizationId||account.credentialVersion!==payload.credentialVersion||managerRef(account)!==row.subjectRef)fail('SESSION_EXPIRED','Your Assets access changed. Sign in again.',401,'Votre accès au patrimoine a changé. Reconnectez-vous.');
  return managerActor(account,config.organizationId);
 }
 const identity=verified||await idp.identity(payload.token,payload.workspace);
 if(identity.orbitOrganizationId&&identity.orbitOrganizationId!==config.organizationId)fail('ORGANIZATION_MISMATCH','The source identity belongs to another institution.',403,'L’identité source relève d’une autre institution.');
 if(identity.reference!==row.subjectRef)fail('IDENTITY_MISMATCH','This session no longer matches its institutional identity.',401,'La session ne correspond plus à son identité institutionnelle.');
 assertOwnerIdentity(identity);
 return{ref:identity.reference,organizationId:config.organizationId,identity,grants:[{role:'SUPER_ADMIN',departmentIds:[]}]};
}
async function authenticate(req,res,next){try{const raw=cookieToken(req.headers.cookie),row=raw&&await db.session.findUnique({where:{id:digest(raw)}});if(!row||row.organizationId!==config.organizationId||row.expiresAt<=new Date())fail('SESSION_EXPIRED','Sign in with your institutional account.',401,'Connectez-vous avec votre compte institutionnel.');const payload=JSON.parse(unseal(row.identityToken,config.sessionKey));req.actor=await actorFromSession(row,payload);req.session=row;req.csrf=digest(raw+config.sessionKey);req.identityToken=payload.token;req.assetAuthentication=payload;res.set('Cache-Control','private, no-store');if(!['GET','HEAD','OPTIONS'].includes(req.method)){verifyOrigin(req,config.publicUrl);if(!safeEqual(digest(req.get('X-CSRF-Token')||''),row.csrfHash))fail('CSRF_INVALID','Refresh your session before continuing.',403,'Actualisez votre session avant de continuer.');}next();}catch(error){if([401,403].includes(error.status)){res.append('Set-Cookie',cookie('',{publicUrl:config.publicUrl,expiresAt:new Date(0)}));}next(error);}}
router.get('/session',handle(async(req,res)=>{device(req,res);const raw=cookieToken(req.headers.cookie),row=raw&&await db.session.findUnique({where:{id:digest(raw)}});if(!row||row.organizationId!==config.organizationId||row.expiresAt<=new Date())return res.status(401).json({success:false,code:'SESSION_EXPIRED'});const payload=JSON.parse(unseal(row.identityToken,config.sessionKey)),actor=await actorFromSession(row,payload);res.set('Cache-Control','private, no-store');res.json({success:true,data:{actor,csrf:digest(raw+config.sessionKey),expiresAt:row.expiresAt}});}));

router.post('/auth/login',limit,handle(async(req,res)=>{
 verifyOrigin(req,config.publicUrl);const body=z.object({identifier:z.string().trim().min(3).max(254),password:z.string().min(1).max(200),workspace:workspaces}).strict().parse(req.body);device(req,res);
 const manager=await managerSignIn(db,config,body.identifier,body.password);
 let session;
 if(manager)session=await createSession({provider:'local-manager',accountId:manager.id,credentialVersion:manager.credentialVersion},manager);
 else{const identityToken=await idp.login(body.identifier,body.password,body.workspace),identity=await idp.identity(identityToken,body.workspace);assertOwnerIdentity(identity);session=await createSession({token:identityToken,workspace:body.workspace},identity);}
 res.append('Set-Cookie',cookie(session.raw,{publicUrl:config.publicUrl,expiresAt:session.expiresAt}));res.json({success:true,data:{actor:session.actor,csrf:session.csrf,expiresAt:session.expiresAt}});
}));
router.post('/auth/consume-ticket',limit,handle(async(req,res)=>{verifyOrigin(req,config.publicUrl);const deviceValue=device(req,res);if(!(req.headers.cookie||'').includes('kcs_asset_device='+deviceValue))fail('SESSION_INITIALIZING','Initialize this browser session before opening the launch ticket.',409,'Initialisez la session du navigateur avant d’ouvrir le lien.');const body=z.object({ticket:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict().parse(req.body),tokenHash=digest(body.ticket),deviceHash=digest(deviceValue);
let existing=await db.launchTicket.findUnique({where:{tokenHash}});let response;
if(existing){if(existing.expiresAt<=new Date()||existing.deviceHash!==deviceHash||!existing.sessionToken)fail('LAUNCH_TICKET_REPLAYED','This launch ticket expired or was already used on another device.',401,'Ce lien a expiré ou a déjà été utilisé sur un autre appareil.');const raw=unseal(existing.sessionToken,config.sessionKey),row=await db.session.findUnique({where:{id:digest(raw)}});if(!row||row.organizationId!==config.organizationId||row.expiresAt<=new Date())fail('SESSION_EXPIRED','Open a new launch link from Nexus.',401,'Ouvrez un nouveau lien depuis Nexus.');response={raw,row,payload:JSON.parse(unseal(row.identityToken,config.sessionKey))};}
else{const exchanged=await idp.exchange(body.ticket,digest(body.ticket+deviceValue)),identity=await idp.identity(exchanged.token);assertOwnerIdentity(identity);const raw=token(),csrf=digest(raw+config.sessionKey),expiresAt=new Date(Date.now()+8*3600000),payload={token:exchanged.token};response=await db.$transaction(async tx=>{await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))','asset-launch:'+tokenHash);const prior=await tx.launchTicket.findUnique({where:{tokenHash}});if(prior){if(prior.deviceHash!==deviceHash||!prior.sessionToken)fail('LAUNCH_TICKET_REPLAYED','This launch ticket was already used.',401,'Ce lien a déjà été utilisé.');const oldRaw=unseal(prior.sessionToken,config.sessionKey),oldRow=await tx.session.findUnique({where:{id:digest(oldRaw)}});if(!oldRow)fail('SESSION_EXPIRED','Open a fresh launch link.',401,'Ouvrez un nouveau lien.');return {raw:oldRaw,row:oldRow,payload:JSON.parse(unseal(oldRow.identityToken,config.sessionKey))};}const row=await tx.session.create({data:{id:digest(raw),subjectRef:identity.reference,organizationId:config.organizationId,identityToken:seal(JSON.stringify(payload),config.sessionKey),csrfHash:digest(csrf),expiresAt}});await tx.launchTicket.create({data:{tokenHash,identityToken:row.identityToken,expiresAt:exchanged.expiresAt?new Date(exchanged.expiresAt):new Date(Date.now()+120000),consumedAt:new Date(),deviceHash,sessionToken:seal(raw,config.sessionKey)}});return {raw,row,payload};},{timeout:15000});}
const actor=await actorFromSession(response.row,response.payload);res.append('Set-Cookie',cookie(response.raw,{publicUrl:config.publicUrl,expiresAt:response.row.expiresAt}));res.json({success:true,data:{actor,csrf:digest(response.raw+config.sessionKey),expiresAt:response.row.expiresAt}});}));
router.post('/auth/logout',handle(async(req,res)=>{verifyOrigin(req,config.publicUrl);const raw=cookieToken(req.headers.cookie),row=raw&&await db.session.findUnique({where:{id:digest(raw)}});if(row&&!safeEqual(digest(req.get('X-CSRF-Token')||''),row.csrfHash))fail('CSRF_INVALID','Refresh the session before signing out.',403,'Actualisez la session avant de vous déconnecter.');if(row)await db.session.deleteMany({where:{id:row.id}});res.append('Set-Cookie',cookie('',{publicUrl:config.publicUrl,expiresAt:new Date(0)}));res.json({success:true,data:{signedOut:true}});}));

router.get('/auth/account',authenticate,handle(async(req,res)=>{
 const local=req.assetAuthentication.provider==='local-manager';
 const account=local?await db.managerAccount.findUnique({where:{id:req.assetAuthentication.accountId}}):null;
 res.json({success:true,data:{type:local?'LOCAL_MANAGER':'NEXUS_SUPERADMIN',account:managerPublic(account)}});
}));
router.post('/auth/account',limit,authenticate,handle(async(req,res)=>{
 if(req.assetAuthentication.provider!=='local-manager')fail('LOCAL_MANAGER_ONLY','The Super Administrator keeps their Nexus credentials.',403,'Le Superadministrateur conserve ses identifiants Nexus.');
 const body=z.object({version:z.number().int().min(1),email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),displayName:z.string().trim().min(3).max(180),currentPassword:z.string().min(1).max(200),newPassword:strongPassword.optional()}).strict().parse(req.body);
 const row=await db.managerAccount.findUnique({where:{id:req.assetAuthentication.accountId}});
 if(!row||!await verifyManagerPassword(body.currentPassword,row.passwordHash))fail('CURRENT_PASSWORD_INVALID','The current Assets password is incorrect.',401,'Le mot de passe Patrimoine actuel est incorrect.');
 if(body.email!==row.email)await availableManagerEmail(idp,body.email);
 const passwordHash=body.newPassword?await hashManagerPassword(body.newPassword):undefined;
 await db.$transaction(async tx=>{
  const after=await tx.managerAccount.update({where:{id:row.id,version:body.version,credentialVersion:req.assetAuthentication.credentialVersion},data:{email:body.email,displayName:body.displayName,...(passwordHash?{passwordHash,passwordChangedAt:new Date()}:{}),credentialVersion:{increment:1},version:{increment:1}}});
  await tx.session.deleteMany({where:{organizationId:config.organizationId,subjectRef:managerRef(row)}});
  await audit(tx,req.actor,{action:'MANAGER_OWN_ACCESS_UPDATED',resourceType:'MANAGER_ACCOUNT',resourceId:row.id,before:managerPublic(row),after:{...managerPublic(after),passwordChanged:Boolean(passwordHash)},reason:'Manager updated their own Assets-only access'});
 });
 res.append('Set-Cookie',cookie('',{publicUrl:config.publicUrl,expiresAt:new Date(0)}));res.json({success:true,data:{signInAgain:true}});
}));

return {router,authenticate};}
