import {canReadSyllabus,syllabusAudienceMode,type SyllabusAudience} from '../utils/syllabusAccess.js'
import {databaseActorId} from '../utils/databaseActor.js'
import {uploadPath} from '../utils/uploadStorage.js'
import { randomUUID } from 'crypto'
import { mkdir, unlink } from 'fs/promises'
import path from 'path'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { authenticate, requireRoles, type AuthenticatedRequest } from '../middleware/auth.js'
import { ApiError, asyncHandler, success } from '../utils/api.js'
import { prisma } from '../config/prisma.js'

export const syllabiRouter = Router()
const root = uploadPath('syllabi')
const accepted = new Set(['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
const upload = multer({
  // Stream to private storage. Do not hold a whole class packet in memory.
  storage: multer.diskStorage({
    destination: (_req, _file, done) => {
      mkdir(root, { recursive: true }).then(() => done(null, root), error => done(error, root))
    },
    filename: (_req, file, done) => {
      const extension = file.mimetype === 'application/pdf' ? '.pdf' : file.mimetype === 'application/msword' ? '.doc' : '.docx'
      done(null, randomUUID() + extension)
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 + 1, files: 10, fields: 16, fieldSize: 128 * 1024 },
  fileFilter: (_request, file, callback) => accepted.has(file.mimetype)
    ? callback(null, true)
    : callback(new ApiError(400, 'PDF, DOC or DOCX required')),
})
const input = z.object({
  audienceMode:z.enum(['COURSE','SELECTED']),
  confirmWholeCourse:z.literal('true').optional(),
  expectedPublishedAt:z.string().optional(),
  expectEmpty:z.literal('true').optional(),
  academicYear: z.string().trim().regex(/^\d{4}-\d{4}$/),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional(),
  targetUserIds: z.string().optional().transform((value) => {
    if (!value) return [] as string[]
    try { return z.array(z.string().min(1)).max(500).parse(JSON.parse(value)) } catch { throw new ApiError(422, 'Invalid syllabus recipient selection') }
  }),
  sharedUserIds: z.string().optional().transform((value) => {
    if (!value) return [] as string[]
    try { return z.array(z.string().min(1)).max(1000).parse(JSON.parse(value)) } catch { throw new ApiError(422, 'Invalid ecosystem recipient selection') }
  }),
})
type DocumentFile = { fileName: string; storedName: string; mimeType: string; fileSize: number }
// The primary file stays at the top level for existing records and clients.
// Extra files always share the publication's permissions and version.
type SyllabusVersion = SyllabusAudience & DocumentFile & {
  academicYear: string
  title: string
  description?: string
  attachments?: DocumentFile[]
  publishedAt: string
}
type Meta = SyllabusVersion & { history?: SyllabusVersion[]; targetUserIds?: string[]; sharedUserIds?: string[] }
const parse = (value: string | null): Meta | null => {
  if (!value) return null
  try { return JSON.parse(value) as Meta } catch { return null }
}
const item = (course: any) => ({
  id: course.id,
  ...parse(course.syllabus),
  course: { id: course.id, name: course.name, code: course.code, grade: course.grade, teacher: course.teacher },
})

const versionSnapshot = (meta: Meta): SyllabusVersion => ({
  academicYear: meta.academicYear, title: meta.title, description: meta.description,
  fileName: meta.fileName, storedName: meta.storedName, mimeType: meta.mimeType,
  attachments: meta.attachments, fileSize: meta.fileSize, publishedAt: meta.publishedAt,audienceMode:syllabusAudienceMode(meta),targetUserIds:meta.targetUserIds,sharedUserIds:meta.sharedUserIds,
})
syllabiRouter.get('/', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const role = req.user!.role
  const courses = await prisma.course.findMany({
    where: { syllabus: { not: null } },
    select: { id: true, name: true, code: true, grade: true, syllabus: true, teacher: { select: { userId: true, user: { select: { firstName: true, middleName: true, lastName: true } } } }, enrollments: { select: { student: { select: { userId: true } } } } },
    orderBy: [{ grade: 'asc' }, { name: 'asc' }],
  })
  res.setHeader('Cache-Control','private, no-store')
  return success(res,courses.flatMap<unknown>(course=>{
    const meta=parse(course.syllabus),scope={ownerId:course.teacher.userId,enrolledIds:course.enrollments.map(row=>row.student.userId)},actor={id:req.user!.sub,role}
    if(!meta?.fileName)return[]
    if(['admin','staff'].includes(role)||scope.ownerId===actor.id)return[item(course)]
    const publicFile = ({fileName, mimeType, fileSize}: DocumentFile) => ({fileName, mimeType, fileSize})
    const safe = (v: SyllabusVersion) => ({
      academicYear: v.academicYear, title: v.title, description: v.description, publishedAt: v.publishedAt,
      ...publicFile(v), attachments: v.attachments?.map(publicFile),
    })
    const history=(meta.history||[]).filter(v=>canReadSyllabus(actor,scope,v,true))
    const details={id:course.id,name:course.name,code:course.code,grade:course.grade,teacher:course.teacher}
    if(!canReadSyllabus(actor,scope,meta))return history.map(version=>({id:course.id,...safe(version),documentVersion:version.publishedAt,history:[],course:details}))
    return[{id:course.id,...safe(meta),history:history.map(safe),course:details}]
  }))
}))

syllabiRouter.get('/recipient-directory',authenticate,requireRoles('teacher'),asyncHandler(async(_req,res)=>{
 const users=await prisma.user.findMany({
  where:{accountBlockedAt:null,NOT:{permissions:{has:'nexus:media-only'}},OR:[{role:{in:['ADMIN','STAFF','TEACHER','PARENT']}},{role:'STUDENT',studentProfile:{is:{status:{equals:'active',mode:'insensitive'},archive:{is:null}}}}]},
  select:{id:true,firstName:true,middleName:true,lastName:true,email:true,role:true,studentProfile:{select:{grade:true,section:true,studentNumber:true}},teacherProfile:{select:{department:true,employeeNumber:true}},staffProfile:{select:{department:true,function:true,employeeNumber:true}}},
  orderBy:[{role:'asc'},{lastName:'asc'},{firstName:'asc'}],
 })
 return success(res,users.map(user=>({id:user.id,name:[user.lastName,user.middleName,user.firstName].filter(Boolean).join(' '),email:user.email,role:user.role,detail:user.studentProfile?[user.studentProfile.studentNumber,user.studentProfile.grade,user.studentProfile.section].filter(Boolean).join(' · '):user.teacherProfile?[user.teacherProfile.employeeNumber,user.teacherProfile.department].filter(Boolean).join(' · '):user.staffProfile?[user.staffProfile.employeeNumber,user.staffProfile.function,user.staffProfile.department].filter(Boolean).join(' · '):''})),'Ecosystem syllabus recipient directory loaded')
}))

syllabiRouter.get('/teacher-courses', authenticate, requireRoles('teacher'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const courses = await prisma.course.findMany({
    where: { teacher: { userId: req.user!.sub } },
    select: { id: true, name: true, code: true, grade: true, syllabus: true, enrollments: { select: { student: { select: { userId: true, studentNumber: true, grade: true, section: true, user: { select: { firstName: true, middleName: true, lastName: true } } } } } } },
    orderBy: [{ grade: 'asc' }, { name: 'asc' }],
  })
  return success(res, courses.map((course) => ({ ...course, syllabus: parse(course.syllabus) })))
}))

const receiveDocuments = upload.array('file', 10)
syllabiRouter.post('/:courseId', authenticate, requireRoles('teacher'), (req, res, next) => {
  receiveDocuments(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) return next(new ApiError(400, 'Maximum 10 fichiers de 15 Mo chacun. / Up to 10 files, 15 MB each.'))
    next(error)
  })
}, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const files = (req.files ?? []) as Express.Multer.File[]
  let result
  try {
    result = await publishDocuments(req, files)
  } catch (error) {
    // Multer cleans up multipart errors. Here we also handle rejected audiences,
    // validation failures, concurrent edits and rolled-back database writes.
    await Promise.all(files.map(file => unlink(file.path).catch(() => undefined)))
    throw error
  }
  return success(res, result, 'Documents published', 201)
}))

async function publishDocuments(req: AuthenticatedRequest, files: Express.Multer.File[]) {
  const payload = input.parse(req.body)
  if (files.some(file => !file.size || file.size > 15 * 1024 * 1024) ||
      files.reduce((sum, file) => sum + file.size, 0) > 50 * 1024 * 1024) {
    throw new ApiError(400, 'Documents non vides, 15 Mo par fichier et 50 Mo par envoi. / Nonempty files only, 15 MB per file and 50 MB per submission.')
  }
  const course = await prisma.course.findFirst({
    where: { id: String(req.params.courseId), teacher: { userId: req.user!.sub } },
    include: {
      enrollments: { select: { student: { select: { userId: true } } } },
      teacher: { select: { user: { select: { firstName: true, middleName: true, lastName: true } } } },
    },
  })
  if (!course) throw new ApiError(403, 'This course is not assigned to the authenticated teacher')
  if(payload.audienceMode==='COURSE'&&(payload.confirmWholeCourse!=='true'||payload.targetUserIds.length))throw new ApiError(422,'Confirmez explicitement tous les inscrits ou choisissez un envoi ciblé. / Explicitly confirm all enrolled learners or choose a targeted audience.')
  const mode=payload.audienceMode
  const enrolledIds=new Set(course.enrollments.map(row=>row.student.userId))
  if(payload.targetUserIds.some(id=>!enrolledIds.has(id)))throw new ApiError(422,'Un élève ciblé ne fait pas partie de ce cours. Utilisez les contacts complémentaires si nécessaire. / A selected learner is not enrolled in this course. Use additional contacts when appropriate.')
  const explicitIds=[...new Set([...payload.targetUserIds,...payload.sharedUserIds])]
  if(mode==='SELECTED'&&!explicitIds.length)throw new ApiError(422,'Choisissez les destinataires : une sélection vide ne diffuse jamais à toute la classe. / Choose recipients: an empty selection never broadcasts to the whole course.')
  const valid=explicitIds.length?await prisma.user.findMany({where:{id:{in:explicitIds},accountBlockedAt:null,NOT:{permissions:{has:'nexus:media-only'}},OR:[{role:{not:'STUDENT'}},{studentProfile:{is:{status:{equals:'active',mode:'insensitive'},archive:{is:null}}}}]},select:{id:true}}):[]
  if(valid.length!==explicitIds.length)throw new ApiError(422,'Un destinataire est indisponible. Actualisez la sélection. / A recipient is unavailable. Refresh the selection.')
  const activeEnrolled=await prisma.enrollment.findMany({where:{courseId:course.id,student:{status:{equals:'active',mode:'insensitive'},archive:{is:null},user:{accountBlockedAt:null}}},select:{student:{select:{userId:true}}}})
  const recipients=[...new Set([...(mode==='COURSE'?activeEnrolled.map(row=>row.student.userId):[]),...explicitIds])]

  const previous = parse(course.syllabus)
  if(payload.expectedPublishedAt&&previous?.publishedAt!==payload.expectedPublishedAt)throw new ApiError(409,'Le syllabus a changé. Rechargez avant de modifier. / Syllabus changed. Reload before editing.')
  if (payload.expectEmpty && previous) throw new ApiError(409, 'Actualisez les documents du cours. / Refresh the course documents.')
  if (!files.length && !previous) throw new ApiError(400, 'Document required')
  if (!recipients.length) throw new ApiError(422, 'Aucun destinataire actif. / No active recipients.')
  const asDocument = (file: Express.Multer.File): DocumentFile => {
    // Browsers send UTF-8 multipart names which Busboy may decode as Latin-1.
    const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8')
    const fileName = /[^\u0000-\u00ff]/.test(file.originalname) || decoded.includes('\ufffd') ? file.originalname : decoded
    return { fileName, storedName: file.filename, mimeType: file.mimetype, fileSize: file.size }
  }
  const [primary, ...extra] = files.map(asDocument)
  const meta: Meta = {
    academicYear:payload.academicYear,title:payload.title,description:payload.description,audienceMode:mode,
    fileName: primary?.fileName ?? previous!.fileName,
    storedName: primary?.storedName ?? previous!.storedName,
    mimeType: primary?.mimeType ?? previous!.mimeType,
    fileSize: primary?.fileSize ?? previous!.fileSize,
    attachments: primary ? extra : previous?.attachments,
    publishedAt: new Date().toISOString(),
    history: previous ? [versionSnapshot(previous), ...(previous.history ?? [])].slice(0, 50) : [],
    targetUserIds: payload.targetUserIds.length ? payload.targetUserIds : undefined,
    sharedUserIds: payload.sharedUserIds.length ? [...new Set(payload.sharedUserIds)] : undefined,
  }
  const actorId=await databaseActorId(req.user!.sub)
  const fileCount = 1 + (meta.attachments?.length ?? 0)
  const saved = await prisma.$transaction(async (transaction) => {
    const locked=await transaction.$queryRawUnsafe<Array<{syllabus:string|null}>>('SELECT syllabus FROM "Course" WHERE id = $1 FOR UPDATE',course.id)
    if(locked[0]?.syllabus!==course.syllabus)throw new ApiError(409,'Syllabus changed. Reload before editing. / Syllabus modifié. Rechargez avant de modifier.')
    const updated = await transaction.course.update({
      where: { id: course.id },
      data: { syllabus: JSON.stringify(meta) },
      select: { id: true, name: true, code: true, grade: true, syllabus: true, teacher: { select: { user: { select: { firstName: true, middleName: true, lastName: true } } } } },
    })
    if (recipients.length) await transaction.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        title: 'Documents · ' + course.name,
        message: meta.title + ' · ' + fileCount + (fileCount === 1 ? ' document' : ' documents') + ' · ' + meta.academicYear,
        type: 'INFO',
        link: '/course-syllabi',
      })),
    })
    await transaction.auditLog.create({
      data: {
        actorId,
        action: previous ? 'COURSE_SYLLABUS_UPDATED' : 'COURSE_SYLLABUS_PUBLISHED',
        targetType: 'Course',
        targetId: course.id,
        metadata: { academicYear: payload.academicYear, recipients: recipients.length, targetedLearners: payload.targetUserIds.length, sharedRecipients: payload.sharedUserIds.length,audienceMode:mode, fileSize: meta.fileSize, fileCount, totalBytes: meta.fileSize + (meta.attachments ?? []).reduce((n,f) => n + f.fileSize, 0), fileReplaced: files.length > 0 },
      },
    })
    return updated
  })
  return {...item(saved), delivery:{recipients:recipients.length,audienceMode:mode,fileCount}}
}

syllabiRouter.get('/:courseId/download', authenticate, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const course = await prisma.course.findUnique({ where: { id: String(req.params.courseId) }, include: { teacher: true, enrollments: { include: { student: true } } } })
  if (!course) throw new ApiError(404, 'Course not found')
  const role=req.user!.role,meta=parse(course.syllabus),scope={ownerId:course.teacher.userId,enrolledIds:course.enrollments.map(row=>row.student.userId)},actor={id:req.user!.sub,role}
  if(!meta)throw new ApiError(404,'No syllabus has been published for this course')
  const requestedVersion=String(req.query.version??'')
  const historical = !!requestedVersion && requestedVersion !== meta.publishedAt
  const version = historical ? meta.history?.find(entry => entry.publishedAt === requestedVersion) : meta
  if (!version) throw new ApiError(404, 'This document version is no longer available')
  if (!canReadSyllabus(actor, scope, version, historical)) throw new ApiError(403, 'This version was not assigned to this account / Cette version ne vous est pas destinée')
  const index = req.query.attachment ?? '0'
  if (typeof index !== 'string' || !/^[0-9]$/.test(index)) throw new ApiError(400, 'Invalid attachment')
  const document = index === '0' ? version : version.attachments?.[Number(index) - 1]
  if (!document) throw new ApiError(404, 'Attachment unavailable')
  if(!/^[a-f0-9-]+\.(?:pdf|doc|docx)$/i.test(document.storedName))throw new ApiError(404,'File unavailable')
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Content-Type', document.mimeType)
  res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(document.fileName))
  return res.sendFile(path.join(root, document.storedName))
}))

syllabiRouter.delete('/:courseId', authenticate, requireRoles('teacher', 'admin'), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const course = await prisma.course.findUnique({
    where: { id: String(req.params.courseId) },
    include: { teacher: true, enrollments: { select: { student: { select: { userId: true } } } } },
  })
  if (!course) throw new ApiError(404, 'Course not found')
  if (req.user!.role === 'teacher' && course.teacher.userId !== req.user!.sub) throw new ApiError(403, 'This course belongs to another teacher')
  const meta = parse(course.syllabus)
  if (!meta) return success(res, { id: course.id, alreadyRemoved: true }, 'Syllabus was already absent')
  const scope={ownerId:course.teacher.userId,enrolledIds:course.enrollments.map(row=>row.student.userId)}
  const users=await prisma.user.findMany({where:{id:{in:[...new Set([...scope.enrolledIds,...(meta.targetUserIds||[]),...(meta.sharedUserIds||[])])]}},select:{id:true,role:true}})
  const recipients=users.filter(user=>canReadSyllabus({id:user.id,role:user.role.toLowerCase()},scope,meta)).map(user=>user.id)
  const actorId=await databaseActorId(req.user!.sub)
  await prisma.$transaction(async (transaction) => {
    await transaction.course.update({ where: { id: course.id }, data: { syllabus: null } })
    if (recipients.length) await transaction.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        title: 'Syllabus removed · ' + course.name,
        message: 'The previous syllabus for ' + course.name + ' was withdrawn by the teacher.',
        type: 'INFO',
        link: '/course-syllabi',
      })),
    })
    await transaction.auditLog.create({
      data: {
        actorId,
        action: 'COURSE_SYLLABUS_REMOVED',
        targetType: 'Course',
        targetId: course.id,
        metadata: { academicYear: meta.academicYear, recipients: recipients.length, fileName: meta.fileName },
      },
    })
  })
  const names = new Set([meta, ...(meta.history ?? [])].flatMap(v => [v, ...(v.attachments ?? [])]).map(f => f.storedName))
  await Promise.all([...names].filter(name => /^[a-f0-9-]+\.(pdf|doc|docx)$/i.test(name))
    .map(name => unlink(path.join(root, name)).catch(() => undefined)))
  return success(res, { id: course.id }, 'Syllabus removed')
}))
