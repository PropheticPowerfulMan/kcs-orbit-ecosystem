import {createHash} from 'node:crypto'
import {ApiError} from './api.js'
import {splitClassName} from './className.js'

const prefix='Shared semester session · '
export const sharedDocument=(id:string)=>prefix+id
export const sessionId=(row:{sourceDocument:string})=>row.sourceDocument.startsWith(prefix)?row.sourceDocument.slice(prefix.length):undefined
export const scheduleRevision=(rows:Array<{id:string;updatedAt:Date}>)=>createHash('sha256')
 .update(JSON.stringify(rows.map(row=>[row.id,row.updatedAt.toISOString()]).sort())).digest('hex')
export const sectionCode=(value?:string|null)=>value?.trim().toUpperCase().match(/^(?:(?:G(?:RADE)?|K)?\s*\d{1,2}[\s-]*)?([A-Z])$/)?.[1]||''
export function scheduleClass(entry:{grade:string;classGroup?:string|null}){
 return [entry.grade,sectionCode(entry.classGroup)].filter(Boolean).join(' ')
}
export function learnerScope(grade:string,section?:string|null){
 const placement=splitClassName(grade)
 const target=sectionCode(section)||sectionCode(placement.section)
 return {grade:placement.grade,section:target}
}
export function coversLearner(row:{grade:string;classGroup:string|null},grade:string,section?:string|null){
 const learner=learnerScope(grade,section)
 return learner.grade===row.grade&&(!row.classGroup||!!learner.section&&sectionCode(row.classGroup)===learner.section)
}
export function groupSessions<T extends {sourceDocument:string}>(rows:T[]){
 const byId=new Map<string,T[]>(),all:T[][]=[]
 for(const row of rows){
  const id=sessionId(row),previous=id&&byId.get(id)
  if(previous){previous.push(row);continue}
  const group=[row]
  if(id)byId.set(id,group)
  all.push(group)
 }
 return all
}
export function sessionClasses(rows:Array<{grade:string;classGroup?:string|null}>){
 return [...new Set(rows.map(scheduleClass))].sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).join(' + ')
}
type Slot={grade:string;classGroup?:string|null;period:number;day:string;startTime:string;endTime:string;subject:string;teacherName?:string|null;room?:string|null;sharedId?:string}
export function semesterKey(year:string,semester:number,entry:Slot){
 const key=[year,'S'+semester,entry.grade,entry.classGroup||'ALL',entry.day,'P'+entry.period]
  .join('-').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9-]+/g,'-').toUpperCase()
 return entry.sharedId?key+'-SESSION-'+entry.sharedId:key
}
export function validateSemester(year:string,semester:number,entries:Slot[]){
 const keys=new Set<string>(),sessions=new Map<string,Slot[]>()
 for(const entry of entries){
  if(![entry.startTime,entry.endTime].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||entry.endTime<=entry.startTime)
   throw new ApiError(422,'Heures invalides / Invalid times · '+entry.subject)
  const key=semesterKey(year,semester,entry)
  if(keys.has(key))throw new ApiError(409,'Créneau en double / Duplicate slot · '+scheduleClass(entry)+' · '+entry.day+' · P'+entry.period)
  keys.add(key)
  if(!entry.sharedId)continue
  const siblings=sessions.get(entry.sharedId)||[]
  if(!entry.teacherName||siblings.some(other=>
   other.day!==entry.day||other.period!==entry.period||other.startTime!==entry.startTime||other.endTime!==entry.endTime||
   other.subject!==entry.subject||other.room!==entry.room||other.teacherName!==entry.teacherName||
   other.grade===entry.grade&&(!other.classGroup||!entry.classGroup||sectionCode(other.classGroup)===sectionCode(entry.classGroup))))
    throw new ApiError(422,'Séance commune incohérente / Inconsistent shared session · '+entry.subject)
  siblings.push(entry)
  sessions.set(entry.sharedId,siblings)
 }
 for(const group of sessions.values()){
  const row=group[0]
  if(entries.some(e=>e.sharedId!==row.sharedId&&e.day===row.day&&e.teacherName?.trim().toLowerCase()===row.teacherName?.trim().toLowerCase()&&e.startTime<row.endTime&&row.startTime<e.endTime))
   throw new ApiError(409,'Enseignant déjà occupé / Teacher already scheduled · '+row.day+' · '+row.startTime)
 }
}
