import {canonicalAcademicTerm} from './academicCycle.js';
export type ReopeningEvent={action:string;metadata:unknown};
const quarters=['Semester 1 · Quarter 1','Semester 1 · Quarter 2','Semester 2 · Quarter 3','Semester 2 · Quarter 4'];
export const correctionTerms=[...quarters,'Semester 1','Semester 2','Annual final'];
export function reopeningMetadata(value:unknown):{academicYear:string;term:string;teacherUserId:string;reason:string}|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const m=value as Record<string,unknown>,term=canonicalAcademicTerm(String(m.term||''));
 return /^\d{4}-\d{4}$/.test(String(m.academicYear))&&term&&correctionTerms.includes(term)&&typeof m.teacherUserId==='string'
 ?{academicYear:String(m.academicYear),term,teacherUserId:m.teacherUserId,reason:String(m.reason||'')}:null;
}
export function resolvePeriodReopenings(events:ReopeningEvent[],actorId:string){
 const decisions=new Map<string,{academicYear:string;term:string;enabled:boolean}>();
 // Events are serialized by the academic-year lock and sorted oldest first.
 // The newest matching directive wins, including a specific refusal after a group grant.
 for(const event of events){
  const m=reopeningMetadata(event.metadata);
  if(!m||!['ACADEMIC_PERIOD_REOPENED','ACADEMIC_PERIOD_REOPENING_REVOKED'].includes(event.action)||!['*',actorId].includes(m.teacherUserId))continue;
  for(const term of correctionTerms){
   const i=quarters.indexOf(term),semester=i>=0?(i<2?'Semester 1':'Semester 2'):term;
   if(!['Annual final',term,semester].includes(m.term))continue;
   decisions.set(m.academicYear+'::'+term,{academicYear:m.academicYear,term,enabled:event.action==='ACADEMIC_PERIOD_REOPENED'});
  }
 }
 return [...decisions.values()];
}
