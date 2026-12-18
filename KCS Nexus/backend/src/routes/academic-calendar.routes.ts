import {scheduleRevision, sessionId, sharedDocument, semesterKey, validateSemester} from '../utils/semesterSession.js'
import {reopeningMetadata,resolvePeriodReopenings} from '../utils/periodReopenings.js';
import {freezeAnnualPlacements} from '../services/annualPlacementSnapshot.service.js'
import {invalidateOrbitSharedDirectory} from '../services/orbitSharedDirectory.js'
import { closeAcademicPeriod } from '../services/academicPeriodClosure.service.js'
import {attendanceCalendarKey,nonSchoolSettings} from '../services/attendanceCalendar.service.js'
import {DRC_HOLIDAYS} from '../utils/schoolDayPolicy.js'
import { Prisma } from '@prisma/client'
import { createHash, createHmac } from 'node:crypto'
import { academicPeriodAccess, lockAcademicYears } from '../services/academicPeriodAccess.service.js'
import { academicPeriodIsReadOnly } from '../utils/academicPeriodPolicy.js'
import { academicCalendars, invalidateAcademicCalendarCache } from '../services/reportAttendance.service.js'
import { databaseActorId } from '../utils/databaseActor.js'
import { success } from '../utils/api.js'
import { Router, type NextFunction, type Response } from 'express'
import { z } from 'zod'
import { env } from '../config/env.js'
import { prisma } from '../config/prisma.js'
import { authenticate, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js'
import { ApiError, asyncHandler } from '../utils/api.js'

const calendarApiUrl = env.ACADEMIC_CALENDAR_ORBIT_API_URL || env.KCS_ORBIT_API_URL
const calendarApiKey = env.ACADEMIC_CALENDAR_ORBIT_API_KEY || env.KCS_ORBIT_API_KEY
const calendarOrganizationId = env.ACADEMIC_CALENDAR_ORBIT_ORGANIZATION_ID || env.KCS_ORBIT_ORGANIZATION_ID

import {PRINCIPAL_WORKSPACE_PERMISSION} from '../utils/staffWorkspace.js'

export const academicCalendarRouter = Router()
academicCalendarRouter.use(authenticate)

const normalized = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const requireCalendarManager = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  try {
    if (req.user?.sub === 'configured-superadmin') return next()
    if (!req.user) return next(new ApiError(403, 'Academic calendar management permission required.'))
    const user = await prisma.user.findUnique({
      where: { id: req.user.sub },
      select: { role: true, staffFunction: true, permissions: true, staffProfile: { select: { function: true, permissions: true } } },
    })
    const titles = normalized([user?.staffFunction, user?.staffProfile?.function].filter(Boolean).join(' '))
    const permissions = [...(user?.permissions ?? []), ...(user?.staffProfile?.permissions ?? [])].map(normalized)
    if (user?.permissions.includes(PRINCIPAL_WORKSPACE_PERMISSION) && !user.permissions.includes('nexus:media-only')) return next()
    if ((user?.role === 'ADMIN' || user?.role === 'STAFF') && (titles.includes('principal') || titles.includes('prefet') || permissions.includes('academic_calendar_manage'))) return next()
    return next(new ApiError(403, 'Only the Super Administrator or Principal can update the academic calendar.'))
  } catch (error) { return next(error) }
}

function orbitUrl(path: string) {
  if (!calendarApiUrl || !calendarApiKey || !calendarOrganizationId) {
    throw new ApiError(503, 'Central academic calendar is not configured.')
  }
  return `${calendarApiUrl.replace(/\/$/, '')}/api/integration/academic-year${path}`
}

function headers(json = false) {
  return {
    ...(json ? { 'content-type': 'application/json' } : {}),
    'x-api-key': calendarApiKey!,
    'x-app-slug': 'KCS_NEXUS',
  }
}

const scheduleEntrySchema = z.object({
  sharedId:z.string().uuid().optional(),
  grade: z.string().trim().min(2).max(40),
  classGroup: z.string().trim().max(30).nullable().optional(),
  day: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
  period: z.coerce.number().int().min(1).max(20),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  subject: z.string().trim().min(2).max(160),
  teacherName: z.string().trim().max(180).nullable().optional(),
  room: z.string().trim().max(80).nullable().optional(),
})
const timetableSheet = z.object({
  semester: z.coerce.number().int().min(1).max(2),
  revision:z.string().length(64).optional(),
  entries: z.array(scheduleEntrySchema).max(1500),
})
const schoolYear = z.string().regex(/^\d{4}-\d{4}$/)
const semesterScheduleSchema = z.union([
  timetableSheet.extend({academicYear:schoolYear}).strict(),
  z.object({
    academicYear:schoolYear,
    semesters:z.tuple([timetableSheet, timetableSheet]).refine(([first,second])=>first.semester!==second.semester),
  }).strict(),
])
academicCalendarRouter.get('/', asyncHandler(async (_req, res) => {
  const query = `?organizationId=${encodeURIComponent(calendarOrganizationId!)}`
  const response = await fetch(orbitUrl('/calendar' + query), { headers: headers() })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.message || 'Academic calendar request failed.')
  res.json(data)
}))

academicCalendarRouter.get('/period-access', asyncHandler(async (req: AuthenticatedRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  return success(res, await academicPeriodAccess(prisma, req.user!.sub), 'Academic period access loaded')
}))

academicCalendarRouter.get('/reopenings', requireSuperAdmin(), asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const [teachers, events] = await Promise.all([
    prisma.teacherProfile.findMany({ where: { user: { accountBlockedAt: null } }, select: { userId: true, employeeNumber: true, user: { select: { firstName: true, middleName: true, lastName: true } } }, orderBy: { user: { lastName: 'asc' } } }),
    prisma.auditLog.findMany({ where: { targetType: 'AcademicPeriodReopening' }, select: { id: true, action: true, metadata: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const latest = new Map<string, typeof events[number]>();
  for (const e of events) { const m = reopeningMetadata(e.metadata); if(m) latest.set(m.academicYear+'::'+m.term+'::'+m.teacherUserId, {...e,metadata:m}); }
  const directives=[...latest.values()].map(e=>{
    const m=reopeningMetadata(e.metadata)!;
    const effectiveEnabled=m.teacherUserId==='*'?e.action==='ACADEMIC_PERIOD_REOPENED':resolvePeriodReopenings(events,m.teacherUserId).find(d=>d.academicYear===m.academicYear&&d.term===m.term)?.enabled===true;
    return {...e,effectiveEnabled};
  });
  return success(res, {teachers,grants:directives.filter(e=>e.effectiveEnabled),revocations:directives.filter(e=>!e.effectiveEnabled)});

}));
academicCalendarRouter.post('/reopen-period', requireSuperAdmin(), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const tr = (fr: string, en: string) => req.get('x-ui-language') === 'en' ? en : fr;
  const input = z.object({
    academicYear: z.string().regex(/^\d{4}-\d{4}$/),
    term: z.enum(['Semester 1 · Quarter 1','Semester 1 · Quarter 2','Semester 2 · Quarter 3','Semester 2 · Quarter 4','Semester 1','Semester 2','Annual final']),
    teacherUserIds: z.array(z.string().min(1)).max(500).default([]), allTeachers: z.boolean().default(false),
    enabled: z.boolean(), confirmed: z.literal(true), reason: z.string().trim().min(3).max(500),
  }).parse(req.body);
  if (!input.allTeachers && !input.teacherUserIds.length) throw new ApiError(400, tr('Choisissez au moins un enseignant.', 'Select at least one teacher.'));
  const teacherIds = input.allTeachers ? ['*'] : [...new Set(input.teacherUserIds)];
  if (!input.allTeachers && await prisma.teacherProfile.count({where: {userId: {in: teacherIds}}}) !== teacherIds.length) throw new ApiError(400, tr('La sélection contient un enseignant inconnu.', 'The selection contains an unknown teacher.'));
  const actorId = await databaseActorId(req.user!.sub);
  const calendars=await academicCalendars({strict:true});
  const result = await prisma.$transaction(async tx => {
    await lockAcademicYears(tx, [input.academicYear], true);
    const access = await academicPeriodAccess(tx,undefined,calendars);
    if (!(access.calendars ?? []).some(c => c.name === input.academicYear)) throw new ApiError(409, tr('Année scolaire non publiée.', 'This school year is not published.'));
    if (input.enabled && !academicPeriodIsReadOnly(access, input.academicYear, input.term)) throw new ApiError(409, tr('Cette période est déjà ouverte.', 'This period is already open.'));
    const last=await tx.auditLog.findFirst({where:{targetType:'AcademicPeriodReopening',metadata:{path:['academicYear'],equals:input.academicYear}},orderBy:{createdAt:'desc'},select:{createdAt:true}});
    const createdAt=new Date(Math.max(Date.now(),(last?.createdAt.getTime()??0)+1));
    await tx.auditLog.createMany({ data: teacherIds.map(teacherUserId => ({
      createdAt,
      actorId, action: input.enabled ? 'ACADEMIC_PERIOD_REOPENED' : 'ACADEMIC_PERIOD_REOPENING_REVOKED',
      targetType: 'AcademicPeriodReopening', targetId: input.academicYear+'::'+input.term+'::'+teacherUserId,
      metadata: { academicYear: input.academicYear, term: input.term, teacherUserId, reason: input.reason },
    })) });
    return { academicYear: input.academicYear, term: input.term, affectedTeachers: teacherIds, enabled: input.enabled };
  },{timeout:15000,maxWait:10000});
  return success(res, result, tr('Dérogation enregistrée. La clôture générale reste inchangée.', 'Permission saved. The general closure remains unchanged.'));
}));

academicCalendarRouter.post('/close-period', requireSuperAdmin(), asyncHandler(async (req: AuthenticatedRequest, res) => {
  const tr = (fr: string, en: string) => req.get('x-ui-language') === 'en' ? en : fr
  const input = z.object({ academicYear: z.string().regex(/^\d{4}-\d{4}$/), term: z.enum(['Semester 1 · Quarter 1','Semester 1 · Quarter 2','Semester 2 · Quarter 3','Semester 2 · Quarter 4','Semester 1','Semester 2','Annual final']), confirmation: z.string() }).parse(req.body)
  if (input.confirmation !== input.academicYear + ' · ' + input.term) throw new ApiError(400, tr('Confirmez exactement l’année scolaire et la période avant la clôture.','Confirm the exact academic year and period before closing it'))
  const calendars = await academicCalendars()
  const calendar = calendars.find(item => item.name === input.academicYear)
  if (!calendar) throw new ApiError(409, tr('Publiez cette année dans le calendrier scolaire central avant de la clôturer.','Publish this academic year in the central school calendar before closing it'))
  const actorId = await databaseActorId(req.user!.sub)
  const result = await closeAcademicPeriod({ ...input, calendar, calendars, actorId, language: req.get('x-ui-language') === 'en' ? 'en' : 'fr' })
  return success(res, result, tr('La période est clôturée et ses dossiers académiques sont en lecture seule.','The academic period is closed and its academic records are read-only'))
}))

academicCalendarRouter.get('/current', asyncHandler(async (_req, res) => {
  const query = `?organizationId=${encodeURIComponent(calendarOrganizationId!)}`
  const response = await fetch(orbitUrl('/calendar/current' + query), { headers: headers() })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.message || 'Current academic calendar request failed.')
  res.json(data)
}))

academicCalendarRouter.put('/', requireCalendarManager, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const tr = (fr: string, en: string) => req.get('x-ui-language') === 'en' ? en : fr
  const payload = z.object({name:z.string().regex(/^\d{4}-\d{4}$/),isCurrent:z.boolean().optional(),status:z.string().optional()}).passthrough().parse(req.body)
  const actorId = await databaseActorId(req.user!.sub)
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext('kcs-calendar-activation'))`)
    const currentResponse = await fetch(orbitUrl('/calendar/current?organizationId=' + encodeURIComponent(calendarOrganizationId!)), { headers: headers(), signal: AbortSignal.timeout(10000) })
    if (!currentResponse.ok) throw new ApiError(503, tr('Le calendrier officiel doit être disponible avant une activation.', 'The official calendar must be available before activation.'))
    const current = (await currentResponse.json() as {calendar?:{name:string}}).calendar
    payload.isCurrent ??= current?.name === payload.name
    const changesYear = payload.isCurrent === true && current?.name !== payload.name
    const closesCalendar = payload.status === 'CLOSED' || (current?.name === payload.name && payload.isCurrent === false)
    if (changesYear || closesCalendar) {
      if (req.user!.sub !== 'configured-superadmin') throw new ApiError(403, tr('Seul le SuperAdmin peut confirmer le passage à une autre année scolaire.', 'Only the SuperAdmin can confirm transition to another academic year.'))
      const previousYear = changesYear ? current?.name : payload.name
      if (previousYear) {
        await lockAcademicYears(tx, [previousYear, payload.name], true)
        const access = await academicPeriodAccess(tx)
        if (!access.closedPeriods.some(item => item.academicYear === previousYear && item.term === 'Annual final')) throw new ApiError(409, tr('Confirmez d’abord la clôture annuelle de ' + previousYear + ' dans « Clôture et protection des périodes ». Les dates ne déclenchent aucun passage automatique.', 'First confirm annual closure of ' + previousYear + ' in “Academic period closure and protection”. Dates never trigger an automatic transition.'))
      }
    }
    const response = await fetch(orbitUrl('/calendar'), { method:'PUT', headers:headers(true), body:JSON.stringify({...payload,organizationId:calendarOrganizationId}), signal:AbortSignal.timeout(10000) })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new ApiError(response.status, data.message || tr('La mise à jour du calendrier a échoué.', 'Academic calendar update failed.'))
    if (changesYear || closesCalendar) await tx.auditLog.create({data:{actorId,action:'ACADEMIC_YEAR_TRANSITION_CONFIRMED',targetType:'AcademicCalendar',targetId:payload.name,metadata:{previousYear:current?.name??null,nextYear:payload.name,confirmationMode:'EXPLICIT_SUPERADMIN_AFTER_ANNUAL_CLOSURE'}}})
    return data
  }, {maxWait:10000,timeout:40000})
  invalidateAcademicCalendarCache()
  res.json(result)
}))

const timetableRows=(entries:Array<{id:string;updatedAt:Date;sourceDocument:string}>)=>({
  data:entries.map(entry=>({...entry,sharedId:sessionId(entry)})),
  revision:scheduleRevision(entries),
})

academicCalendarRouter.get('/schedule', requireCalendarManager, asyncHandler(async (req, res) => {
  const academicYear = String(req.query.academicYear || '')
  const semester = Number(req.query.semester || 0)
  const entries = await prisma.academicScheduleEntry.findMany({
    where: {
      ...(academicYear ? { academicYear } : {}),
      ...(semester ? { semester } : {}),
      active: true,
    },
    orderBy: [{ grade: 'asc' }, { day: 'asc' }, { period: 'asc' }],
  })
  res.setHeader('Cache-Control','private, no-store')
  res.json(timetableRows(entries))
}))

academicCalendarRouter.put('/schedule', requireCalendarManager, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const input=semesterScheduleSchema.parse(req.body)
  const {academicYear}=input
  const sheets='semesters' in input?input.semesters:[input]
  for(const sheet of sheets)validateSemester(academicYear,sheet.semester,sheet.entries)
  const actorId=await databaseActorId(req.user!.sub)
  const saved=await prisma.$transaction(async tx=>{
    // Lock in the same order for transfers in either direction. A stale revision rolls back both writes.
    for(const semester of sheets.map(sheet=>sheet.semester).sort()){
      await tx.$queryRawUnsafe('SELECT 1 FROM pg_advisory_xact_lock(hashtext($1))','semester:'+academicYear+':'+semester)
    }
    const saveSheet=async({semester,entries,revision}:z.infer<typeof timetableSheet>)=>{
      const where={academicYear,semester,active:true}
      const previous=await tx.academicScheduleEntry.findMany({where})
      if(revision!==scheduleRevision(previous))throw new ApiError(409,'Horaire modifié. Rechargez avant de publier. / Timetable changed. Reload before publishing.')
      const matches=new Map(previous.map(row=>[semesterKey(academicYear,semester,{...row,sharedId:sessionId(row)}),row]))
      const kept=new Set<string>()
      for(const {sharedId,...entry} of entries){
        const sourceKey=semesterKey(academicYear,semester,{...entry,sharedId})
        const prev=matches.get(sourceKey)
        const data={...entry,academicYear,semester,classGroup:entry.classGroup||null,teacherName:entry.teacherName||null,room:entry.room||null,active:true}
        if(prev&&Object.entries(data).every(([k,v])=>prev[k as keyof typeof prev]===v)){
          kept.add(prev.id)
          continue
        }
        const sourceDocument=sharedId?sharedDocument(sharedId):'Principal semester timetable · '+academicYear+' · S'+semester
        const row=await tx.academicScheduleEntry.upsert({where:{sourceKey},create:{...data,sourceKey,sourceDocument},update:{...data,sourceDocument}})
        kept.add(row.id)
      }
      if(kept.size!==entries.length)throw new ApiError(409,'Créneaux en conflit / Conflicting schedule slots')
      const retired=previous.filter(row=>!kept.has(row.id)).map(row=>row.id)
      if(retired.length)await tx.academicScheduleEntry.updateMany({where:{id:{in:retired}},data:{active:false}})
      await tx.auditLog.create({data:{actorId,action:'SEMESTER_TIMETABLE_PUBLISHED',targetType:'AcademicSchedule',targetId:academicYear+'-S'+semester,metadata:{entries:entries.length,previousRevision:revision,sharedSessions:new Set(entries.map(row=>row.sharedId).filter(Boolean)).size}}})
    }
    for(const sheet of sheets)await saveSheet(sheet)
    return tx.academicScheduleEntry.findMany({where:{academicYear,semester:sheets[0].semester,active:true},orderBy:[{grade:'asc'},{day:'asc'},{startTime:'asc'}]})
  },{maxWait:10000,timeout:45000})
  res.json({...timetableRows(saved),message:'Semester timetable published to teacher and student dashboards.'})
}))

async function graduationAuthorization(input: Record<string, unknown>, requireClosed: boolean) {
  const access = await academicPeriodAccess()
  const year = typeof input.academicYear === 'string' ? input.academicYear : access.activeAcademicYear
  if (!year || !/^\d{4}-\d{4}$/.test(year)) throw new ApiError(409, 'Select a published academic year before rollover.')
  const closed = access.closedPeriods.some(period => period.academicYear === year && period.term === 'Annual final')
  if (requireClosed && !closed) throw new ApiError(409, 'Confirm the annual closure in Nexus before promoting or graduating students.')
  const calendar=(await academicCalendars()).find(c=>c.name===year)
  if(!calendar)throw new ApiError(409,'A published school calendar is required for this year.')
  const cards = await prisma.reportCard.findMany({where:{term:year+' · Annual final',publicationStatus:{in:['APPROVED','EMAILED','POSTED_TO_PORTAL']},approvedAt:{not:null},average:{gte:0,lte:100},student:{OR:[{status:{equals:'active',mode:'insensitive'},archive:{is:null}},{grade:'Grade 12',status:{equals:'graduated',mode:'insensitive'}}]}},select:{average:true,student:{select:{grade:true,user:{select:{orbitUserId:true}}}}}})
  const annualResults=cards.filter(card=>card.student.user.orbitUserId&&/^Grade\s*(?:[1-9]|1[0-2])(?:\s|$)/i.test(card.student.grade)).map(card=>({id:card.student.user.orbitUserId!,average:card.average,grade:card.student.grade}))
  const requested=z.array(z.object({studentId:z.string().min(1),decision:z.enum(['AUTO','PROMOTE','REPEAT','MANUAL_TRANSFER','HOLD','GRADUATE']),targetClassId:z.string().optional(),targetClassName:z.string().optional(),reason:z.string().optional()}).strict()).max(10000).parse(input.overrides||input.decisions||[])
  const early=await prisma.studentProfile.findMany({where:{grade:{in:['K3','K4','K5']},status:{equals:'active',mode:'insensitive'}},select:{user:{select:{orbitUserId:true}}}})
  const earlyIds=new Set(early.map(s=>s.user.orbitUserId).filter(Boolean))
  const earlyYearsDecisions=requested.filter(d=>earlyIds.has(d.studentId)&&d.decision!=='AUTO')
  if(earlyYearsDecisions.some(d=>(d.reason||'').trim().length<8))throw new ApiError(400,'Chaque décision de maternelle requiert un motif explicite. / Every kindergarten decision requires a clear reason.')
  const payload = JSON.stringify({organizationId:calendarOrganizationId,academicYear:year,closed,endDate:calendar.endDate.slice(0,10),expiresAt:Date.now()+60000,students:annualResults.filter(row=>row.grade==='Grade 12'&&row.average>=70).map(({id,average})=>({id,average})),annualResults,earlyYearsDecisions})
  return { payload, signature: createHmac('sha256', calendarApiKey!).update(payload).digest('hex') }
}

const rolloverFingerprint=(plan:any)=>createHash('sha256').update(JSON.stringify({academicYear:plan.academicYear,nextAcademicYear:plan.nextAcademicYear,items:[...(plan.items||[])].map((row:any)=>({studentId:row.studentId,fromClassName:row.fromClassName,toClassName:row.toClassName,action:row.action,averagePercent:row.averagePercent,decision:row.decision,warnings:row.warnings})).sort((a,b)=>a.studentId.localeCompare(b.studentId))})).digest('hex')
academicCalendarRouter.get('/rollover/status',requireSuperAdmin(),asyncHandler(async(req,res)=>{
 const year=z.string().regex(/^\d{4}-\d{4}$/).parse(req.query.academicYear),access=await academicPeriodAccess(),record=await prisma.auditLog.findUnique({where:{id:'annual-rollover-result:'+year},select:{metadata:true,createdAt:true}})
 res.setHeader('Cache-Control','private, no-store');return success(res,{academicYear:year,closed:access.closedPeriods.some(p=>p.academicYear===year&&p.term==='Annual final'),completed:record?{...record.metadata as object,createdAt:record.createdAt}:null,threshold:70,earlyYears:'SUPERADMIN_MANUAL_DECISION'})
}))
academicCalendarRouter.post('/rollover/preview', requireCalendarManager, asyncHandler(async (req, res) => {
  const response = await fetch(orbitUrl('/rollover/preview'), {
    method: 'POST', headers: headers(true),signal:AbortSignal.timeout(30000),
    body: JSON.stringify({ ...req.body, organizationId: calendarOrganizationId, passThreshold:70,graduationApproval: await graduationAuthorization(req.body, false) }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.message || 'Academic promotion preview failed.')
  res.json({...data,fingerprint:rolloverFingerprint((data as any).plan||{})})
}))

academicCalendarRouter.post('/rollover/run', requireSuperAdmin(), asyncHandler(async (req: AuthenticatedRequest, res) => {
  if(req.body?.confirmed!==true)throw new ApiError(400,'Une confirmation explicite du SuperAdmin est requise. / Explicit SuperAdmin confirmation is required.')
  const graduationApproval = await graduationAuthorization(req.body, true)
  if (JSON.parse(graduationApproval.payload).students.length && (!env.SAVANEX_API_URL || !env.SAVANEX_AUTH_API_KEY)) throw new ApiError(503, 'The source identity authority must be configured before graduation can revoke ecosystem access.')
  const check=await fetch(orbitUrl('/rollover/preview'),{method:'POST',headers:headers(true),signal:AbortSignal.timeout(30000),body:JSON.stringify({...req.body,organizationId:calendarOrganizationId,passThreshold:70,graduationApproval})})
  const reviewed=await check.json().catch(()=>({})) as any
  if(!check.ok||!reviewed.plan)throw new ApiError(409,'Impossible de vérifier le bilan annuel. / Annual review cannot be verified.')
  if(typeof req.body.fingerprint!=='string'||req.body.fingerprint!==rolloverFingerprint(reviewed.plan))throw new ApiError(409,'Le bilan a changé. Actualisez et validez les décisions à nouveau. / The annual review changed. Refresh and approve again.')
  await freezeAnnualPlacements(JSON.parse(graduationApproval.payload).academicYear)
  const response = await fetch(orbitUrl('/rollover/run'), {
    method: 'POST', headers: headers(true),signal:AbortSignal.timeout(30000),
    body: JSON.stringify({ ...req.body, organizationId: calendarOrganizationId, passThreshold: 70, graduationApproval }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.message || 'Academic promotion run failed.')
  const planItems = (data as any)?.plan?.items ?? (data as any)?.data?.plan?.items ?? (data as any)?.data?.items ?? []
  const repeatedGraduates = ((data as any)?.plan?.graduatedStudentIds ?? []).map((studentId: string) => ({studentId, action:'GRADUATE'}))
  const graduates = Array.isArray(planItems) ? planItems.filter((item: any) => String(item?.action || item?.decision || '').toUpperCase() === 'GRADUATE').concat(repeatedGraduates) : repeatedGraduates
  if (graduates.length) {
    const studentIds = graduates.map((item: any) => String(item.studentId || '')).filter(Boolean)
    const studentNumbers = graduates.map((item: any) => String(item.studentNumber || '')).filter(Boolean)
    const profiles = await prisma.studentProfile.findMany({
      where: { grade: 'Grade 12', OR: [{ id: { in: studentIds } }, { studentNumber: { in: studentNumbers } }, { user: { orbitUserId: { in: studentIds } } }] },
      include: { archive: true, user: true, parentLinks: true, enrollments: { select: { id: true, courseId: true } }, _count: { select: { grades: true, submissions: true, attendanceRecords: true, reportCards: true, transcripts: true, disciplineCases: true } } },
    })
    const actorId = req.user?.sub === 'configured-superadmin'
      ? (await prisma.user.findUnique({ where: { email: process.env.SUPERADMIN_EMAIL || 'superadmin@kcsnexus.com' }, select: { id: true } }))?.id
      : req.user?.sub
    if (!actorId) throw new ApiError(409, 'The academic rollover audit identity is unavailable')
    for (const student of profiles) {
      const fullName = [student.user.lastName, student.user.middleName, student.user.firstName].filter(Boolean).join(' ')
      const snapshot = { archiveType: 'GRADUATION', identity: { userId: student.userId, orbitUserId: student.user.orbitUserId, studentNumber: student.studentNumber, fullName, email: student.user.email }, academicPlacement: { grade: student.grade, section: student.section, enrollmentDate: student.enrollmentDate }, parentUserIds: student.parentLinks.map((link) => link.parentId), courseEnrollments: student.enrollments, recordCounts: student._count, statusBeforeArchive: student.status, passingRule: 'Grade 12 final average >= 70%' }
      await prisma.$transaction(async (tx) => {
        const archive = student.archive || await tx.studentArchive.create({ data: { studentId: student.id, userId: student.userId, studentNumber: student.studentNumber, orbitUserId: student.user.orbitUserId, fullName, grade: student.grade, section: student.section, reason: 'GRADUATION · Grade 12 successfully completed under the KCS ≥ 70% passing rule', effectiveDate: new Date(), archivedSnapshot: snapshot, archivedById: actorId } })
        await tx.enrollment.deleteMany({ where: { studentId: student.id } })
        await tx.refreshToken.deleteMany({ where: { userId: student.userId } })
        await tx.studentProfile.update({ where: { id: student.id }, data: { status: 'graduated' } })
        await tx.user.update({ where: { id: student.userId }, data: { accountBlockedAt: new Date(), accountBlockedReason: 'Grade 12 graduation archive', accountBlockedBy: actorId, loginLockedUntil: null } })
        await tx.auditLog.create({ data: { actorId, action: 'GRADE_12_GRADUATE_REMOVED_FROM_ACTIVE_ROSTERS_AND_ARCHIVED', targetType: 'StudentArchive', targetId: archive.id, metadata: { studentId: student.id, studentNumber: student.studentNumber, passingRule: '>=70%' } } })
      })
    }
    if (env.SAVANEX_API_URL && env.SAVANEX_AUTH_API_KEY) {
      for (const student of profiles) {
        const response = await fetch(new URL('/api/integration/students/archive-access/', env.SAVANEX_API_URL), { method:'POST', headers:{'content-type':'application/json','x-api-key':env.SAVANEX_AUTH_API_KEY}, body:JSON.stringify({identifiers:[student.user.accessCode,student.studentNumber,student.user.email].filter(Boolean)}), signal:AbortSignal.timeout(10000) })
        if (!response.ok) throw new ApiError(503, 'Graduation was archived; source access revocation is pending. Retry the same rollover to complete it safely.')
      }
    }
    ;(data as any).nexusGraduationArchive = { requested: graduates.length, archived: profiles.filter((profile) => !profile.archive).length }
  }
  const completedYear=JSON.parse(graduationApproval.payload).academicYear
  await prisma.auditLog.upsert({where:{id:'annual-rollover-result:'+completedYear},create:{id:'annual-rollover-result:'+completedYear,actorId:await databaseActorId(req.user!.sub),action:'ANNUAL_ROLLOVER_COMPLETED',targetType:'AcademicYear',targetId:completedYear,metadata:{counts:(data as any).plan?.counts??{},fingerprint:req.body.fingerprint,threshold:70,earlyYears:'SUPERADMIN_MANUAL_DECISION'}},update:{metadata:{counts:(data as any).plan?.counts??{},fingerprint:req.body.fingerprint,threshold:70,earlyYears:'SUPERADMIN_MANUAL_DECISION'}}})
  invalidateOrbitSharedDirectory()
  res.json(data)
}))

const nonSchoolRangeSchema=z.object({startDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),endDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),label:z.string().trim().min(2).max(180)}).strict().refine(r=>r.startDate<=r.endDate,'End date must follow start date.')
academicCalendarRouter.get('/attendance-settings',asyncHandler(async(req,res)=>{
 const year=z.string().regex(/^\d{4}-\d{4}$/).parse(req.query.academicYear)
 const settings=await nonSchoolSettings(year)
 res.setHeader('Cache-Control','private, no-store');return success(res,{academicYear:year,...settings,holidays:DRC_HOLIDAYS},'School closure settings loaded')
}))
academicCalendarRouter.put('/attendance-settings',requireCalendarManager,asyncHandler(async(req:AuthenticatedRequest,res)=>{
 const input=z.object({academicYear:z.string().regex(/^\d{4}-\d{4}$/),revision:z.number().int().min(0),ranges:z.array(nonSchoolRangeSchema).max(300)}).strict().parse(req.body)
 const calendar=(await academicCalendars()).find(c=>c.name===input.academicYear&&c.status!=='PLANNED')
 if(!calendar)throw new ApiError(409,'Publish this school year before configuring school closures.')
 for(const r of input.ranges){if(r.startDate<calendar.startDate.slice(0,10)||r.endDate>calendar.endDate.slice(0,10)||new Date(r.startDate).toISOString().slice(0,10)!==r.startDate||new Date(r.endDate).toISOString().slice(0,10)!==r.endDate)throw new ApiError(400,'Every closure must contain valid dates within the published school year.')}
 const actorId=await databaseActorId(req.user!.sub)
 const saved=await prisma.$transaction(async tx=>{
  await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${attendanceCalendarKey(input.academicYear)}))`)
  const current=await tx.auditLog.findUnique({where:{id:attendanceCalendarKey(input.academicYear)},select:{metadata:true}})
  if(((current?.metadata as any)?.revision??0)!==input.revision)throw new ApiError(409,'Settings changed. Reload before retrying.')
  const value={revision:input.revision+1,ranges:input.ranges}
  await tx.auditLog.upsert({where:{id:attendanceCalendarKey(input.academicYear)},create:{id:attendanceCalendarKey(input.academicYear),actorId,action:'ATTENDANCE_CALENDAR_SETTINGS',targetType:'AttendanceCalendar',targetId:input.academicYear,metadata:value},update:{actorId,metadata:value}})
  await tx.auditLog.create({data:{actorId,action:'ATTENDANCE_CALENDAR_PUBLISHED',targetType:'AttendanceCalendar',targetId:input.academicYear,metadata:{previous:current?.metadata??null,next:value}}})
  return value
 })
 return success(res,{academicYear:input.academicYear,...saved},'School closure dates published')
}))
