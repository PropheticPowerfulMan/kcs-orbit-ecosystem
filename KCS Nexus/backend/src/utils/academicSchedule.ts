import {academicCalendars} from '../services/reportAttendance.service.js'
import {publishedSemesterScope} from './publishedSemesterScope.js'
import { prisma } from '../config/prisma.js'

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
import {coversLearner,groupSessions,learnerScope,sessionClasses} from './semesterSession.js'
import {teachingAliasMatches} from './teachingAttendance.js'

const portalEntry = (entry: any) => ({
  id: entry.id, sourceKey: entry.sourceKey, academicYear: entry.academicYear, semester: entry.semester,
  classGroup: entry.classGroup, day: entry.day, period: entry.period, startTime: entry.startTime,
  endTime: entry.endTime, room: entry.room || 'Room to confirm',
  teacher: entry.teacherName || 'Teacher to confirm', sourceDocument: entry.sourceDocument,
  course: { id: entry.sourceKey, name: entry.classGroup ? `${entry.subject} (${entry.classGroup})` : entry.subject, code: entry.sourceKey, description: `Official ${entry.academicYear} semester ${entry.semester} timetable · ${entry.grade}` },
})
const ordered = (rows: any[]) => rows.sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.startTime.localeCompare(b.startTime) || (a.course?.name || a.subject).localeCompare(b.course?.name || b.subject))
const activeScheduleScope = async () => {
  const published=publishedSemesterScope(await academicCalendars(),new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Kinshasa'}))
  if(published)return published
  const latest = await prisma.academicScheduleEntry.findFirst({
    where: { active: true },
    select: { academicYear: true, semester: true },
    orderBy: [{ academicYear: 'desc' }, { semester: 'desc' }, { updatedAt: 'desc' }],
  })
  return latest ?? { academicYear: '', semester: 1 }
}


export async function academicScheduleForGrade(grade:string,section?:string|null) {
  if(!grade.trim())return []
  const target=learnerScope(grade,section)
  const scope=await activeScheduleScope()
  const rows=await prisma.academicScheduleEntry.findMany({where:{...scope,grade:target.grade,active:true}})
  return ordered(rows.filter(row=>coversLearner(row,grade,section)).map(portalEntry))
}

export async function academicScheduleForTeacher(user: { firstName: string; middleName?: string | null; lastName: string } | null | undefined) {
  if (!user) return []
  const fullName=[user.firstName,user.middleName,user.lastName].filter(Boolean).join(' ')
  const scope = await activeScheduleScope()
  const rows = await prisma.academicScheduleEntry.findMany({ where: { ...scope, active: true, teacherName: { not: null } } })
  const matched=rows.filter(row=>teachingAliasMatches(row.teacherName,fullName))
  return ordered(groupSessions(matched).map(group=>{
    const row=group[0],classes=sessionClasses(group)
    const courseName=group.length>1?row.subject+' · '+classes:row.classGroup?row.subject+' ('+row.classGroup+')':row.subject+' · '+row.grade
    const entry=portalEntry(row)
    return {...entry,course:{...entry.course,name:group.length>1?courseName:entry.course.name},courseId:row.sourceKey,courseName,studentCount:null,grade:group.length>1?classes:row.grade}
  }))
}

export async function fullAcademicSchedule() {
  const scope = await activeScheduleScope()
  const rows = await prisma.academicScheduleEntry.findMany({ where: { ...scope, active: true } })
  return ordered(rows.map((row) => ({ ...portalEntry(row), grade: row.grade })))
}
