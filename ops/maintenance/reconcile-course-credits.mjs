// Run inside the existing Nexus API container; dry-run unless --apply is explicit.
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2),flag=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1]};
const courseId=flag('--course-id'),year=flag('--academic-year'),credits=Number(flag('--credits')),expected=Number(flag('--expected-credits')),reason=flag('--reason');
if(!courseId||!/^\d{4}-\d{4}$/.test(year||'')||![1,2].includes(credits)||!Number.isInteger(expected)||expected<1||!reason||reason.length<10)throw Error('Required: --course-id ID --academic-year YYYY-YYYY --credits 1|2 --expected-credits N --reason "approved reason" [--apply]');
const root=process.env.NEXUS_BACKEND_DIR||'/workspace/KCS Nexus/backend';
const {prisma}=await import(pathToFileURL(root+'/dist/config/prisma.js'));
const {aggregateReportCardResults}=await import(pathToFileURL(root+'/dist/services/annualReportCard.service.js'));
const {synchronizeStudentAcademicMetrics}=await import(pathToFileURL(root+'/dist/services/academicSync.js'));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
class DryRun extends Error{constructor(plan){super('Dry run');this.plan=plan}}
try{
 const plan=await prisma.$transaction(async tx=>{
  await tx.$queryRawUnsafe('SELECT id FROM "Course" WHERE id = $1 FOR UPDATE',courseId);
  const course=await tx.course.findUniqueOrThrow({where:{id:courseId},select:{id:true,name:true,credits:true,teacher:{select:{userId:true}}}});
  if(course.credits!==expected)throw Error('Credit value changed since review; no data was modified.');
  if(course.credits===credits)return {changed:false,reason:'Already correct'};
  const source=await tx.grade.findMany({where:{courseId,assignmentId:null},orderBy:{id:'asc'}});
  if(source.some(g=>/^\d{4}-\d{4}::/.test(g.period)&&!g.period.startsWith(year+'::')))throw Error('Course contains another academic year; preserve its historical credit weights before proceeding.');
  const ids=[...new Set(source.filter(g=>g.period.startsWith(year+'::')).map(g=>g.studentId))].sort();
  for(const id of ids)await tx.$queryRawUnsafe('SELECT id FROM "StudentProfile" WHERE id = $1 FOR UPDATE',id);
  await tx.$queryRawUnsafe('SELECT id FROM "TeacherWorkspace" WHERE "userId" = $1 FOR UPDATE',course.teacher.userId);
  const workspace=await tx.teacherWorkspace.findUnique({where:{userId:course.teacher.userId}});
  const state=workspace?.state||{},previousRows=(state.courses||[]).filter(row=>row.id===courseId);
  const cards=await tx.reportCard.findMany({where:{studentId:{in:ids},term:{startsWith:year+' · '}} ,orderBy:{id:'asc'}});
  if(cards.some(c=>c.publicationStatus!=='DRAFT'||c.principalStatus!=='DRAFT'||c.pdfUrl))throw Error('Issued or reviewed report cards require the official revision workflow; no data was modified.');
  const metricsBefore=await tx.studentProfile.findMany({where:{id:{in:ids}},select:{id:true,gpa:true,attendanceRate:true},orderBy:{id:'asc'}});
  await tx.course.update({where:{id:courseId},data:{credits}});
  if(workspace&&previousRows.length){
   const courses=state.courses.map(row=>row.id===courseId?{...row,creditHours:credits,...('credits'in row?{credits}:{})}:row);
   await tx.teacherWorkspace.update({where:{id:workspace.id},data:{state:{...state,courses},revision:{increment:1}}});
  }
  const grades=await tx.grade.findMany({where:{studentId:{in:ids},assignmentId:null,period:{startsWith:year+'::'},OR:[{period:{endsWith:'::SUBMITTED'}},{period:{endsWith:'::APPROVED'}}]},select:{studentId:true,courseId:true,percentage:true,period:true,createdAt:true,course:{select:{credits:true}}}});
  const byCourse=new Map(grades.map(g=>[g.courseId,g.course.credits])),aggregates=new Map(),changes=[];
  for(const card of cards){
   const term=card.term.slice((year+' · ').length);
   if(!aggregates.has(term))aggregates.set(term,aggregateReportCardResults(grades,year,term));
   const correction=card.academicCorrections||{},overrides=new Map((correction.subjects||[]).map(row=>[row.courseId,row.percentage]));
   const visible=[...aggregates.get(term).values()].filter(row=>row.studentId===card.studentId&&row.percentage!==null&&!(correction.hiddenCourseIds||[]).includes(row.courseId));
   if(!visible.some(row=>row.courseId===courseId))continue;
   let numerator=0,denominator=0;
   for(const row of visible){const weight=Math.max(1,byCourse.get(row.courseId)||1);numerator+=(overrides.get(row.courseId)??row.percentage)*weight;denominator+=weight}
   const average=denominator?Number((numerator/denominator).toFixed(2)):0;
   if(Math.abs(average-card.average)>0.005){
    await tx.reportCard.update({where:{id:card.id},data:{average}});
    changes.push({id:card.id,studentId:card.studentId,term:card.term,previousAverage:card.average,average});
   }
  }
  await synchronizeStudentAcademicMetrics(tx,ids);
  const sourceAfter=await tx.grade.findMany({where:{courseId,assignmentId:null},orderBy:{id:'asc'}});
  if(digest(sourceAfter)!==digest(source))throw Error('Unexpected grade change; rolling back.');
  const workspaceAfter=workspace&&await tx.teacherWorkspace.findUnique({where:{id:workspace.id}});
  if(workspaceAfter&&digest({...workspaceAfter.state,courses:state.courses})!==digest(state))throw Error('Unexpected workspace change; rolling back.');
  const summary={courseId,academicYear:year,previousCredits:expected,credits,affectedStudents:ids.length,checkedCards:cards.length,updatedCards:changes.length,changes,scoreRowsUnchanged:true,gradebookMapsUnchanged:true};
  if(!args.includes('--apply'))throw new DryRun(summary);
  await tx.auditLog.create({data:{actorId:null,action:'APPROVED_COURSE_CREDIT_CORRECTION',targetType:'Course',targetId:courseId,metadata:JSON.parse(JSON.stringify({reason,...summary,previousCourse:{id:course.id,name:course.name,credits:course.credits},previousWorkspace:{id:workspace?.id,revision:workspace?.revision,courseRows:previousRows},previousStudentMetrics:metricsBefore,sourceGradeDigest:digest(source)}))}});
  return summary;
 },{maxWait:10000,timeout:45000,isolationLevel:'Serializable'});
 console.log(JSON.stringify({applied:args.includes('--apply'),...plan}));
}catch(error){if(error instanceof DryRun)console.log(JSON.stringify({applied:false,...error.plan}));else throw error}
finally{await prisma.$disconnect()}
