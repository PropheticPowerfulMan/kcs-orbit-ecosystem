import {randomBytes,randomUUID,createHash,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto';
export const uuid=()=>randomUUID();
export const token=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:String(value)).digest('hex');
export function canonical(value){if(value===null||typeof value!=='object')return JSON.stringify(value);if(value instanceof Date)return JSON.stringify(value.toISOString());if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';}
export function safeEqual(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&x.length>0&&timingSafeEqual(x,y);}
export class SentinelError extends Error{constructor(code,message,status=400,fr='La demande ne peut pas être effectuée.'){super(message);this.code=code;this.status=status;this.fr=fr;}}
export const fail=(code,message,status,fr)=>{throw new SentinelError(code,message,status,fr)};
export function seal(value,key){if(!/^[0-9a-f]{64}$/i.test(key||''))throw Error('SESSION_ENCRYPTION_KEY must be a 32-byte hex secret');const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv),data=Buffer.concat([c.update(value,'utf8'),c.final()]);return [iv,c.getAuthTag(),data].map(b=>b.toString('base64url')).join('.');}
export function unseal(value,key){const [iv,tag,data]=value.split('.').map(s=>Buffer.from(s,'base64url'));const c=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);c.setAuthTag(tag);return Buffer.concat([c.update(data),c.final()]).toString('utf8');}
export function cookieToken(header){return (header||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('kcs_asset_session='))?.slice('kcs_asset_session='.length)||'';}
export function cookie(value,{publicUrl,expiresAt}){const url=new URL(publicUrl);return `kcs_asset_session=${encodeURIComponent(value)}; Path=${url.pathname.replace(/\/$/,'')||'/'}; HttpOnly; SameSite=Lax; ${url.protocol==='https:'?'Secure; ':''}Expires=${expiresAt.toUTCString()}`;}
export function rejectSecrets(value){const raw=canonical(value);if(/-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|\b(?:sk-proj-|sb_secret_)/.test(raw))fail('SECRET_NOT_ALLOWED','Store references to a secret manager, never credentials.',400,'Conservez une référence au gestionnaire de secrets, jamais ses identifiants.');}
export function verifyOrigin(req,publicUrl){if(req.get('origin')!==new URL(publicUrl).origin)fail('ORIGIN_DENIED','The request must originate from this application.',403,'La demande doit provenir de cette application.');}
export function revision(value,actual){if(!Number.isInteger(value)||value!==actual)fail('REVISION_CONFLICT','This record changed. Refresh it before applying your correction.',409,'Ce dossier a changé. Actualisez-le avant de modifier ses informations.');}
export function json(value){return JSON.parse(JSON.stringify(value));}
