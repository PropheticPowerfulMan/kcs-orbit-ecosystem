import {createHmac,timingSafeEqual} from 'node:crypto';
import {roleCanAccess,STAFF_ROLES} from '../rolePolicy';
import { NextFunction, Request, Response } from "express";
import {createAccessVerifier} from "../ecosystemAccessVerifier";
import {prisma} from "../prisma";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

export const verifyInstitutionalAccess=createAccessVerifier({url:process.env.KCS_ORBIT_API_URL||"",key:process.env.KCS_ORBIT_API_KEY||"",organization:process.env.KCS_ORBIT_ORGANIZATION_ID||"",app:"EDUPAY"});
export type JwtPayload = {
  sub: string;
  role: "SUPER_ADMIN" | "OWNER" | "ADMIN" | "FINANCIAL_MANAGER" | "ACCOUNTANT" | "CASHIER" | "HR_MANAGER" | "AUDITOR" | "PARENT" | "EMPLOYEE";
  schoolId: string;
  credentialVersion?:string;
  iat?:number;
};

export type AuthenticatedRequest = Request & { user?: JwtPayload };

export const credentialFingerprint=(passwordHash:string)=>createHmac('sha256',env.JWT_SECRET).update(passwordHash).digest('hex');
const legacyChecks=new Map<string,{until:number;resetAt:number}>();
export const invalidateLegacyCredentialCheck=(id:string)=>legacyChecks.delete(id);
async function legacyResetAt(id:string){const cached=legacyChecks.get(id);if(cached&&cached.until>Date.now())return cached.resetAt;const event=await prisma.auditLog.findFirst({where:{action:'EDUPAY_STAFF_CREDENTIAL_RESET',metadata:{path:['accountId'],equals:id}},orderBy:{createdAt:'desc'},select:{createdAt:true}});const resetAt=event?.createdAt.getTime()||0;if(legacyChecks.size>2000)legacyChecks.clear();legacyChecks.set(id,{until:Date.now()+10000,resetAt});return resetAt;}
export async function authGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header) {
    return res.status(401).json({ message: "Non authentifie" });
  }

  const token = header.replace("Bearer ", "").trim();

  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    const account=await prisma.user.findUnique({where:{id:payload.sub},select:{email:true,accessCode:true,role:true,schoolId:true,passwordHash:true}});
    if(!account||account.role!==payload.role||account.schoolId!==payload.schoolId)throw Error('Stale account role');
    if(payload.credentialVersion){const expected=credentialFingerprint(account.passwordHash),provided=Buffer.from(payload.credentialVersion);if(provided.length!==expected.length||!timingSafeEqual(provided,Buffer.from(expected)))throw Error('Credentials changed');}
    else if(STAFF_ROLES.some(role=>role===payload.role)&&await legacyResetAt(payload.sub)>(payload.iat||0)*1000)throw Error('Credentials reset');
    await verifyInstitutionalAccess([payload.sub,account?.email,account?.accessCode]);
    req.user = payload;
    return next();
  } catch(error:any) {
    if(error?.status===403||error?.status===503)return res.status(error.status).json({message:error.message});
    return res.status(401).json({ message: "Token invalide" });
  }
}

export function authorize(...roles: Array<JwtPayload["role"]>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: "Non authentifie" });
    }
    if (!roleCanAccess(req.user.role,roles,req.method,req.baseUrl+req.path)) {
      return res.status(403).json({ message: "Acces refuse" });
    }
    return next();
  };
}
