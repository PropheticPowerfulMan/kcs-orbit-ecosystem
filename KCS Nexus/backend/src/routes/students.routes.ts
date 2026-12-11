import { withOfficialPhotoPreview } from '../services/officialPhotoPreview.js'
import {filterAcademicPayload} from '../services/academicVisibility.service.js'
import {hasNumericGpa} from '../utils/academicGpa.js'
import {reportCardAttendanceSummaries} from '../services/reportCardAttendanceSnapshot.service.js'
import { studentReportAverage } from '../services/studentReportAverage.service.js'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { env } from '../config/env.js'
import { prisma } from '../config/prisma.js'
import { authenticate, requireRoles, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js'
import { ApiError, asyncHandler, success } from '../utils/api.js'
import { splitClassName } from '../utils/className.js'
import { sendSchoolMail } from '../utils/mail.js'
import { sendSchoolSms } from '../utils/sms.js'
import { getParentAcademicClearance } from './finance.routes.js'
import { KCS_ACADEMIC_PASSING_SCORE_PERCENT, meetsKcsAcademicPassingScore } from '@ecosystem/shared-contracts'
import { resolveStudentProfileId } from '../services/studentIdentity.js'
import { academicScheduleForGrade } from '../utils/academicSchedule.js'
import { ensureOrbitStudentProfile, updateOrbitStudentStatus } from '../services/orbitStudentMaterialization.js'
import { gradeInteractiveAssignment, gradeSubjectiveAssignmentAnswers } from '../services/assignmentAssessment.service.js'
import { attendanceRateFromStatuses } from '../utils/attendancePolicy.js'
import {
  getOrbitSharedDirectory as getSharedDirectoryFromOrbit,
  invalidateOrbitSharedDirectory,
  type OrbitSharedDirectory as SharedOrbitDirectory,
} from '../services/orbitSharedDirectory.js'
import {
  assertOrbitEntityUpdateCanSynchronize,
  buildOrbitRollbackPatch,
  synchronizeOrbitEntityToNexus,
  type OrbitRegistryEntitySnapshot,
} from '../services/orbitEntitySynchronization.js'

function generateAccessCode(role: string) {
  return `ACC-${role.slice(0, 3).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
}

async function generateUniqueAccessCode(tx: typeof prisma, role: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const accessCode = generateAccessCode(role)
    const existing = await tx.user.findFirst({ where: { accessCode } })
    if (!existing) {
      return accessCode
    }
  }

  return `ACC-${role.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
}
import { getRouteParam } from '../utils/request.js'

export const studentsRouter = Router()
const assignmentSubmissionSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
})
const interactiveAssignmentSubmissionSchema = z.object({
  answers: z.array(z.object({ questionId: z.string().min(1), answer: z.union([z.string().max(20000), z.number(), z.boolean()]) })).min(1).max(100),
})

const schoolLevels = [
  'K3', 'K4', 'K5',
  'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6',
  'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12',
] as const
const familyContactSchema = z.object({
  kind: z.enum(['MOTHER', 'RELATIVE', 'HOUSEHOLD_AGENT']),
  firstName: z.string().trim().min(1),
  middleName: z.string().trim().optional(),
  lastName: z.string().trim().min(1),
  relationship: z.string().trim().min(1),
  role: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(6).optional(),
  physicalAddress: z.string().trim().optional(),
  authorizedPickup: z.boolean().default(false),
  emergencyContact: z.boolean().default(false),
}).refine((contact) => Boolean(contact.email || contact.phone), {
  message: 'A family contact requires an email address or phone number',
})


type OrbitStudent = SharedOrbitDirectory['students'][number]
type OrbitSharedDirectory = Pick<SharedOrbitDirectory, 'parents' | 'students'>

const studentUpdateSchema = z.object({
  firstName: z.string().min(1).optional(),
  middleName: z.string().nullable().optional(),
  lastName: z.string().min(1).optional(),
  email: z.string().email().nullable().optional(),
  studentNumber: z.string().min(2).optional(),
  grade: z.enum(schoolLevels).optional(),
  section: z.string().trim().max(40).optional(),
  status: z.string().min(1).optional(),
  dateOfBirth: z.coerce.date().nullable().optional(),
  photoData: z.string().max(8_000_000).optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: 'At least one field must be provided for student update.',
})

function orbitRegistryIsEnabled() {
  return Boolean(env.KCS_ORBIT_API_URL && env.KCS_ORBIT_API_KEY && env.KCS_ORBIT_ORGANIZATION_ID)
}

function orbitStudentKeys(student: OrbitStudent) {
  return [
    student.id,
    student.studentNumber,
    ...(student.externalIds?.map((item) => item.externalId) ?? []),
  ].filter((key): key is string => Boolean(key))
}

function splitName(person: { fullName?: string | null; firstName?: string | null; lastName?: string | null }) {
  const cleanFullName = (person.fullName ?? '').trim()
  const parts = cleanFullName.split(/\s+/).filter(Boolean)
  return {
    firstName: person.firstName || parts[0] || '',
    lastName: person.lastName || parts.slice(1).join(' ') || '',
  }
}

function orbitExternalId(student: OrbitStudent) {
  const savanexId = student.externalIds?.find((item) => item.appSlug === 'SAVANEX')?.externalId
  return student.studentNumber || savanexId || student.id
}

function orbitManagingApp(student: OrbitStudent) {
  if (student.externalIds?.some((item) => item.appSlug === 'KCS_NEXUS')) {
    return 'KCS_NEXUS'
  }

  return student.externalIds?.[0]?.appSlug ?? null
}

async function updateRegistryParentInOrbit(identifier: string, organizationId: string, payload: object) {
  const response = await fetch(
    `${env.KCS_ORBIT_API_URL!.replace(/\/$/, '')}/api/integration/registry/parent/${encodeURIComponent(identifier)}?organizationId=${encodeURIComponent(organizationId)}&identifierType=orbitId`,
    {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.KCS_ORBIT_API_KEY!,
        'x-app-slug': 'KCS_NEXUS',
      },
      body: JSON.stringify(payload),
    }
  )

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : `Orbit parent update failed with status ${response.status}`)
  }

  return data
}

async function updateRegistryEntityInOrbit(identifier: string, organizationId: string, payload: object, identifierType: 'orbitId' | 'externalId' = 'orbitId') {
  const response = await fetch(
    `${env.KCS_ORBIT_API_URL!.replace(/\/$/, '')}/api/integration/registry/student/${encodeURIComponent(identifier)}?organizationId=${encodeURIComponent(organizationId)}&identifierType=${encodeURIComponent(identifierType)}`,
    {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.KCS_ORBIT_API_KEY!,
        'x-app-slug': 'KCS_NEXUS',
      },
      body: JSON.stringify(payload),
    }
  )

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : `Orbit registry update failed with status ${response.status}`)
  }

  return data
}

async function createRegistryEntityInOrbit(entityType: 'parent' | 'student', payload: object) {
  const response = await fetch(
    `${env.KCS_ORBIT_API_URL!.replace(/\/$/, '')}/api/integration/registry/${entityType}`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.KCS_ORBIT_API_KEY!,
        'x-app-slug': 'KCS_NEXUS',
      },
      body: JSON.stringify({
        organizationId: env.KCS_ORBIT_ORGANIZATION_ID!,
        ...payload,
      }),
    }
  )

  const data = await response.json().catch(() => ({}))
  if (response.status === 409 && typeof data?.orbitId === 'string') {
    return data as { orbitId?: string; externalId?: string; entity?: unknown }
  }

  if (!response.ok) {
    throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : `Orbit registry create failed with status ${response.status}`)
  }

  return data as { orbitId?: string; externalId?: string; entity?: unknown }
}

async function deleteRegistryEntityInOrbit(entityType: 'student', identifier: string, organizationId: string, identifierType: 'orbitId' | 'externalId' = 'orbitId') {
  const response = await fetch(
    `${env.KCS_ORBIT_API_URL!.replace(/\/$/, '')}/api/integration/registry/${entityType}/${encodeURIComponent(identifier)}?organizationId=${encodeURIComponent(organizationId)}&identifierType=${encodeURIComponent(identifierType)}`,
    {
      method: 'DELETE',
      headers: {
        'x-api-key': env.KCS_ORBIT_API_KEY!,
        'x-app-slug': 'KCS_NEXUS',
      },
    }
  )

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(response.status, typeof data?.message === 'string' ? data.message : `Orbit registry delete failed with status ${response.status}`)
  }

  return data
}

function orbitStudentsToProfiles(directory: OrbitSharedDirectory) {
  const parentsById = new Map(directory.parents.map((parent) => [parent.id, parent]))

  return directory.students.map((student) => {
    const studentName = splitName(student)
    const parent = student.parentId ? parentsById.get(student.parentId) : undefined
    const parentName = parent ? splitName(parent) : { firstName: '', lastName: '' }
    const classParts = splitClassName(student.className)
    const managingApp = orbitManagingApp(student)

    return {
      id: student.id,
      userId: student.id,
      studentNumber: orbitExternalId(student),
      grade: classParts.grade,
      section: classParts.section,
      status: (student.status ?? 'active').toLowerCase(),
      gpa: null,
      attendanceRate: null,
      enrollmentDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      dateOfBirth: student.dateOfBirth ?? null,
      officialAvatar: student.photoData ?? null,
      user: {
        id: student.id,
        email: student.email ?? '',
        firstName: student.firstName || studentName.firstName,
        middleName: student.middleName ?? null,
        lastName: studentName.lastName,
        phone: student.phone ?? null,
        avatar: student.photoData ?? null,
        role: 'STUDENT',
      },
      parentLinks: parent ? [{
        id: `${student.id}:${parent.id}`,
        studentId: student.id,
        parentId: parent.id,
        relation: 'Parent',
        parent: {
          id: parent.id,
          email: parent.email ?? null,
          firstName: parent.firstName || parentName.firstName,
          middleName: parent.middleName ?? null,
          lastName: parent.lastName || parentName.lastName,
          phone: parent.phone ?? null,
          familyContacts: parent.familyContacts ?? [],
          avatar: parent.photoData ?? null,
          role: 'PARENT',
        },
      }] : [],
      externalIds: student.externalIds ?? [],
      managingApp,
      syncSource: 'orbit',
      isEditable: true,
      isDeletable: true,
    }
  })
}

const createStudentSchema = z.object({
  parent: z.object({
    firstName: z.string().min(1),
    middleName: z.string().optional(),
    lastName: z.string().min(1),
    email: z.string().email(),
    phone: z.string().optional(),
    relationship: z.string().default('Parent'),
    physicalAddress: z.string().trim().min(1).optional(),
    photoData: z.string().max(8_000_000).optional(),
    existingParentId: z.string().trim().min(1).optional(),
    familyContacts: z.array(familyContactSchema).max(20).optional(),
  }),
  student: z.object({
    firstName: z.string().min(1),
    middleName: z.string().optional(),
    lastName: z.string().min(1),
    email: z.string().email().optional(),
    studentNumber: z.string().min(2).optional(),
    grade: z.enum(schoolLevels),
    section: z.string().default(''),
    dateOfBirth: z.coerce.date(),
    photoData: z.string().max(8_000_000).optional(),
  }),
})

const createFamilySchema = z.object({
  parent: createStudentSchema.shape.parent,
  students: z.array(createStudentSchema.shape.student).min(1),
})

function generateTemporaryPassword(role: 'PAR' | 'STU' = 'STU') {
  return `KCS-${randomInt(0, 1_000_000).toString().padStart(6, '0')}`
}

function schoolEmailToken(value?: string | null) {
  return (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function generateSchoolEmail(student: { firstName: string; middleName?: string | null; lastName: string }, unavailableEmails: Set<string>) {
  const first = schoolEmailToken(student.firstName) || 'user'
  const middle = schoolEmailToken(student.middleName)
  const last = schoolEmailToken(student.lastName) || 'kcs'
  const bases = [`${first}.${last}`]
  if (middle) bases.push(`${first}.${middle[0]}.${last}`, `${first}.${middle}.${last}`)

  for (const base of bases) {
    const candidate = `${base}@ourkcs.org`
    if (!unavailableEmails.has(candidate)) {
      unavailableEmails.add(candidate)
      return candidate
    }
  }

  for (let sequence = 2; ; sequence += 1) {
    const candidate = `${bases[0]}${sequence}@ourkcs.org`
    if (!unavailableEmails.has(candidate)) {
      unavailableEmails.add(candidate)
      return candidate
    }
  }
}

type FamilyCredential = { displayName?: string; studentId?: string; username: string; accessCode?: string; temporaryPassword: string }

async function deliverFamilyCredentials(input: {
  parentUserId: string
  parentName: string
  parentEmail: string
  parentPhone?: string | null
  parentCredential: FamilyCredential | null
  studentCredentials: Array<FamilyCredential & { userId: string }>
}) {
  const credentialLines = [
    input.parentCredential ? `Parent — identifiant: ${input.parentCredential.username}; code: ${input.parentCredential.accessCode || 'non défini'}; mot de passe temporaire: ${input.parentCredential.temporaryPassword}` : null,
    ...input.studentCredentials.map((student) => `${student.displayName || student.studentId || 'Élève'} — ID: ${student.studentId || 'non défini'}; identifiant: ${student.username}; code: ${student.accessCode || 'non défini'}; mot de passe temporaire: ${student.temporaryPassword}`),
  ].filter(Boolean) as string[]
  const title = 'Identifiants de votre famille KCS Nexus'
  const message = `Bonjour ${input.parentName},\n\nVoici les accès de votre famille :\n${credentialLines.join('\n')}\n\nCes mots de passe doivent être changés à la première connexion.`

  await prisma.notification.create({ data: { userId: input.parentUserId, title, message, type: 'MESSAGE', link: '/parent/messages' } })
  await prisma.notification.createMany({
    data: input.studentCredentials.map((student) => ({
      userId: student.userId,
      title: 'Vos identifiants KCS Nexus',
      message: `Identifiant: ${student.username}\nCode: ${student.accessCode || 'non défini'}\nMot de passe temporaire: ${student.temporaryPassword}`,
      type: 'MESSAGE' as const,
      link: '/student/messages',
    })),
  })
  const [email, sms] = await Promise.all([
    sendSchoolMail({ to: input.parentEmail, subject: title, text: message, html: `<p>Bonjour ${input.parentName},</p><p>Voici les accès de votre famille :</p><ul>${credentialLines.map((line) => `<li>${line}</li>`).join('')}</ul><p>Ces mots de passe doivent être changés à la première connexion.</p>` }).catch(() => ({ sent: false as const, reason: 'SMTP_SEND_FAILED' as const })),
    sendSchoolSms(input.parentPhone, `KCS Nexus — accès famille:\n${credentialLines.join('\n')}`).catch(() => ({ sent: false as const, reason: 'SMS_SEND_FAILED' as const })),
  ])
  return { email, sms, dashboard: { parent: true, students: input.studentCredentials.length } }
}

async function deliverFamilyCredentialsSafely(input: Parameters<typeof deliverFamilyCredentials>[0]) {
  try {
    return await deliverFamilyCredentials(input)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown credential delivery failure'
    console.error('[family-create] Family saved, but credential delivery is degraded', {
      parentUserId: input.parentUserId,
      reason,
    })
    return {
      email: { sent: false as const, reason: 'NOTIFICATION_DELIVERY_DEGRADED' as const },
      sms: { sent: false as const, reason: 'NOTIFICATION_DELIVERY_DEGRADED' as const },
      dashboard: { parent: false, students: 0 },
      degraded: true as const,
      reason,
    }
  }
}
async function deliverStudentUpdate(input: {
  studentUserId?: string
  studentEmail?: string | null
  studentName: string
  parentUserIds: string[]
  parentEmails: string[]
  parentPhones: string[]
}, action: 'updated' | 'deleted' = 'updated') {
  const title = action === 'deleted' ? 'Dossier élève supprimé' : 'Dossier élève modifié'
  const message = action === 'deleted'
    ? `Le dossier de ${input.studentName} a été supprimé du registre officiel par le superadministrateur KCS Nexus.`
    : `Le dossier de ${input.studentName} a été modifié par le superadministrateur KCS Nexus.`
  const userIds = Array.from(new Set([...(input.studentUserId ? [input.studentUserId] : []), ...input.parentUserIds]))
  if (userIds.length) {
    await prisma.notification.createMany({ data: userIds.map((userId) => ({ userId, title, message, type: 'MESSAGE' as const, link: '/messages' })) })
  }
  const emails=[...new Set([...(input.studentEmail?[input.studentEmail]:[]),...input.parentEmails].map(email=>email.trim().toLowerCase()))]
  const phones=[...new Set(input.parentPhones)]
  const nextAttemptAt=new Date().toISOString()
  if(emails.length||phones.length)await prisma.correspondenceLog.createMany({data:[
    ...emails.map(email=>({channel:'EMAIL' as const,status:'QUEUED' as const,subject:title,body:message,recipientEmail:email,metadata:{mailQueueVersion:1,kind:'STUDENT_CHANGE',action,attempts:0,nextAttemptAt,priority:'NORMAL',language:'fr'}})),
    ...phones.map(phone=>({channel:'TEXT' as const,status:'QUEUED' as const,subject:title,body:message,recipientPhone:phone,metadata:{smsQueueVersion:1,kind:'STUDENT_CHANGE',action,attempts:0,nextAttemptAt}})),
  ]})
  return {dashboard:userIds.length>0,email:{queued:emails.length>0,sent:false as const,reason:'QUEUED' as const},sms:{queued:phones.length>0,sent:false as const,reason:phones.length?'QUEUED' as const:'PHONE_MISSING' as const}}

}

async function deliverStudentUpdateSafely(
  input: Parameters<typeof deliverStudentUpdate>[0],
  action: Parameters<typeof deliverStudentUpdate>[1] = 'updated',
) {
  try {
    return await deliverStudentUpdate(input, action)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown notification delivery failure'
    console.error('[student-update] Student mutation committed, but secondary delivery is degraded', {
      studentUserId: input.studentUserId,
      action,
      reason,
    })
    return {
      dashboard: false,
      email: { sent: false as const, reason: 'NOTIFICATION_DELIVERY_DEGRADED' as const },
      sms: { sent: false as const, reason: 'NOTIFICATION_DELIVERY_DEGRADED' as const },
      degraded: true as const,
      reason,
    }
  }
}
function normalizeCreateStudentPayload(payload: unknown) {
  const asFamily = createFamilySchema.safeParse(payload)
  if (asFamily.success) return asFamily.data

  const asSingleStudent = createStudentSchema.parse(payload)
  return {
    parent: asSingleStudent.parent,
    students: [asSingleStudent.student],
  }
}

studentsRouter.get('/', authenticate, requireRoles('admin', 'staff'), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate')
  if (orbitRegistryIsEnabled()) {
    const directory = await getSharedDirectoryFromOrbit(req.query.refresh === 'true')
    const listDirectory = req.query.compact === '1' ? { ...directory, students: await Promise.all(directory.students.map(withOfficialPhotoPreview)), parents: await Promise.all(directory.parents.map(withOfficialPhotoPreview)) } : directory
    const orbitProfiles = orbitStudentsToProfiles(listDirectory).filter((student) => String(student.status || 'active').toLowerCase() === 'active')
    // Orbit owns identity/class placement, while Nexus owns attendance and academic
    // evidence. Merge both sources so an entity "View" never loses the presence
    // recorded by teachers merely because the directory came from Orbit.
    const localProfiles = await prisma.studentProfile.findMany({
      where: { studentNumber: { in: orbitProfiles.map((student) => student.studentNumber) } },
      select: {
        id: true,
        studentNumber: true,
        gpa: true,
        attendanceRecords: { select: { status: true } },
        grades: { select: { percentage: true } },
      },
    })
    const localByNumber = new Map(localProfiles.map((profile) => [profile.studentNumber.toLowerCase(), profile]))
    const merged = orbitProfiles.map((profile) => {
      const local = localByNumber.get(profile.studentNumber.toLowerCase())
      const attendanceRate = attendanceRateFromStatuses(local?.attendanceRecords.map((record) => record.status) ?? [])
      const average = local?.grades.length
        ? Number((local.grades.reduce((sum, grade) => sum + Number(grade.percentage), 0) / local.grades.length).toFixed(1))
        : null
      return {
        ...profile,
        localProfileId: local?.id ?? null,
        attendanceRate,
        gpa: local?.gpa ?? profile.gpa ?? null,
        academicSummary: {
          average,
          attendanceRate,
          attendanceRecords: local?.attendanceRecords.length ?? 0,
          publishedGrades: local?.grades.length ?? 0,
        },
      }
    })
    return success(res, merged, 'Students loaded from Orbit with Nexus academic evidence')
  }

  throw new ApiError(503, 'Le registre Orbit est requis pour garantir des effectifs identiques dans tout l’écosystème.')

  const students = await prisma.studentProfile.findMany({
    include: {
      user: true,
      parentLinks: { include: { parent: true } },
    },
    orderBy: { enrollmentDate: 'desc' },
  })
  return success(res, students)
}))

studentsRouter.get('/me/children', authenticate, requireRoles('parent'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate')
  const currentUser = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: { id: true, email: true, accessCode: true, orbitUserId: true },
  })
  if (!currentUser) throw new ApiError(404, 'Parent account not found')
  const academicAccess = await getParentAcademicClearance(currentUser.id)

  if (orbitRegistryIsEnabled()) {
    const directory = await getSharedDirectoryFromOrbit()
    const identityKeys = new Set(
      [currentUser.id, currentUser.email, currentUser.accessCode, currentUser.orbitUserId]
        .filter((value): value is string => Boolean(value))
        .map((value) => value.trim().toLowerCase()),
    )
    const parent = directory.parents.find((candidate) =>
      [candidate.id, candidate.displayId, candidate.email, candidate.accessCode, ...(candidate.externalIds?.map((item) => item.externalId) ?? [])]
        .filter((value): value is string => Boolean(value))
        .some((value) => identityKeys.has(value.trim().toLowerCase())),
    )
    if (!parent) return success(res, [], 'No children linked to this parent')

    const linkedStudentIds = new Set(parent.studentIds ?? [])
    const familyDirectory: OrbitSharedDirectory = {
      parents: [parent],
      students: directory.students.filter((student) =>
        student.parentId === parent.id || linkedStudentIds.has(student.id) || orbitStudentKeys(student).some((key) => linkedStudentIds.has(key)),
      ),
    }
    const orbitProfiles = orbitStudentsToProfiles(familyDirectory)
    await Promise.all(familyDirectory.students.map((student) => ensureOrbitStudentProfile(student)))
    const localProfiles = await prisma.studentProfile.findMany({
      where: { studentNumber: { in: orbitProfiles.map((student) => student.studentNumber) } },
      select: { id: true, studentNumber: true, grades: { include: { course: { select: { credits: true } } } }, reportCards: { select: { term: true, average: true, publicationStatus: true, updatedAt: true, academicCorrections: true } }, attendanceRecords: { select: { status: true } }, submissions: { select: { status: true, assignment: { select: { dueDate: true } } } }, _count: { select: { enrollments: true } } },
    })
    const localByNumber = new Map(localProfiles.map((profile) => [profile.studentNumber.toLowerCase(), profile]))
    const children = orbitProfiles.map((profile) => {
      const local = localByNumber.get(profile.studentNumber.toLowerCase())
      const reportAverage = studentReportAverage(local?.grades ?? [], local?.reportCards ?? [])
      reportAverage.gpa=hasNumericGpa(profile.grade)?reportAverage.gpa:null
      const average = reportAverage.average
      const attendanceRate = attendanceRateFromStatuses(local?.attendanceRecords.map((record) => record.status) ?? [])
      const pendingAssignments = local?.submissions.filter((submission) => submission.status === 'PENDING').length ?? 0
      const overdueAssignments = local?.submissions.filter((submission) => submission.status === 'PENDING' && submission.assignment.dueDate < new Date()).length ?? 0
      return {
        ...profile,
        localProfileId: local?.id ?? null,
        gpa: null,
        attendanceRate: null,
        academicAccess,
        academicSummary: academicAccess.allowed ? {
          ...reportAverage,
          average,
          attendanceRate,
          publishedGrades: local?.grades.length ?? 0,
          attendanceRecords: local?.attendanceRecords.length ?? 0,
          pendingAssignments,
          overdueAssignments,
          enrolledCourses: local?._count.enrollments ?? 0,
          passingScore: KCS_ACADEMIC_PASSING_SCORE_PERCENT,
          promotionEligible: meetsKcsAcademicPassingScore(average),
        } : null,
      }
    })
    return success(res, children, 'Parent children loaded from Orbit')
  }

  const links = await prisma.parentStudentLink.findMany({
    where: { parentId: currentUser.id },
    include: { student: { include: { user: true, parentLinks: { include: { parent: true } } } } },
  })
  return success(res, links.map((link) => ({ ...link.student, academicAccess })), 'Parent children loaded')
}))

studentsRouter.get('/me/overview', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  const student = studentProfileId ? await prisma.studentProfile.findUnique({
    where: { id: studentProfileId },
    include: {
      user: true,
      grades: { include: { course: true }, orderBy: { createdAt: 'desc' } },
      submissions: { include: { assignment: { include: { course: true } } }, orderBy: { assignment: { dueDate: 'asc' } } },
      enrollments: { include: { course: { include: { schedules: true, teacher: { include: { user: true } } } } } },
      attendanceRecords: { orderBy: { date: 'desc' } },
      reportCards: { where: { publicationStatus: { in: ['POSTED_TO_PORTAL','EMAILED'] } }, orderBy: { createdAt: 'desc' } },
      transcripts: { where: { status: { in: ['APPROVED', 'PUBLISHED', 'ISSUED'] } }, orderBy: { createdAt: 'desc' } },
    },
  }) : null
  if (!student) {
    res.setHeader('Cache-Control','private, no-store')
  return success(res, { profile: null, grades: [], assignments: [], timetable: [], attendance: [], reportCards: [], transcripts: [] }, 'Academic profile synchronization pending')
  }
  const liveAttendance=await reportCardAttendanceSummaries(student.reportCards)
  const summaryCards = await prisma.reportCard.findMany({ where: { studentId: student.id }, select: { term: true, average: true, publicationStatus: true, updatedAt: true, academicCorrections: true } })
  const reportAverage = studentReportAverage(student.grades, summaryCards)
  const average = reportAverage.average

  const attendanceRate = attendanceRateFromStatuses(student.attendanceRecords.map((record) => record.status))
  const pendingAssignments = student.submissions.filter((submission) => submission.status === 'PENDING').length
  const overdueAssignments = student.submissions.filter((submission) => submission.status === 'PENDING' && submission.assignment.dueDate < new Date()).length
  const completedAssignments = student.submissions.filter((submission) => ['SUBMITTED', 'GRADED'].includes(submission.status)).length
  const assignmentCompletion = student.submissions.length ? Number(((completedAssignments / student.submissions.length) * 100).toFixed(1)) : null
  const academicSummary = { ...reportAverage, gpa:hasNumericGpa(student.grade)?reportAverage.gpa:null, average, attendanceRate, publishedGrades: student.grades.length, attendanceRecords: student.attendanceRecords.length, pendingAssignments, overdueAssignments, assignmentCompletion, enrolledCourses: student.enrollments.length }
  const activityDates = [
    ...student.grades.map((record) => record.createdAt),
    ...student.attendanceRecords.map((record) => record.updatedAt),
    ...student.submissions.map((record) => record.submittedAt ?? record.assignment.updatedAt),
    ...student.reportCards.map((record) => record.updatedAt),
    ...student.transcripts.map((record) => record.updatedAt),
  ]
  const dataIntegrity = {
    identityVerified: true,
    profileId: student.id,
    source: 'KCS_NEXUS_INSTITUTIONAL_RECORDS',
    lastAcademicUpdate: activityDates.length ? new Date(Math.max(...activityDates.map((date) => date.getTime()))).toISOString() : null,
    officialOnly: true,
  }
  const officialTimetable = await academicScheduleForGrade(student.grade, student.section)
  const timetable = officialTimetable.length ? officialTimetable : student.enrollments.flatMap(({ course }) => course.schedules.map((slot) => ({
    ...slot,
    course: { id: course.id, name: course.name, code: course.code, description: course.description },
    teacher: [course.teacher.user.firstName, course.teacher.user.lastName].filter(Boolean).join(' '),
  })))
  res.setHeader('Cache-Control','private, no-store')
  return success(res, {
    profile: { id: student.id, studentNumber: student.studentNumber, grade: student.grade, section: student.section, gpa: student.gpa, attendanceRate: student.attendanceRate, status: student.status, user: student.user },
    academicSummary,
    dataIntegrity,
    grades: student.grades,
    assignments: student.submissions,
    timetable,
    attendance: student.attendanceRecords,
    reportCards: student.reportCards.map(card=>({...card,attendanceSummary:liveAttendance.get(card.id)??card.attendanceSummary})),
    transcripts: student.transcripts,
    transcriptVisible: student.transcriptVisible,
  }, 'Student dashboard loaded')
}))
studentsRouter.post('/', authenticate, requireSuperAdmin(), asyncHandler(async (req, res) => {
  const { parent, students: submittedStudents } = normalizeCreateStudentPayload(req.body)
  const generatedAt = Date.now().toString(36).toUpperCase()
  let students = submittedStudents.map((student, index) => ({
    ...student,
    studentNumber: student.studentNumber?.trim() || `KCS-STU-${generatedAt}-${String(index + 1).padStart(2, '0')}`,
  }))

  const studentNumbers = students.map((student) => student.studentNumber)
  if (new Set(studentNumbers).size !== studentNumbers.length) {
    throw new ApiError(409, 'Duplicate student numbers in request')
  }

  if (orbitRegistryIsEnabled()) {
    const directoryBeforeCreate = await getSharedDirectoryFromOrbit(true)
    const localSchoolEmails = await prisma.user.findMany({
      where: { email: { endsWith: '@ourkcs.org', mode: 'insensitive' } },
      select: { email: true },
    })
    const unavailableSchoolEmails = new Set([
      ...directoryBeforeCreate.students.map((student) => student.email?.trim().toLowerCase()).filter((email): email is string => Boolean(email)),
      ...localSchoolEmails.map((user) => user.email.trim().toLowerCase()),
    ])
    students = students.map((student) => ({ ...student, email: generateSchoolEmail(student, unavailableSchoolEmails) }))
    const duplicateOrbitStudents = directoryBeforeCreate.students.filter((student) => {
      const keys = orbitStudentKeys(student).map((key) => key.toLowerCase())
      return studentNumbers.some((studentNumber) => keys.includes(studentNumber.toLowerCase()))
    })
    if (duplicateOrbitStudents.length > 0) {
      throw new ApiError(409, `Student number already exists: ${duplicateOrbitStudents.map((student) => orbitExternalId(student)).join(', ')}`)
    }

    const existingParent = parent.existingParentId
      ? directoryBeforeCreate.parents.find((candidate) =>
          candidate.id === parent.existingParentId
          || candidate.displayId === parent.existingParentId
          || candidate.externalIds?.some((link) => link.externalId === parent.existingParentId),
        )
      : undefined
    if (parent.existingParentId && !existingParent) {
      throw new ApiError(404, 'Existing parent not found in the shared Orbit registry')
    }

    const parentResult = existingParent
      ? await updateRegistryParentInOrbit(existingParent.id, env.KCS_ORBIT_ORGANIZATION_ID!, {
          firstName: parent.firstName,
          middleName: parent.middleName || null,
          lastName: parent.lastName,
          email: parent.email,
          phone: parent.phone || null,
          physicalAddress: parent.physicalAddress || null,
          photoData: parent.photoData || undefined,
          familyContacts: parent.familyContacts ?? existingParent.familyContacts ?? [],
        })
      : await createRegistryEntityInOrbit('parent', {
          firstName: parent.firstName,
          middleName: parent.middleName,
          lastName: parent.lastName,
          email: parent.email,
          phone: parent.phone || undefined,
          physicalAddress: parent.physicalAddress || undefined,
          photoData: parent.photoData || undefined,
          mustChangePassword: true,
          familyContacts: parent.familyContacts || undefined,
        })
    const parentOrbitId = parentResult.orbitId || existingParent?.id
    if (!parentOrbitId) {
      throw new ApiError(502, 'Orbit parent creation did not return an id')
    }

    const existingLocalParent = await prisma.user.findFirst({
      where: {
        role: 'PARENT',
        OR: [
          { email: { equals: parent.email, mode: 'insensitive' } },
          { orbitUserId: parentOrbitId },
        ],
      },
    })
    const parentTemporaryPassword = existingLocalParent ? null : generateTemporaryPassword('PAR')
    const parentAccessCode = String(existingLocalParent?.accessCode || (parentResult.entity as { accessCode?: string } | undefined)?.accessCode || await generateUniqueAccessCode(prisma, 'parent'))
    const localParentUser = existingLocalParent
      ? await prisma.user.update({
          where: { id: existingLocalParent.id },
          data: { accessCode: parentAccessCode, orbitUserId: parentOrbitId, firstName: parent.firstName, middleName: parent.middleName || null, lastName: parent.lastName, phone: parent.phone || null, ...(parent.photoData ? { avatar: parent.photoData } : {}), role: 'PARENT' },
        })
      : await prisma.user.create({
          data: { email: parent.email, accessCode: parentAccessCode, orbitUserId: parentOrbitId, passwordHash: await bcrypt.hash(parentTemporaryPassword!, 10), firstName: parent.firstName, middleName: parent.middleName || null, lastName: parent.lastName, phone: parent.phone || null, avatar: parent.photoData || null, role: 'PARENT' },
        })

    const temporaryCredentials: {
      parent: { displayName: string; username: string; accessCode: string; temporaryPassword: string } | null
      students: Array<{ displayName: string; studentId: string; username: string; accessCode: string; temporaryPassword: string }>
    } = {
      parent: parentTemporaryPassword ? { displayName: [parent.lastName, parent.middleName, parent.firstName].filter(Boolean).join(' '), username: parent.email, accessCode: parentAccessCode, temporaryPassword: parentTemporaryPassword } : null,
      students: [],
    }
    const studentDeliveryCredentials: Array<FamilyCredential & { userId: string }> = []

    for (const student of students) {
      const studentTemporaryPassword = generateTemporaryPassword('STU')
      const studentEmail = student.email ?? `${student.studentNumber.toLowerCase()}@students.kcs.local`
      const studentResult = await createRegistryEntityInOrbit('student', {
        firstName: student.firstName,
        middleName: student.middleName,
        lastName: student.lastName,
        gender: 'O',
        studentNumber: student.studentNumber,
        email: studentEmail,
        status: 'ACTIVE',
        dateOfBirth: student.dateOfBirth,
        mustChangePassword: true,
        className: `${student.grade} ${student.section || ''}`.trim(),
        parentOrbitId,
        photoData: student.photoData || undefined,
      })
      const studentAccessCode = String((studentResult.entity as { accessCode?: string } | undefined)?.accessCode || await generateUniqueAccessCode(prisma, 'student'))
      const studentPasswordHash = await bcrypt.hash(studentTemporaryPassword, 10)
      const localStudentUser = await prisma.user.upsert({
        where: { email: studentEmail },
        update: { accessCode: studentAccessCode, passwordHash: studentPasswordHash, firstName: student.firstName, middleName: student.middleName || null, lastName: student.lastName, avatar: student.photoData || null, role: 'STUDENT' },
        create: { email: studentEmail, accessCode: studentAccessCode, passwordHash: studentPasswordHash, firstName: student.firstName, middleName: student.middleName || null, lastName: student.lastName, avatar: student.photoData || null, role: 'STUDENT' },
      })
      const localStudentProfile = await prisma.studentProfile.upsert({
        where: { studentNumber: student.studentNumber },
        update: { userId: localStudentUser.id, grade: student.grade, section: student.section || '', dateOfBirth: student.dateOfBirth, status: 'active', officialAvatar: student.photoData || null },
        create: { userId: localStudentUser.id, studentNumber: student.studentNumber, grade: student.grade, section: student.section || '', dateOfBirth: student.dateOfBirth, status: 'active', officialAvatar: student.photoData || null },
      })
      await prisma.parentStudentLink.upsert({
        where: { parentId_studentId: { parentId: localParentUser.id, studentId: localStudentProfile.id } },
        update: { relation: parent.relationship },
        create: { parentId: localParentUser.id, studentId: localStudentProfile.id, relation: parent.relationship },
      })
      temporaryCredentials.students.push({ displayName: [student.lastName, student.middleName, student.firstName].filter(Boolean).join(' '), studentId: student.studentNumber, username: studentEmail, accessCode: studentAccessCode, temporaryPassword: studentTemporaryPassword })
      studentDeliveryCredentials.push({ userId: localStudentUser.id, displayName: [student.lastName, student.middleName, student.firstName].filter(Boolean).join(' '), studentId: student.studentNumber, username: studentEmail, accessCode: studentAccessCode, temporaryPassword: studentTemporaryPassword })
    }

    invalidateOrbitSharedDirectory()
    const directory = await getSharedDirectoryFromOrbit(true)
    const createdStudents = orbitStudentsToProfiles(directory).filter((student) => studentNumbers.includes(student.studentNumber))
    const delivery = await deliverFamilyCredentialsSafely({
      parentUserId: localParentUser.id,
      parentName: [parent.firstName, parent.middleName, parent.lastName].filter(Boolean).join(' '),
      parentEmail: parent.email,
      parentPhone: parent.phone,
      parentCredential: temporaryCredentials.parent,
      studentCredentials: studentDeliveryCredentials,
    })

    return success(res, {
      parent: parentResult.entity ?? { id: parentOrbitId, email: parent.email, firstName: parent.firstName, lastName: parent.lastName },
      students: createdStudents,
      student: createdStudents[0] ?? null,
      studentCount: createdStudents.length,
      temporaryCredentials,
      credentialDelivery: delivery,
      syncTarget: 'orbit',
    }, students.length === 1 ? 'Student created through Orbit' : 'Family registered through Orbit', 201)
  }

  const existingStudents = await prisma.studentProfile.findMany({
    where: { studentNumber: { in: studentNumbers } },
    select: { studentNumber: true },
  })
  if (existingStudents.length > 0) {
    throw new ApiError(409, `Student number already exists: ${existingStudents.map((student) => student.studentNumber).join(', ')}`)
  }

  const studentEmails = students.map((student) => student.email ?? `${student.studentNumber.toLowerCase()}@students.kcs.local`)
  if (new Set(studentEmails.map((email) => email.toLowerCase())).size !== studentEmails.length) {
    throw new ApiError(409, 'Duplicate student emails in request')
  }
  const existingStudentUsers = await prisma.user.findMany({
    where: { email: { in: studentEmails } },
    select: { email: true },
  })
  if (existingStudentUsers.length > 0) {
    throw new ApiError(409, `Student email already exists: ${existingStudentUsers.map((user) => user.email).join(', ')}`)
  }

  const temporaryCredentials: {
    parent: { username: string; temporaryPassword: string } | null
    students: Array<{ studentId: string; username: string; temporaryPassword: string }>
  } = {
    parent: null,
    students: [],
  }

  const family = await prisma.$transaction(async (tx) => {
    const existingParent = await tx.user.findUnique({ where: { email: parent.email } })
    const parentTemporaryPassword = existingParent?.passwordHash ? null : generateTemporaryPassword('PAR')
    const parentPasswordHash = parentTemporaryPassword ? await bcrypt.hash(parentTemporaryPassword, 10) : undefined
    const parentUser = await tx.user.upsert({
      where: { email: parent.email },
      update: {
        firstName: parent.firstName,
        lastName: parent.lastName,
        phone: parent.phone,
        passwordHash: parentPasswordHash,
        role: 'PARENT',
      },
      create: {
        email: parent.email,
        accessCode: await generateUniqueAccessCode(tx as typeof prisma, 'parent'),
        firstName: parent.firstName,
        lastName: parent.lastName,
        phone: parent.phone,
        passwordHash: parentPasswordHash,
        role: 'PARENT',
      },
    })

    if (parentTemporaryPassword) {
      temporaryCredentials.parent = {
        username: parentUser.email,
        temporaryPassword: parentTemporaryPassword,
      }
    }

    const createdStudents = []
    for (const [index, student] of students.entries()) {
      const studentEmail = studentEmails[index]
      const studentTemporaryPassword = generateTemporaryPassword('STU')
      const studentUser = await tx.user.create({
        data: {
          email: studentEmail,
          accessCode: await generateUniqueAccessCode(tx as typeof prisma, 'student'),
          firstName: student.firstName,
          lastName: student.lastName,
          passwordHash: await bcrypt.hash(studentTemporaryPassword, 10),
          role: 'STUDENT',
          studentProfile: {
            create: {
            studentNumber: student.studentNumber,
            grade: student.grade,
            section: student.section || '',
            dateOfBirth: student.dateOfBirth,
            status: 'active',
              gpa: null,
              attendanceRate: null,
              parentLinks: {
                create: {
                  parent: { connect: { id: parentUser.id } },
                  relation: parent.relationship,
                },
              },
            },
          },
        },
        include: {
          studentProfile: {
            include: {
              user: true,
              parentLinks: { include: { parent: true } },
            },
          },
        },
      })

      if (studentUser.studentProfile) {
        createdStudents.push(studentUser.studentProfile)
        temporaryCredentials.students.push({
          studentId: student.studentNumber,
          username: studentEmail,
          temporaryPassword: studentTemporaryPassword,
        })
      }
    }

    return {
      parent: parentUser,
      students: createdStudents,
      studentCount: createdStudents.length,
      temporaryCredentials,
    }
  })

  const localStudentUsers = await prisma.user.findMany({ where: { email: { in: temporaryCredentials.students.map((credential) => credential.username) } }, select: { id: true, email: true, accessCode: true, firstName: true, lastName: true } })
  const delivery = await deliverFamilyCredentialsSafely({
    parentUserId: family.parent.id,
    parentName: `${parent.firstName} ${parent.lastName}`.trim(),
    parentEmail: parent.email,
    parentPhone: parent.phone,
    parentCredential: temporaryCredentials.parent ? { ...temporaryCredentials.parent, accessCode: family.parent.accessCode } : null,
    studentCredentials: temporaryCredentials.students.map((credential) => {
      const user = localStudentUsers.find((candidate) => candidate.email === credential.username)!
      return { ...credential, userId: user.id, accessCode: user.accessCode || undefined, displayName: `${user.firstName} ${user.lastName}`.trim() }
    }),
  })

  return success(res, {
    ...family,
    credentialDelivery: delivery,
    student: family.students[0] ?? null,
  }, family.studentCount === 1 ? 'Student created' : 'Family registered', 201)
}))

studentsRouter.get('/me/assignments', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  if (!studentProfileId) throw new ApiError(404, 'Student profile not found')
  const submissions = await prisma.assignmentSubmission.findMany({
    where: { studentId: studentProfileId },
    include: {
      answers: { select: { questionId: true, answer: true, isCorrect: true, pointsAwarded: true, feedback: true } },
      assignment: { include: { course: true, questions: { select: { id: true, questionText: true, questionType: true, options: true, points: true, difficulty: true, competencyTag: true, order: true }, orderBy: { order: 'asc' } } } },
    },
    orderBy: { assignment: { dueDate: 'asc' } },
  })
  return success(res, submissions)
}))

studentsRouter.post('/me/assignments/:submissionId/start', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const submissionId = getRouteParam(req.params.submissionId)
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  if (!studentProfileId) throw new ApiError(404, 'Student profile not found')
  const existing = await prisma.assignmentSubmission.findFirst({ where: { id: submissionId, studentId: studentProfileId }, include: { assignment: true } })
  if (!existing) throw new ApiError(404, 'Assignment submission not found')
  if (!existing.assignment.isInteractive) throw new ApiError(409, 'This assignment does not use the interactive questionnaire')
  if (existing.status !== 'PENDING') return success(res, existing, 'The questionnaire was already started or submitted')
  const updated = await prisma.assignmentSubmission.update({ where: { id: submissionId }, data: { startedAt: existing.startedAt ?? new Date() } })
  return success(res, updated, 'Interactive assignment started')
}))

studentsRouter.post('/me/assignments/:submissionId/submit-quiz', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const submissionId = getRouteParam(req.params.submissionId)
  const payload = interactiveAssignmentSubmissionSchema.parse(req.body)
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  if (!studentProfileId) throw new ApiError(404, 'Student profile not found')
  const submission = await prisma.assignmentSubmission.findFirst({
    where: { id: submissionId, studentId: studentProfileId },
    include: {
      student: { include: { user: true, parentLinks: { select: { parentId: true } } } },
      assignment: { include: { course: { include: { teacher: { select: { userId: true } } } }, questions: { orderBy: { order: 'asc' } } } },
    },
  })
  if (!submission) throw new ApiError(404, 'Assignment submission not found')
  if (!submission.assignment.isInteractive || !submission.assignment.questions.length) throw new ApiError(409, 'This assignment has no interactive questionnaire')
  if (submission.status !== 'PENDING') throw new ApiError(409, 'This questionnaire has already been submitted')
  const questionIds = new Set(submission.assignment.questions.map((question) => question.id))
  if (payload.answers.some((answer) => !questionIds.has(answer.questionId))) throw new ApiError(400, 'The submission contains a question outside this assignment')
  if (new Set(payload.answers.map((answer) => answer.questionId)).size !== payload.answers.length) throw new ApiError(400, 'Each question may be answered only once')

  const subjectiveQuestions = submission.assignment.questions.filter((question) => question.questionType === 'ESSAY_OPTIONAL')
  let subjectiveGrades: Awaited<ReturnType<typeof gradeSubjectiveAssignmentAnswers>> = []
  if (subjectiveQuestions.length) {
    try {
      subjectiveGrades = await gradeSubjectiveAssignmentAnswers({ questions: subjectiveQuestions, answers: payload.answers as Array<{ questionId: string; answer: unknown }> })
    } catch (error) {
      console.error('[assignment-ai] Subjective grading unavailable; preserving teacher review.', error)
    }
  }
  const grading = gradeInteractiveAssignment({ questions: submission.assignment.questions, answers: payload.answers as Array<{ questionId: string; answer: unknown }>, subjectiveGrades })
  const now = new Date()
  const status = grading.pendingTeacherReview ? 'SUBMITTED' as const : 'GRADED' as const
  const feedback = grading.pendingTeacherReview
    ? 'Objective questions were checked. An open response is waiting for the teacher’s final review.'
    : `AI-assisted correction completed. ${grading.score}/${grading.totalPossible} (${grading.percentage}%). The teacher may review this result before sending it to the Gradebook.`

  const updated = await prisma.$transaction(async (tx) => {
    await tx.assignmentSubmissionAnswer.deleteMany({ where: { submissionId } })
    const claimed=await tx.assignmentSubmission.updateMany({where:{id:submissionId,status:'PENDING'},data:{status:'SUBMITTED'}})
    if(claimed.count!==1)throw new ApiError(409,'This assignment was already submitted. Reload its saved result.')
    const saved = await tx.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        startedAt: submission.startedAt ?? now,
        submittedAt: now,
        score: grading.pendingTeacherReview ? null : grading.score,
        autoScore: grading.score,
        percentage: grading.percentage,
        feedback,
        aiFeedback: feedback,
        answersJson: payload.answers as Prisma.InputJsonValue,
        gradedAt: grading.pendingTeacherReview ? null : now,
        status,
        answers: { create: grading.gradedAnswers.map((answer) => ({
          questionId: answer.questionId,
          answer: answer.answer == null ? Prisma.JsonNull : answer.answer as Prisma.InputJsonValue,
          isCorrect: answer.isCorrect,
          pointsAwarded: answer.pointsAwarded,
          feedback: answer.feedback,
        })) },
      },
      include: { answers: true, assignment: { include: { course: true, questions: { select: { id: true, questionText: true, questionType: true, options: true, points: true, difficulty: true, competencyTag: true, order: true }, orderBy: { order: 'asc' } } } } },
    })
    if (!grading.pendingTeacherReview) await tx.assignment.update({ where: { id: submission.assignmentId }, data: { resultsPublishedAt: now } })
    const notificationRows = [
      { userId: submission.assignment.course.teacher.userId, title: `Assignment received: ${submission.assignment.title}`, message: `${submission.student.user.firstName} ${submission.student.user.lastName} submitted ${submission.assignment.title}.${grading.pendingTeacherReview ? ' An open response requires your review.' : ` AI-assisted result: ${grading.percentage}%. Confirm before Gradebook transfer.`}`, type: grading.pendingTeacherReview ? 'WARNING' as const : 'INFO' as const, link: '/portal/teacher/assignments' },
      { userId: submission.student.user.id, title: grading.pendingTeacherReview ? 'Assignment submitted' : 'Result available', message: grading.pendingTeacherReview ? `${submission.assignment.title} is waiting for teacher review.` : `${submission.assignment.title}: ${grading.score}/${grading.totalPossible} (${grading.percentage}%).`, type: grading.pendingTeacherReview ? 'INFO' as const : 'SUCCESS' as const, link: '/portal/student/assignments' },
      ...(!grading.pendingTeacherReview ? submission.student.parentLinks.map(({ parentId }) => ({ userId: parentId, title: `Result available: ${submission.assignment.title}`, message: `${submission.student.user.firstName} received ${grading.score}/${grading.totalPossible} (${grading.percentage}%) in ${submission.assignment.course.name}.`, type: 'SUCCESS' as const, link: '/portal/parent/performance' })) : []),
    ]
    await tx.notification.createMany({ data: notificationRows })
    await tx.auditLog.create({ data: { actorId: req.user!.sub, action: 'STUDENT_INTERACTIVE_ASSIGNMENT_SUBMITTED', targetType: 'AssignmentSubmission', targetId: submissionId, metadata: { assignmentId: submission.assignmentId, status, score: grading.score, percentage: grading.percentage, pendingTeacherReview: grading.pendingTeacherReview } } })
    return saved
  })
  return success(res, updated, grading.pendingTeacherReview ? 'Assignment submitted for teacher review' : 'Assignment submitted and corrected')
}))

studentsRouter.get('/me/timetable', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  const student = studentProfileId ? await prisma.studentProfile.findUnique({
    where: { id: studentProfileId },
    include: { enrollments: { include: { course: { include: { schedules: true, teacher: { include: { user: true } } } } } } },
  }) : null
  if (!student) throw new ApiError(404, 'Student profile not found')
  const officialTimetable = await academicScheduleForGrade(student.grade, student.section)
  const timetable = officialTimetable.length ? officialTimetable : student.enrollments.flatMap(({ course }) => course.schedules.map((slot) => ({ ...slot, course: { id: course.id, name: course.name, code: course.code, description: course.description }, teacher: `${course.teacher.user.firstName} ${course.teacher.user.lastName}` })))
  return success(res, timetable)
}))

studentsRouter.patch('/me/assignments/:submissionId/submit', authenticate, requireRoles('student'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const submissionId = getRouteParam(req.params.submissionId)
  const payload = assignmentSubmissionSchema.parse(req.body)
  const studentProfileId = await resolveStudentProfileId(req.user!.sub)
  if (!studentProfileId) throw new ApiError(404, 'Student profile not found')
  const existing = await prisma.assignmentSubmission.findFirst({ where: { id: submissionId, studentId: studentProfileId } })
  if (!existing) throw new ApiError(404, 'Assignment submission not found')
  const assignment = await prisma.assignment.findUnique({ where: { id: existing.assignmentId }, select: { isInteractive: true } })
  if (assignment?.isInteractive) throw new ApiError(409, 'Use the interactive questionnaire to submit this assignment')
  const updated = await prisma.assignmentSubmission.update({
    where: { id: submissionId },
    data: { status: 'SUBMITTED', submittedAt: new Date(), feedback: `Student file: ${payload.fileName}` },
    include: { assignment: { include: { course: true } } },
  })
  return success(res, updated, 'Assignment submitted')
}))

async function assertStudentAccess(req: AuthenticatedRequest, studentId: string, options: { requireFinancialClearance?: boolean } = {}) {
  const role = req.user!.role
  if (role === 'admin' || role === 'staff' || role === 'teacher') return

  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: { userId: true, parentLinks: { select: { parentId: true } } },
  })
  if (!student) throw new ApiError(404, 'Student not found')
  if (role === 'student' && await resolveStudentProfileId(req.user!.sub) === studentId) return
  if (role === 'parent' && student.parentLinks.some((link) => link.parentId === req.user!.sub)) {
    if (options.requireFinancialClearance) {
      const clearance = await getParentAcademicClearance(req.user!.sub)
      if (!clearance.allowed) throw new ApiError(402, clearance.reason)
    }
    return
  }
  throw new ApiError(403, 'You are not authorized to access this student.')
}

studentsRouter.get('/:id', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId)
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      parentLinks: { include: { parent: true } },
      enrollments: { include: { course: true } },
    },
  })
  if (!student) throw new ApiError(404, 'Student not found')
  return success(res, student)
}))

studentsRouter.get('/:id/results', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const selection = z.object({
    academicYear: z.string().regex(/^\d{4}-\d{4}$/).refine(value => Number(value.slice(5)) === Number(value.slice(0,4)) + 1),
    term: z.enum(['Semester 1 · Quarter 1','Semester 1 · Quarter 2','Semester 1','Semester 2 · Quarter 3','Semester 2 · Quarter 4','Semester 2','Annual final']),
  }).parse(req.query)
  const student = await prisma.studentProfile.findUnique({ where: {id:studentId}, select: {id:true,studentNumber:true,grade:true,section:true} })
  if (!student) throw new ApiError(404, 'Student not found')
  const [grades, reportCards] = await Promise.all([
    prisma.grade.findMany({where:{studentId,period:{startsWith:selection.academicYear+'::'}},include:{course:true},orderBy:{createdAt:'desc'}}),
    prisma.reportCard.findMany({where:{studentId,term:{startsWith:selection.academicYear+' · '},publicationStatus:{in:['EMAILED','POSTED_TO_PORTAL']}},orderBy:{updatedAt:'desc'}}),
  ])
  const source = { profile:student, grades, reportCards }
  // Apply student/parent publication policy BEFORE calculating a historical average.
  const visible = ['student','parent'].includes(req.user!.role)
    ? await filterAcademicPayload(req.user!.sub, req.user!.role as 'student'|'parent', source) as typeof source
    : source
  const matches = (period:string) => {
    const term = period.includes('::') ? period.split('::')[1] : period.slice(12)
    return selection.term==='Annual final' || term===selection.term || (!selection.term.includes('Quarter') && term.startsWith(selection.term+' · '))
  }
  const summary = studentReportAverage(visible.grades, visible.reportCards.map(card=>({...card,updatedAt:new Date(card.updatedAt)})), selection)
  if (!hasNumericGpa(student.grade)) summary.gpa=null
  const selectedGrades = visible.grades.filter(grade=>matches(grade.period))
  return success(res, {
    profile:student, ...selection,
    academicSummary:{...summary,publishedGrades:selectedGrades.length},
    grades:selectedGrades,
    reportCards:visible.reportCards.filter(card=>matches(card.term)).map(({academicCorrections,...card})=>card),
  }, 'Selected academic period loaded')
}))

studentsRouter.get('/:id/grades', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const grades = await prisma.grade.findMany({
    where: { studentId },
    include: { course: true },
    orderBy: { createdAt: 'desc' },
  })
  return success(res, grades)
}))

studentsRouter.get('/:id/assignments', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const submissions = await prisma.assignmentSubmission.findMany({
    where: { studentId },
    include: {
      answers: { select: { questionId: true, isCorrect: true, pointsAwarded: true, feedback: true } },
      assignment: { include: { course: true, questions: { select: { id: true, questionText: true, questionType: true, points: true, competencyTag: true, order: true }, orderBy: { order: 'asc' } } } },
    },
    orderBy: { assignment: { dueDate: 'asc' } },
  })
  return success(res, submissions)
}))

studentsRouter.get('/:id/timetable', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      enrollments: {
        include: {
          course: {
            include: { schedules: true },
          },
        },
      },
    },
  })
  if (!student) throw new ApiError(404, 'Student not found')
  const officialTimetable = await academicScheduleForGrade(student.grade, student.section)
  const timetable = officialTimetable.length ? officialTimetable : student.enrollments.flatMap((enrollment) => enrollment.course.schedules)
  return success(res, timetable)
}))

studentsRouter.get('/:id/attendance', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const records = await prisma.attendanceRecord.findMany({ where: { studentId }, orderBy: { date: 'desc' }, take: 180 })
  return success(res, records, 'Verified attendance history loaded')
}))

studentsRouter.get('/:id/analytics', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  await assertStudentAccess(req, studentId, { requireFinancialClearance: true })
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: { aiRecommendations: true, grades: { orderBy: { createdAt: 'asc' } }, attendanceRecords: true, submissions: true },
  })
  if (!student) throw new ApiError(404, 'Student not found')
  const overallPercentage = student.grades.length ? Number((student.grades.reduce((sum, grade) => sum + grade.percentage, 0) / student.grades.length).toFixed(1)) : null
  const attendanceRate = attendanceRateFromStatuses(student.attendanceRecords.map((record) => record.status))
  const completed = student.submissions.filter((submission) => ['SUBMITTED', 'GRADED'].includes(submission.status)).length
  const assignmentCompletion = student.submissions.length ? Number(((completed / student.submissions.length) * 100).toFixed(1)) : null
  const midpoint = Math.floor(student.grades.length / 2)
  const firstAverage = midpoint ? student.grades.slice(0, midpoint).reduce((sum, grade) => sum + grade.percentage, 0) / midpoint : null
  const recentAverage = midpoint ? student.grades.slice(midpoint).reduce((sum, grade) => sum + grade.percentage, 0) / (student.grades.length - midpoint) : null
  const performanceTrend = firstAverage === null || recentAverage === null ? 'insufficient-data' : recentAverage > firstAverage + 2 ? 'improving' : recentAverage < firstAverage - 2 ? 'declining' : 'stable'
  const riskLevel = overallPercentage === null && attendanceRate === null ? 'unassessed' : overallPercentage !== null && overallPercentage < 60 || attendanceRate !== null && attendanceRate < 80 ? 'high' : overallPercentage !== null && overallPercentage < 70 || attendanceRate !== null && attendanceRate < 90 ? 'medium' : 'low'
  return success(res, { studentId: student.id, overallPercentage, attendanceRate, assignmentCompletion, evidence: { grades: student.grades.length, attendance: student.attendanceRecords.length, assignments: student.submissions.length }, riskLevel, recommendations: student.aiRecommendations, performanceTrend })
}))

studentsRouter.put('/:id', authenticate, requireSuperAdmin(), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  const payload = studentUpdateSchema.parse(req.body)
  if (payload.email === null) throw new ApiError(422, 'The institutional login email cannot be cleared because Nexus requires it. Replace it with another valid email instead.')

  if (orbitRegistryIsEnabled()) {
    const directory = await getSharedDirectoryFromOrbit()
    let target = directory.students.find((entry) => entry.id === studentId || entry.externalIds?.some(link => link.externalId === studentId))
    if (!target) {
      const localProfile = await prisma.studentProfile.findUnique({
        where: { id: studentId },
        select: { user: { select: { orbitUserId: true } } },
      })
      if (localProfile?.user.orbitUserId) {
        target = directory.students.find((entry) => entry.id === localProfile.user.orbitUserId)
      }
    }
    if (!target) throw new ApiError(404, 'Student not found')
    const orbitStudentId = target.id

    const currentClass = splitClassName(target.className)
    const orbitPayload: OrbitRegistryEntitySnapshot = {
      ...(payload.firstName !== undefined ? { firstName: payload.firstName } : {}),
      ...(payload.middleName !== undefined ? { middleName: payload.middleName } : {}),
      ...(payload.lastName !== undefined ? { lastName: payload.lastName } : {}),
      ...(payload.email !== undefined ? { email: payload.email } : {}),
      ...(payload.studentNumber !== undefined ? { studentNumber: payload.studentNumber } : {}),
      ...(payload.status !== undefined ? { status: payload.status.toUpperCase() } : {}),
      ...(payload.dateOfBirth !== undefined ? { dateOfBirth: payload.dateOfBirth } : {}),
      ...(payload.photoData !== undefined ? { photoData: payload.photoData } : {}),
      ...(payload.grade !== undefined || payload.section !== undefined
        ? { className: `${payload.grade ?? currentClass.grade} ${payload.section ?? currentClass.section}`.trim() }
        : {}),
    }
    await assertOrbitEntityUpdateCanSynchronize({
      entityType: 'student',
      entity: target,
      previous: target,
      identifier: studentId,
      patch: orbitPayload,
    })
    const updated = await updateRegistryEntityInOrbit(orbitStudentId, env.KCS_ORBIT_ORGANIZATION_ID!, orbitPayload)
    invalidateOrbitSharedDirectory()

    let updatedEntity: OrbitRegistryEntitySnapshot
    let localSynchronization: Awaited<ReturnType<typeof synchronizeOrbitEntityToNexus>>
    try {
      const responseEntity = (updated as { entity?: OrbitRegistryEntitySnapshot }).entity
      if (responseEntity) updatedEntity = { ...target, ...orbitPayload, ...responseEntity }
      else {
        const refreshed = await getSharedDirectoryFromOrbit(true)
        const canonical = refreshed.students.find((student) => student.id === orbitStudentId)
        if (!canonical) throw new ApiError(502, 'Orbit confirmed the student update but returned no canonical entity for Nexus synchronization.')
        updatedEntity = canonical
      }
      localSynchronization = await synchronizeOrbitEntityToNexus({
        entityType: 'student',
        entity: updatedEntity,
        previous: target,
        patch: orbitPayload,
        identifier: studentId,
        actorId: req.user!.sub,
      })
    } catch (syncError) {
      const rollback = buildOrbitRollbackPatch(target, orbitPayload)
      let rollbackSucceeded = false
      let rollbackFailure: unknown = null
      try {
        if (Object.keys(rollback.patch).length > 0) {
          await updateRegistryEntityInOrbit(orbitStudentId, env.KCS_ORBIT_ORGANIZATION_ID!, rollback.patch)
          rollbackSucceeded = true
        }
      } catch (error) {
        rollbackFailure = error
      } finally {
        invalidateOrbitSharedDirectory()
      }
      const reason = syncError instanceof Error ? syncError.message : 'Unknown Nexus synchronization failure'
      console.error('[student-update] Orbit to Nexus synchronization failed', { studentId, rollbackSucceeded, rollbackComplete: rollback.complete, missingFields: rollback.missingFields, syncError, rollbackFailure })
      if (rollbackSucceeded && rollback.complete) {
        throw new ApiError(502, `The Orbit student update was rolled back because Nexus synchronization failed: ${reason}`)
      }
      if (rollbackSucceeded) {
        throw new ApiError(502, `Nexus synchronization failed and Orbit was only partially rolled back. Manual reconciliation is required for: ${rollback.missingFields.join(', ') || 'unknown fields'}. Cause: ${reason}`)
      }
      throw new ApiError(502, `Orbit was updated, but Nexus student synchronization and automatic rollback failed. Manual reconciliation is required. Cause: ${reason}`)
    }

    const parentId = updatedEntity.parentId ?? target.parentId
    const parent = parentId ? directory.parents.find((candidate) => candidate.id === parentId) : undefined
    const parentEmails = [parent?.email, ...(parent?.additionalEmails ?? []), ...(parent?.familyContacts?.map((contact) => contact.email) ?? [])].filter(Boolean) as string[]
    const localParents = await prisma.user.findMany({
      where: {
        role: 'PARENT',
        OR: [
          ...(parentId ? [{ orbitUserId: parentId }] : []),
          ...(parentEmails.length ? [{ email: { in: parentEmails } }] : []),
        ],
      },
      select: { id: true },
    })
    const notificationDelivery = await deliverStudentUpdateSafely({
      studentUserId: localSynchronization.localUserId,
      studentEmail: updatedEntity.email || target.email,
      studentName: [updatedEntity.firstName, updatedEntity.middleName, updatedEntity.lastName].filter(Boolean).join(' ') || updatedEntity.fullName || target.fullName,
      parentUserIds: localParents.map((user) => user.id),
      parentEmails,
      parentPhones: [parent?.phone, ...(parent?.familyContacts?.map((contact) => contact.phone) ?? [])].filter(Boolean) as string[],
    })

    return success(res, { ...(updated as object), canonicalEntity: updatedEntity, localSynchronization, notificationDelivery }, 'Student updated through Orbit and synchronized in Nexus')
  }
  const currentStudent = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      parentLinks: { include: { parent: true } },
    },
  })
  if (!currentStudent) throw new ApiError(404, 'Student not found')

  if (payload.studentNumber) {
    const duplicateStudentNumber = await prisma.studentProfile.findFirst({
      where: {
        id: { not: studentId },
        studentNumber: payload.studentNumber,
      },
      select: { studentNumber: true },
    })
    if (duplicateStudentNumber) {
      throw new ApiError(409, `Student number already exists: ${payload.studentNumber}`)
    }
  }

  if (payload.email) {
    const duplicateStudentEmail = await prisma.user.findFirst({
      where: {
        id: { not: currentStudent.userId },
        email: payload.email,
      },
      select: { email: true },
    })
    if (duplicateStudentEmail) {
      throw new ApiError(409, `Student email already exists: ${payload.email}`)
    }
  }

  const student = await prisma.$transaction(async (tx) => {
    if (payload.firstName !== undefined || payload.middleName !== undefined || payload.lastName !== undefined || payload.email !== undefined) {
      await tx.user.update({
        where: { id: currentStudent.userId },
        data: {
          ...(payload.firstName !== undefined ? { firstName: payload.firstName } : {}),
          ...(payload.middleName !== undefined ? { middleName: payload.middleName || null } : {}),
          ...(payload.lastName !== undefined ? { lastName: payload.lastName } : {}),
          ...(payload.email !== undefined && payload.email !== null ? { email: payload.email } : {}),
        },
      })
    }

    return tx.studentProfile.update({
      where: { id: studentId },
      data: {
        ...(payload.studentNumber !== undefined ? { studentNumber: payload.studentNumber } : {}),
        ...(payload.grade !== undefined ? { grade: payload.grade } : {}),
        ...(payload.section !== undefined ? { section: payload.section } : {}),
        ...(payload.status !== undefined ? { status: payload.status.toLowerCase() } : {}),
        ...(payload.dateOfBirth !== undefined ? { dateOfBirth: payload.dateOfBirth } : {}),
        ...(payload.photoData !== undefined ? { officialAvatar: payload.photoData || null } : {}),
      },
      include: {
        user: true,
        parentLinks: { include: { parent: true } },
      },
    })
  })
  const notificationDelivery = await deliverStudentUpdateSafely({
    studentUserId: student.userId,
    studentEmail: student.user.email,
    studentName: `${student.user.firstName} ${student.user.lastName}`.trim(),
    parentUserIds: student.parentLinks.map((link) => link.parent.id),
    parentEmails: student.parentLinks.map((link) => link.parent.email).filter(Boolean),
    parentPhones: student.parentLinks.map((link) => link.parent.phone).filter(Boolean) as string[],
  })

  return success(res, { ...student, notificationDelivery }, 'Student updated successfully')
}))

studentsRouter.delete('/:id', authenticate, requireSuperAdmin(), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const studentId = getRouteParam(req.params.id)
  const payload = z.object({
    confirmation: z.literal('ARCHIVER'),
    reason: z.string().trim().min(10).max(1000),
  }).parse(req.body)

  const actorId = req.user?.sub === 'configured-superadmin'
    ? (await prisma.user.findUnique({ where: { email: process.env.SUPERADMIN_EMAIL || 'superadmin@kcsnexus.com' }, select: { id: true } }))?.id
    : req.user?.sub
  if (!actorId) throw new ApiError(409, 'The Super Administrator audit identity is unavailable')

  let student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: { user: true, archive: true, parentLinks: true, enrollments: { select: { id: true, courseId: true } }, _count: { select: { grades: true, submissions: true, attendanceRecords: true, reportCards: true, transcripts: true, disciplineCases: true } } },
  })

  if (orbitRegistryIsEnabled()) {
    const directory = await getSharedDirectoryFromOrbit()
    const target = directory.students.find((entry) => entry.id === studentId || entry.id === student?.user.orbitUserId || entry.externalIds?.some(link => link.externalId === studentId))
    if (!target) throw new ApiError(404, 'Student not found')
    const studentNumber = orbitExternalId(target)
    student ??= await prisma.studentProfile.findFirst({
      where: { OR: [{ studentNumber }, { user: { orbitUserId: target.id } }] },
      include: { user: true, archive: true, parentLinks: true, enrollments: { select: { id: true, courseId: true } }, _count: { select: { grades: true, submissions: true, attendanceRecords: true, reportCards: true, transcripts: true, disciplineCases: true } } },
    })
    if (!student) throw new ApiError(409, 'The learner must be synchronized locally before archival. Refresh the official registry and retry.')
    await updateOrbitStudentStatus({ orbitUserId: student.user.orbitUserId || target.id, studentNumber }, 'dismissed')
    invalidateOrbitSharedDirectory()
  }

  if (!student) throw new ApiError(404, 'Student not found')
  if (student.archive) throw new ApiError(409, 'This learner is already archived')

  const familyParents = await prisma.user.findMany({where:{id:{in:student.parentLinks.map(link=>link.parentId)}},select:{id:true,orbitUserId:true,firstName:true,middleName:true,lastName:true,email:true,phone:true}})
  const fullName = [student.user.lastName, student.user.middleName, student.user.firstName].filter(Boolean).join(' ')
  const snapshot = {
    archiveType: 'ADMINISTRATIVE_REMOVAL',
    familyParents,
    identity: { userId: student.userId, orbitUserId: student.user.orbitUserId, studentNumber: student.studentNumber, fullName, email: student.user.email, accessCode: student.user.accessCode },
    academicPlacement: { grade: student.grade, section: student.section, enrollmentDate: student.enrollmentDate },
    parentUserIds: student.parentLinks.map((link) => link.parentId), courseEnrollments: student.enrollments,
    recordCounts: student._count, statusBeforeArchive: student.status,
  }
  const archive = await prisma.$transaction(async (tx) => {
    const created = await tx.studentArchive.create({ data: { studentId: student.id, userId: student.userId, studentNumber: student.studentNumber, orbitUserId: student.user.orbitUserId, fullName, grade: student.grade, section: student.section, reason: payload.reason, effectiveDate: new Date(), archivedSnapshot: snapshot, archivedById: actorId } })
    await tx.enrollment.deleteMany({ where: { studentId: student.id } })
    await tx.refreshToken.deleteMany({ where: { userId: student.userId } })
    await tx.studentProfile.update({ where: { id: student.id }, data: { status: 'archived' } })
    await tx.user.update({ where: { id: student.userId }, data: { accountBlockedAt: new Date(), accountBlockedReason: `Archived by Super Administration: ${payload.reason}`, accountBlockedBy: actorId, loginLockedUntil: null } })
    await tx.auditLog.create({ data: { actorId, action: 'STUDENT_REMOVED_FROM_ACTIVE_ECOSYSTEM_AND_ARCHIVED', targetType: 'StudentArchive', targetId: created.id, metadata: { studentId: student.id, studentNumber: student.studentNumber, reason: payload.reason, snapshot } as Prisma.InputJsonValue } })
    return created
  })
  return success(res, { id: student.id, archived: true, archiveId: archive.id }, 'Student removed from active registers and archived')
}))
