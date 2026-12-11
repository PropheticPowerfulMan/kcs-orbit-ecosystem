import {credentialFingerprint} from '../../middlewares/auth';
import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../../prisma";
import { env } from "../../config/env";
import { syncOrbitRegistryMirror, type SharedParentOption, type SharedTeacherOption } from "../../integrations/orbitRegistry";
import { verifyInstitutionalAccess, authGuard, authorize, AuthenticatedRequest } from "../../middlewares/auth";
import { sendEmail, sendSms } from "../../utils/messaging";
import { resolveCurrentParent } from "../parents/currentParent";

type StaffRole = "SUPER_ADMIN" | "OWNER" | "ADMIN" | "FINANCIAL_MANAGER" | "ACCOUNTANT" | "CASHIER" | "HR_MANAGER" | "AUDITOR" | "PARENT" | "EMPLOYEE";

function generateAccessCode(role: StaffRole) {
  const suffix = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `ACC-${role.slice(0, 3)}-${suffix}`;
}

function normalizeAccessCode(value?: string | null) {
  return (value || "").trim().replace(/\s+/g, "").toUpperCase();
}

function savanexAuthIsEnabled() {
  return Boolean(env.SAVANEX_API_URL);
}

async function generateUniqueAccessCode(role: StaffRole) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const accessCode = generateAccessCode(role);
    const existing = await prisma.user.findUnique({ where: { accessCode } });
    if (!existing) return accessCode;
  }

  return `ACC-${role.slice(0, 3)}-${Date.now().toString(36).toUpperCase()}`;
}

const registerSchema = z.object({
  fullName: z.string().min(3),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["SUPER_ADMIN", "OWNER", "ADMIN", "FINANCIAL_MANAGER", "ACCOUNTANT", "CASHIER", "HR_MANAGER", "AUDITOR", "PARENT", "EMPLOYEE"]),
  schoolId: z.string().min(1)
});

const loginSchema = z.object({
  identifier: z.string().min(1).optional(),
  email: z.string().min(1).optional(),
  password: z.string().min(8)
}).refine((value) => Boolean(value.identifier?.trim() || value.email?.trim()), {
  message: "E-mail ou code d'accès requis",
  path: ["identifier"]
});

const forgotPasswordSchema = z.object({
  identifier: z.string().min(3).max(120),
  channel: z.enum(["email", "sms"]).default("email")
});

const resetPasswordSchema = z.object({
  identifier: z.string().min(3).max(120),
  token: z.string().min(24).max(120),
  newPassword: z.string().min(8)
});


async function buildToken(user: { id: string; role: StaffRole; schoolId: string }) {
  const credentials=await prisma.user.findUniqueOrThrow({where:{id:user.id},select:{passwordHash:true}});
  return jwt.sign({ sub: user.id, role: user.role, schoolId: user.schoolId,credentialVersion:credentialFingerprint(credentials.passwordHash) }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as any
  });
}

async function resolveParentForUser(user: { id: string; role: StaffRole; schoolId: string; email: string; fullName: string }) {
  if (user.role !== "PARENT") return null;
  return resolveCurrentParent(user);
}

function hashResetToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function buildPasswordResetLink(token: string, identifier: string) {
  const baseUrl = (env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
  return `${baseUrl}/#/login?resetToken=${encodeURIComponent(token)}&identifier=${encodeURIComponent(identifier)}`;
}

function normalizeIdentifier(identifier: string) {
  return identifier.trim();
}

function userMatchesRecoveryIdentifier(user: { email: string; accessCode: string | null }, identifier: string) {
  const normalizedIdentifier = normalizeIdentifier(identifier).toLowerCase();
  const normalizedAccessCode = normalizeAccessCode(identifier);
  return user.email.trim().toLowerCase() === normalizedIdentifier
    || Boolean(user.accessCode && normalizeAccessCode(user.accessCode) === normalizedAccessCode);
}

function matchesSharedParent(sharedParent: SharedParentOption, identifier: string, email: string, accessCode: string) {
  const normalizedIdentifier = identifier.trim();
  return Boolean(
    (accessCode && sharedParent.accessCode === accessCode)
    || (email && sharedParent.email.trim().toLowerCase() === email)
    || sharedParent.id === normalizedIdentifier
    || sharedParent.displayId === normalizedIdentifier
    || sharedParent.orbitId === normalizedIdentifier
    || sharedParent.fullName.trim().toLowerCase() === email
  );
}

function matchesSharedEmployee(sharedEmployee: SharedTeacherOption, identifier: string, email: string, accessCode: string) {
  const normalizedIdentifier = identifier.trim();
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedAccessCode = normalizeAccessCode(accessCode);
  const normalizedSharedAccessCode = normalizeAccessCode(sharedEmployee.accessCode);
  return Boolean(
    (normalizedAccessCode && normalizedSharedAccessCode === normalizedAccessCode)
    || (normalizedEmail && sharedEmployee.email?.trim().toLowerCase() === normalizedEmail)
    || sharedEmployee.id === normalizedIdentifier
    || sharedEmployee.displayId === normalizedIdentifier
    || sharedEmployee.orbitId === normalizedIdentifier
    || sharedEmployee.employeeId === normalizedIdentifier
    || sharedEmployee.fullName.trim().toLowerCase() === normalizedIdentifier.toLowerCase()
  );
}

async function authenticateWithSavanex(identifier: string, password: string) {
  if (!savanexAuthIsEnabled()) {
    return null;
  }

  let response: Response;
  try {
    response = await fetch(`${env.SAVANEX_API_URL.replace(/\/$/, "")}${env.SAVANEX_LOGIN_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env.KCS_ORBIT_API_KEY },
      body: JSON.stringify({ identifier, password }),
      signal: AbortSignal.timeout(env.SAVANEX_TIMEOUT_SECONDS * 1000)
    });
  } catch {
    return null;
  }

  if ([400, 401, 403, 404].includes(response.status)) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Shared parent authentication is temporarily unavailable.");
  }

  const payload = await response.json().catch(() => ({} as Record<string, any>));
  const user = payload.user || {};
  const role = typeof user.role === "string" ? user.role.trim().toLowerCase() : "";
  if (!["parent", "teacher", "employee"].includes(role)) {
    return null;
  }

  const accessCode = normalizeAccessCode(typeof user.access_code === "string" ? user.access_code : identifier);
  const email = typeof user.email === "string" && user.email.trim()
    ? user.email.trim().toLowerCase()
    : `${accessCode.toLowerCase()}@savanex.local`;

  return {
    role,
    fullName: typeof user.full_name === "string" && user.full_name.trim()
      ? user.full_name.trim()
      : (role === "parent" ? "Parent SAVANEX" : "Employé SAVANEX"),
    email,
    accessCode,
    mustChangePassword: Boolean(user.must_change_password),
    employeeId: typeof user.employee_id === "string" ? user.employee_id.trim() : "",
    phone: typeof user.phone === "string" ? user.phone.trim() : ""
  };
}

async function authenticateWithNexus(identifier: string, password: string) {
  if (!env.KCS_NEXUS_API_URL) return null;
  let response: Response;
  try {
    response = await fetch(`${env.KCS_NEXUS_API_URL.replace(/\/$/, "")}${env.KCS_NEXUS_LOGIN_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-kcs-local-auth-only": "true" },
      body: JSON.stringify({ email: identifier, password }),
      signal: AbortSignal.timeout(env.KCS_NEXUS_TIMEOUT_SECONDS * 1000)
    });
  } catch { return null; }
  if ([400, 401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error("Nexus shared authentication is temporarily unavailable.");
  const payload = await response.json().catch(() => ({} as Record<string, any>));
  const user = payload?.data?.user || {};
  const role = typeof user.role === "string" ? user.role.trim().toLowerCase() : "";
  if (!["parent", "teacher", "staff"].includes(role)) return null;
  const accessCode = normalizeAccessCode(typeof user.accessCode === "string" ? user.accessCode : identifier);
  const email = typeof user.email === "string" && user.email.trim() ? user.email.trim().toLowerCase() : `${accessCode.toLowerCase()}@nexus.local`;
  return {
    role: role === "parent" ? "parent" : "employee",
    fullName: [user.lastName, user.firstName].filter(Boolean).join(" ") || "Utilisateur Nexus",
    email, accessCode, mustChangePassword: true, employeeId: "",
    phone: typeof user.phone === "string" ? user.phone : ""
  };
}
async function authenticateWithSharedIdentity(identifier: string, password: string) {
  const attempts = await Promise.allSettled([
    authenticateWithSavanex(identifier, password),
    authenticateWithNexus(identifier, password)
  ]);
  const authenticated = attempts.find(
    (result): result is PromiseFulfilledResult<NonNullable<Awaited<ReturnType<typeof authenticateWithSavanex>>>> =>
      result.status === "fulfilled" && Boolean(result.value)
  );
  if (authenticated) return authenticated.value;
  const failure = attempts.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
  return null;
}

async function resolveEduPaySchoolId() {
  const school = await prisma.school.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });
  return school?.id || null;
}

async function ensureExternalParentUser(options: {
  identifier: string;
  password: string;
  fullName: string;
  email: string;
  accessCode: string;
  mustChangePassword: boolean;
}) {
  const schoolId = await resolveEduPaySchoolId();
  if (!schoolId) {
    throw new Error("EduPay school bootstrap is missing.");
  }

  let parent = await prisma.parent.findFirst({
    where: {
      schoolId,
      OR: [
        ...(options.email ? [{ email: { equals: options.email, mode: "insensitive" as const } }] : []),
        {
          user: {
            is: {
              OR: [
                ...(options.email ? [{ email: options.email }] : []),
                ...(options.accessCode ? [{ accessCode: options.accessCode }] : [])
              ]
            }
          }
        }
      ]
    },
    include: { user: true }
  });

  // Parent rows are already mirrored during creation/import. Avoid refreshing
  // the complete Orbit directory on every first institutional sign-in.
  if (!parent) {
    const mirrored = await syncOrbitRegistryMirror(schoolId);
    const sharedParent = mirrored.parents.find((entry) => matchesSharedParent(
      entry,
      options.identifier,
      options.email,
      options.accessCode
    ));
    if (!sharedParent) {
      throw new Error("Parent shared profile not found in Orbit mirror.");
    }
    parent = await prisma.parent.findFirst({
      where: { id: sharedParent.localId || sharedParent.id, schoolId },
      include: { user: true }
    });
  }

  if (!parent) {
    throw new Error("Parent mirror not found after Orbit synchronization.");
  }

  const passwordHash = await bcrypt.hash(options.password, 10);
  const candidateUser = parent.user || await prisma.user.findFirst({
    where: {
      schoolId,
      OR: [
        { email: options.email },
        { accessCode: options.accessCode }
      ]
    }
  });

  if (candidateUser && !(await bcrypt.compare(options.password,candidateUser.passwordHash))) {
    const error = new Error("Use the password of this EduPay account.") as Error & {status?:number}; error.status=401; throw error;
  }
  const user = candidateUser
    ? await prisma.user.update({
      where: { id: candidateUser.id },
      data: {
        fullName: options.fullName,
        email: options.email,
        accessCode: options.accessCode,
        mustChangePassword: candidateUser.mustChangePassword,
        role: candidateUser.role,
        schoolId
      }
    })
    : await prisma.user.create({
      data: {
        fullName: options.fullName,
        email: options.email,
        accessCode: options.accessCode,
        passwordHash,
        mustChangePassword: options.mustChangePassword,
        role: "PARENT",
        schoolId
      }
    });

  if (parent.userId !== user.id) {
    await prisma.parent.update({
      where: { id: parent.id },
      data: { userId: user.id }
    });
  }

  return { user, parent };
}

function employeeCodeFromSharedEmployee(employee: SharedTeacherOption, fallbackAccessCode: string) {
  return (
    employee.employeeId?.trim()
    || employee.displayId?.trim()
    || employee.externalIds.find((entry) => entry.externalId?.trim())?.externalId?.trim()
    || fallbackAccessCode.replace(/^ACC-/, "")
    || employee.id
  );
}

async function ensureExternalEmployeeUser(options: {
  identifier: string;
  password: string;
  fullName: string;
  email: string;
  accessCode: string;
  mustChangePassword: boolean;
  employeeId?: string;
  phone?: string;
}) {
  const schoolId = await resolveEduPaySchoolId();
  if (!schoolId) {
    throw new Error("EduPay school bootstrap is missing.");
  }

  const existingUser = await prisma.user.findFirst({
    where: {
      schoolId,
      OR: [
        ...(options.email ? [{ email: options.email }] : []),
        ...(options.accessCode ? [{ accessCode: options.accessCode }] : [])
      ]
    }
  });
  if (existingUser) {
    const existingProfile = await prisma.employeeSalaryProfile.findFirst({
      where: {
        schoolId,
        OR: [
          { notes: { contains: `UserId: ${existingUser.id}` } },
          ...(options.employeeId ? [{ employeeCode: options.employeeId }] : [])
        ]
      }
    });
    if (existingProfile) {
      const passwordHash = await bcrypt.hash(options.password, 10);
      const user = await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          fullName: options.fullName || existingUser.fullName,
          email: options.email || existingUser.email,
          accessCode: options.accessCode || existingUser.accessCode,
          passwordHash,
          mustChangePassword: options.mustChangePassword,
          role: "EMPLOYEE",
          schoolId
        }
      });
      return { user, salaryProfile: existingProfile };
    }
  }

  const mirrored = await syncOrbitRegistryMirror(schoolId);
  const sharedEmployee = mirrored.teachers.find((entry) => matchesSharedEmployee(
    entry,
    options.identifier,
    options.email,
    options.accessCode
  ));

  if (!sharedEmployee) {
    throw new Error("Employee shared profile not found in Orbit mirror.");
  }

  const passwordHash = await bcrypt.hash(options.password, 10);
  const email = options.email || `${options.accessCode.toLowerCase()}@savanex.local`;
  const accessCode = options.accessCode || normalizeAccessCode(sharedEmployee.accessCode) || await generateUniqueAccessCode("EMPLOYEE");
  const candidateUser = await prisma.user.findFirst({
    where: {
      schoolId,
      OR: [
        { email },
        { accessCode }
      ]
    }
  });

  if (candidateUser && !(await bcrypt.compare(options.password,candidateUser.passwordHash))) {
    const error = new Error("Use the password of this EduPay account.") as Error & {status?:number}; error.status=401; throw error;
  }
  const user = candidateUser
    ? await prisma.user.update({
      where: { id: candidateUser.id },
      data: {
        fullName: options.fullName || sharedEmployee.fullName,
        email,
        accessCode,
        mustChangePassword: candidateUser.mustChangePassword,
        role: candidateUser.role,
        schoolId
      }
    })
    : await prisma.user.create({
      data: {
        fullName: options.fullName || sharedEmployee.fullName,
        email,
        accessCode,
        passwordHash,
        mustChangePassword: options.mustChangePassword || Boolean(sharedEmployee.mustChangePassword),
        role: "EMPLOYEE",
        schoolId
      }
    });

  const employeeCode = employeeCodeFromSharedEmployee(sharedEmployee, accessCode);
  const existingProfile = await prisma.employeeSalaryProfile.findUnique({
    where: { schoolId_employeeCode: { schoolId, employeeCode } }
  });
  const profileData = {
    fullName: options.fullName || sharedEmployee.fullName,
    department: sharedEmployee.department || "Administration",
    position: sharedEmployee.jobTitle || sharedEmployee.subject || sharedEmployee.employeeType || "Employé",
    contactEmail: sharedEmployee.email || email,
    contactPhone: sharedEmployee.phone || options.phone || null,
    notes: [
      `Compte EduPay employé lié à SAVANEX.`,
      `UserId: ${user.id}`,
      `Email: ${email}`,
      `AccessCode: ${accessCode}`,
      `OrbitId: ${sharedEmployee.orbitId}`,
      `SavanexEmployeeId: ${sharedEmployee.employeeId || options.employeeId || employeeCode}`
    ].join("\n")
  };

  const salaryProfile = existingProfile
    ? await prisma.employeeSalaryProfile.update({
      where: { id: existingProfile.id },
      data: profileData
    })
    : await prisma.employeeSalaryProfile.create({
      data: {
        schoolId,
        employeeCode,
        baseSalary: 0,
        ...profileData
      }
    });

  return { user, salaryProfile };
}

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Trop de tentatives. Reessayez dans quelques minutes." }
});

const recoveryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Trop de tentatives de récupération. Réessayez plus tard." }
});

authRouter.post("/register", authGuard, authorize("SUPER_ADMIN", "OWNER", "ADMIN"), async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Données d'inscription invalides",
        issues: parsed.error.flatten()
      });
    }

    const payload = parsed.data;
    const actor=(req as AuthenticatedRequest).user!;
    if(payload.schoolId!==actor.schoolId||actor.role==='ADMIN'&&['SUPER_ADMIN','OWNER'].includes(payload.role))return res.status(403).json({message:'Attribution non autorisée. / Role assignment denied.'});
  const hash = await bcrypt.hash(payload.password, 12);

  const user = await prisma.user.create({
    data: {
      fullName: payload.fullName,
      email: payload.email.trim().toLowerCase(),
      accessCode: await generateUniqueAccessCode(payload.role),
      role: payload.role,
      schoolId: payload.schoolId,
      passwordHash: hash
    }
  });

  res.status(201).json({ id: user.id });
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Identifiants invalides",
      issues: parsed.error.flatten()
    });
  }

  const payload = parsed.data;
  const identifier = normalizeIdentifier(payload.identifier || payload.email || "");
  const normalizedIdentifier = identifier.toLowerCase();
  const normalizedAccessCode = normalizeAccessCode(identifier);

  try {
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: {equals:normalizedIdentifier,mode:"insensitive"} },
          { accessCode: normalizedAccessCode }
        ]
      }
    });

    // Existing EduPay credentials are authoritative for EduPay, independently of other apps.
    if (user) {
      const ok = await bcrypt.compare(payload.password, user.passwordHash);
      if (ok) {
        await verifyInstitutionalAccess([user.id,user.email,user.accessCode]);
        const token = await buildToken({ id: user.id, role: user.role, schoolId: user.schoolId });
        const parent = await resolveParentForUser(user);
        return res.json({
          token,
          role: user.role,
          fullName: parent?.fullName || user.fullName,
          parentId: parent?.id,
          photoUrl: parent?.photoUrl,
          accessCode: user.accessCode,
          mustChangePassword: user.mustChangePassword
        });
      }
      return res.status(401).json({ message: "Identifiants EduPay invalides" });
    }

    const localAuthOnly = req.header('x-kcs-local-auth-only') === 'true';
    const externalUser = localAuthOnly ? null : await authenticateWithSharedIdentity(identifier, payload.password);
    if (externalUser?.role === "parent") {
      const resolved = await ensureExternalParentUser({
        identifier,
        password: payload.password,
        fullName: externalUser.fullName,
        email: externalUser.email,
        accessCode: externalUser.accessCode,
        mustChangePassword: externalUser.mustChangePassword
      });
      await verifyInstitutionalAccess([resolved.user.id,resolved.user.email,resolved.user.accessCode]);
        const token = await buildToken({ id: resolved.user.id, role: resolved.user.role, schoolId: resolved.user.schoolId });
      return res.json({
        token,
        role: resolved.user.role,
        fullName: resolved.user.fullName,
        parentId: resolved.parent.id,
        photoUrl: resolved.parent.photoUrl,
        accessCode: resolved.user.accessCode,
        mustChangePassword: resolved.user.mustChangePassword
      });
    }
    if (externalUser && ["teacher", "employee"].includes(externalUser.role)) {
      const resolved = await ensureExternalEmployeeUser({
        identifier,
        password: payload.password,
        fullName: externalUser.fullName,
        email: externalUser.email,
        accessCode: externalUser.accessCode,
        mustChangePassword: externalUser.mustChangePassword,
        employeeId: externalUser.employeeId,
        phone: externalUser.phone
      });
      await verifyInstitutionalAccess([resolved.user.id,resolved.user.email,resolved.user.accessCode]);
        const token = await buildToken({ id: resolved.user.id, role: resolved.user.role, schoolId: resolved.user.schoolId });
      return res.json({
        token,
        role: resolved.user.role,
        fullName: resolved.user.fullName,
        salaryProfileId: resolved.salaryProfile.id,
        employeeCode: resolved.salaryProfile.employeeCode,
        accessCode: resolved.user.accessCode,
        mustChangePassword: resolved.user.mustChangePassword
      });
    }
  } catch (error) {
    console.error("Database unavailable on login", error);
    if (env.ENABLE_DEMO_AUTH_FALLBACK !== "true") {
      return res.status(503).json({ message: "Service de connexion temporairement indisponible" });
    }
  }

  if (env.ENABLE_DEMO_AUTH_FALLBACK !== "true") {
    return res.status(401).json({ message: "Identifiants invalides" });
  }


  return res.status(401).json({ message: "Identifiants invalides" });
});

authRouter.post("/forgot-password", recoveryLimiter, async (req, res) => {
  const payload = forgotPasswordSchema.safeParse(req.body);
  const genericMessage = "Si ce compte existe, un lien de récupération sécurisé sera envoyé via le canal sélectionné.";
  if (!payload.success) return res.json({ message: genericMessage });
  try {
    const identifier = normalizeIdentifier(payload.data.identifier);
    const user = await prisma.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { accessCode: normalizeAccessCode(identifier) }] }, include: { parent: true } });
    if (user) {
      const raw = crypto.randomBytes(32).toString("base64url");
      // Bind the one-time link to this application's current password state.
      const tokenHash = hashResetToken(`${raw}:${user.id}:${user.passwordHash}`);
      const created = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
        await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
        return tx.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60_000) } });
      });
      const link = buildPasswordResetLink(raw, identifier);
      const recoveryMessage = [`Bonjour ${user.fullName},`, "", "Une récupération du mot de passe EduPay a été demandée.", `Choisissez un nouveau mot de passe avec ce lien sécurisé, valable 30 minutes : ${link}`, "", "Sans demande de votre part, ignorez ce message. Votre mot de passe reste inchangé.", "Les mots de passe des autres applications restent inchangés."].join("\n");
      const delivery = payload.data.channel === "sms" ? (user.parent?.phone ? await sendSms({ to: user.parent.phone, text: recoveryMessage }) : "SKIPPED") : await sendEmail({ to: user.email, subject: "Récupération sécurisée du mot de passe EduPay", text: recoveryMessage });
      if (delivery !== "SENT") await prisma.passwordResetToken.deleteMany({ where: { id: created.id } });
    }
  } catch { console.warn("EduPay password recovery delivery failed"); }
  return res.json({ message: genericMessage });
});

authRouter.post("/reset-password", recoveryLimiter, async (req, res) => {
  const payload = resetPasswordSchema.parse(req.body);
  const identifier = normalizeIdentifier(payload.identifier);
  const user = await prisma.user.findFirst({ where: { OR: [{ email: identifier.toLowerCase() }, { accessCode: normalizeAccessCode(identifier) }] } });
  if (!user) return res.status(400).json({ message: "Lien de réinitialisation invalide ou expiré." });
  const tokenHash = hashResetToken(`${payload.token.trim()}:${user.id}:${user.passwordHash}`);
  const passwordHash = await bcrypt.hash(payload.newPassword, 12);
  const saved = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.user.findUnique({where:{id:user.id}});
    if (!current || current.passwordHash !== user.passwordHash) return false;
    const now = new Date();
    const reset = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!reset || reset.userId !== user.id || reset.usedAt || reset.expiresAt <= now) return false;
    const claim = await tx.passwordResetToken.updateMany({ where: { id: reset.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (claim.count !== 1) return false;
    // The hash comparison also rejects a link invalidated by an intervening password change.
    const changed = await tx.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash, mustChangePassword: false } });
    if (changed.count !== 1) return false;
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } });
    return true;
  });
  if (!saved) return res.status(400).json({ message: "Lien de réinitialisation invalide ou expiré." });
  await sendEmail({ to: user.email, subject: "Mot de passe EduPay réinitialisé", text: `Bonjour ${user.fullName},\n\nVotre mot de passe EduPay a été réinitialisé. Si vous n’êtes pas à l’origine de cette action, contactez immédiatement l’administration.` }).catch(() => console.warn("EduPay reset confirmation delivery failed"));
  return res.json({ message: "Mot de passe réinitialisé. Vous pouvez vous connecter." });
});

authRouter.post("/recover-admin-password", recoveryLimiter, async (req, res) => {
  const payload = z.object({
    email: z.string().email(),
    recoveryCode: z.string().min(12),
    newPassword: z.string().min(10)
  }).parse(req.body);

  if (!env.ADMIN_RECOVERY_CODE || env.ADMIN_RECOVERY_CODE.startsWith("CHANGE_ME")) {
    return res.status(503).json({ message: "La récupération administrateur n'est pas configurée sur le serveur." });
  }

  if (payload.recoveryCode !== env.ADMIN_RECOVERY_CODE) {
    return res.status(401).json({ message: "Code de récupération invalide." });
  }

  const email = payload.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !["ADMIN","SUPER_ADMIN","OWNER"].includes(user.role)) {
    return res.status(404).json({ message: "Compte administrateur introuvable." });
  }

  const passwordHash = await bcrypt.hash(payload.newPassword, 12);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, mustChangePassword: false }
  });

  await sendEmail({
    to: user.email,
    subject: "Mot de passe administrateur EduPay réinitialisé",
    text: [
      `Bonjour ${user.fullName},`,
      "",
      "Le mot de passe administrateur EduPay vient d'être réinitialisé avec le code de récupération serveur.",
      "Si vous n'avez pas effectué cette action, changez immédiatement ADMIN_RECOVERY_CODE et JWT_SECRET."
    ].join("\n")
  }).catch((error) => console.error("Admin recovery email failed", error));

  return res.json({ message: "Mot de passe administrateur réinitialisé. Vous pouvez vous connecter." });
});

authRouter.post("/change-password", authGuard, async (req: AuthenticatedRequest, res) => {
  const payload = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8)
  }).parse(req.body);

  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
  if (!user) return res.status(404).json({ message: "Utilisateur introuvable" });

  const valid = await bcrypt.compare(payload.currentPassword,user.passwordHash);
  if (!valid) return res.status(400).json({message:"Mot de passe EduPay actuel incorrect"});

  const passwordHash = await bcrypt.hash(payload.newPassword, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, mustChangePassword: false }
  });

  await sendEmail({
    to: user.email,
    subject: "Mot de passe EduPay modifié",
    text: [
      `Bonjour ${user.fullName},`,
      "",
      "Votre mot de passe EduPay vient d'être modifié avec succès.",
      "Si vous n'avez pas effectué cette action, contactez immédiatement l'administration de l'école."
    ].join("\n")
  });

  return res.json({ message: "Mot de passe modifié avec succès." });
});

authRouter.put("/access-code", authGuard, async (req: AuthenticatedRequest, res) => {
  const payload = z.object({ accessCode: z.string().min(6).max(24) }).parse(req.body);
  const accessCode = payload.accessCode.trim().toUpperCase();

  const duplicate = await prisma.user.findFirst({
    where: {
      accessCode,
      NOT: { id: req.user!.sub }
    },
    select: { id: true }
  });

  if (duplicate) {
    return res.status(409).json({ message: "Ce code d'accès est déjà utilisé." });
  }

  const updated = await prisma.user.update({
    where: { id: req.user!.sub },
    data: { accessCode },
    select: { accessCode: true }
  });

  return res.json(updated);
});


async function personalPortraitGateway(req:AuthenticatedRequest,res:any,write=false){
 const user=await prisma.user.findUnique({where:{id:req.user!.sub},include:{parent:true}});if(!user)return res.status(401).json({message:'Account not found'})
 const identity=user.parent?.orbitId?{kind:'orbit',id:user.parent.orbitId}:user.role==='SUPER_ADMIN'?{kind:'adminEmail',id:user.email}:{kind:'accessCode',id:user.accessCode}
 const url=new URL('/api/personal-portraits/'+encodeURIComponent(identity.id),env.KCS_NEXUS_API_URL);url.searchParams.set('kind',identity.kind)
 const image=write?z.object({image:z.string().max(1500000)}).strict().parse(req.body).image:null
 const response=await fetch(url,{method:write?'PUT':'GET',headers:{'x-api-key':env.KCS_ORBIT_API_KEY,'x-app-slug':'EDUPAY',...(write?{'content-type':'application/json'}:{})},...(write?{body:JSON.stringify({image})}:{}),signal:AbortSignal.timeout(8000)})
 res.setHeader('Cache-Control','private, no-store');if(response.status===204)return res.json({image:null})
 if(!response.ok)return res.status(response.status===403?403:503).json({message:'Personal portrait temporarily unavailable'})
 if(write)return res.json(await response.json())
 const type=response.headers.get('content-type')||'';if(!/^image\/(?:jpeg|png|webp)/.test(type))throw Error('Invalid personal portrait');const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>1500000)throw Error('Personal portrait too large')
 return res.json({image:'data:'+type.split(';')[0]+';base64,'+bytes.toString('base64')})
}
authRouter.get('/personal-portrait',authGuard,(req:AuthenticatedRequest,res,next)=>void personalPortraitGateway(req,res).catch(next))
authRouter.put('/personal-portrait',authGuard,(req:AuthenticatedRequest,res,next)=>void personalPortraitGateway(req,res,true).catch(next))
