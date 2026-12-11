import type {Router} from 'express';
import {randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {prisma} from '../config/prisma.js';
import type {AuthenticatedRequest} from '../middleware/auth.js';
import {ApiError,asyncHandler,success} from '../utils/api.js';
import {academicCalendars} from '../services/reportAttendance.service.js';
import {remoteActor,remoteCourseScope,remoteVideoStatus,remoteSettings,lessonAccess,type RemoteActor} from '../services/remoteLearning.service.js';
import {MEETING_KIND,MEETING_TERM,MAX_MEETING_INVITEES,meetingSnapshot} from '../utils/meetingPolicy.js';
const name=(u:{firstName:string;middleName:string|null;lastName:string})=>[u.lastName,u.middleName,u.firstName].filter(Boolean).join(' ');
async function meetingDirectoryScope(a:RemoteActor):Promise<Prisma.UserWhereInput>{
 const active:Prisma.UserWhereInput={accountBlockedAt:null,NOT:{permissions:{has:'nexus:media-only'}},OR:[{role:{in:['ADMIN','STAFF','TEACHER']}},{role:'STUDENT',studentProfile:{status:{equals:'active',mode:'insensitive'}}},{role:'PARENT',parentLinks:{some:{student:{status:{equals:'active',mode:'insensitive'}}}}}]};
 if(a.academic||a.teacherProfile)return active;
 if(a.role==='STAFF')return{AND:[active,{role:{in:['ADMIN','STAFF','TEACHER']}}]};
 const courses=await prisma.course.findMany({where:await remoteCourseScope(a),select:{teacher:{select:{userId:true}},enrollments:{where:{student:{status:{equals:'active',mode:'insensitive'}}},select:{student:{select:{userId:true}}}}},take:1000});
 const allowed=new Set<string>(courses.map(c=>c.teacher.userId));
 if(a.role==='STUDENT'){
  courses.forEach(c=>c.enrollments.forEach(e=>allowed.add(e.student.userId)));
  const links=await prisma.parentStudentLink.findMany({where:{studentId:a.studentProfile?.id||'no-linked-profile'},select:{parentId:true}});links.forEach(l=>allowed.add(l.parentId));
 }else if(a.role==='PARENT'){
  const links=await prisma.parentStudentLink.findMany({where:{parentId:a.id},select:{student:{select:{userId:true}}}});links.forEach(l=>allowed.add(l.student.userId));
 }
 return{AND:[active,{OR:[{id:{in:[...allowed]}},{role:'ADMIN'},{permissions:{hasSome:['nexus:principal-workspace','nexus:senior-teacher-workspace']}}]}]};
}
export function registerMeetingRoutes(router:Router){
 router.get('/meeting-recipients',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),input=z.object({q:z.string().max(180).default(''),role:z.enum(['ADMIN','STAFF','TEACHER','STUDENT','PARENT']).optional(),grade:z.string().max(40).optional(),page:z.coerce.number().int().min(1).max(10000).default(1)}).parse(req.query);
  const tokens=input.q.trim().split(/\s+/).filter(Boolean);
  const where:Prisma.UserWhereInput={AND:[await meetingDirectoryScope(a),{id:{not:a.id}},...(input.role?[{role:input.role}]:[]),...(input.grade?[{OR:[{studentProfile:{grade:input.grade}},{teacherProfile:{homeroomGrade:input.grade}},{parentLinks:{some:{student:{grade:input.grade}}}}]}]:[]),...tokens.map(t=>({OR:[{firstName:{contains:t,mode:'insensitive' as const}},{middleName:{contains:t,mode:'insensitive' as const}},{lastName:{contains:t,mode:'insensitive' as const}}]}))]};
  const [total,users]=await Promise.all([prisma.user.count({where}),prisma.user.findMany({where,select:{id:true,firstName:true,middleName:true,lastName:true,role:true,studentProfile:{select:{grade:true}},teacherProfile:{select:{homeroomGrade:true}}},orderBy:[{lastName:'asc'},{firstName:'asc'},{id:'asc'}],skip:(input.page-1)*25,take:25})]);
  return success(res,{total,page:input.page,pages:Math.max(1,Math.ceil(total/25)),items:users.map(u=>({id:u.id,name:name(u),role:u.role,grade:u.studentProfile?.grade||u.teacherProfile?.homeroomGrade||''})),maxInvitees:MAX_MEETING_INVITEES});
 }));
 router.get('/meetings',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),input=z.object({page:z.coerce.number().int().min(1).max(10000).default(1),meetingId:z.string().uuid().optional()}).parse(req.query);
  const where:Prisma.RemoteLessonWhereInput={AND:[{courseSnapshot:{path:['kind'],equals:MEETING_KIND}},...(input.meetingId?[{id:input.meetingId}]:[]),...(a.root?[]:[{OR:[{ownerId:a.id},{courseSnapshot:{path:['participantIds'],array_contains:a.id}}]}])]};
  const [settings,total,items,configuration]=await Promise.all([remoteVideoStatus(),prisma.remoteLesson.count({where}),prisma.remoteLesson.findMany({where,select:{id:true,title:true,instructions:true,startsAt:true,endsAt:true,status:true,ownerId:true,courseSnapshot:true,academicYear:true,blockedUserIds:true,resources:{select:{id:true,name:true,mime:true,createdAt:true}},_count:{select:{connections:true}}},orderBy:[{startsAt:'desc'},{id:'asc'}],skip:(input.page-1)*25,take:25}),remoteSettings()]);
  return success(res,{videoStatus:settings,videoConfigured:configuration.videoConfigured,total,page:input.page,pages:Math.max(1,Math.ceil(total/25)),items:items.map(l=>({id:l.id,title:l.title,instructions:l.instructions,startsAt:l.startsAt,endsAt:l.endsAt,status:l.status,academicYear:l.academicYear,hostName:meetingSnapshot(l.courseSnapshot)?.hostName||'',inviteeCount:meetingSnapshot(l.courseSnapshot)?.participantIds.length||0,connectionCount:l._count.connections,resources:l.resources,canManage:a.root||l.ownerId===a.id,canJoin:!l.blockedUserIds.includes(a.id)}))});
 }));
 router.post('/meetings',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),body=z.object({requestId:z.string().uuid(),title:z.string().trim().min(3).max(200),instructions:z.string().trim().max(10000).default(''),participantIds:z.array(z.string().min(1).max(100)).min(1).max(MAX_MEETING_INVITEES),startsAt:z.coerce.date(),endsAt:z.coerce.date()}).parse(req.body);
  const ids=[...new Set(body.participantIds)].filter(id=>id!==a.id);
  if(!ids.length||body.endsAt<=body.startsAt||body.endsAt.getTime()-body.startsAt.getTime()>4*3600000||body.startsAt.getTime()<Date.now()-15*60000||body.startsAt.getTime()>Date.now()+366*86400000)throw new ApiError(400,'Choose invitees and a meeting window of at most four hours / Choisissez les invités et une durée maximale de quatre heures');
  const invitees=await prisma.user.findMany({where:{AND:[await meetingDirectoryScope(a),{id:{in:ids}}]},select:{id:true,role:true}});
  if(invitees.length!==ids.length)throw new ApiError(403,'One or more selected accounts cannot be invited / Un ou plusieurs comptes sélectionnés ne peuvent pas être invités');
  const calendars=await academicCalendars(),academicYear=calendars.find(c=>c.isCurrent)?.name;
  if(!academicYear)throw new ApiError(409,'A published school year is required / Une année scolaire publiée est requise');
  const result=await prisma.$transaction(async tx=>{
   await tx.$queryRaw(Prisma.sql`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${'kcs-meeting:'+a.id+':'+body.requestId}))`);
   const previous=await tx.remoteLesson.findFirst({where:{ownerId:a.id,courseSnapshot:{path:['requestId'],equals:body.requestId}}});
   if(previous){
    const snapshot=meetingSnapshot(previous.courseSnapshot);
    if(previous.title!==body.title||previous.instructions!==body.instructions||JSON.stringify([...(snapshot?.participantIds||[])].sort())!==JSON.stringify([...ids].sort()))throw new ApiError(409,'This meeting request was already saved with different details. Open a new form / Cette demande de réunion a déjà été enregistrée avec d’autres détails. Ouvrez un nouveau formulaire');
    return previous;
   }
   const meeting=await tx.remoteLesson.create({data:{ownerId:a.id,ownerReference:a.reference,academicYear,term:MEETING_TERM,title:body.title,instructions:body.instructions,startsAt:body.startsAt,endsAt:body.endsAt,roomName:'kcs-meeting-'+randomUUID(),courseSnapshot:{kind:MEETING_KIND,name:body.title,grade:'Private meeting',participantIds:ids,hostName:a.name,requestId:body.requestId}}});
   const when=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Kinshasa',dateStyle:'medium',timeStyle:'short'}).format(body.startsAt);
   await tx.notification.createMany({data:ids.map(userId=>({userId,title:'KCS · Meeting / Réunion',message:a.name+' · '+body.title+' · '+when+' (Kinshasa). Open Distance learning → Meetings / Ouvrez Enseignement à distance → Réunions.',type:'INFO' as const,link:(invitees.find(p=>p.id===userId)?.role==='ADMIN'?'/admin':'/portal/'+String(invitees.find(p=>p.id===userId)?.role||'student').toLowerCase())+'/distance-learning?view=meetings&meeting='+meeting.id}))});
   await tx.auditLog.create({data:{actorId:a.id,action:'REMOTE_MEETING_CREATED',targetType:'RemoteLesson',targetId:meeting.id,metadata:{participantIds:ids,startsAt:body.startsAt.toISOString(),endsAt:body.endsAt.toISOString()}}});
   return meeting;
  },{timeout:15000});
  return success(res,{id:result.id,title:result.title,status:result.status},'Meeting saved / Réunion enregistrée',201);
 }));
 router.post('/meetings/:id/cancel',asyncHandler(async(req:AuthenticatedRequest,res)=>{
  const a=await remoteActor(req),{lesson}=await lessonAccess(a,String(req.params.id),true);
  if(!meetingSnapshot(lesson.courseSnapshot)||lesson.status!=='SCHEDULED')throw new ApiError(409,'Only a scheduled meeting can be cancelled / Seule une réunion planifiée peut être annulée');
  await prisma.$transaction(async tx=>{
   const changed=await tx.remoteLesson.updateMany({where:{id:lesson.id,status:'SCHEDULED',revision:lesson.revision},data:{status:'CANCELLED',revision:{increment:1}}});
   if(!changed.count)throw new ApiError(409,'The meeting changed. Refresh / Réunion modifiée. Actualisez');
   await tx.auditLog.create({data:{actorId:a.id,action:'REMOTE_MEETING_CANCELLED',targetType:'RemoteLesson',targetId:lesson.id}});
  });
  return success(res,{cancelled:true});
 }));
}
