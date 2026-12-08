import AcademicResultFilters from '@/components/shared/AcademicResultFilters'
import useAcademicResults from '@/hooks/useAcademicResults'
import AcademicResultPeriod, { AcademicResultPeriodLabel } from '@/components/shared/AcademicResultPeriod'
import SummaryIndicators from '@/components/shared/SummaryIndicators'
import {uiLocale} from '@/utils/uiLocale'
import{PerformanceValue}from'@/components/shared/AcademicPerformance'
import ParentRemotePresence from '@/components/shared/ParentRemotePresence'
import SchoolAnnouncements from '@/components/shared/SchoolAnnouncements'
import GpaIndicator from '@/components/shared/GpaIndicator'
import FamilyHomeworkCalendar from '@/components/shared/FamilyHomeworkCalendar'
import RemoteLearningWorkspace from '@/components/shared/RemoteLearningWorkspace'
import './parentAcademicWorkspace.css'
import ParentChildPicker from '@/components/parent/ParentChildPicker'
import ParentFamilyOverview from '@/components/parent/ParentFamilyOverview'
import PortalWorkspaceHeading from '@/components/shared/PortalWorkspaceHeading'
import PublishedCalendarStrip from '@/components/shared/PublishedCalendarStrip'
import {TimetableStudio} from '@/components/shared/TimetableStudio'
import ReleasedReportCardsPanel from '@/components/shared/ReleasedReportCardsPanel'
import {academicPortalAPI} from '@/services/api'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, Bell, BookOpen, Calendar, CheckCircle2, Clock, Mail, Phone, TrendingUp, UserRound } from 'lucide-react'
import PortalSidebar from '@/components/layout/PortalSidebar'
import AccountSettingsPanel from '@/components/shared/AccountSettingsPanel'
import SuggestionBox from '@/components/shared/SuggestionBox'
import MessageAttachment from '@/components/shared/MessageAttachment'
import AudioRecorder from '@/components/shared/AudioRecorder'
import OfficialTranscriptPanel from '@/components/shared/OfficialTranscriptPanel'
import ParentNotificationsPanel from './ParentNotificationsPanel'
import ParentFinancePanel from './ParentFinancePanel'
import { usePublishedAcademicCalendar } from '@/hooks/usePublishedAcademicCalendar'
import { academicPeriodLabel } from '@/constants/academicPeriods'
import { eventsAPI, messagesAPI, notificationsAPI, studentsAPI } from '@/services/api'
import { useAuthStore } from '@/store/authStore'
import { useUIStore } from '@/store/uiStore'
import { getLocalizedGreeting, getLocalizedPortalDate } from '@/utils/portalGreeting'

type ParentChild = {
  academicVisibility?:{enabled:boolean;grades:boolean;reportCards:boolean;transcripts:boolean;revision:number}
  id: string
  localProfileId?: string | null
  studentNumber: string
  name: string
  grade: string
  avatar: string | null
  gpa: number | null
  attendance: number | null
  academicAccess?: {
    allowed: boolean
    exempt?: boolean
    balance?: number | null
    overdueInstallments?: number | null
    reason?: string
    synchronizedAt?: string
  }
  academicSummary?: { gpa?:number|null;
    academicYear?: string | null
    term?: string | null
    source?: string

    average: number | null
    attendanceRate: number | null
    publishedGrades: number
    attendanceRecords: number
    pendingAssignments: number
    overdueAssignments: number
    enrolledCourses: number
  }
}
type Grade = { id: string; score: number; maxScore: number; percentage: number; letterGrade: string; period: string; createdAt: string; course?: { name?: string; code?: string } }
type Assignment = { id: string; status: string; score?: number | null; percentage?: number | null; feedback?: string | null; answers?: Array<{questionId:string;isCorrect?:boolean|null;pointsAwarded:number;feedback?:string|null}>; assignment?: { title?: string; description?: string; dueDate?: string; maxScore?:number; type?: string; cadence?: string; estimatedMinutes?: number | null; resourceUrl?: string | null; resourceName?: string | null; isInteractive?:boolean; course?: { name?: string } } }
type Attendance = { id: string; date: string; className: string; period?: string | null; subject?: string | null; status: string; note?: string | null }
type Schedule = { id?: string; day: string; startTime: string; endTime: string; room: string; course?:{name?:string;code?:string};teacher?:string }
type EventItem = { id: string; title: string; description?: string; startDate: string; endDate: string; location: string; type: string }
type Notice = { id: string; title: string; message: string; type: string; isRead: boolean; createdAt: string; link?: string }
type Contact = { id: string; firstName: string; middleName?: string | null; lastName: string; role: string; accessCode?: string | null; staffProfile?: { function?: string | null; department?: string | null } | null; teacherProfile?: { department?: string | null } | null }
type InternalMessage = { id: string; subject: string; body: string; createdAt: string; readAt?: string | null; senderId: string; recipientId?: string; sender?: Contact; recipient?: Contact; attachmentName?: string | null; attachmentMime?: string | null; attachmentSize?: number | null; hasAttachment?: boolean }

const card = 'nexus-workspace-card rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-kcs-blue-800 dark:bg-kcs-blue-900/50'
const button = 'rounded-xl bg-kcs-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-kcs-blue-800 disabled:cursor-not-allowed disabled:opacity-50'
const field = 'w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-kcs-blue-950 outline-none focus:border-kcs-blue-500 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white'
const empty = (text: string) => <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500 dark:bg-kcs-blue-800/30 dark:text-gray-300">{text}</p>
const segmentFrom = (pathname: string) => {
  const value = pathname.split('/').filter(Boolean).at(-1)
  return !value || value === 'parent' || value === 'dashboard' ? 'dashboard' : value
}
const displayDate = (value?: string) => value
  ? new Intl.DateTimeFormat(uiLocale(), /^\d{4}-\d{2}-\d{2}$/.test(value) ? { dateStyle: 'medium', timeZone: 'UTC' } : { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—'
const personName = (person?: Contact) => person ? [person.lastName, person.middleName, person.firstName].filter(Boolean).join(' ') : 'KCS'
const contactRoleLabel = (person?: Contact, language: "fr" | "en" = "fr") => {
  if (!person) return language === "fr" ? "École KCS" : "KCS School"
  if (person.accessCode === "ACC-ADM-SUPER1") return language === "fr" ? "Super Administrateur — Direction générale" : "Super Administrator — Executive leadership"
  if (person.role === "ADMIN") return `${language === "fr" ? "Administrateur" : "Administrator"} — ${person.staffProfile?.function || person.staffProfile?.department || (language === "fr" ? "Administration scolaire" : "School administration")}`
  if (person.role === "STAFF") return `${language === "fr" ? "Personnel administratif" : "Administrative staff"} — ${person.staffProfile?.function || person.staffProfile?.department || (language === "fr" ? "Service scolaire" : "School service")}`
  if (person.role === "TEACHER") return `${language === "fr" ? "Enseignant" : "Teacher"}${person.teacherProfile?.department ? ` — ${person.teacherProfile.department}` : ""}`
  return person.role
}
const personLabel = (person?: Contact) => person ? `${personName(person)} — ${contactRoleLabel(person)}` : "KCS — École"


function downloadCalendarEvent(event: EventItem) {
  const stamp = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const clean = (value: string) => value.replace(/[\\,;]/g, (char) => `\\${char}`).replace(/\n/g, '\\n')
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KCS Nexus//Parent Portal//EN', 'BEGIN:VEVENT', `UID:${event.id}@kinshasachristianschool.org`, `DTSTAMP:${stamp(new Date().toISOString())}`, `DTSTART:${stamp(event.startDate)}`, `DTEND:${stamp(event.endDate)}`, `SUMMARY:${clean(event.title)}`, `DESCRIPTION:${clean(event.description ?? '')}`, `LOCATION:${clean(event.location)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${event.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'kcs-event'}.ics`
  link.click()
  URL.revokeObjectURL(url)
}

export default function ParentPortal() {
  const { user } = useAuthStore()
  const language = useUIStore((state) => state.language)
  const tr=(fr:string,en:string)=>language==='fr'?fr:en
  const location = useLocation()
  const segment = segmentFrom(location.pathname)
  const [children, setChildren] = useState<ParentChild[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [grades, setGrades] = useState<Grade[]>([])
  const [detailStudentId,setDetailStudentId]=useState(''),[cardsStudentId,setCardsStudentId]=useState('')
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [attendance, setAttendance] = useState<Attendance[]>([])
  const [timetable, setTimetable] = useState<Schedule[]>([])
  const [events, setEvents] = useState<EventItem[]>([])
  const { calendar: publishedCalendar } = usePublishedAcademicCalendar()
  const officialCalendarEvents: EventItem[] = (publishedCalendar?.periods || []).map(period => ({id: `official-${publishedCalendar!.name}-${period.code}`, title: academicPeriodLabel((period.type === 'SEMESTER' ? 'Semester ' : 'Quarter ') + period.sequence, language), description: tr('Période du calendrier officiel de l’école.', 'Period from the official school calendar.'), startDate: period.startDate, endDate: period.endDate, location: 'KCS', type: period.type}))
  const [notices, setNotices] = useState<Notice[]>([])
  const [messages, setMessages] = useState<InternalMessage[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(true)
  const [childError,setChildError]=useState(''),[childAttempt,setChildAttempt]=useState(0)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [recipientId, setRecipientId] = useState('')
  const [subject, setSubject] = useState('')
  const [messageBody, setMessageBody] = useState('')
  const [sending, setSending] = useState(false)
  const [messageAttachment, setMessageAttachment] = useState<File | null>(null)
  const [feedback, setFeedback] = useState('')
  const [messageQuery, setMessageQuery] = useState('')
  const [messageFrom, setMessageFrom] = useState('')
  const [messageTo, setMessageTo] = useState('')
  const [messageDirection, setMessageDirection] = useState('all')
  const [messageContact, setMessageContact] = useState('')
  const [recipientRole, setRecipientRole] = useState('')

  const parentDisplayName = [user?.lastName, user?.middleName, user?.firstName].filter(Boolean).join(' ') || 'KCS Parent'
  const calendarEvents = useMemo(() => {
    const merged = new Map<string, EventItem>()
    officialCalendarEvents.forEach((event) => merged.set(`${event.startDate.slice(0, 10)}:${event.title.toLocaleLowerCase()}`, event))
    events.forEach((event) => merged.set(`${event.startDate.slice(0, 10)}:${event.title.toLocaleLowerCase()}`, event))
    return [...merged.values()].sort((left, right) => left.startDate.localeCompare(right.startDate))
  }, [events, publishedCalendar, language])
  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return calendarEvents.filter((event) => event.endDate.slice(0, 10) >= today)
  }, [calendarEvents])
  const selectedChild = children.find((child) => child.id === selectedId) ?? children[0]
  const unread = notices.filter((notice) => !notice.isRead).length
  const unreadMessages = messages.filter((message) => message.recipientId === user?.id && !message.readAt).length
  const childAcademicSummary = selectedChild?.academicSummary
  const academicAccess = selectedChild?.academicAccess
  const academicLocked = academicAccess?.allowed === false
  const resultsReleased=Boolean(selectedChild?.academicVisibility?.enabled&&[selectedChild.academicVisibility.grades,selectedChild.academicVisibility.reportCards,selectedChild.academicVisibility.transcripts].some(Boolean))
  const [releasedCards,setReleasedCards]=useState<any[]>([])
  const resultScope = useAcademicResults({studentId:selectedChild?.localProfileId,grades:detailStudentId===selectedChild?.localProfileId?grades:[],cards:cardsStudentId===selectedChild?.localProfileId?releasedCards:[],summary:childAcademicSummary,enabled:!academicLocked&&resultsReleased})
  const resultGrades=resultScope.grades, resultCards=resultScope.reportCards
  const academicSummary=childAcademicSummary?{...childAcademicSummary,...resultScope.summary,publishedGrades:resultGrades.length}:undefined
  const [academicSection,setAcademicSection]=useState('results')
  useEffect(()=>setAcademicSection(segment==='grades'?'reports':'results'),[segment])
  useEffect(()=>{let active=true;setReleasedCards([]);const id=selectedChild?.localProfileId;if(id&&selectedChild?.academicVisibility?.reportCards&&!academicLocked)void academicPortalAPI.reportCards(id).then(r=>{if(active){setReleasedCards(r.data.data);setCardsStudentId(id)}}).catch(()=>{});return()=>{active=false}},[selectedChild?.localProfileId,selectedChild?.academicVisibility?.reportCards,academicLocked])

  useEffect(() => {
    let active = true
    setLoading(true);setChildError('');setChildren([]);setSelectedId('')
    studentsAPI.getMyChildren().then(response=>{
      if(!active)return
      const childPayload=response.data?.data
        const loaded = (Array.isArray(childPayload) ? childPayload : []).map((profile: any): ParentChild => ({
          id: String(profile.id), localProfileId: profile.localProfileId ? String(profile.localProfileId) : null,
          studentNumber: String(profile.studentNumber ?? ''),
          name: [profile.user?.lastName, profile.user?.middleName, profile.user?.firstName].filter(Boolean).join(' ') || String(profile.studentNumber ?? 'Student'),
          grade: [profile.grade, profile.section].filter(Boolean).join(' '), avatar: profile.user?.avatar ?? null,
          gpa: profile.academicVisibility?.grades ? profile.gpa ?? null : null, attendance: profile.attendanceRate ?? null, academicSummary: profile.academicSummary, academicAccess: profile.academicAccess, academicVisibility:profile.academicVisibility,
        }))
      setChildren(loaded)
      setSelectedId(current=>loaded.some(child=>child.id===current)?current:loaded[0]?.id||'')
    }).catch(reason=>{
      if(!active)return
      setChildren([]);setSelectedId('')
      setChildError(reason?.response?.data?.message??tr('Impossible de charger les enfants de cette famille. Réessayez.','Unable to load this family’s children. Please retry.'))
    }).finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  }, [user?.id,childAttempt])

  useEffect(()=>{
    let active=true
    const list=(response:any)=>Array.isArray(response.data?.data)?response.data.data:[]
    void eventsAPI.getAll().then(response=>{if(active)setEvents(list(response))}).catch(()=>{})
    void notificationsAPI.getAll().then(response=>{if(active)setNotices(list(response))}).catch(()=>{})
    void messagesAPI.getHistory({box:'all'}).then(response=>{if(active)setMessages(list(response))}).catch(()=>{})
    void messagesAPI.getContacts().then(response=>{
      if(!active)return
      const values=list(response);setContacts(values)
      const officialContact=values.find((contact:Contact)=>contact.role==='ADMIN')??values[0]
      setRecipientId(officialContact?.id??'');setRecipientRole(officialContact?.role??'')
    }).catch(()=>{})
    return()=>{active=false}
  },[user?.id])

  useEffect(() => {
    if (segment !== 'messages') return
    const unreadReceived = messages.filter((message) => message.recipientId === user?.id && !message.readAt)
    if (!unreadReceived.length) return
    setMessages((items) => items.map((message) => unreadReceived.some((unreadMessage) => unreadMessage.id === message.id) ? { ...message, readAt: new Date().toISOString() } : message))
    void Promise.allSettled(unreadReceived.map((message) => messagesAPI.markRead(message.id)))
  }, [segment, messages, user?.id])

  useEffect(() => {
    const profileId = selectedChild?.localProfileId
    if (!profileId || academicLocked) { setGrades([]); setAssignments([]); setAttendance([]); setTimetable([]); return }
    let active = true
    setDetailStudentId('');setGrades([]);setAssignments([]);setAttendance([]);setTimetable([])
    setDetailLoading(true)
    Promise.allSettled([studentsAPI.getGrades(profileId), studentsAPI.getAssignments(profileId), studentsAPI.getAttendance(profileId), studentsAPI.getTimetable(profileId)])
      .then(([gradeResult, assignmentResult, attendanceResult, timetableResult]) => {
        if (!active) return
        setDetailStudentId(profileId)
        setGrades(gradeResult.status === 'fulfilled' && Array.isArray(gradeResult.value.data?.data) ? gradeResult.value.data.data : [])
        setAssignments(assignmentResult.status === 'fulfilled' && Array.isArray(assignmentResult.value.data?.data) ? assignmentResult.value.data.data : [])
        setAttendance(attendanceResult.status === 'fulfilled' && Array.isArray(attendanceResult.value.data?.data) ? attendanceResult.value.data.data : [])
        setTimetable(timetableResult.status === 'fulfilled' && Array.isArray(timetableResult.value.data?.data) ? timetableResult.value.data.data : [])
      })
      .finally(() => active && setDetailLoading(false))
    return () => { active = false }
  }, [selectedChild?.localProfileId, academicLocked])

  const filteredMessages = useMemo(() => {
    const words = messageQuery.toLowerCase().trim().split(/\s+/).filter(Boolean)
    return messages.filter((item) => {
      const outgoing = item.senderId === user?.id
      const contact = outgoing ? item.recipient : item.sender
      const searchable = [item.subject, item.body, personLabel(contact)].join(' ').toLowerCase()
      return words.every((word) => searchable.includes(word)) && (!messageFrom || item.createdAt.slice(0, 10) >= messageFrom) && (!messageTo || item.createdAt.slice(0, 10) <= messageTo) && (messageDirection === 'all' || (messageDirection === 'sent') === outgoing) && (!messageContact || contact?.id === messageContact)
    })
  }, [messages, messageQuery, messageFrom, messageTo, messageDirection, messageContact, user?.id])
  const contactRoles = useMemo(() => [...new Set(contacts.map((contact) => contact.role))].sort(), [contacts])

  const sendMessage = async () => {
    if (!recipientId || subject.trim().length < 2 || !messageBody.trim()) return
    setSending(true); setFeedback('')
    try {
      const payload = new FormData(); payload.append("recipientId", recipientId); payload.append("subject", subject.trim() + " - " + (selectedChild?.name ?? "Family")); payload.append("body", messageBody.trim()); if (messageAttachment) payload.append("attachment", messageAttachment); const response = await messagesAPI.send(payload)
      setMessages((items) => [response.data.data, ...items]); setSubject(''); setMessageBody(''); setMessageAttachment(null); setFeedback('Message sent and saved in your family history.')
    } catch (reason: any) { setFeedback(reason?.response?.data?.message ?? 'The message could not be sent.') }
    finally { setSending(false) }
  }

  const markNotice = async (notice: Notice) => {
    if (notice.isRead) return
    await notificationsAPI.markRead(notice.id)
    setNotices((items) => items.map((item) => item.id === notice.id ? { ...item, isRead: true } : item))
  }

  const titles: Record<string, string> = language === "fr" ? { dashboard: "Tableau de bord familial", performance: "R\u00e9sultats scolaires", grades: "Notes et bulletins", notifications: "Notifications", messages: "Messages de l\u0027ecole", calendar: "Calendrier scolaire", finance: "Finances et EduPay", profile: "Profil familial", settings: "Param\u00e8tres du compte" } : { dashboard: "Family Dashboard", performance: "Academic Performance", grades: "Grades & Reports", notifications: "Notifications", messages: "School Messages", calendar: "School Calendar", finance: "Finance & EduPay", profile: "Family Profile", settings: "Account Settings" }
  const title = segment==='distance-learning' ? tr('Cours à distance et réunions','Distance learning & meetings') : titles[segment] ?? (language === "fr" ? "Portail parent" : "Parent Portal")

  const financialLockCard = <div className="rounded-3xl border border-amber-300 bg-gradient-to-br from-amber-50 to-white p-6 shadow-sm dark:border-amber-700 dark:from-amber-950/45 dark:to-kcs-blue-950">
    <AlertTriangle className="text-amber-600" size={30}/>
    <h2 className="mt-3 text-xl font-bold text-kcs-blue-950 dark:text-white">Suivi académique temporairement réservé</h2>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-300">{academicAccess?.reason ?? 'Le compte financier familial doit être en ordre pour consulter les informations académiques en temps réel.'}</p>
    <div className="mt-4 flex flex-wrap gap-3 text-sm">
      {academicAccess?.balance != null && <span className="rounded-full bg-white px-3 py-1.5 font-bold text-amber-800 dark:bg-kcs-blue-900 dark:text-amber-200">Solde : {new Intl.NumberFormat('fr-CD', { style: 'currency', currency: 'USD' }).format(academicAccess.balance)}</span>}
      {academicAccess?.overdueInstallments != null && <span className="rounded-full bg-white px-3 py-1.5 font-bold text-amber-800 dark:bg-kcs-blue-900 dark:text-amber-200">{academicAccess.overdueInstallments} échéance(s) en retard</span>}
    </div>
    <Link to="/portal/parent/finance" className={button + ' mt-5 inline-flex'}>Voir les détails dans EduPay</Link>
  </div>

  const academics = !resultsReleased ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" role="status"><h3 className="font-bold">{tr('Résultats non publiés par la Super Administration','Results not released by Super Administration')}</h3><p className="mt-2 text-sm">{tr('L’école doit autoriser la consultation des points et documents.','The school must release access to grades and official documents.')}</p></div> : academicLocked ? financialLockCard : (
    <div className="space-y-6">
      <AcademicResultFilters {...resultScope}/><AcademicResultPeriod context={academicSummary}/>
      <SummaryIndicators items={[
 {label:tr('Moyenne vérifiée','Verified average'),value:academicSummary?.average!=null?academicSummary.average+'%':'—',performance:academicSummary?.average??null},
 {label:tr('Présences vérifiées','Verified attendance'),value:academicSummary?.attendanceRate!=null?academicSummary.attendanceRate+'%':tr('Aucune donnée','No data'),tone:academicSummary?.attendanceRate==null?'slate':'violet',percentage:academicSummary?.attendanceRate},
 {label:tr('Notes enregistrées','Recorded grades'),value:String(academicSummary?.publishedGrades??resultGrades.length),tone:'blue'},
]}/>
      <nav className="parent-academic-tabs" aria-label={tr('Rubriques de performance','Performance sections')} role="tablist">{[['results',tr('Résultats','Results')],['reports',tr('Bulletins','Report cards')],['assignments',tr('Travaux','Assignments')],['attendance',tr('Présences','Attendance')],['timetable',tr('Horaire','Timetable')],...(selectedChild?.academicVisibility?.transcripts?[['transcript',tr('Transcript','Transcript')]]:[])].map(([key,label])=><button type="button" key={key} role="tab" id={'parent-academic-'+key} aria-controls="parent-academic-panel" aria-selected={academicSection===key} tabIndex={academicSection===key?0:-1} onKeyDown={event=>{const tabs=Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role=tab]')),i=tabs.indexOf(event.currentTarget),next=event.key==='ArrowRight'?(i+1)%tabs.length:event.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;if(next>=0){event.preventDefault();tabs[next].click();tabs[next].focus()}}} onClick={()=>setAcademicSection(key)}>{label}</button>)}</nav>
      <div id="parent-academic-panel" role="tabpanel" aria-labelledby={'parent-academic-'+academicSection} className="parent-academic-panel">
      {academicSection==='results'&&<div className={card}><GpaIndicator value={academicSummary?.gpa}/>
        <h2 className="mb-4 font-bold text-kcs-blue-900 dark:text-white">{tr('Résultats de ','Grades for ')}{selectedChild?.name}</h2>
        {detailLoading ? empty(tr('Chargement des résultats…','Loading academic records…')) : resultGrades.length === 0 ? empty(tr('Aucune note n’est encore publiée pour cet élève.','No grade has been published for this student yet.')) : <div className="overflow-x-auto"><table className="min-w-[620px] w-full text-sm"><thead><tr className="border-b text-left text-xs uppercase text-gray-400"><th className="pb-3">{tr('Cours','Course')}</th><th className="pb-3">{tr('Période','Period')}</th><th className="pb-3 text-right">{tr('Points','Score')}</th><th className="pb-3 text-right">{tr('Publié le','Published')}</th></tr></thead><tbody>{resultGrades.map((grade) => <tr key={grade.id} className="border-b border-gray-50 dark:border-kcs-blue-800"><td className="py-3 font-semibold dark:text-white">{grade.course?.name ?? grade.course?.code ?? 'Course'}</td><td><AcademicResultPeriodLabel context={grade.period}/></td><td className="text-right font-bold">{grade.score}/{grade.maxScore} (<PerformanceValue value={grade.percentage}/>)</td><td className="text-right">{displayDate(grade.createdAt)}</td></tr>)}</tbody></table></div>}
      </div>}
      {academicSection==='assignments'&&<div className={card}><h2 className="mb-4 font-bold text-kcs-blue-900 dark:text-white">{tr('Travaux','Assignments')}</h2>{assignments.length === 0 ? empty(tr('Aucun travail n’est actuellement lié à cet élève.','No assignment is currently linked to this student.')) : <div className="grid gap-3 md:grid-cols-2">{assignments.map((item) => <div key={item.id} className="rounded-xl bg-gray-50 p-4 dark:bg-kcs-blue-800/30"><p className="font-semibold dark:text-white">{item.assignment?.title ?? 'Assignment'}</p><p className="mt-1 text-sm text-gray-500">{item.assignment?.course?.name ?? 'Course'} · due {displayDate(item.assignment?.dueDate)}</p><p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{item.assignment?.description || 'No additional teacher instructions.'}</p><div className="mt-2 flex flex-wrap gap-2 text-xs font-bold text-kcs-blue-700"><span className="rounded-full bg-kcs-blue-100 px-2 py-1">{item.assignment?.isInteractive?'INTERACTIVE':item.assignment?.type || 'WORK'}</span><span className="rounded-full bg-kcs-blue-100 px-2 py-1">{item.assignment?.cadence?.replace('_',' ') || 'ONE TIME'}</span>{item.assignment?.estimatedMinutes&&<span className="rounded-full bg-kcs-blue-100 px-2 py-1">{item.assignment.estimatedMinutes} min</span>}<span className="rounded-full bg-kcs-blue-100 px-2 py-1">{item.status}</span></div>{item.status==='GRADED'&&item.score!=null&&<div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/30"><div className="flex items-center justify-between gap-3"><strong className="text-emerald-800 dark:text-emerald-200">Verified result</strong><span className="text-lg font-black text-emerald-700">{item.score}/{item.assignment?.maxScore??'—'} · {item.percentage?.toFixed?.(1)??item.percentage??'—'}%</span></div>{item.feedback&&<p className="mt-2 text-sm text-emerald-900 dark:text-emerald-100">{item.feedback}</p>}</div>}{item.status==='SUBMITTED'&&<p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-800 dark:bg-amber-950/30 dark:text-amber-100">Submitted and waiting for the teacher’s final review.</p>}{item.assignment?.resourceUrl&&<a className="mt-3 inline-block text-sm font-bold text-kcs-blue-600 underline" href={item.assignment.resourceUrl} target="_blank" rel="noreferrer">{item.assignment.resourceName||'Open teacher resource'}</a>}</div>)}</div>}</div>}
      {academicSection==='attendance'&&<div className={card}><h2 className="mb-4 font-bold dark:text-white">{tr('Historique des présences vérifiées','Verified attendance history')}</h2>{attendance.length === 0 ? empty(tr('Aucune présence n’est encore enregistrée.','No attendance record has been entered yet.')) : <div className="space-y-2">{attendance.slice(0,12).map((record) => <div key={record.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 p-3 text-sm dark:bg-kcs-blue-800/30"><span><strong className="dark:text-white">{displayDate(record.date)}</strong><span className="block text-xs text-gray-500">{record.subject || record.className}{record.period ? ' · ' + record.period : ''}</span></span><span className="rounded-full bg-kcs-blue-100 px-3 py-1 text-xs font-bold text-kcs-blue-700">{record.status}</span></div>)}</div>}</div>}
      {academicSection==='timetable'&&<section className={card+' min-w-0'} data-parent-published-timetable aria-labelledby="parent-timetable-title"><h2 id="parent-timetable-title" className="mb-4 flex items-center gap-2 font-bold text-kcs-blue-950 dark:text-white"><Calendar size={19} className="text-sky-600 dark:text-sky-300"/>{tr('Emploi du temps publié','Published timetable')}</h2>{detailLoading?<p className="rounded-xl p-4 text-sm text-slate-600 dark:text-slate-300" role="status">{tr('Chargement de l’emploi du temps de votre enfant…','Loading your child’s timetable…')}</p>:<TimetableStudio key={selectedChild?.localProfileId||selectedChild?.id} entries={timetable.map((slot,index)=>({id:slot.id||String(index),day:slot.day,startTime:slot.startTime,endTime:slot.endTime,room:slot.room,courseName:slot.course?.name||tr('Cours programmé','Scheduled class'),courseCode:slot.course?.code,teacher:slot.teacher}))} language={language} audience="parent"/>}</section>}
      {academicSection==='transcript'&&selectedChild?.academicVisibility?.transcripts&&<OfficialTranscriptPanel studentId={selectedChild?.localProfileId ?? selectedChild?.id} />}{academicSection==='reports'&&selectedChild?.academicVisibility?.reportCards&&<ReleasedReportCardsPanel key={resultScope.key} cards={resultCards}/>}
      </div>
    </div>
  )

  const content = segment === 'distance-learning' ? <RemoteLearningWorkspace familyView={<ParentRemotePresence studentId={selectedChild?.localProfileId} studentName={selectedChild?.name}/>}/> : segment === 'assignments' ? <FamilyHomeworkCalendar studentId={selectedChild?.localProfileId} studentName={selectedChild?.name}/> : segment === 'settings' ? <AccountSettingsPanel roleLabel="Parent account" /> : segment === 'performance' || segment === 'grades' ? academics : segment === 'notifications' ? <ParentNotificationsPanel notices={notices} onChange={setNotices} /> : segment === 'messages' ? (
    <div className="grid gap-6 xl:grid-cols-2"><div className={card}><h2 className="mb-4 font-bold text-kcs-blue-900 dark:text-white">Conversation history</h2><div className="mb-4 grid gap-2 sm:grid-cols-2"><input className={field+" sm:col-span-2"} value={messageQuery} onChange={e=>setMessageQuery(e.target.value)} placeholder="Sujet, contenu, nom ou rôle…"/><label className="text-xs text-gray-500">Du<input type="date" className={field+" mt-1"} value={messageFrom} onChange={e=>setMessageFrom(e.target.value)}/></label><label className="text-xs text-gray-500">Au<input type="date" min={messageFrom||undefined} className={field+" mt-1"} value={messageTo} onChange={e=>setMessageTo(e.target.value)}/></label><select className={field} value={messageDirection} onChange={e=>setMessageDirection(e.target.value)}><option value="all">Tous les échanges</option><option value="received">Reçus</option><option value="sent">Envoyés</option></select><select className={field} value={messageContact} onChange={e=>setMessageContact(e.target.value)}><option value="">Tous les correspondants</option>{contacts.map(c=><option key={c.id} value={c.id}>{personLabel(c)}</option>)}</select></div>{filteredMessages.length === 0 ? empty('Aucun message ne correspond à ces critères.') : <div className="max-h-[62vh] space-y-3 overflow-y-auto">{filteredMessages.map((item) => <div key={item.id} className="rounded-xl bg-gray-50 p-4 dark:bg-kcs-blue-800/30"><div className="flex justify-between gap-3"><p className="font-semibold dark:text-white">{item.subject}</p><span className="text-xs text-gray-400">{displayDate(item.createdAt)}</span></div><p className="mt-1 text-xs font-semibold text-kcs-blue-600">{item.senderId === user?.id ? `To ${personLabel(item.recipient)}` : `From ${personLabel(item.sender)}`}</p><p className="mt-2 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">{item.body}</p><MessageAttachment message={item} compact/>{item.senderId!==user?.id&&item.sender?.id&&<button type="button" onClick={()=>{setRecipientId(item.sender!.id);setRecipientRole(item.sender!.role);setSubject('Re: '+item.subject);setMessageBody('');setFeedback('Réponse préparée pour '+personLabel(item.sender))}} className="mt-3 rounded-lg bg-kcs-blue-700 px-3 py-2 text-xs font-bold text-white">Répondre dans Nexus</button>}</div>)}</div>}</div><div className={card}><div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-kcs-blue-900 dark:border-sky-700 dark:bg-kcs-blue-800 dark:text-white"><b>Canal direct Parent – Super Administration</b><p className="mt-1 text-xs">Chaque message et chaque réponse restent enregistrés dans votre historique sécurisé Nexus.</p></div><h2 className="mb-4 font-bold text-kcs-blue-900 dark:text-white">Write to the school</h2><div className="space-y-3"><select className={field} value={recipientRole} onChange={(event) => { setRecipientRole(event.target.value); setRecipientId("") }}><option value="">All school services and roles</option>{contactRoles.map((role) => <option key={role} value={role}>{role === "ADMIN" ? (language === "fr" ? "Direction et administrateurs" : "Leadership and administrators") : role === "STAFF" ? (language === "fr" ? "Personnel administratif" : "Administrative staff") : role === "TEACHER" ? (language === "fr" ? "Enseignants" : "Teachers") : role}</option>)}</select><select className={field} value={recipientId} onChange={(event) => setRecipientId(event.target.value)}><option value="">Select an authorized contact</option>{contacts.filter((contact) => !recipientRole || contact.role === recipientRole).map((contact) => <option key={contact.id} value={contact.id}>{personName(contact)} — {contactRoleLabel(contact, language)}</option>)}</select><input className={field} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject" maxLength={160}/><textarea className={`${field} min-h-36`} value={messageBody} onChange={(event) => setMessageBody(event.target.value)} placeholder={`Message regarding ${selectedChild?.name ?? 'your family'}`} maxLength={10000}/><label className="flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-kcs-blue-300 p-3 text-sm font-semibold dark:text-sky-200">{messageAttachment?.name || (language === "fr" ? "Joindre un audio, une vidéo, une image ou un document" : "Attach audio, video, image or document")}<input type="file" className="sr-only" accept="image/*,audio/*,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv" onChange={(event)=>{const file=event.target.files?.[0]||null;if(file&&file.size>25*1024*1024){setFeedback(language === "fr" ? "Le fichier ne doit pas dépasser 25 Mo." : "The file must not exceed 25 MB.");return}setMessageAttachment(file)}}/></label><AudioRecorder language={language} disabled={sending} onRecorded={setMessageAttachment}/><button className={`${button} w-full`} disabled={sending || !recipientId || subject.trim().length < 2 || !messageBody.trim()} onClick={() => void sendMessage()}>{sending ? 'Sending…' : 'Send securely'}</button>{feedback && <p className="rounded-xl bg-kcs-blue-50 p-3 text-sm text-kcs-blue-800 dark:bg-kcs-blue-800 dark:text-white">{feedback}</p>}</div></div></div>
  ) : segment === 'calendar' ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{upcoming.length === 0 ? empty('No upcoming school event has been published.') : upcoming.map((event) => <div key={event.id} className={card}><p className="text-xs font-bold uppercase text-kcs-blue-600">{event.type}</p><h2 className="mt-2 font-bold dark:text-white">{event.title}</h2><p className="mt-2 text-sm text-gray-500">{displayDate(event.startDate)} · {event.location}</p><p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{event.description}</p><button className={`${button} mt-4 w-full`} onClick={() => downloadCalendarEvent(event)}>Add to my calendar</button></div>)}</div>
  : segment === 'finance' ? <ParentFinancePanel />
  : segment === 'profile' ? <div className="grid gap-6 xl:grid-cols-2"><div className={card}><div className="flex items-center gap-4"><div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-kcs-blue-100 text-xl font-bold text-kcs-blue-700">{user?.firstName?.[0]}{user?.lastName?.[0]}</div><div><h2 className="text-2xl font-bold dark:text-white">{parentDisplayName}</h2><p className="text-sm text-gray-500">Authorized family account</p></div></div><div className="mt-5 space-y-2 text-sm"><a className="flex items-center gap-2 text-kcs-blue-700 dark:text-kcs-blue-300" href={`mailto:${user?.email}`}><Mail size={16}/>{user?.email}</a>{user?.phone && <a className="flex items-center gap-2 text-kcs-blue-700 dark:text-kcs-blue-300" href={`tel:${user.phone}`}><Phone size={16}/>{user.phone}</a>}</div></div><div className={card}><h2 className="mb-4 font-bold dark:text-white">Children linked to this account</h2><div className="space-y-3">{children.map((child) => <button key={child.id} onClick={() => setSelectedId(child.id)} className="flex w-full items-center justify-between rounded-xl bg-gray-50 p-4 text-left dark:bg-kcs-blue-800/30"><span><strong className="block dark:text-white" data-no-translate>{child.name}</strong><span className="text-sm text-gray-500">{child.grade} · {child.studentNumber}</span></span><CheckCircle2 className="text-green-500" size={20}/></button>)}</div></div></div>
  : <><SchoolAnnouncements/><ParentFamilyOverview periodControls={<AcademicResultFilters {...resultScope}/>} academicPeriod={academicSummary} loading={detailLoading||resultScope.loading} language={language} childName={selectedChild?.name||''} grade={selectedChild?.grade||''} childrenCount={children.length} average={academicSummary?.average??null} attendanceRate={academicSummary?.attendanceRate??null} overdue={academicSummary?.overdueAssignments??0} grades={resultGrades} notices={notices} events={upcoming} formatDate={displayDate} onReadNotice={id=>{const notice=notices.find(item=>item.id===id);if(notice)void markNotice(notice)}}/></>

  const overviewDescription = language === 'fr' ? 'Une vue familiale sécurisée des résultats, présences, finances et communications scolaires.' : 'A secure family view of academics, attendance, finance, and school communications.'

  return <div className="portal-shell parent-portal-shell flex min-h-screen bg-sky-50 dark:bg-kcs-blue-950"><PortalSidebar badges={{ '/portal/parent/messages': unreadMessages }}/><main data-portal-workspace={`parent-${segment}`} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"><div className="portal-dashboard-topbar sticky top-0 z-20 border-b px-4 py-3 backdrop-blur-2xl sm:px-6 sm:py-4"><div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div className="min-w-0"><h1 className="portal-dashboard-title font-display text-xl font-bold leading-tight sm:text-2xl">{getLocalizedGreeting(language)}{user?.firstName ? `, ${user.firstName}` : ''}</h1><p className="mt-1 text-sm font-medium text-kcs-blue-700 dark:text-kcs-blue-100">{getLocalizedPortalDate(language)} - {overviewDescription}</p></div>{children.length > 0 && <ParentChildPicker children={children} selectedId={selectedChild?.id||''} onChange={setSelectedId} language={language}/>}</div></div><div className="w-full max-w-none p-4 sm:p-6 lg:p-8"><PublishedCalendarStrip/>{segment !== 'dashboard' && <PortalWorkspaceHeading title={title} audience="parent"/>}{error && <p className="mb-5 rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p>}{!loading && academicAccess?.exempt && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-200">Accès académique autorisé selon la politique institutionnelle.</p>}{!loading && academicLocked && segment === 'dashboard' ? <div className="mb-6">{financialLockCard}</div> : null}{segment==='distance-learning' ? content : loading ? <div className={card}><div className="flex items-center gap-3 text-gray-500"><Clock className="animate-spin" size={20}/>{tr('Chargement de votre espace familial sécurisé…','Loading the secure family workspace…')}</div></div> : childError ? <div className={card} role="alert"><h2 className="text-xl font-bold dark:text-white">{tr('Chargement interrompu','Loading interrupted')}</h2><p className="mt-2 text-sm text-gray-500">{childError}</p><button className="mt-4 rounded-xl bg-kcs-blue-700 px-4 py-2 font-semibold text-white" onClick={()=>setChildAttempt(v=>v+1)}>{tr('Réessayer','Retry')}</button></div> : children.length === 0 ? <div className={card}><UserRound className="text-kcs-blue-500"/><h2 className="mt-3 text-xl font-bold dark:text-white">{tr('Aucun enfant n’est lié à ce compte parent','No child is linked to this parent account')}</h2><p className="mt-2 text-sm text-gray-500">{tr('Veuillez contacter le secrétariat. Les liens familiaux non vérifiés ne sont jamais déduits ni affichés.','Please contact the school registry. The portal does not infer or expose unverified family links.')}</p></div> : content}<div className="mt-8"><SuggestionBox/></div></div></main></div>
}
