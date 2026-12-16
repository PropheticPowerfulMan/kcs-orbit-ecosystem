import {isVerifiedInstitutionalStudentAlias} from '../utils/institutionalStudentAlias.js'
import {registerApplicationPasswordRoutes} from '../services/applicationPasswords.js'
import {hasStaffWorkspaceAccess,hasPrincipalWorkspaceAccess,mergeStaffWorkspacePermission} from '../utils/staffWorkspace.js'
import { getOrbitSharedDirectory } from '../services/orbitSharedDirectory.js'
import {isMediaAccount} from '../utils/mediaAccount.js'
import { assertAccountAccess, inactiveStudentStatus } from '../services/accountAccess.service.js'
import { Router } from 'express'
import { Prisma, type User as PrismaUser } from '@prisma/client'
import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import jwt, { type SignOptions } from 'jsonwebtoken'
import { z } from 'zod'
import { prisma } from '../config/prisma.js'
import { env } from '../config/env.js'
import { authenticate, type AuthenticatedRequest } from '../middleware/auth.js'
import { ApiError, asyncHandler, success } from '../utils/api.js'
import { sendSchoolMail } from '../utils/mail.js'
import { sendSchoolSms } from '../utils/sms.js'
import { buildSafeUser, signAccessToken, signRefreshToken } from '../utils/tokens.js'
import { ensureUserAccessCodeColumn, isMissingAccessCodeColumnError } from '../utils/userAccessCode.js'
import { generateTotpSecret, verifyTotp } from '../utils/totp.js'
import { assertPasswordDoesNotContainIdentity, strongPasswordSchema } from '../utils/passwordPolicy.js'

const RESET_TOKEN_TTL_MINUTES = 30
const RESET_TOKEN_BYTES = 32
const PASSWORD_RESET_RESPONSE = 'If an account exists, a secure password-reset link will be sent through the selected channel.'

const buildSafeUserWithAccess = async (user: PrismaUser, includeAvatar = true) => {
  const profiles = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      role:true,
      permissions:true,
      teacherProfile: { select: { id: true } },
      staffProfile: { select: { id: true } },
    },
  })
  const accessRoles = new Set<string>([user.role.toLowerCase()])
  if (profiles?.teacherProfile) accessRoles.add('teacher')
  if (hasStaffWorkspaceAccess(profiles)) accessRoles.add('staff')
  if (hasPrincipalWorkspaceAccess(profiles)) accessRoles.add('admin')
  return {
    ...buildSafeUser(user, includeAvatar),
    staffFunction: user.staffFunction,
    isSuperAdministrator: user.email.toLowerCase() === env.SUPERADMIN_EMAIL.toLowerCase(),
    permissions: profiles?.role==='STAFF'?[...new Set([...user.permissions,'nexus:staff-workspace'])]:user.permissions,
    accessRoles: [...accessRoles],
  }
}

async function resolveEffectiveLoginUser(user: PrismaUser) {
  if (user.role !== 'STAFF') return user
  const profiles = await prisma.user.findUnique({
    where: { id: user.id },
    select: { teacherProfile: { select: { id: true } }, staffProfile: { select: { id: true } } },
  })
  const isTeacherIdentity = Boolean(
    profiles?.teacherProfile
      && !profiles.staffProfile
      && (user.accessCode || '').trim().toUpperCase().startsWith('ACC-TCH-'),
  )
  if (!isTeacherIdentity) return user
  return prisma.user.update({ where: { id: user.id }, data: { role: 'TEACHER' } })
}

function generateAccessCode(role: string) {
  return `ACC-${role.slice(0, 3).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
}

function normalizeAccessCode(value: string | undefined) {
  return (value || '').trim().toUpperCase()
}

function hashResetToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function buildPasswordResetUrl(token: string) {
  const baseUrl = env.FRONTEND_URL.replace(/\/$/, '')
  return `${baseUrl}/login#resetToken=${encodeURIComponent(token)}`
}

function buildPasswordResetEmail(firstName: string, resetUrl: string, fr: boolean) {
  const text = [fr ? `Bonjour ${firstName},` : `Hello ${firstName},`, '',
    fr ? 'Une réinitialisation du mot de passe de votre compte KCS Nexus a été demandée.' : 'A password reset was requested for your KCS Nexus account.',
    fr ? `Utilisez ce lien sécurisé dans les ${RESET_TOKEN_TTL_MINUTES} minutes : ${resetUrl}` : `Use this secure link within ${RESET_TOKEN_TTL_MINUTES} minutes: ${resetUrl}`, '',
    fr ? 'Sans demande de votre part, ignorez ce message. Votre mot de passe reste inchangé.' : 'If you did not request this, ignore this message. Your password remains unchanged.'
  ].join('\n')
  const escape = (v: string) => v.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c))
  const html = text.split('\n').map(line => line.includes(resetUrl) ? `<p><a href="${escape(resetUrl)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#193447;color:#fff;text-decoration:none;font-weight:700">${fr ? 'Choisir mon nouveau mot de passe' : 'Choose my new password'}</a></p>` : `<p>${escape(line)}</p>`).join('')
  return { text, html }
}

function splitFullName(fullName: string) {
  const normalized = fullName.trim()
  const [firstName, ...lastNameParts] = normalized.split(/\s+/).filter(Boolean)
  return {
    firstName: firstName || 'Shared',
    lastName: lastNameParts.join(' ') || 'User',
  }
}

function mapSavanexRole(role: string | undefined, employeeType?: string, authClient?: string) {
  const normalizedEmployeeType = (employeeType || '').trim().toLowerCase().replace(/[ _-]+/g, ' ')
  if (['teacher', 'enseignant', 'teaching staff', 'faculty', 'academic'].includes(normalizedEmployeeType)) return 'TEACHER' as const
  if (['administrative', 'administrative staff', 'leadership'].includes(normalizedEmployeeType)) return 'STAFF' as const
  const normalized = (role || '').trim().toLowerCase()
  if (normalized === 'admin') return 'ADMIN' as const
  // Generic support/specialist employees remain valid ecosystem identities,
  // but must never receive a Nexus dashboard implicitly.
  if (['staff', 'administrative staff', 'administrative_staff', 'administrative-staff'].includes(normalized)) return 'STAFF' as const
  // Support employees do not receive a Nexus dashboard by default.  A
  // dedicated ecosystem application may nevertheless authenticate an
  // explicitly authorised employee and apply its own access matrix.  Keep
  // this exception scoped to Kitchen; a later direct Nexus login still goes
  // through the default branch below and remains denied.
  if (normalized === 'employee') return authClient === 'KCS_KITCHEN' ? 'STAFF' as const : null
  if (normalized === 'teacher') return 'TEACHER' as const
  if (normalized === 'student') return 'STUDENT' as const
  if (normalized === 'parent') return 'PARENT' as const
  return null
}

function mapEduPayRole(role: string | undefined) {
  const normalized = (role || '').trim().toUpperCase()
  if (!normalized) return null
  if (['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(normalized)) return 'ADMIN' as const
  if (['EMPLOYEE', 'STAFF', 'ADMINISTRATIVE STAFF', 'ADMINISTRATIVE_STAFF', 'ADMINISTRATIVE-STAFF', 'FINANCIAL_MANAGER', 'ACCOUNTANT', 'CASHIER', 'HR_MANAGER', 'AUDITOR'].includes(normalized)) return 'STAFF' as const
  if (normalized === 'PARENT') return 'PARENT' as const
  return null
}

function mapEduPayStaffFunction(role: string | undefined) {
  const normalized = (role || '').trim().toUpperCase()
  if (normalized === 'ACCOUNTANT') return 'accountant'
  if (normalized === 'HR_MANAGER') return 'office'
  if (normalized === 'FINANCIAL_MANAGER') return 'principal'
  if (normalized === 'CASHIER') return 'office'
  if (normalized === 'AUDITOR') return 'discipline'
  return null
}

function savanexAuthIsEnabled() {
  return Boolean(env.SAVANEX_API_URL && env.SAVANEX_AUTH_API_KEY)
}

function edupayAuthIsEnabled() {
  return Boolean(env.EDUPAY_API_URL)
}

async function generateUniqueAccessCode(role: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const accessCode = generateAccessCode(role)
    const existing = await prisma.user.findUnique({ where: { accessCode } })
    if (!existing) {
      return accessCode
    }
  }

  return `ACC-${role.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
}

type ExternalUserProfile = {
  provider?: 'SAVANEX'
  institutionalStudentNumber?: string
  email: string
  accessCode: string
  role: 'ADMIN' | 'STAFF' | 'TEACHER' | 'STUDENT' | 'PARENT'
  firstName: string
  middleName: string | null
  lastName: string
  permissions?: string[]
  staffFunction?: string | null
}

const registerSchema = z.object({
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  email: z.string().email(),
  password: strongPasswordSchema,
  role: z.enum(['student', 'parent'], { message: 'KCS Nexus can only register parents and their children. School employees are provisioned by SAVANEX or EduPay.' }),
})

const loginSchema = z.object({
  identifier: z.string().min(1).optional(),
  email: z.string().min(1).optional(),
  password: z.string().min(6),
  twoFactorCode: z.string().regex(/^\d{6}$/).optional(),
}).refine((value) => Boolean(value.identifier?.trim() || value.email?.trim()), {
  message: 'Email or access code is required',
  path: ['identifier'],
})

const configuredSuperAdmin = {
  id: 'configured-superadmin',
  email: env.SUPERADMIN_EMAIL,
  password: env.SUPERADMIN_PASSWORD || 'SuperAdmin123!',
  firstName: env.SUPERADMIN_FIRSTNAME,
  lastName: env.SUPERADMIN_LASTNAME,
  role: 'admin' as const,
}

const MAX_FAILED_LOGINS = 5
const LOGIN_LOCK_MINUTES = 15

const hashRefreshToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex')

async function ensureAccountNotLocked(user: PrismaUser) {
  if (!user.loginLockedUntil) return
  if (user.loginLockedUntil > new Date()) {
    const remainingMinutes = Math.max(1, Math.ceil((user.loginLockedUntil.getTime() - Date.now()) / 60_000))
    throw new ApiError(423, `Compte temporairement verrouillé. Réessayez dans ${remainingMinutes} minute${remainingMinutes > 1 ? 's' : ''}. / Account temporarily locked. Try again in ${remainingMinutes} minute${remainingMinutes > 1 ? 's' : ''}.`)
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: 0, loginLockedUntil: null } })
}

async function recordFailedLogin(user: PrismaUser) {
  const attempts = user.failedLoginAttempts + 1
  const lockedUntil = attempts >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOGIN_LOCK_MINUTES * 60_000) : null
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: attempts, lastFailedLoginAt: new Date(), loginLockedUntil: lockedUntil } }),
    prisma.auditLog.create({ data: { actorId: user.id, action: lockedUntil ? 'auth.account_locked' : 'auth.login_failed', targetType: 'User', targetId: user.id, metadata: { attempts, lockedUntil: lockedUntil?.toISOString() ?? null } } }),
  ])
}

async function recordSuccessfulLogin(user: PrismaUser) {
  await prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: 0, loginLockedUntil: null, lastLoginAt: new Date() } })
}

async function getConfiguredSuperAdminAccount() {
  const existing = await prisma.user.findUnique({ where: { email: configuredSuperAdmin.email } })
  if (existing) return existing
  return prisma.user.create({
    data: {
      email: configuredSuperAdmin.email,
      accessCode: 'ACC-ADM-SUPER1',
      passwordHash: await bcrypt.hash(configuredSuperAdmin.password, 10),
      firstName: configuredSuperAdmin.firstName,
      lastName: configuredSuperAdmin.lastName,
      role: 'ADMIN',
    },
  })
}

async function loginConfiguredSuperAdmin(payload: z.infer<typeof loginSchema>) {
  const identifier = (payload.identifier ?? payload.email ?? '').trim().toLowerCase()
  if (identifier !== configuredSuperAdmin.email.toLowerCase()) return null
  const account = await getConfiguredSuperAdminAccount()
  await ensureAccountNotLocked(account)
  if (!account.passwordHash || !(await bcrypt.compare(payload.password, account.passwordHash))) {
    await recordFailedLogin(account)
    return null
  }
  await recordSuccessfulLogin(account)
  const user = buildConfiguredSuperAdminUser(account)
  return {
    user,
    token: jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] }),
    refreshToken: jwt.sign({ sub: user.id, role: user.role }, env.JWT_REFRESH_SECRET, { expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'] }),
  }
}
function isConfiguredSuperAdminUser(userId?: string) {
  return userId === configuredSuperAdmin.id
}

function buildConfiguredSuperAdminUser(account: PrismaUser) {
  return {
    id: configuredSuperAdmin.id,
    isSuperAdministrator: true,
    email: account.email,
    accessCode: account.accessCode || 'ACC-ADM-SUPER1',
    firstName: account.firstName,
    middleName: account.middleName,
    lastName: account.lastName,
    role: configuredSuperAdmin.role,
    // Keep authentication responses small: a base64 photo can exceed 1 MB
    // and used to make sign-in time out on mobile connections.
    avatar: null,
    phone: account.phone,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  }
}
async function authenticateWithSavanex(identifier: string, password: string, authClient?: string) {
  if (!savanexAuthIsEnabled()) {
    return null
  }

  const loginUrl = `${env.SAVANEX_API_URL!.replace(/\/$/, '')}${env.SAVANEX_LOGIN_PATH}`
  let response: Response
  try {
    response = await fetch(loginUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': env.SAVANEX_AUTH_API_KEY! },
      body: JSON.stringify({ identifier, password }),
      signal: AbortSignal.timeout(Math.min(env.SAVANEX_TIMEOUT_SECONDS * 1000, 5_000)),
    })
  } catch (error) {
    throw new ApiError(503, 'Shared authentication is temporarily unavailable')
  }

  if ([400, 401, 403, 404].includes(response.status)) {
    return null
  }

  if (!response.ok) {
    throw new ApiError(503, 'Shared authentication is temporarily unavailable')
  }

  const payload = await response.json().catch(() => ({} as Record<string, unknown>))
  const externalUser = (payload as { user?: Record<string, unknown> }).user || {}
  const employeeType = typeof externalUser.employee_type === 'string'
    ? externalUser.employee_type
    : typeof externalUser.employeeType === 'string' ? externalUser.employeeType : undefined
  const mappedRole = mapSavanexRole(typeof externalUser.role === 'string' ? externalUser.role : undefined, employeeType, authClient)
  if (!mappedRole) {
    return null
  }

  const fullName = typeof externalUser.full_name === 'string' && externalUser.full_name.trim()
    ? externalUser.full_name.trim()
    : 'Shared User'
  const fallbackName = splitFullName(fullName)
  const firstName = typeof externalUser.first_name === 'string' && externalUser.first_name.trim()
    ? externalUser.first_name.trim()
    : fallbackName.firstName
  const middleName = typeof externalUser.middle_name === 'string' && externalUser.middle_name.trim()
    ? externalUser.middle_name.trim()
    : null
  const lastName = typeof externalUser.last_name === 'string' && externalUser.last_name.trim()
    ? externalUser.last_name.trim()
    : fallbackName.lastName
  const accessCode = normalizeAccessCode(
    typeof externalUser.access_code === 'string' ? externalUser.access_code : identifier,
  )
  const email = typeof externalUser.email === 'string' && externalUser.email.trim()
    ? externalUser.email.trim().toLowerCase()
    : `${accessCode.toLowerCase()}@savanex.local`

  return {
    email,
    accessCode,
    provider: 'SAVANEX' as const,
    institutionalStudentNumber: mappedRole === 'STUDENT' && typeof externalUser.username === 'string' ? externalUser.username : undefined,
    role: mappedRole,
    firstName,
    middleName,
    lastName,
    permissions: ['ecosystem:savanex', `savanex:${mappedRole.toLowerCase()}`],
    staffFunction: mappedRole === 'STAFF' ? 'office' : null,
  }
}

async function authenticateWithEduPay(identifier: string, password: string): Promise<ExternalUserProfile | null> {
  if (!edupayAuthIsEnabled()) {
    return null
  }

  const loginUrl = `${env.EDUPAY_API_URL!.replace(/\/$/, '')}${env.EDUPAY_LOGIN_PATH}`
  let response: Response
  try {
    response = await fetch(loginUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
      signal: AbortSignal.timeout(Math.min(env.EDUPAY_TIMEOUT_SECONDS * 1000, 5_000)),
    })
  } catch {
    throw new ApiError(503, 'EduPay shared authentication is temporarily unavailable')
  }

  if ([400, 401, 403, 404].includes(response.status)) {
    return null
  }

  if (!response.ok) {
    throw new ApiError(503, 'EduPay shared authentication is temporarily unavailable')
  }

  const payload = await response.json().catch(() => ({} as Record<string, unknown>)) as Record<string, unknown>
  const mappedRole = mapEduPayRole(typeof payload.role === 'string' ? payload.role : undefined)
  if (!mappedRole) {
    return null
  }

  const fullName = typeof payload.fullName === 'string' && payload.fullName.trim()
    ? payload.fullName.trim()
    : 'EduPay User'
  const name = splitFullName(fullName)
  const accessCode = normalizeAccessCode(typeof payload.accessCode === 'string' ? payload.accessCode : identifier)
  const email = identifier.includes('@')
    ? identifier.trim().toLowerCase()
    : `${accessCode.toLowerCase()}@edupay.local`
  const sourceRole = typeof payload.role === 'string' ? payload.role.trim().toUpperCase() : mappedRole

  return {
    email,
    accessCode,
    role: mappedRole,
    firstName: name.firstName,
    middleName: null,
    lastName: name.lastName,
    permissions: ['ecosystem:edupay', `edupay:${sourceRole.toLowerCase()}`],
    staffFunction: mappedRole === 'STAFF' ? mapEduPayStaffFunction(sourceRole) : null,
  }
}

async function authenticateWithSharedProviders(identifier: string, password: string, permissions: string[] = [], authClient?: string) {
  type ProviderResult = { source: 'SAVANEX' | 'EduPay'; user: ExternalUserProfile | null; error?: unknown }
  const knownSources = new Set(
    permissions
      .filter((permission) => permission.startsWith('ecosystem:'))
      .map((permission) => permission.slice('ecosystem:'.length).toLowerCase()),
  )
  const hasRecognizedSource = knownSources.has('savanex') || knownSources.has('edupay')
  const trySavanex = !hasRecognizedSource || knownSources.has('savanex')
  const tryEduPay = !hasRecognizedSource || knownSources.has('edupay')
  const attempts: Array<Promise<ProviderResult>> = []
  if (trySavanex) attempts.push(authenticateWithSavanex(identifier, password, authClient)
    .then((user) => ({ source: 'SAVANEX' as const, user }))
    .catch((error) => ({ source: 'SAVANEX' as const, user: null, error })))
  if (tryEduPay) attempts.push(authenticateWithEduPay(identifier, password)
    .then((user) => ({ source: 'EduPay' as const, user }))
    .catch((error) => ({ source: 'EduPay' as const, user: null, error })))

  return new Promise<ExternalUserProfile | null>((resolve, reject) => {
    let remaining = attempts.length
    let unavailable = 0
    let settled = false
    attempts.forEach((attempt) => {
      void attempt.then((result) => {
        if (result.error) {
          unavailable += 1
          console.warn(`[auth] ${result.source} shared authentication unavailable.`, result.error)
        }
        if (result.user && !settled) {
          settled = true
          resolve(result.user)
          return
        }
        remaining -= 1
        if (remaining === 0 && !settled) {
          settled = true
          if (unavailable === attempts.length) reject(new ApiError(503, 'Le service authentification de l ecosysteme est temporairement indisponible.'))
          else resolve(null)
        }
      })
    })
  })
}

async function refreshCanonicalIdentity(user: PrismaUser, enforcePresence = true): Promise<PrismaUser> {
  if(isMediaAccount(user))return user // The website account has no official Orbit identity to overwrite.
  if (!env.KCS_ORBIT_API_URL || !env.KCS_ORBIT_API_KEY || !env.KCS_ORBIT_ORGANIZATION_ID) return user
  const collection = user.role === 'PARENT' ? 'parents' : user.role === 'STUDENT' ? 'students' : ['TEACHER', 'STAFF'].includes(user.role) ? 'teachers' : null
  if (!collection) return user
  const isFederated = user.permissions.some((permission) => permission.startsWith('ecosystem:'))
  // Orbit's shared directory contains academic identities. EduPay financial
  // staff legitimately map to Nexus staff without necessarily being teachers.
  const requiresDirectoryIdentity = ['PARENT', 'STUDENT', 'TEACHER'].includes(user.role)
  try {
    const response = await fetch(`${env.KCS_ORBIT_API_URL.replace(/\/$/, '')}/api/integration/read/shared-directory?organizationId=${encodeURIComponent(env.KCS_ORBIT_ORGANIZATION_ID)}`, {
      headers: { 'x-api-key': env.KCS_ORBIT_API_KEY, 'x-app-slug': 'KCS_NEXUS' },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) return user
    const directory = await response.json() as Record<string, Array<Record<string, unknown>>>
    const accessCode = (user.accessCode || '').trim().toUpperCase()
    const orbitUserId = (user.orbitUserId || '').trim().toUpperCase()
    const email = user.email.trim().toLowerCase()
    const entity = (directory[collection] || []).find((item) => {
      const identifiers = [
        item.id,
        item.userId,
        item.accessCode,
        item.email,
        item.displayId,
        item.studentNumber,
        item.employeeId,
        ...((Array.isArray(item.externalIds) ? item.externalIds : []) as Array<Record<string, unknown>>)
          .map((externalId) => externalId.externalId),
      ]
        .map((value) => String(value || '').trim().toUpperCase())
        .filter(Boolean)

      return (orbitUserId && identifiers.includes(orbitUserId))
        || (accessCode && identifiers.includes(accessCode))
        || (email && identifiers.includes(email.toUpperCase()))
    })
    if (!entity) {
      if (!enforcePresence) return user
      // Orbit synchronization can lag behind a successful source login. Keep
      // the verified session for the access-token window, then require the
      // identity to be visible again before a later refresh.
      const federationGracePeriodMs = 30 * 60 * 1000
      const identityWasJustVerified = isFederated && Date.now() - user.updatedAt.getTime() < federationGracePeriodMs
      if (identityWasJustVerified) return user
      if (isFederated && requiresDirectoryIdentity) throw new ApiError(410, 'Cette identité a été supprimée ou désactivée dans l’écosystème.')
      return user
    }

    if (user.role === 'STUDENT' && inactiveStudentStatus(entity.status)) throw new ApiError(403, 'This student account is archived or inactive in Orbit.')

    const canonicalEmail = typeof entity.email === 'string' && entity.email.trim()
      ? entity.email.trim().toLowerCase()
      : null
    const canonicalEmailOwner = canonicalEmail
      ? await prisma.user.findUnique({ where: { email: canonicalEmail }, select: { id: true } })
      : null
    const canAdoptCanonicalEmail = Boolean(canonicalEmail && (!canonicalEmailOwner || canonicalEmailOwner.id === user.id))

    if (user.role === 'STUDENT' && (entity.photoData === null || typeof entity.photoData === 'string')) {
      await prisma.studentProfile.updateMany({
        where: { userId: user.id },
        data: { officialAvatar: typeof entity.photoData === 'string' ? entity.photoData.trim() || null : null },
      })
    }

    return prisma.user.update({
      where: { id: user.id },
      data: {
        ...(typeof entity.firstName === 'string' && entity.firstName.trim() ? { firstName: entity.firstName.trim() } : {}),
        ...(entity.middleName === null || typeof entity.middleName === 'string' ? { middleName: entity.middleName ? String(entity.middleName).trim() : null } : {}),
        ...(typeof entity.lastName === 'string' && entity.lastName.trim() ? { lastName: entity.lastName.trim() } : {}),
        ...(canAdoptCanonicalEmail ? { email: canonicalEmail! } : {}),
        ...(typeof entity.phone === 'string' ? { phone: entity.phone.trim() || null } : {}),
        ...(typeof entity.userId === 'string' && entity.userId.trim() ? { orbitUserId: entity.userId.trim(), orbitOrganizationId: env.KCS_ORBIT_ORGANIZATION_ID } : {}),
        // User.avatar is intentionally Nexus-local. Official directory portraits
        // remain in Orbit (and StudentProfile.officialAvatar for learners).
      },
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    return user
  }
}
function ensureSecondFactor(user: PrismaUser, code?: string) {
  if (user.twoFactorEnabled && (!user.twoFactorSecret || !code || !verifyTotp(user.twoFactorSecret, code))) {
    throw new ApiError(428, code ? 'Invalid two-factor authentication code' : 'Two-factor authentication code required')
  }
}

async function upsertExternalUser(externalUser: ExternalUserProfile | null, password: string) {
  if (!externalUser) {
    return null
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const [accessCodeUser, emailUser] = await Promise.all([
    prisma.user.findUnique({ where: { accessCode: externalUser.accessCode } }),
    prisma.user.findUnique({ where: { email: externalUser.email } }),
  ])
  if ([accessCodeUser,emailUser].some(user => user?.email?.toLowerCase() === env.SUPERADMIN_EMAIL.toLowerCase())) throw new ApiError(409,'The configured SuperAdmin credentials cannot be changed by an external login provider.')
  // The access code is the stable cross-application identity. Prefer it when
  // an older local copy already owns the canonical email.
  if (accessCodeUser && emailUser && accessCodeUser.id !== emailUser.id) throw new ApiError(409, 'Conflicting institutional account identifiers. No account or password was changed.')
  let verifiedStudentAlias = false
  if (!accessCodeUser && emailUser?.accessCode && emailUser.accessCode.trim().toUpperCase() !== externalUser.accessCode.trim().toUpperCase()) {
    let sameCanonicalIdentity = false
    if(emailUser.orbitUserId && env.KCS_ORBIT_API_URL && env.KCS_ORBIT_API_KEY && env.KCS_ORBIT_ORGANIZATION_ID) {
      const directory = await getOrbitSharedDirectory(true, true)
      const official = [...directory.parents,...directory.students,...directory.teachers].find(person=>person.id===emailUser.orbitUserId)
      sameCanonicalIdentity = Boolean(official && official.email?.trim().toLowerCase()===externalUser.email.trim().toLowerCase() && official.accessCode?.trim().toUpperCase()===externalUser.accessCode.trim().toUpperCase())
      if (!sameCanonicalIdentity && externalUser.provider === 'SAVANEX' && emailUser.role === 'STUDENT') {
        const profile = await prisma.studentProfile.findUnique({where:{userId:emailUser.id},select:{studentNumber:true}})
        verifiedStudentAlias = isVerifiedInstitutionalStudentAlias(emailUser, profile?.studentNumber, externalUser, directory.students)
        sameCanonicalIdentity = verifiedStudentAlias
      }
    }
    if(!sameCanonicalIdentity)throw new ApiError(409,'Conflicting institutional account identity. No account or password was changed.')
  }
  const user = accessCodeUser || emailUser

  if (user) {
    if (user.passwordHash && !(await bcrypt.compare(password,user.passwordHash))) throw new ApiError(401,'Use the password of this Nexus account. Other application passwords cannot replace it.')
    // Orbit remains the identity authority after an account has been linked.
    // A secondary login provider must not reorder canonical identity fields
    // or demote/promote the primary Nexus role. A teacher may also hold an
    // administrative employee function, but the provider used for a specific
    // login must never decide which dashboard becomes the primary dashboard.
    if (verifiedStudentAlias) return user // Keep the official code, all credentials and roles intact.
    const preserveCanonicalIdentity = Boolean(user.orbitUserId)
    return prisma.user.update({
      where: { id: user.id },
      data: {
        ...(!preserveCanonicalIdentity ? {
          email: emailUser && emailUser.id !== user.id ? user.email : externalUser.email,
          firstName: externalUser.firstName,
          middleName: externalUser.middleName,
          lastName: externalUser.lastName,
        } : {}),
        accessCode: externalUser.accessCode,
        role: preserveCanonicalIdentity ? user.role : externalUser.role,
        permissions: preserveCanonicalIdentity ? user.permissions : mergeStaffWorkspacePermission(user.permissions,externalUser.permissions ?? []),
        staffFunction: preserveCanonicalIdentity ? user.staffFunction : (externalUser.staffFunction ?? null),
        ...(!user.passwordHash?{passwordHash}:{}),
      },
    })
  }

  return prisma.user.create({
    data: {
      email: externalUser.email,
      accessCode: externalUser.accessCode,
      role: externalUser.role,
      firstName: externalUser.firstName,
      middleName: externalUser.middleName,
      lastName: externalUser.lastName,
      permissions: mergeStaffWorkspacePermission([],externalUser.permissions ?? []),
      staffFunction: externalUser.staffFunction ?? null,
      passwordHash,
    },
  })
}

async function findLocalUserByIdentifier(identifier: string) {
  const normalizedIdentifier = identifier.toLowerCase()
  const query = () => prisma.user.findFirst({
    where: {
      OR: [
        { email: {equals:normalizedIdentifier,mode:'insensitive'} },
        { accessCode: identifier.toUpperCase() },
      ],
    },
  })

  try {
    return await query()
  } catch (error) {
    if (!isMissingAccessCodeColumnError(error)) {
      throw error
    }

    await ensureUserAccessCodeColumn(prisma, true)

    try {
      return await query()
    } catch (retryError) {
      if (!isMissingAccessCodeColumnError(retryError)) {
        throw retryError
      }

      return prisma.user.findFirst({ where: { email: normalizedIdentifier } })
    }
  }
}

export const authRouter = Router()

authRouter.post('/register', asyncHandler(async (req, res) => {
  if (env.NODE_ENV === 'production' && !env.ALLOW_PUBLIC_REGISTRATION) {
    throw new ApiError(403, 'Public account creation is disabled. Use the official KCS admission or pre-enrollment workflow.')
  }
  const payload = registerSchema.parse(req.body)

  const existingUser = await prisma.user.findUnique({ where: { email: payload.email } })
  if (existingUser) {
    throw new ApiError(409, 'A user with this email already exists')
  }

  const passwordHash = await bcrypt.hash(payload.password, 10)
  const user = await prisma.user.create({
    data: {
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      accessCode: await generateUniqueAccessCode(payload.role),
      passwordHash,
      role: payload.role.toUpperCase() as never,
    },
  })

  const token = signAccessToken(user)
  const refreshToken = signRefreshToken(user)

  await prisma.refreshToken.create({
    data: {
      token: hashRefreshToken(refreshToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  })

  return success(res, { user: await buildSafeUserWithAccess(user, false), token, refreshToken }, 'User registered', 201)
}))

authRouter.post('/login', asyncHandler(async (req, res) => {
  const payload = loginSchema.parse(req.body)
  const identifier = (payload.identifier ?? payload.email ?? '').trim()
  // Same throttled sign-in path, but no web session, refresh token, account
  // creation, password synchronisation or login on the operator's device.
  if (req.header('x-kcs-client') === 'KCS_SENTINEL' && req.body?.purpose === 'STAFF_MOVEMENT') {
    const directoryId = z.string().trim().min(1).max(160).parse(req.body.personId)
    const email = z.string().email().max(254).parse(identifier.toLowerCase())
    const denied = () => new ApiError(401, 'Staff verification failed')
    const account = await findLocalUserByIdentifier(email)
    if (account) {
      await assertAccountAccess(account.id)
      await ensureAccountNotLocked(account)
      if (account.accountBlockedAt || isMediaAccount(account) ||
          ['STUDENT', 'PARENT'].includes(account.role) ||
          account.email.trim().toLowerCase() !== email ||
          (account.orbitUserId && account.orbitUserId !== directoryId)) throw denied()
    }
    if (account?.passwordHash) {
      if (!await bcrypt.compare(payload.password, account.passwordHash)) {
        await recordFailedLogin(account)
        throw denied()
      }
    } else {
      const external = await authenticateWithSavanex(email, payload.password, 'KCS_SENTINEL')
      if (!external || external.email !== email || ['STUDENT', 'PARENT'].includes(external.role)) throw denied()
    }
    if (account) {
      ensureSecondFactor(account, payload.twoFactorCode)
      await assertAccountAccess(account.id)
      await recordSuccessfulLogin(account)
    }
    res.set('Cache-Control', 'no-store')
    return success(res, { verified: true }, 'Staff verification complete')
  }
  const configuredLogin = await loginConfiguredSuperAdmin(payload)
  if (configuredLogin) {
    return success(res, configuredLogin, 'Login successful')
  }
  if (identifier.toLowerCase() === configuredSuperAdmin.email.toLowerCase()) {
    throw new ApiError(401, 'Identifiant ou mot de passe incorrect.')
  }

  const user = await findLocalUserByIdentifier(identifier)
  if(isMediaAccount(user)&&req.header('x-kcs-client')&&!['NEXUS','KCS_NEXUS','NEXUS_WEB'].includes(String(req.header('x-kcs-client')).toUpperCase()))throw new ApiError(403,'This account is reserved for the Nexus website media dashboard.')
  if (user) { await assertAccountAccess(user.id); await ensureAccountNotLocked(user) }
  const isFederatedUser = Boolean(user?.permissions?.some((permission) => permission.startsWith('ecosystem:')))
  if (user?.passwordHash) {
    const isValid = await bcrypt.compare(payload.password, user.passwordHash)
    if (isValid) {
      if (user.accountBlockedAt) throw new ApiError(403, 'This parent account is blocked. Contact the school administration.')
      ensureSecondFactor(user, payload.twoFactorCode)
      const loginUser = await resolveEffectiveLoginUser(user)
      const effectiveUser = loginUser.role === 'STUDENT' ? await refreshCanonicalIdentity(loginUser) : loginUser
      await assertAccountAccess(effectiveUser.id)
  await recordSuccessfulLogin(effectiveUser)
      const token = signAccessToken(effectiveUser)
      const refreshToken = signRefreshToken(effectiveUser)

      await prisma.refreshToken.create({
        data: {
          token: hashRefreshToken(refreshToken),
          userId: effectiveUser.id,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })

      return success(res, { user: await buildSafeUserWithAccess(effectiveUser, false), token, refreshToken }, 'Login successful')
    }
    await recordFailedLogin(user)
    throw new ApiError(401, 'Identifiant ou mot de passe incorrect.')
  }

  const localAuthOnly = req.header('x-kcs-local-auth-only') === 'true'
  const hasTeacherProfile = user ? Boolean(await prisma.teacherProfile.findUnique({ where: { userId: user.id }, select: { id: true } })) : false
  const providerPermissions = hasTeacherProfile ? ['ecosystem:savanex'] : (user?.permissions ?? [])
  const authClient = (req.header('x-kcs-client') || '').trim().toUpperCase()
  const externalUser = localAuthOnly ? null : await authenticateWithSharedProviders(identifier, payload.password, providerPermissions, authClient)
  if (!externalUser) {
    if (user) await recordFailedLogin(user)
    throw new ApiError(401, 'Identifiant ou mot de passe incorrect.')
  }

  const resolvedUser = await upsertExternalUser(externalUser, payload.password)
  if (!resolvedUser) {
    throw new ApiError(401, 'Identifiant ou mot de passe incorrect.')
  }

  ensureSecondFactor(resolvedUser, payload.twoFactorCode)
  await ensureAccountNotLocked(resolvedUser)
  const loginUser = await resolveEffectiveLoginUser(resolvedUser)
  const effectiveUser = loginUser.role === 'STUDENT' ? await refreshCanonicalIdentity(loginUser) : loginUser
  await assertAccountAccess(effectiveUser.id)
  await recordSuccessfulLogin(effectiveUser)

  if (effectiveUser.accountBlockedAt) throw new ApiError(403, 'This parent account is blocked. Contact the school administration.')

  const token = signAccessToken(effectiveUser)
  const refreshToken = signRefreshToken(effectiveUser)

  await prisma.refreshToken.create({
    data: {
      token: hashRefreshToken(refreshToken),
      userId: effectiveUser.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  })

  return success(res, { user: await buildSafeUserWithAccess(effectiveUser, false), token, refreshToken }, 'Connexion réussie')
}))

authRouter.post('/google', asyncHandler(async (req, res) => {
  const tokenSchema = z.object({ token: z.string().min(1) })
  tokenSchema.parse(req.body)

  throw new ApiError(501, 'Google OAuth is scaffolded but not configured yet. Add Google credentials to enable it.')
}))

authRouter.post('/refresh', asyncHandler(async (req, res) => {
  const refreshSchema = z.object({ refreshToken: z.string().min(1) })
  const { refreshToken } = refreshSchema.parse(req.body)

  try {
    const payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as { sub?: string; role?: string }
    if (isConfiguredSuperAdminUser(payload.sub)) {
      const user = buildConfiguredSuperAdminUser(await getConfiguredSuperAdminAccount())
      const token = jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] })
      return success(res, { token, user }, 'Token refreshed')
    }
  } catch {
    // Database-backed refresh tokens are handled below.
  }

  const storedToken = await prisma.refreshToken.findFirst({
    where: { token: { in: [hashRefreshToken(refreshToken), refreshToken] } },
    include: { user: true },
  })

  if (!storedToken || storedToken.expiresAt < new Date()) {
    throw new ApiError(401, 'Refresh token invalid or expired')
  }

  const synchronizedUser = await refreshCanonicalIdentity(storedToken.user)
  if (synchronizedUser.accountBlockedAt) {
    await prisma.refreshToken.deleteMany({ where: { userId: synchronizedUser.id } })
    throw new ApiError(403, 'This parent account is blocked. Contact the school administration.')
  }
  await assertAccountAccess(synchronizedUser.id)
  const token = signAccessToken(synchronizedUser)
  if (storedToken.token === refreshToken) {
    await prisma.refreshToken.update({ where: { id: storedToken.id }, data: { token: hashRefreshToken(refreshToken) } })
  }
  return success(res, { token, user: await buildSafeUserWithAccess(synchronizedUser, false) }, 'Token refreshed')
}))

authRouter.post('/forgot-password', asyncHandler(async (req, res) => {
  const { email, channel } = z.object({ email: z.string().trim().min(1).max(254), channel: z.enum(['email', 'sms']).default('email') }).parse(req.body)
  const fr = String(req.headers['accept-language'] || '').toLowerCase().startsWith('fr')
  const user = await prisma.user.findFirst({ where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, { accessCode: email.toUpperCase() }] } })
  if (user?.passwordHash && !user.accountBlockedAt) {
    let allowed = true
    try { await assertAccountAccess(user.id) } catch { allowed = false }
    if (allowed) {
      const rawToken = crypto.randomBytes(RESET_TOKEN_BYTES).toString('base64url')
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000)
      const created = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`)
        const current = await tx.user.findUnique({ where: { id: user.id } })
        if (!current?.passwordHash || current.accountBlockedAt) return null
        await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } })
        const token = await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashResetToken(rawToken), expiresAt } })
        return { token, current }
      })
      if (created) {
        const resetUrl = buildPasswordResetUrl(rawToken)
        const message = buildPasswordResetEmail(created.current.firstName, resetUrl, fr)
        const result = channel === 'sms'
          ? await sendSchoolSms(created.current.phone, message.text)
          : await sendSchoolMail({ to: created.current.email, subject: fr ? 'Réinitialisation sécurisée du mot de passe KCS Nexus' : 'Secure KCS Nexus password reset', text: message.text, html: message.html, language: fr ? 'fr' : 'en' })
        if (result.sent) await prisma.auditLog.create({ data: { actorId: user.id, action: 'auth.password_reset_link_issued', targetType: 'User', targetId: user.id, metadata: { channel, expiresAt: expiresAt.toISOString() } } })
        else {
          await prisma.passwordResetToken.deleteMany({ where: { id: created.token.id } })
          console.warn(`[auth] Password reset link delivery failed via ${channel}.`)
        }
      }
    }
  }
  return success(res, null, PASSWORD_RESET_RESPONSE)
}))

authRouter.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, password } = z.object({ token: z.string().min(1).max(256), password: strongPasswordSchema }).parse(req.body)
  const tokenHash = hashResetToken(token)
  const reference = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, select: { userId: true } })
  const invalid = () => new ApiError(400, 'Password reset link is invalid or expired')
  if (!reference) throw invalid()
  await assertAccountAccess(reference.userId)
  const passwordHash = await bcrypt.hash(password, 10)
  await prisma.$transaction(async (tx) => {
    // All issuance and consumption for one Nexus identity share this lock.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "User" WHERE id = ${reference.userId} FOR UPDATE`)
    const reset = await tx.passwordResetToken.findUnique({ where: { tokenHash }, include: { user: true } })
    const now = new Date()
    if (!reset || reset.usedAt || reset.expiresAt <= now || !reset.user.passwordHash || reset.user.accountBlockedAt || (reset.user.passwordChangedAt && reset.createdAt <= reset.user.passwordChangedAt)) throw invalid()
    const issues = assertPasswordDoesNotContainIdentity(password, reset.user)
    if (issues.length) throw new ApiError(400, issues.join(' '))
    const claim = await tx.passwordResetToken.updateMany({ where: { id: reset.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })
    if (claim.count !== 1) throw invalid()
    await tx.user.update({ where: { id: reset.userId }, data: { passwordHash, failedLoginAttempts: 0, loginLockedUntil: null, passwordChangedAt: now } })
    await tx.passwordResetToken.updateMany({ where: { userId: reset.userId, usedAt: null }, data: { usedAt: now } })
    await tx.refreshToken.deleteMany({ where: { userId: reset.userId } })
    await tx.auditLog.create({ data: { actorId: reset.userId, action: 'auth.password_reset_completed', targetType: 'User', targetId: reset.userId } })
  })
  return success(res, null, 'Password reset completed')
}))

authRouter.get('/avatar/:id', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const requestedId = String(req.params.id || '')
  if (requestedId !== req.user!.sub && req.user!.role !== 'admin') throw new ApiError(403, 'Access denied')
  const account = isConfiguredSuperAdminUser(req.user!.sub) && requestedId === req.user!.sub
    ? await getConfiguredSuperAdminAccount()
    : await prisma.user.findUnique({ where: { id: requestedId }, select: { avatar: true } })
  const avatar = account?.avatar
  if (!avatar) throw new ApiError(404, 'Profile photo not found')
  const match = avatar.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s)
  if (!match) throw new ApiError(404, 'Profile photo format is unavailable')
  const image = Buffer.from(match[2], 'base64')
  res.type(match[1]).set('Content-Length', String(image.length)).set('Cache-Control', 'private, no-cache, must-revalidate').set('X-Content-Type-Options', 'nosniff')
  return res.send(image)
}))

authRouter.get('/me', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (isConfiguredSuperAdminUser(req.user!.sub)) {
    return success(res, buildConfiguredSuperAdminUser(await getConfiguredSuperAdminAccount()))
  }

  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!user) {
    throw new ApiError(404, 'User not found')
  }

  // This endpoint runs whenever a protected dashboard mounts. It validates
  // the signed session without turning a transient Orbit mirror miss into a
  // logout. Canonical enforcement remains on the refresh-token path.
  const synchronizedUser = await refreshCanonicalIdentity(user, false)
  return success(res, await buildSafeUserWithAccess(synchronizedUser, false))
}))

authRouter.put('/change-password', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (String(req.headers['x-kcs-client'] ?? '').trim().toUpperCase() === 'KCS_KITCHEN') throw new ApiError(403, 'Kitchen credentials must be changed locally; Nexus credentials are protected.')
  const schema = z.object({ currentPassword: z.string().min(1), newPassword: strongPasswordSchema })
  const { currentPassword, newPassword } = schema.parse(req.body)
  if (isConfiguredSuperAdminUser(req.user!.sub)) {
    const account = await getConfiguredSuperAdminAccount()
    const identityIssues = assertPasswordDoesNotContainIdentity(newPassword, account)
    if (identityIssues.length) throw new ApiError(400, identityIssues.join(' '))
    if (currentPassword === newPassword) throw new ApiError(400, 'The new password must be different from the current password')
    if (!account.passwordHash || !(await bcrypt.compare(currentPassword, account.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect')
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: account.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10), failedLoginAttempts: 0, loginLockedUntil: null, passwordChangedAt: new Date() } }),
      prisma.refreshToken.deleteMany({ where: { userId: account.id } }),
    ])
    return success(res, null, 'Password changed successfully')
  }

  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!user?.passwordHash) throw new ApiError(404, 'User account not found')
  const identityIssues = assertPasswordDoesNotContainIdentity(newPassword, user)
  if (identityIssues.length) throw new ApiError(400, identityIssues.join(' '))
  if (currentPassword === newPassword) throw new ApiError(400, 'The new password must be different from the current password')
  const valid = await bcrypt.compare(currentPassword, user.passwordHash)
  if (!valid) throw new ApiError(400, 'Current Nexus password is incorrect')

  const passwordHash = await bcrypt.hash(newPassword, 10)
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash, failedLoginAttempts: 0, loginLockedUntil: null, passwordChangedAt: new Date() } })
  await prisma.refreshToken.deleteMany({ where: { userId: user.id } })
  return success(res, null, isMediaAccount(user)?'Media account password changed':'Nexus password changed. Other applications are unchanged.')
}))
authRouter.put('/access-code', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (isConfiguredSuperAdminUser(req.user!.sub)) {
    throw new ApiError(403, 'Configured super admin access code cannot be modified from the API')
  }

  const schema = z.object({ accessCode: z.string().min(6).max(24) })
  const { accessCode } = schema.parse(req.body)
  const normalizedAccessCode = accessCode.trim().toUpperCase()

  const duplicate = await prisma.user.findFirst({
    where: {
      accessCode: normalizedAccessCode,
      NOT: { id: req.user!.sub },
    } as any,
    select: { id: true },
  })

  if (duplicate) {
    throw new ApiError(409, 'This access code is already in use')
  }

  const updated = await prisma.user.update({
    where: { id: req.user!.sub },
    data: { accessCode: normalizedAccessCode } as any,
  })

  return success(res, await buildSafeUserWithAccess(updated), 'Access code updated')
}))

authRouter.put('/profile', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const profileSchema = z.object({
    avatar: z.string().max(1_500_000).refine(
      (value) => value === '' || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/s.test(value),
      'Only a JPEG, PNG, or WebP profile image is accepted.',
    ),
  }).strict()

  // Self-service avatars belong to this Nexus account only; this route never writes to Orbit or an official portrait.
  const data = profileSchema.parse(req.body)

  if (isConfiguredSuperAdminUser(req.user!.sub)) {
    const account = await getConfiguredSuperAdminAccount()
    const updatedAccount = await prisma.user.update({ where: { id: account.id }, data: { avatar: data.avatar } })
    return success(res, {...buildConfiguredSuperAdminUser(updatedAccount),avatar:updatedAccount.avatar}, 'Personal Nexus profile photo updated without changing the official ecosystem portrait')
  }

  const currentUser = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!currentUser) throw new ApiError(404, 'User not found')

  const updated = await prisma.user.update({
    where: { id: req.user!.sub },
    data: { avatar: data.avatar },

  })

  return success(res, await buildSafeUserWithAccess(updated), 'Personal Nexus profile photo updated without changing the official ecosystem portrait')
}))

const officialSignatureSchema = z.object({
  signatureImage: z.string().max(900_000).refine(
    (value) => value === '' || /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/s.test(value),
    'Only a transparent PNG or WebP signature image is accepted.',
  ),
}).strict()

authRouter.get('/signature', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const account = req.user!.sub === configuredSuperAdmin.id
    ? await getConfiguredSuperAdminAccount()
    : await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!account) throw new ApiError(404, 'User not found')
  return success(res, { signatureImage: account.signatureImage, signatureUpdatedAt: account.signatureUpdatedAt }, 'Official signature loaded')
}))

authRouter.put('/signature', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const payload = officialSignatureSchema.parse(req.body)
  const account = req.user!.sub === configuredSuperAdmin.id
    ? await getConfiguredSuperAdminAccount()
    : await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!account) throw new ApiError(404, 'User not found')
  const updated = await prisma.user.update({
    where: { id: account.id },
    data: { signatureImage: payload.signatureImage || null, signatureUpdatedAt: new Date() },
    select: { id: true, signatureImage: true, signatureUpdatedAt: true },
  })
  await prisma.auditLog.create({
    data: { actorId: account.id, action: payload.signatureImage ? 'OFFICIAL_SIGNATURE_UPDATED' : 'OFFICIAL_SIGNATURE_REMOVED', targetType: 'User', targetId: account.id },
  })
  return success(res, updated, payload.signatureImage ? 'Official electronic signature saved' : 'Official electronic signature removed')
}))

const officialDocumentAssetsSchema = z.object({
  signatureImage: z.string().max(900_000).refine((value) => value === '' || /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/s.test(value), 'Only PNG or WebP signature images are accepted.'),
  officialSealImage: z.string().max(1_500_000).refine((value) => value === '' || /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/s.test(value), 'Only PNG or WebP seal images are accepted.'),
}).strict()

authRouter.get('/document-assets', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const account = req.user!.sub === configuredSuperAdmin.id ? await getConfiguredSuperAdminAccount() : await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!account || account.email.toLowerCase() !== (process.env.SUPERADMIN_EMAIL || 'superadmin@kcsnexus.com').toLowerCase()) throw new ApiError(403, 'Super Administrator document-asset permission required')
  return success(res, { signatureImage: account.signatureImage, officialSealImage: account.officialSealImage, signatureUpdatedAt: account.signatureUpdatedAt, officialSealUpdatedAt: account.officialSealUpdatedAt }, 'Official document assets loaded')
}))

authRouter.put('/document-assets', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const payload = officialDocumentAssetsSchema.parse(req.body)
  const account = req.user!.sub === configuredSuperAdmin.id ? await getConfiguredSuperAdminAccount() : await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!account || account.email.toLowerCase() !== (process.env.SUPERADMIN_EMAIL || 'superadmin@kcsnexus.com').toLowerCase()) throw new ApiError(403, 'Super Administrator document-asset permission required')
  const updated = await prisma.user.update({ where: { id: account.id }, data: { signatureImage: payload.signatureImage || null, signatureUpdatedAt: new Date(), officialSealImage: payload.officialSealImage || null, officialSealUpdatedAt: new Date() }, select: { signatureImage: true, officialSealImage: true, signatureUpdatedAt: true, officialSealUpdatedAt: true } })
  await prisma.auditLog.create({ data: { actorId: account.id, action: 'OFFICIAL_CERTIFICATE_ASSETS_UPDATED', targetType: 'User', targetId: account.id, metadata: { hasSignature: Boolean(payload.signatureImage), hasSeal: Boolean(payload.officialSealImage) } } })
  return success(res, updated, 'Official signature and school seal saved')
}))

authRouter.put('/email', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (String(req.headers['x-kcs-client'] ?? '').trim().toUpperCase() === 'KCS_KITCHEN') throw new ApiError(403, 'Kitchen email must be changed locally; institutional email is protected.')
  const schema = z.object({
    newEmail: z.string().email(),
    currentPassword: z.string().min(1).optional(),
  })
  const { newEmail, currentPassword } = schema.parse(req.body)

  if (isConfiguredSuperAdminUser(req.user!.sub)) {
    throw new ApiError(403, 'Configured super admin email cannot be modified from the API')
  }

  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!user) throw new ApiError(404, 'User not found')

  if (user.passwordHash) {
    if (!currentPassword) throw new ApiError(400, 'Current password is required to change the email address')
    const valid = await bcrypt.compare(currentPassword, user.passwordHash)
    if (!valid) throw new ApiError(400, 'Invalid current password')
  }

  const duplicate = await prisma.user.findFirst({
    where: { email: newEmail.toLowerCase().trim(), NOT: { id: user.id } },
  })
  if (duplicate) throw new ApiError(409, 'This email address is already registered')

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { email: newEmail.toLowerCase().trim() },
  })

  return success(res, await buildSafeUserWithAccess(updated), 'Email address updated successfully')
}))

authRouter.post('/2fa/setup', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  if (isConfiguredSuperAdminUser(req.user!.sub)) throw new ApiError(403, 'Configured super admin 2FA is managed through deployment settings')
  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!user) throw new ApiError(404, 'User not found')
  const secret = generateTotpSecret()
  await prisma.user.update({ where: { id: user.id }, data: { twoFactorSecret: secret, twoFactorEnabled: false, twoFactorVerifiedAt: null } })
  const label = encodeURIComponent(`KCS Nexus:${user.email}`)
  const issuer = encodeURIComponent('KCS Nexus')
  return success(res, { secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}` }, 'Two-factor authentication setup created')
}))

authRouter.post('/2fa/toggle', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ enabled: z.boolean() })
  const { enabled } = schema.parse(req.body)
  if (enabled) throw new ApiError(400, 'Use the 2FA setup and verification flow before enabling protection')
  if (isConfiguredSuperAdminUser(req.user!.sub)) throw new ApiError(403, 'Configured super admin 2FA is managed through deployment settings')
  await prisma.user.update({ where: { id: req.user!.sub }, data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorVerifiedAt: null } })
  return success(res, { enabled: false, status: 'DISABLED' }, 'Two-factor authentication disabled')
}))

authRouter.post('/2fa/verify', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ code: z.string().min(6).max(6) })
  const { code } = schema.parse(req.body)
  if (isConfiguredSuperAdminUser(req.user!.sub)) throw new ApiError(403, 'Configured super admin 2FA is managed through deployment settings')
  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } })
  if (!user?.twoFactorSecret) throw new ApiError(400, 'Start two-factor authentication setup first')
  if (!verifyTotp(user.twoFactorSecret, code)) throw new ApiError(400, 'Invalid or expired two-factor authentication code')
  const updated = await prisma.user.update({ where: { id: user.id }, data: { twoFactorEnabled: true, twoFactorVerifiedAt: new Date() } })
  return success(res, { verified: true, enabled: updated.twoFactorEnabled }, 'Two-factor authentication enabled successfully')
}))


registerApplicationPasswordRoutes(authRouter,{
 resolveInitial:async(identifier,password)=>{
  const local=await findLocalUserByIdentifier(identifier)
  if(local?.passwordHash)return local
  const external=await authenticateWithSharedProviders(identifier,password,local?.permissions??[],'KCS_NEXUS')
  return upsertExternalUser(external,password)
 },
 safeUser:async user=>user.email.toLowerCase()===configuredSuperAdmin.email.toLowerCase()?buildConfiguredSuperAdminUser(user):buildSafeUserWithAccess(user,false),
 checkAccess:async user=>{if(user.email.toLowerCase()!==configuredSuperAdmin.email.toLowerCase())await assertAccountAccess(user.id)}
})
