import TranscriptReceiptStatus from './TranscriptReceiptStatus'
import {consultationPeriod,hasReportCardResults} from '@/utils/reportCardConsultation'
import {useAcademicCycleSelection} from '@/hooks/useAcademicCycleSelection'
import AcademicCycleNotice from '@/components/shared/AcademicCycleNotice'
import ReportCardReceiptStatus from './ReportCardReceiptStatus'
import CertificateDeliveryDialog from './CertificateDeliveryDialog'
import ReportCardWorkflowBoard, { reportCardQueue, reportCardClass, type ReportQueue } from './ReportCardWorkflowBoard'
import { ACADEMIC_REPORT_PERIODS, academicPeriodLabel, reportPeriodIncludesSource, reportStatusLabel } from '@/constants/academicPeriods'
import ReportCardDeliveryToolbar from './ReportCardDeliveryToolbar'
import ReportCardAnalyticsPanel from '@/components/shared/ReportCardAnalyticsPanel'
import { useAcademicPeriodAccess, isAcademicPeriodReadOnly } from '@/hooks/useAcademicPeriodAccess'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Download, Edit3, FileCheck2, FilterX, History, Loader2, Printer, RefreshCw, Search, Send, ShieldCheck, Upload, X } from 'lucide-react'
import { academicRecordsAPI } from '@/services/api'
import { printOfficialTranscript } from '@/utils/officialTranscriptPrint'
import { printOfficialReportCard, courseDisplayName, type PrintableReportCard } from '@/utils/officialReportCardPrint'
import { SCHOOL_LEVELS, normalizeSchoolLevel } from '@/constants/schoolLevels'
import { compareClassLabels } from '@/utils/classLabels'
import ReportCardDeliveryDialog from './ReportCardDeliveryDialog'
import { useAuthStore } from '@/store/authStore'
import { useUIStore } from '@/store/uiStore'

type Grade = {
  id: string
  percentage: number
  letterGrade: string
  cycle: { academicYear: string; term: string; status: string }
  student: { user: { firstName: string; lastName: string }; studentNumber: string }
  course: { name: string; code: string; teacher: { user: { firstName: string; lastName: string } } }
}

type Card = PrintableReportCard & {
  approvedAt?: string
  student: PrintableReportCard['student'] & { id: string; transcriptVisible: boolean; parentLinks?: Array<{ parentId: string; parent: { id: string; firstName: string; middleName?: string | null; lastName: string; email?: string | null; phone?: string | null } }> }
}

type EditorialForm = {
  teacherComment: string
  conduct: string
  average: number
  attendanceSummary: NonNullable<PrintableReportCard['attendanceSummary']> | null
  subjects: Array<{ courseId: string; courseName: string; courseCode: string; credits: number; percentage: number }>
}
type ReportCardOfficialSettings = { principalName: string; signatureImage: string; officialSealImage: string }

type Transcript = {
  student: { id?: string; name: string; studentNumber: string; grade: string; photoUrl?: string | null }
  rows: Array<{ id: string; percentage: number; letterGrade: string; credits: number; cycle: { academicYear: string; term: string }; course: { name: string; code: string } }>
  summary: { credits: number; cumulativeGpa: number | null; officialRecords: number }
  generatedAt?: string
  dataPolicy: string
}

type RegistryStudent = {
  id: string
  studentNumber?: string
  grade?: string
  section?: string
  status?: string
  officialAvatar?: string | null
  user?: { firstName?: string; middleName?: string | null; lastName?: string; avatar?: string | null }
}

const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const studentName = (student: RegistryStudent) => [student.user?.lastName, student.user?.middleName, student.user?.firstName].filter(Boolean).join(' ') || student.studentNumber || 'Unnamed student'
const cardStudentName = (card: Card) => [card.student.user.lastName, card.student.user.middleName, card.student.user.firstName].filter(Boolean).join(' ')
const validSection = (value: unknown) => {
  const section = String(value ?? '').trim().replace(/\s+/g, ' ')
  return section && !normalizeSchoolLevel(section) ? section : ''
}
const inputClass = 'w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-sm text-kcs-blue-950 outline-none focus:border-kcs-blue-500 focus:ring-2 focus:ring-sky-200 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white dark:placeholder:text-slate-400'

const recordCacheKey = (year = '2026-2027') => 'kcs-academic-records-cache-v3:' + useAuthStore.getState().user?.id + ':' + year
const transcriptCacheKey = (studentId: string) => 'kcs-transcript-cache-v3:' + useAuthStore.getState().user?.id + ':' + studentId
const readRecordCache = (year?: string) => {
  try { return JSON.parse(sessionStorage.getItem(recordCacheKey(year)) || '{}') as { grades?: Grade[]; cards?: Card[]; registry?: RegistryStudent[]; savedAt?: string } }
  catch { return {} }
}

export default function AcademicRecordsControlCenterV2({ view = 'transcripts', readOnly=false, consultationRole='Principal' }: { view?: 'transcripts' | 'report-cards'; readOnly?:boolean; consultationRole?:'Principal'|'ST' }) {
  const language = useUIStore((state) => state.language)
  const tr = (fr: string, en: string) => language === 'fr' ? fr : en
  const cycleSelection=useAcademicCycleSelection()
  const {year:academicYear,setYear:setAcademicYear,term,setTerm}=cycleSelection
  const consultationDefault=useRef('')
  const selectedTermRef=useRef(term);selectedTermRef.current=term
  const [includeEmptyDrafts,setIncludeEmptyDrafts]=useState(false)


  const { access: periodAccess } = useAcademicPeriodAccess()
  const cardReadOnly = (card: Card) => isAcademicPeriodReadOnly(periodAccess, card.term.split(' · ')[0], card.term.split(' · ').slice(1).join(' · '))
  const [grades, setGrades] = useState<Grade[]>(() => readRecordCache().grades ?? [])
  const [cards, setCards] = useState<Card[]>(() => readRecordCache().cards ?? [])
  const [registry, setRegistry] = useState<RegistryStudent[]>(() => readRecordCache().registry ?? [])
  const [cacheSavedAt, setCacheSavedAt] = useState(() => readRecordCache().savedAt ?? '')
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [transcriptDeliveryOpen, setTranscriptDeliveryOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [studentQuery, setStudentQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState('ALL')
  const [sectionFilter, setSectionFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [cardQuery, setCardQuery] = useState('')
  const [cardGradeFilter, setCardGradeFilter] = useState('ALL')
  const [cardSectionFilter, setCardSectionFilter] = useState('ALL')
  const [cardQueue, setCardQueue] = useState<ReportQueue>('ALL')
  const [transcriptLoadingId, setTranscriptLoadingId] = useState('')
  const [transcriptPrinting, setTranscriptPrinting] = useState(false)
  const [reportPrintingId, setReportPrintingId] = useState('')
  const [legacyFile, setLegacyFile] = useState<File | null>(null)
  const [legacyBusy, setLegacyBusy] = useState(false)
  const [legacyConfirmation, setLegacyConfirmation] = useState('')
  const [editingCard, setEditingCard] = useState<Card | null>(null)
  const [editorialError, setEditorialError] = useState('')
  const [editorialForm, setEditorialForm] = useState<EditorialForm>({ teacherComment: '', conduct: '', average: 0, attendanceSummary: null, subjects: [] })
  const deliveryIntentRef = useRef<{signature:string;requestId:string}|null>(null)
  const deliveryInFlightRef = useRef(false)
  const [selectedParents, setSelectedParents] = useState<Record<string, string[]>>({})
  const [deliveryBusy, setDeliveryBusy] = useState(false)
  const [deliveryProgress, setDeliveryProgress] = useState('')
  const [deliveryOpen, setDeliveryOpen] = useState(false)
  const [deliveryCardId, setDeliveryCardId] = useState('')
  const [deliveryReview, setDeliveryReview] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(50)
  const loadRequestRef = useRef(0)
  const [officialSettings, setOfficialSettings] = useState<ReportCardOfficialSettings>({ principalName: '', signatureImage: '', officialSealImage: '' })
  const [officialSettingsBusy, setOfficialSettingsBusy] = useState(false)
  const signatureInput = useRef<HTMLInputElement>(null)
  const sealInput = useRef<HTMLInputElement>(null)
  const showTranscripts = view === 'transcripts'

  const load = async () => {
    const requestId = ++loadRequestRef.current
    setBusy(true)
    const tasks: Array<Promise<void>> = []
    const failures: unknown[] = []
    const store = (field: 'grades' | 'cards' | 'registry', data: unknown) => {
      if (requestId !== loadRequestRef.current) return
      if (field === 'grades') setGrades(data as Grade[])
      if (field === 'cards') {
        setCards(data as Card[])
        if(readOnly&&consultationDefault.current!==academicYear){
          const available=consultationPeriod(data as Card[],academicYear,selectedTermRef.current)
          if(available){consultationDefault.current=academicYear;setTerm(available)}
        }
      }
      if (field === 'registry') setRegistry(data as RegistryStudent[])
      const savedAt = new Date().toISOString()
      try { sessionStorage.setItem(recordCacheKey(academicYear), JSON.stringify({ ...readRecordCache(academicYear), [field]: data, savedAt })) } catch { /* Live results remain visible if this browser cannot cache them. */ }
      setCacheSavedAt(savedAt)
    }
    const request = (field: 'grades' | 'cards' | 'registry', operation: Promise<any>) => {
      tasks.push(operation.then(response => store(field, response.data?.data ?? [])).catch(error => { failures.push(error) }))
    }
    if (showTranscripts) request('registry', academicRecordsAPI.studentRegistry())
    else {
      request('cards', academicRecordsAPI.reportCards({ academicYear }))
      request('grades', academicRecordsAPI.review({ academicYear }))
    }
    await Promise.all(tasks)
    if (requestId !== loadRequestRef.current) return
    setBusy(false)
    setNotice(failures.length ? tr('Une partie des données est temporairement indisponible. Les résultats reçus et la dernière copie de cette année restent visibles. Actualisez pour réessayer.', 'Some data is temporarily unavailable. Received results and the last copy for this school year remain visible. Refresh to retry.') : '')
  }

  useEffect(() => {
    const cached = readRecordCache(academicYear)
    setCards(cached.cards ?? []); setGrades(cached.grades ?? [])
    void load()
    return () => { loadRequestRef.current++ }
  }, [showTranscripts, academicYear])
  useEffect(() => { setVisibleLimit(50) }, [studentQuery, gradeFilter, sectionFilter, statusFilter, cardQuery, cardGradeFilter, cardSectionFilter, cardQueue, term])
  useEffect(() => {
    if (showTranscripts || readOnly) return
    academicRecordsAPI.reportCardOfficialSettings().then((response) => {
      setOfficialSettings({ principalName: response.data?.data?.principalName ?? '', signatureImage: response.data?.data?.signatureImage ?? '', officialSealImage: response.data?.data?.officialSealImage ?? '' })
    }).catch(() => setNotice(tr('Les paramètres de signature officielle n’ont pas pu être chargés.', 'Official signature settings could not be loaded.')))
  }, [showTranscripts,readOnly])

  const matching = useMemo(() => {
    return grades.filter((item) => {
      return item.cycle.academicYear === academicYear && reportPeriodIncludesSource(term, item.cycle.term)
    })
  }, [academicYear, grades, term])

  const gradeOptions = SCHOOL_LEVELS
  const sectionOptions = useMemo(() => Array.from(new Set(['A', 'B', 'C', ...registry.filter((student) => gradeFilter === 'ALL' || normalizeSchoolLevel(student.grade) === gradeFilter).map((student) => validSection(student.section)).filter(Boolean)])).sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })), [gradeFilter, registry])
  const statusOptions = useMemo(() => Array.from(new Set(registry.map((student) => student.status).filter(Boolean) as string[])).sort(), [registry])

  const visibleRegistry = useMemo(() => {
    const tokens = normalize(studentQuery).split(/\s+/).filter(Boolean)
    return registry.filter((student) => {
      if (gradeFilter !== 'ALL' && normalizeSchoolLevel(student.grade) !== gradeFilter) return false
      if (sectionFilter !== 'ALL' && validSection(student.section) !== sectionFilter) return false
      if (statusFilter !== 'ALL' && normalize(student.status) !== normalize(statusFilter)) return false
      const haystack = normalize([studentName(student), student.studentNumber, student.grade, student.section, student.status].filter(Boolean).join(' '))
      return tokens.every((token) => haystack.includes(token))
    }).sort((left, right) => compareClassLabels(String(left.grade ?? ''), String(right.grade ?? '')) || validSection(left.section).localeCompare(validSection(right.section), 'en', { numeric: true, sensitivity: 'base' }) || studentName(left).localeCompare(studentName(right), 'en', { sensitivity: 'base' }))
  }, [gradeFilter, registry, sectionFilter, statusFilter, studentQuery])

  const periodCards = useMemo(() => cards.filter(card => (!readOnly||includeEmptyDrafts||hasReportCardResults(card)) && card.term.startsWith(academicYear + ' · ') && normalize(card.term.split(' · ').slice(1).join(' · ')).replace(/trimester/g, 'quarter') === normalize(term).replace(/trimester/g, 'quarter')), [cards, academicYear, term,readOnly,includeEmptyDrafts])
  const visibleCards = useMemo(() => {
    const tokens = normalize(cardQuery).split(/\s+/).filter(Boolean)
    return periodCards.filter(card => {
      if (cardGradeFilter !== 'ALL' && normalizeSchoolLevel(card.student.grade) !== cardGradeFilter) return false
      if (cardSectionFilter !== 'ALL' && card.student.section !== cardSectionFilter) return false
      if (cardQueue !== 'ALL' && reportCardQueue(card) !== cardQueue) return false
      const haystack = normalize([cardStudentName(card), card.student.studentNumber, card.student.grade, card.student.section, card.term, card.publicationStatus].filter(Boolean).join(' '))
      return tokens.every(token => haystack.includes(token))
    }).sort((a, b) => SCHOOL_LEVELS.indexOf(normalizeSchoolLevel(a.student.grade)!) - SCHOOL_LEVELS.indexOf(normalizeSchoolLevel(b.student.grade)!) || String(a.student.section || '').localeCompare(String(b.student.section || '')) || cardStudentName(a).localeCompare(cardStudentName(b), language, { sensitivity: 'base' }))
  }, [periodCards, cardGradeFilter, cardSectionFilter, cardQueue, cardQuery, language])
  const prepareReadyDelivery = () => {
    const ready = periodCards.filter(card => reportCardQueue(card) === 'READY' && (cardGradeFilter === 'ALL' || normalizeSchoolLevel(card.student.grade) === cardGradeFilter) && (cardSectionFilter === 'ALL' || card.student.section === cardSectionFilter))
    setSelectedParents(Object.fromEntries(ready.map(card => [card.id, (card.student.parentLinks ?? []).filter(link => link.parent.email?.trim()).map(link => link.parent.id)])))
    setDeliveryCardId(''); setDeliveryReview(false); setDeliveryOpen(true)
  }

  const finalStudentCount = new Set(matching.map((item) => item.student.studentNumber)).size
  const courseCount = new Set(matching.map((item) => item.course.code)).size

  const resetSearch = () => {
    setStudentQuery('')
    setGradeFilter('ALL')
    setSectionFilter('ALL')
    setStatusFilter('ALL')
  }

  const approve = async (id: string) => {
    setBusy(true)
    try {
      await academicRecordsAPI.approveReportCard(id)
      setNotice(tr('Bulletin approuvé ; les notes officielles ont été figées pour le relevé.', 'Report card approved; official grades were frozen for the transcript.'))
      await load()
    } catch (error: any) {
      setNotice(error?.response?.data?.message ?? tr('L’approbation a échoué.', 'Approval failed.'))
    } finally {
      setBusy(false)
    }
  }

  const publish = async (id: string) => {
    setBusy(true)
    try {
      await academicRecordsAPI.publishReportCard(id)
      setNotice(tr('Le bulletin approuvé a été publié dans les portails de l’élève et du parent.', 'Approved report card published to the student and parent portals.'))
      await load()
    } catch (error: any) {
      setNotice(error?.response?.data?.message ?? tr('La publication a échoué.', 'Publication failed.'))
    } finally {
      setBusy(false)
    }
  }

  const openEditorial = (card: Card) => {
    if (cardReadOnly(card)) return setNotice(tr('Cette période est clôturée. Le bulletin est en lecture seule.', 'This academic period is closed. The report card is read-only.'))
    setEditorialError('')
    setEditingCard(card)
    setEditorialForm({
      teacherComment: card.teacherComment ?? '', conduct: card.conduct ?? '', average: card.average,
      attendanceSummary: card.attendanceSummary ? {
        total: card.attendanceSummary.total ?? 0, present: card.attendanceSummary.present ?? 0, absent: card.attendanceSummary.absent ?? 0,
        late: card.attendanceSummary.late ?? 0, excused: card.attendanceSummary.excused ?? 0, sick: card.attendanceSummary.sick ?? 0,
        suspended: card.attendanceSummary.suspended ?? 0, attendanceRate: card.attendanceSummary.attendanceRate ?? null,
      } : null,
      subjects: (card.subjects ?? []).map((subject) => ({ courseId: subject.courseId || subject.id, courseName: subject.course.name, courseCode: subject.course.code, credits: subject.course.credits ?? 1, percentage: subject.percentage })),
    })
  }

  const attendanceLabels = { present: tr('Présences sans retard','Present on time'), late: tr('Présences en retard','Late arrivals'), absent: tr('Absences non justifiées','Unexcused absences'), excused: tr('Absences excusées','Excused absences'), sick: tr('Absences pour maladie','Sick absences'), suspended: tr('Jours de suspension','Suspension days') }
  const changeAttendance = (field: keyof typeof attendanceLabels, value: number) => setEditorialForm(current => {
    if (!current.attendanceSummary) return current
    const previous = current.attendanceSummary
    const unexcused = Math.max(0, previous.absent - previous.excused - previous.sick - previous.suspended)
    const next = { ...previous, [field]: Math.min(1000, Math.max(0, Math.trunc(value || 0))) }
    next.absent = (field === 'absent' ? next.absent : unexcused) + next.excused + next.sick + next.suspended
    next.total = next.present + next.late + next.absent
    next.attendanceRate = next.total ? Number(((next.present + next.late) / next.total * 100).toFixed(1)) : null
    return { ...current, attendanceSummary: next }
  })

  const computedEditorialAverage = useMemo(() => {
    const visible = editorialForm.subjects.filter((item) => Number.isFinite(item.percentage))
    if (!visible.length) return Number(editorialForm.average.toFixed(2))
    const weight = visible.reduce((sum, item) => sum + Math.max(1, item.credits || 1), 0)
    return Number((visible.reduce((sum, item) => sum + item.percentage * Math.max(1, item.credits || 1), 0) / weight).toFixed(2))
  }, [editorialForm.average, editorialForm.subjects])

  const readOfficialImage = (kind: 'signatureImage' | 'officialSealImage', file?: File) => {
    if (!file) return
    const max = kind === 'signatureImage' ? 600 * 1024 : 1000 * 1024
    if (!['image/png', 'image/webp'].includes(file.type) || file.size > max) {
      setNotice(tr('Utilisez une image PNG ou WebP, de 600 Ko maximum pour la signature et 1 Mo pour le sceau.', 'Use a PNG or WebP image, up to 600 KB for the signature and 1 MB for the seal.'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => setOfficialSettings((current) => ({ ...current, [kind]: String(reader.result ?? '') }))
    reader.readAsDataURL(file)
  }

  const saveOfficialSettings = async () => {
    if (officialSettings.principalName.trim().length < 2) return setNotice(tr('Saisissez le nom officiel du principal avant l’enregistrement.', 'Enter the principal’s official name before saving.'))
    setOfficialSettingsBusy(true)
    try {
      const response = await academicRecordsAPI.saveReportCardOfficialSettings({ ...officialSettings, principalName: officialSettings.principalName.trim() })
      setOfficialSettings(response.data.data)
      setNotice(tr('Le nom du principal, la signature et le sceau sont enregistrés pour les prochains bulletins.', 'Principal name, signature, and seal are saved for future report cards.'))
    } catch (error: any) { setNotice(error?.response?.data?.message ?? tr('Les éléments officiels n’ont pas pu être enregistrés.', 'Official document assets could not be saved.')) }
    finally { setOfficialSettingsBusy(false) }
  }

  const saveEditorial = async (mode: 'draft' | 'ready' | 'parents' = 'draft') => {
    const chooseParents = mode === 'parents'
    const markReady = mode !== 'draft'
    if (!editingCard) return
    setEditorialError('')
    setBusy(true)
    try {
      await academicRecordsAPI.updateReportCardEditorial(editingCard.id, { ...editorialForm, average: computedEditorialAverage, subjects: editorialForm.subjects.map(({ courseId, courseName, percentage }) => ({ courseId, courseName: courseName.trim(), percentage })) }, markReady)
      setNotice(tr('Toutes les corrections du bulletin ont été enregistrées dans la piste d’audit. Un bulletin déjà approuvé est rouvert pour une nouvelle approbation avant publication.', 'All report-card corrections were saved in the audit trail. A previously approved card is reopened for reapproval before publication.'))
      if (markReady) await academicRecordsAPI.approveReportCard(editingCard.id, true)
      const savedCardId = editingCard.id
      const savedGrade = normalizeSchoolLevel(editingCard.student.grade) || 'ALL'
      const savedSection = editingCard.student.section || 'ALL'
      setEditingCard(null)
      await load()
      if (mode === 'ready') { setCardGradeFilter(savedGrade); setCardSectionFilter(savedSection); setCardQueue('READY'); setNotice(tr('Bulletin corrigé et approuvé, classé dans « Prêts à envoyer ».', 'Report card corrected, approved and filed under “Ready to send”.')) }
      if (chooseParents) {
        setNotice(tr('Bulletin enregistré et approuvé. Choisissez maintenant ses parents destinataires.', 'Report card saved and approved. Choose its parent recipients now.'))
        setSelectedParents({})
        setDeliveryCardId(savedCardId)
        setDeliveryReview(false)
        setDeliveryOpen(true)
      }
    } catch (error: any) {
      const message = error?.response?.data?.message ?? tr('La modification du bulletin a échoué.', 'Report-card editing failed.')
      setEditorialError(message)
      setNotice(message)
    } finally { setBusy(false) }
  }

  const toggleParent = (cardId: string, parentId: string) => setSelectedParents((current) => {
    const selected = new Set(current[cardId] ?? [])
    selected.has(parentId) ? selected.delete(parentId) : selected.add(parentId)
    return { ...current, [cardId]: [...selected] }
  })


  const deliverSelected = async (approvePending = false, deliveryLanguage: 'fr' | 'en' = language === 'fr' ? 'fr' : 'en') => {
    if (deliveryInFlightRef.current) return
    const deliveries = cards.flatMap((card) => (selectedParents[card.id]?.length ?? 0) ? [{ reportCardId: card.id, parentIds: [...selectedParents[card.id]].sort() }] : []).sort((left,right)=>left.reportCardId.localeCompare(right.reportCardId))
    if (!deliveries.length) return setNotice(tr('Sélectionnez au moins un parent lié à un bulletin approuvé.', 'Select at least one parent linked to an approved report card.'))
    const awaitingApproval = cards.filter(card => selectedParents[card.id]?.length && !['APPROVED', 'POSTED_TO_PORTAL', 'EMAILED'].includes(card.publicationStatus))
    if (awaitingApproval.length && !approvePending) { setDeliveryCardId(''); setDeliveryReview(true); setDeliveryOpen(true); return }
    deliveryInFlightRef.current = true
    setDeliveryBusy(true)
    const signature=JSON.stringify({deliveries,language:deliveryLanguage})
    if(deliveryIntentRef.current?.signature!==signature)deliveryIntentRef.current={signature,requestId:crypto.randomUUID()}
    try {
      for (const card of awaitingApproval) {
        setDeliveryProgress(tr('Approbation du bulletin ', 'Approving report card ') + cardStudentName(card))
        await academicRecordsAPI.approveReportCard(card.id, true)
      }
      let reportCards = 0, recipients = 0
      const batches = Math.ceil(deliveries.length / 100)
      for (let start = 0; start < deliveries.length; start += 100) {
        setDeliveryProgress(tr('Envoi du lot ', 'Sending batch ') + (Math.floor(start / 100) + 1) + ' / ' + batches)
        const response = await academicRecordsAPI.deliverReportCards(deliveries.slice(start, start + 100), deliveryLanguage, deliveryIntentRef.current!.requestId + '-' + start)
        reportCards += response.data.data.reportCards
        recipients += response.data.data.recipients
      }
      setNotice(language === 'fr' ? `${reportCards} bulletin(s) publié(s) et ${recipients} livraison(s) parent placée(s) dans la file sécurisée.` : `${reportCards} report card(s) published and ${recipients} parent delivery item(s) safely queued.`)
      deliveryIntentRef.current=null
      setSelectedParents({})
      setDeliveryOpen(false)
      await load()
    } catch (error: any) { const message=error?.response?.data?.message ?? tr('L’envoi contrôlé des bulletins a échoué.', 'Controlled report-card delivery failed.');setNotice(message);setDeliveryProgress(message + tr(' Réessayez avec la même sélection. Les lots déjà reçus seront reconnus sans nouvel envoi.', ' Retry the same selection. Already received batches will be recognized without sending again.')) }
    finally { deliveryInFlightRef.current=false; setDeliveryBusy(false) }
  }

  const viewTranscript = async (studentId: string) => {
    setTranscriptLoadingId(studentId)
    try {
      const response = await academicRecordsAPI.transcript(studentId)
      const received = response.data.data as Transcript
      if (!received?.student || (received.student.id && received.student.id !== studentId)) throw new Error('Transcript identity mismatch')
      const data = { ...received, student: { ...received.student, id: studentId } }
      setTranscript(data)
      sessionStorage.setItem(transcriptCacheKey(studentId), JSON.stringify({ data, savedAt: new Date().toISOString() }))
    } catch (error: any) {
      try {
        const cached = JSON.parse(sessionStorage.getItem(transcriptCacheKey(studentId)) || '{}')
        if (!cached.data?.student || (cached.data.student.id && cached.data.student.id !== studentId)) throw new Error('no matching cache')
        setTranscript({ ...cached.data, student: { ...cached.data.student, id: studentId } })
        setNotice(tr('La synchronisation en direct du relevé est indisponible. Une copie sécurisée en lecture seule du ', 'Live transcript synchronization is unavailable. A secure read-only copy from ') + new Date(cached.savedAt).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US') + tr(' est affichée ; les approbations et publications restent désactivées jusqu’à la reconnexion.', ' is displayed; approvals and publications remain disabled until reconnection.'))
      } catch {
        setNotice(error?.response?.data?.message ?? tr('Relevé indisponible.', 'Transcript unavailable.'))
      }
    } finally {
      setTranscriptLoadingId('')
    }
  }

  const printTranscript = async () => {
    if (!transcript || transcriptPrinting) return
    setTranscriptPrinting(true)
    try { await printOfficialTranscript(transcript, setNotice, consultationRole === 'ST' ? 'senior' : undefined) } finally { setTranscriptPrinting(false) }
  }

  const printReportCard = async (card: Card) => {
    if (reportPrintingId) return
    const preview = window.open('', '_blank', 'width=1100,height=900')
    if (!preview) { setNotice(tr('Autorisez les fenêtres d’impression puis réessayez.', 'Allow print windows and try again.')); return }
    preview.document.body.textContent = tr('Préparation du bulletin officiel…', 'Preparing the official report card…')
    setReportPrintingId(card.id)
    try { await printOfficialReportCard(card, setNotice, preview, undefined, consultationRole === 'ST' ? 'senior' : undefined) }
    finally { setReportPrintingId('') }
  }

  const downloadLegacyTemplate = async (format: 'csv' | 'xlsx') => {
    setLegacyBusy(true)
    try {
      const response = await academicRecordsAPI.legacyTemplate(format)
      const url = URL.createObjectURL(response.data)
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'kcs-legacy-transcript-template.' + format; anchor.click()
      URL.revokeObjectURL(url)
    } catch (error: any) { setNotice(error?.response?.data?.message ?? tr('Le téléchargement du modèle a échoué.', 'Template download failed.')) }
    finally { setLegacyBusy(false) }
  }

  const importLegacyRecords = async () => {
    if (!legacyFile || legacyConfirmation !== 'IMPORT VERIFIED LEGACY RECORDS') {
      setNotice(tr('Choisissez un export QuickSchools vérifié et saisissez exactement la phrase de confirmation.', 'Choose a verified QuickSchools export and type the exact confirmation phrase.'))
      return
    }
    setLegacyBusy(true)
    try {
      const data = new FormData(); data.append('file', legacyFile); data.append('confirmation', legacyConfirmation)
      const response = await academicRecordsAPI.importLegacyRecords(data)
      setNotice(response.data.message + ' · ' + response.data.data.imported + tr(' ligne(s), ', ' row(s), ') + response.data.data.students + tr(' élève(s).', ' learner(s).'))
      setLegacyFile(null); setLegacyConfirmation(''); await load()
    } catch (error: any) { setNotice(error?.response?.data?.message ?? tr('L’importation vérifiée de l’historique a échoué sans modification partielle.', 'Verified legacy import failed without partial changes.')) }
    finally { setLegacyBusy(false) }
  }

  const setTranscriptVisibility = async (studentId: string, visible: boolean) => {
    setBusy(true)
    try {
      await academicRecordsAPI.setTranscriptVisibility(studentId, visible)
      setNotice(visible ? tr('Accès au relevé accordé à l’élève et à ses parents.', 'Transcript access granted to the learner and parents.') : tr('Accès au relevé retiré à l’élève et à ses parents.', 'Transcript access removed from the learner and parents.'))
      await load()
    } catch (error: any) {
      setNotice(error?.response?.data?.message ?? tr('L’accès au relevé n’a pas pu être modifié.', 'Transcript access could not be changed.'))
    } finally {
      setBusy(false)
    }
  }

  return <section data-transcript-workspace={showTranscripts||undefined} className="space-y-5 rounded-3xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20 sm:p-5">
    {!readOnly && editingCard ? <div className="fixed inset-0 z-[210] flex items-center justify-center bg-kcs-blue-950/80 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={tr('Modifier le bulletin', 'Edit report card')} onClick={() => setEditingCard(null)}>
      <section className="flex w-[88vw] max-w-[1680px] flex-col overflow-hidden rounded-3xl border border-sky-200 bg-white shadow-2xl dark:border-kcs-blue-700 dark:bg-kcs-blue-950" style={{ height: '88vh', maxHeight: '960px' }} onClick={(event) => event.stopPropagation()}>
        <header className="flex items-start justify-between gap-4 border-b border-sky-100 p-5 dark:border-kcs-blue-800"><div><p className="text-xs font-black uppercase tracking-[.16em] text-kcs-gold-600">{tr('Correction complète et auditée', 'Full audited correction')}</p><h3 className="mt-1 text-xl font-black text-kcs-blue-950 dark:text-white">{cardStudentName(editingCard)}</h3><p className="text-sm text-slate-500 dark:text-slate-300">{editingCard.student.studentNumber} · {academicPeriodLabel(editingCard.term, language)}</p></div><button type="button" onClick={() => setEditingCard(null)} className="rounded-xl border border-sky-200 p-2 text-kcs-blue-800 dark:border-kcs-blue-700 dark:text-white"><X size={18}/></button></header>
        <div className="grid gap-5 overflow-y-auto p-5">
          {editorialError && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-bold text-red-800 dark:border-red-700 dark:bg-red-950 dark:text-red-100">{editorialError}</p>}<section className="rounded-2xl border border-sky-100 p-4 dark:border-kcs-blue-800"><h4 className="mb-1 text-sm font-black text-kcs-blue-950 dark:text-white">{tr('Résultats académiques', 'Academic results')}</h4><p className="mb-3 text-xs text-slate-500 dark:text-slate-300">{tr('Les résultats modifiés recalculent la moyenne officielle selon les crédits. Le nom est corrigé uniquement sur ce bulletin.', 'Changing results recalculates the official credit-weighted average. Names are corrected only on this report card.')}</p><div className="grid gap-2">{editorialForm.subjects.map((subject, index) => <label key={subject.courseId} className="grid items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 sm:grid-cols-[minmax(0,1fr)_9rem]"><span className="grid gap-1"><span>{tr('Nom du cours sur ce bulletin', 'Course name on this report card')}</span><input type="text" minLength={2} maxLength={160} value={subject.courseName} onChange={event => setEditorialForm(current => ({ ...current, subjects: current.subjects.map((item, itemIndex) => itemIndex === index ? { ...item, courseName: event.target.value } : item) }))} className={inputClass}/><small className="font-normal">{subject.courseCode} · {subject.credits} {tr('crédit(s)', 'credit(s)')}</small></span><span className="relative"><input type="number" min="0" max="100" step="0.01" value={subject.percentage} onChange={(event) => setEditorialForm((current) => ({ ...current, subjects: current.subjects.map((item, itemIndex) => itemIndex === index ? { ...item, percentage: Math.min(100, Math.max(0, Number(event.target.value))) } : item) }))} className={inputClass + ' pr-8'} /><b className="absolute right-3 top-1/2 -translate-y-1/2">%</b></span></label>)}</div><label className="mt-3 block max-w-sm text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Moyenne officielle recalculée', 'Recalculated official average')}<input type="number" readOnly value={computedEditorialAverage} className={inputClass + ' mt-1 cursor-not-allowed font-black'} /></label></section>
          <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/20"><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-black text-kcs-blue-950 dark:text-white">{tr('Signature, sceau et autorité du bulletin', 'Report-card signature, seal, and issuing authority')}</h4><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{tr('Ces éléments sont enregistrés pour les prochains PDF et les envois aux parents.', 'These settings are saved for future PDFs and parent email deliveries.')}</p></div><button type="button" disabled={officialSettingsBusy} onClick={() => void saveOfficialSettings()} className="rounded-xl bg-kcs-blue-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50">{officialSettingsBusy ? tr('Enregistrement…', 'Saving…') : tr('Enregistrer les éléments officiels', 'Save official assets')}</button></div><label className="mt-3 block max-w-xl text-xs font-bold text-slate-700 dark:text-slate-200">{tr('Nom officiel du principal', 'Principal’s official name')}<input value={officialSettings.principalName} onChange={(event) => setOfficialSettings((current) => ({ ...current, principalName: event.target.value }))} maxLength={120} className={inputClass + ' mt-1'} placeholder={tr('Nom complet à imprimer sur le bulletin', 'Full name to print on the report card')} /></label><div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-amber-200 bg-white/80 p-3 dark:border-amber-800 dark:bg-kcs-blue-900"><p className="text-xs font-black text-kcs-blue-950 dark:text-white">{tr('Signature électronique', 'Electronic signature')}</p>{officialSettings.signatureImage ? <img src={officialSettings.signatureImage} alt="" className="mt-2 h-14 max-w-48 object-contain"/> : <p className="mt-2 text-xs text-slate-500">{tr('Aucune signature chargée', 'No signature uploaded')}</p>}<button type="button" onClick={() => signatureInput.current?.click()} className="mt-2 rounded-lg border border-sky-200 px-3 py-2 text-xs font-bold text-kcs-blue-800 dark:border-kcs-blue-700 dark:text-white"><Upload size={14} className="mr-1 inline"/>{tr('Importer la signature', 'Upload signature')}</button><input ref={signatureInput} type="file" accept="image/png,image/webp" className="hidden" onChange={(event) => readOfficialImage('signatureImage', event.target.files?.[0])}/><button type="button" onClick={() => setOfficialSettings((current) => ({ ...current, signatureImage: '' }))} className="ml-2 text-xs font-bold text-red-700">{tr('Retirer', 'Remove')}</button></div><div className="rounded-xl border border-amber-200 bg-white/80 p-3 dark:border-amber-800 dark:bg-kcs-blue-900"><p className="text-xs font-black text-kcs-blue-950 dark:text-white">{tr('Sceau de l’école', 'School seal')}</p>{officialSettings.officialSealImage ? <img src={officialSettings.officialSealImage} alt="" className="mt-2 h-14 max-w-48 object-contain"/> : <p className="mt-2 text-xs text-slate-500">{tr('Aucun sceau chargé', 'No seal uploaded')}</p>}<button type="button" onClick={() => sealInput.current?.click()} className="mt-2 rounded-lg border border-sky-200 px-3 py-2 text-xs font-bold text-kcs-blue-800 dark:border-kcs-blue-700 dark:text-white"><Upload size={14} className="mr-1 inline"/>{tr('Importer le sceau', 'Upload seal')}</button><input ref={sealInput} type="file" accept="image/png,image/webp" className="hidden" onChange={(event) => readOfficialImage('officialSealImage', event.target.files?.[0])}/><button type="button" onClick={() => setOfficialSettings((current) => ({ ...current, officialSealImage: '' }))} className="ml-2 text-xs font-bold text-red-700">{tr('Retirer', 'Remove')}</button></div></div></section>
          {editorialForm.attendanceSummary ? <section className="rounded-2xl border border-sky-100 p-4 dark:border-kcs-blue-800"><h4 className="mb-2 text-sm font-black text-kcs-blue-950 dark:text-white">{tr('Présences et assiduité', 'Attendance')}</h4><p className="mb-3 text-xs text-slate-600 dark:text-slate-300">{tr('Les retards comptent comme présences. Les absences excusées, les maladies et les suspensions comptent comme absences. Le total et le taux sont calculés automatiquement.', 'Late arrivals count as attendance. Excused absences, illness and suspensions count as absence. Total days and the rate are calculated automatically.')}</p><div className="grid gap-3 sm:grid-cols-4">{(['present','late','absent','excused','sick','suspended'] as const).map(field => <label key={field} className="text-xs font-bold text-slate-600 dark:text-slate-300">{attendanceLabels[field]}<input type="number" min="0" max="1000" value={field === 'absent' ? Math.max(0, editorialForm.attendanceSummary!.absent - editorialForm.attendanceSummary!.excused - editorialForm.attendanceSummary!.sick - editorialForm.attendanceSummary!.suspended) : editorialForm.attendanceSummary?.[field] ?? 0} onChange={event => changeAttendance(field, Number(event.target.value))} className={inputClass + ' mt-1'}/></label>)}<label className="text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Total des jours comptabilisés', 'Total recorded days')}<input type="number" readOnly value={editorialForm.attendanceSummary.total} className={inputClass + ' mt-1 cursor-not-allowed font-black'}/></label><label className="text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Taux de présence (%)', 'Attendance rate (%)')}<input type="number" readOnly step="0.1" value={editorialForm.attendanceSummary.attendanceRate ?? ''} className={inputClass + ' mt-1 cursor-not-allowed font-black'}/></label></div></section> : null}
          <div className="grid gap-4 md:grid-cols-2"><label className="text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Commentaire institutionnel', 'Institutional comment')}<textarea rows={5} maxLength={1500} value={editorialForm.teacherComment} onChange={(event) => setEditorialForm((current) => ({ ...current, teacherComment: event.target.value }))} className={inputClass + ' mt-1 resize-y'} /></label><label className="text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Conduite / appréciation', 'Conduct / appreciation')}<textarea rows={5} maxLength={500} value={editorialForm.conduct} onChange={(event) => setEditorialForm((current) => ({ ...current, conduct: event.target.value }))} className={inputClass + ' mt-1 resize-y'} /></label></div>
          <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:bg-amber-200 dark:text-amber-950">{tr('Les notes sources des enseignants ne sont jamais écrasées. Les corrections du SuperAdministrateur sont historisées et deviennent les valeurs officielles au moment de l’approbation. Modifier un bulletin déjà envoyé le rouvre pour un nouvel envoi.', 'Teacher source grades are never overwritten. Super Administrator corrections are audited and become official on approval. Editing an already delivered card reopens it for a new delivery.')}</p>
        </div>
        <footer className="flex flex-col-reverse gap-2 border-t border-sky-100 p-5 dark:border-kcs-blue-800 sm:flex-row sm:justify-end"><button type="button" disabled={busy || editorialForm.subjects.some(subject => subject.courseName.trim().length < 2)} onClick={() => void saveEditorial('ready')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">{tr('Enregistrer et marquer prêt', 'Save and mark ready')}</button><button type="button" disabled={busy || editorialForm.subjects.some(subject => subject.courseName.trim().length < 2)} onClick={() => void saveEditorial('parents')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-black text-white disabled:opacity-50"><Send size={17}/>{tr('Enregistrer, approuver et choisir les parents', 'Save, approve and choose parents')}</button><button type="button" onClick={() => setEditingCard(null)} className="rounded-xl border border-red-600 bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 dark:border-red-500 dark:!bg-red-600 dark:!text-white dark:hover:!bg-red-700">{tr('Annuler', 'Cancel')}</button><button type="button" disabled={busy || editorialForm.subjects.some(subject => subject.courseName.trim().length < 2)} onClick={() => void saveEditorial()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-kcs-blue-700 px-5 py-2.5 text-sm font-black text-white disabled:opacity-50">{busy ? <Loader2 size={17} className="animate-spin"/> : <Edit3 size={17}/>} {tr('Enregistrer toutes les corrections', 'Save all corrections')}</button></footer>
      </section>
    </div> : null}
    {transcript ? <div className="fixed inset-0 z-[190] flex items-center justify-center bg-kcs-blue-950/80 p-2 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-label={tr('Aperçu du relevé officiel', 'Official transcript preview')} onClick={() => setTranscript(null)}>
      <section className="relative flex max-h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-2xl dark:border-kcs-blue-700 dark:bg-kcs-blue-950" onClick={(event) => event.stopPropagation()}>
        <img src="/images/kcs-logo.png" alt="" className="pointer-events-none absolute left-1/2 top-1/2 w-[78%] -translate-x-1/2 -translate-y-1/2 opacity-[0.035] grayscale"/>
        <header className="relative z-10 flex flex-col gap-3 border-b border-sky-100 bg-white/95 p-4 dark:border-kcs-blue-800 dark:bg-kcs-blue-950/95 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">{transcript.student.photoUrl ? <img src={transcript.student.photoUrl} alt={transcript.student.name} className="h-16 w-14 rounded-lg border-2 border-kcs-gold-400 object-cover"/> : <div className="flex h-16 w-14 items-center justify-center rounded-lg border border-dashed border-sky-300 text-xs font-black text-kcs-blue-700 dark:text-sky-200">KCS</div>}<div className="min-w-0"><p className="text-xs font-black uppercase tracking-[.16em] text-kcs-gold-600">{tr('Relevé officiel', 'Official transcript')}</p><h3 className="truncate text-xl font-black text-kcs-blue-950 dark:text-white">{transcript.student.name}</h3><p className="text-sm text-slate-500 dark:text-slate-300">{transcript.student.studentNumber} · {transcript.student.grade}</p></div></div>
          <div className="flex flex-wrap gap-2"><button type="button" aria-busy={transcriptPrinting} disabled={transcriptPrinting} onClick={printTranscript} className="inline-flex items-center justify-center gap-2 rounded-xl bg-kcs-blue-700 px-4 py-2.5 text-sm font-black text-white hover:bg-kcs-blue-800 disabled:opacity-60">{transcriptPrinting ? <Loader2 size={17} className="animate-spin"/> : <Printer size={17}/>} {transcriptPrinting ? tr('Préparation du PDF…', 'Preparing PDF…') : tr('Imprimer / Enregistrer le PDF', 'Print / Save PDF')}</button><button type="button" onClick={() => setTranscript(null)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 px-4 py-2.5 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-700 dark:text-white"><X size={17}/>{tr('Fermer', 'Close')}</button></div>
        </header>
        <div className="relative z-10 overflow-y-auto p-4 sm:p-6">
          <div data-nx-indicators="accent" className="grid gap-3 sm:grid-cols-3">{[[tr('Dossiers officiels', 'Official records'), transcript.summary.officialRecords], [tr('Crédits', 'Credits'), transcript.summary.credits], [tr('Moyenne générale', 'GPA'), transcript.summary.cumulativeGpa ?? '—']].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-sky-100 bg-sky-50/90 p-4 text-center dark:border-kcs-blue-700 dark:bg-kcs-blue-900"><p className="text-xs font-black uppercase text-slate-500 dark:text-slate-300">{label}</p><b className="mt-1 block text-2xl text-kcs-blue-950 dark:text-white">{value}</b></div>)}</div>
          {transcript.rows.length ? <div className="mt-5 overflow-x-auto rounded-xl border border-sky-100 dark:border-kcs-blue-800"><table className="min-w-[700px] w-full text-sm"><thead className="bg-kcs-blue-800 text-white"><tr className="text-left"><th className="p-3">{tr('Année scolaire', 'Academic year')}</th><th>{tr('Période', 'Term')}</th><th>{tr('Cours', 'Course')}</th><th>{tr('Crédit', 'Credit')}</th><th>{tr('Moyenne', 'Average')}</th><th>{tr('Note', 'Letter')}</th></tr></thead><tbody>{transcript.rows.map((row) => <tr key={row.id} className="border-b border-sky-100 bg-white text-kcs-blue-950 dark:border-kcs-blue-800 dark:bg-kcs-blue-900 dark:text-white"><td className="p-3">{row.cycle.academicYear}</td><td>{academicPeriodLabel(row.cycle.term, language)}</td><td>{row.course.code} · {row.course.name}</td><td>{row.credits}</td><td>{row.percentage.toFixed(2)}%</td><td className="font-black">{row.letterGrade}</td></tr>)}</tbody></table></div> : <p className="mt-5 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900 dark:bg-amber-200 dark:text-amber-950">{tr('Aucun dossier académique approuvé n’existe encore. Le document officiel indiquera clairement ce statut.', 'No approved academic record exists yet. The official document will clearly show this status.')}</p>}
        </div>
      </section>
    </div> : null}

    {!readOnly && deliveryOpen && <ReportCardDeliveryDialog cards={deliveryCardId ? cards.filter(card => card.id === deliveryCardId) : cards} initialReview={deliveryReview} initialYear={academicYear} initialTerm={term} initialGrade={cardGradeFilter} selected={selectedParents} onSelect={setSelectedParents} busy={deliveryBusy} progress={deliveryProgress} onClose={() => setDeliveryOpen(false)} onDeliver={(approvePending, deliveryLanguage) => void deliverSelected(approvePending, deliveryLanguage)}/>}
    {readOnly && <p data-principal-records-read-only className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm font-bold text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100">{consultationRole==='ST'?tr('Consultation ST : recherche, aperçu et impression uniquement. Modification, approbation, publication, importation et envoi sont réservés au SuperAdmin.','ST consultation: search, preview and print only. Editing, approval, publication, import and delivery remain reserved for SuperAdmin.'):tr('Consultation du Principal : recherche, aperçu et impression uniquement. Modification, approbation, publication, importation et envoi sont réservés au SuperAdmin.','Principal consultation: search, preview and print only. Editing, approval, publication, import and delivery remain reserved for SuperAdmin.')}</p>}
    <AcademicCycleNotice official={cycleSelection.official} onFollow={cycleSelection.followCurrent}/>
    <div data-transcript-intro={showTranscripts||undefined} className="flex flex-wrap items-start justify-between gap-3"><div><p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.18em] text-emerald-700 dark:text-emerald-300"><ShieldCheck size={17}/>{showTranscripts ? tr('Relevés académiques officiels', 'Official Academic Transcripts') : tr('Bulletins scolaires officiels', 'Official Report Cards')}</p><h2 className="mt-1 font-display text-2xl font-black text-kcs-blue-950 dark:text-white">{showTranscripts ? tr('Recherche, génération et impression des relevés', 'Transcript search, generation and printing') : readOnly?tr('Consultation des bulletins officiels','Official report-card consultation'):tr('Examen, toilettage, approbation et envoi aux parents', 'Review, edit, approve and deliver to parents')}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{showTranscripts ? tr('Les relevés restent séparés des bulletins et ne contiennent que les résultats approuvés.', 'Transcripts remain separate from report cards and contain approved records only.') : readOnly?tr('Consultez les moyennes, les présences et les documents transmis par les enseignants.','Review averages, attendance and documents submitted by teachers.'):tr('Sélectionnez précisément un ou plusieurs parents liés avant chaque envoi.', 'Precisely select one or more linked parents before delivery.')}</p></div><button disabled={busy} onClick={() => void load()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 px-3 py-2 text-sm font-bold text-emerald-800 dark:border-emerald-700 dark:text-emerald-200"><RefreshCw size={16} className={busy ? 'animate-spin' : ''}/>{tr('Actualiser', 'Refresh')}</button></div>

    {!readOnly && !showTranscripts && <ReportCardDeliveryToolbar cards={cards} year={academicYear} term={term} selected={selectedParents} onSelect={setSelectedParents} busy={busy || deliveryBusy} onReview={() => { setDeliveryCardId(''); setDeliveryReview(true); setDeliveryOpen(true) }}/>}
    {!readOnly && !showTranscripts && <ReportCardReceiptStatus cards={periodCards} sending={deliveryBusy}/>}
    {!showTranscripts ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><input value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} className={inputClass} aria-label={tr('Année scolaire', 'Academic year')}/><select value={term} onChange={(event) => {consultationDefault.current=academicYear;setTerm(event.target.value)}} className={inputClass} aria-label={tr('Période scolaire', 'Academic term')}>{ACADEMIC_REPORT_PERIODS.map(value => <option key={value} value={value}>{academicPeriodLabel(value, language)}</option>)}</select><div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm font-semibold text-kcs-blue-950 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 dark:text-white"><b>{matching.length}</b> {tr('notes finales', 'final grades')} · <b>{finalStudentCount}</b> {tr('élèves', 'students')} · <b>{courseCount}</b> {tr('cours', 'courses')}</div></div> : null}
    {readOnly&&!showTranscripts&&<div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100"><p className="font-bold">{tr('Consultation : derniers bulletins contenant des notes. La période scolaire active reste indépendante.','Consultation: latest report cards containing results. The active school period is independent.')}</p><label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={includeEmptyDrafts} onChange={event=>setIncludeEmptyDrafts(event.target.checked)}/>{tr('Afficher aussi les brouillons sans résultats','Also show drafts without results')} · {cards.filter(card=>!hasReportCardResults(card)).length}</label></div>}
    {notice ? <p className="rounded-xl border border-sky-100 bg-white p-3 text-sm font-semibold text-kcs-blue-900 dark:border-kcs-blue-800 dark:bg-kcs-blue-900 dark:text-white">{notice}</p> : null}

    {showTranscripts&&!readOnly&&<details className="rounded-2xl border border-sky-300 bg-sky-50/60 p-4 dark:border-sky-700 dark:bg-kcs-blue-950/40" data-transcript-tracking><summary className="cursor-pointer text-sm font-black text-sky-950 dark:text-sky-100">{tr('Suivi de réception des transcripts par les parents','Parent transcript receipt tracking')}</summary><div className="mt-4"><TranscriptReceiptStatus cards={registry.map(student=>({id:student.id,student:{grade:student.grade,section:student.section,user:{firstName:student.user?.firstName||'',middleName:student.user?.middleName,lastName:student.user?.lastName||''}}}))}/></div></details>}
    {!readOnly && transcriptDeliveryOpen && <CertificateDeliveryDialog academicYear={academicYear} documentType="transcript" authenticated={true} initialGrade={gradeFilter} onClose={()=>setTranscriptDeliveryOpen(false)} onDelivered={()=>setNotice(tr('Les transcripts sont enregistrés dans la file sécurisée d’envoi aux parents.','Transcripts are recorded in the secure parent delivery queue.'))}/>}
    {showTranscripts&&<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[[tr('Élèves du registre','Registry learners'),registry.length],[tr('Dossiers trouvés','Matching records'),visibleRegistry.length],[tr('Année de travail','Working school year'),academicYear],[tr('Parcours du transcript','Transcript coverage'),'Grade 9 → 12']].map(([label,value])=><section key={String(label)} className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-800 dark:bg-sky-950"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-300">{label}</p><strong className="mt-2 block text-lg font-black text-sky-950 dark:text-sky-100">{value}</strong></section>)}</div>}
    <section className={showTranscripts ? 'rounded-2xl border border-sky-200 bg-white p-4 shadow-sm dark:border-kcs-blue-800 dark:bg-kcs-blue-950 sm:p-5' : 'hidden'}>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-800 dark:bg-sky-950/50"><div><h3 className="font-bold text-kcs-blue-950 dark:text-white">{tr('Parcours académique officiel · Grade 9 à Grade 12','Official academic career · Grade 9 through Grade 12')}</h3><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{tr('Résultats approuvés et archives vérifiées, avec détail des périodes disponibles. PDF joint en anglais, message FR/EN au choix.','Approved results and verified history, with available period detail. English PDF attachment; choose French or English for the email.')}</p></div>{!readOnly&&<button type="button" onClick={()=>setTranscriptDeliveryOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white"><Send size={17}/>{tr('Envoyer les transcripts aux parents','Send transcripts to parents')}</button>}</div>
    {!readOnly && <><section className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 shadow-sm dark:border-violet-800 dark:bg-violet-950/20 sm:p-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between"><div className="max-w-3xl"><p className="flex items-center gap-2 text-xs font-black uppercase tracking-[.16em] text-violet-700 dark:text-violet-300"><History size={17}/>{tr('Dossiers historiques vérifiés · Transition QuickSchools', 'Verified historical records · QuickSchools transition')}</p><h3 className="mt-2 text-xl font-black text-kcs-blue-950 dark:text-white">{tr('Importer l’historique de Grade 9 à 12 sans inventer de résultats', 'Import Grade 9–12 history without inventing results')}</h3><p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{tr('Utilisez uniquement les exports officiels QuickSchools ou les dossiers scolaires signés. L’importation est atomique, liée au matricule, empreintée, auditable et fusionnée avec les notes Nexus approuvées dans le relevé officiel.', 'Use only official QuickSchools exports or signed school records. The import is all-or-nothing, matched by student ID, fingerprinted, auditable and merged with approved Nexus grades in the official transcript.')}</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={legacyBusy} onClick={() => void downloadLegacyTemplate('xlsx')} className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-300 bg-white px-3 py-2 text-sm font-black text-violet-800 dark:bg-kcs-blue-950 dark:text-violet-200"><Download size={16}/>{tr('Modèle Excel', 'Excel template')}</button><button type="button" disabled={legacyBusy} onClick={() => void downloadLegacyTemplate('csv')} className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-300 bg-white px-3 py-2 text-sm font-black text-violet-800 dark:bg-kcs-blue-950 dark:text-violet-200"><Download size={16}/>{tr('Modèle CSV', 'CSV template')}</button></div></div>
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(16rem,1fr)_minmax(18rem,1fr)_auto]"><label className="rounded-xl border border-dashed border-violet-300 bg-white p-3 text-sm font-bold text-kcs-blue-950 dark:bg-kcs-blue-950 dark:text-white"><span className="mb-2 flex items-center gap-2"><Upload size={16}/>{tr('Fichier officiel CSV/XLS/XLSX', 'Official CSV/XLS/XLSX')}</span><input type="file" accept=".csv,.xls,.xlsx" onChange={(event) => setLegacyFile(event.target.files?.[0] ?? null)} className="block w-full text-xs"/></label><label className="text-xs font-bold text-slate-600 dark:text-slate-300">{tr('Confirmation contrôlée', 'Controlled confirmation')}<input value={legacyConfirmation} onChange={(event) => setLegacyConfirmation(event.target.value)} className={inputClass + ' mt-2'} placeholder="IMPORT VERIFIED LEGACY RECORDS"/></label><button type="button" disabled={legacyBusy || !legacyFile || legacyConfirmation !== 'IMPORT VERIFIED LEGACY RECORDS'} onClick={() => void importLegacyRecords()} className="inline-flex min-h-12 items-center justify-center gap-2 self-end rounded-xl bg-violet-700 px-4 py-3 text-sm font-black text-white disabled:opacity-50">{legacyBusy ? <Loader2 size={17} className="animate-spin"/> : <Upload size={17}/>} {tr('Importer l’historique vérifié', 'Import verified history')}</button></div>
    </section></>}
      <div><p className="text-xs font-black uppercase tracking-[.16em] text-kcs-gold-600">{tr('Recherche précise de relevé', 'Precise transcript finder')}</p><h3 className="mt-1 text-xl font-black text-kcs-blue-950 dark:text-white">{tr('Rechercher un élève et générer immédiatement son relevé', 'Find a learner and generate the transcript immediately')}</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-300">{language === 'fr' ? `${visibleRegistry.length} résultat(s) affiché(s) sur ${registry.length} dossiers officiels d’élèves.` : `${visibleRegistry.length} result(s) displayed from ${registry.length} official learner records.`}</p></div>
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(16rem,1.5fr)_11rem_11rem_11rem_auto]">
        <label className="relative"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={studentQuery} onChange={(event) => setStudentQuery(event.target.value)} className={inputClass + ' pl-10'} placeholder={tr('Nom exact, matricule, classe, section…', 'Exact name, student ID, class, section…')}/></label>
        <select value={gradeFilter} onChange={(event) => { setGradeFilter(event.target.value); setSectionFilter('ALL') }} className={inputClass}><option value="ALL">{tr('Toutes les classes', 'All grades')}</option>{gradeOptions.map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select>
        <select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value)} className={inputClass}><option value="ALL">{tr('Toutes les sections', 'All sections')}</option>{sectionOptions.map((section) => <option key={section} value={section}>{section}</option>)}</select>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={inputClass}><option value="ALL">{tr('Tous les statuts', 'All statuses')}</option>{statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}</select>
        <button type="button" onClick={resetSearch} className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 px-3 py-2 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-700 dark:text-white"><FilterX size={17}/>{tr('Réinitialiser', 'Reset')}</button>
      </div>
      <div className="mt-4 max-h-[31rem] overflow-y-auto pr-1"><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{visibleRegistry.slice(0, visibleLimit).map((student) => <article key={student.id} className="rounded-xl border border-sky-100 bg-sky-50/60 p-3 dark:border-kcs-blue-800 dark:bg-kcs-blue-900"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-black text-kcs-blue-950 dark:text-white">{studentName(student)}</p><p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-300">{student.studentNumber || tr('Sans matricule', 'No student ID')} · {[normalizeSchoolLevel(student.grade) || student.grade, validSection(student.section)].filter(Boolean).join(' ') || tr('Classe en attente', 'Class pending')}</p></div><span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-black uppercase text-emerald-800 dark:bg-emerald-200 dark:text-emerald-950">{student.status || tr('actif', 'active')}</span></div><button type="button" aria-busy={transcriptLoadingId === student.id} disabled={Boolean(transcriptLoadingId)} onClick={() => void viewTranscript(student.id)} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-kcs-blue-700 px-3 py-2.5 text-sm font-black text-white hover:bg-kcs-blue-800 disabled:opacity-50">{transcriptLoadingId === student.id ? <Loader2 size={16} className="animate-spin"/> : <Printer size={16}/>} {transcriptLoadingId === student.id ? tr('Chargement de ce relevé…', 'Loading this transcript…') : tr('Voir et imprimer le relevé officiel', 'View and print official transcript')}</button></article>)}</div>{!busy && !visibleRegistry.length ? <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900 dark:bg-amber-200 dark:text-amber-950">{tr('Aucun élève ne correspond à ces filtres précis.', 'No learner matches these precise filters.')}</p> : null}{busy && !registry.length ? <p className="p-6 text-center text-sm font-bold text-kcs-blue-700 dark:text-sky-200">{tr('Chargement sécurisé du registre officiel des élèves…', 'Secure loading of the official student registry…')}</p> : null}</div>
    </section>

    {!showTranscripts && <ReportCardAnalyticsPanel readOnly={readOnly} academicYear={academicYear} term={term} students={cards.filter(card => card.term.replace(/Trimester/gi,'Quarter') === academicYear + ' · ' + term.replace(/Trimester/gi,'Quarter') && (cardGradeFilter === 'ALL' || normalizeSchoolLevel(card.student.grade) === cardGradeFilter)).map(card => ({ id: card.student.id, name: cardStudentName(card), className: [card.student.grade, card.student.section].filter(Boolean).join(' '), average: card.subjects?.some(subject => Number.isFinite(subject.percentage)) ? card.average : null, subjects: (card.subjects ?? []).map(subject => ({ courseId: subject.courseId ?? subject.id, name: subject.course.name, percentage: subject.percentage })) }))}/>}
    <section id="official-report-cards" className={!showTranscripts ? 'scroll-mt-24 rounded-2xl border border-sky-200 bg-white p-4 shadow-sm dark:border-kcs-blue-800 dark:bg-kcs-blue-950 sm:p-5' : 'hidden'}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div><p className="text-xs font-black uppercase tracking-[.16em] text-kcs-gold-600">{tr('Bulletins officiels', 'Official report cards')}</p><h3 className="mt-1 text-xl font-black text-kcs-blue-950 dark:text-white">{tr('Examiner, approuver, publier et imprimer', 'Review, approve, publish and print')}</h3></div><div className="grid w-full gap-2 sm:grid-cols-[11rem_minmax(16rem,1fr)] lg:max-w-2xl"><select value={cardGradeFilter} onChange={(event) => { setCardGradeFilter(event.target.value); setCardSectionFilter('ALL') }} className={inputClass}><option value="ALL">{tr('Toutes les classes', 'All grades')}</option>{SCHOOL_LEVELS.map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select><label className="relative"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={cardQuery} onChange={(event) => setCardQuery(event.target.value)} className={inputClass + ' pl-10'} placeholder={tr('Élève, matricule, classe, section ou statut', 'Learner, ID, class, section or status')}/></label></div></div>
      <ReportCardWorkflowBoard readOnly={readOnly} cards={periodCards} grade={cardGradeFilter} section={cardSectionFilter} queue={cardQueue} busy={busy || deliveryBusy} onClass={(grade, section) => { setCardGradeFilter(grade); setCardSectionFilter(section) }} onQueue={setCardQueue} onReadyDelivery={prepareReadyDelivery}/>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">{visibleCards.slice(0, visibleLimit).map((card, index) => <Fragment key={card.id}>{(index === 0 || reportCardClass(card) !== reportCardClass(visibleCards[index - 1])) && <h4 className="col-span-full mt-2 rounded-xl bg-kcs-blue-700 px-4 py-2 font-black text-white">{reportCardClass(card)}</h4>}<article key={card.id} className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 shadow-sm dark:border-kcs-blue-700 dark:bg-kcs-blue-900"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-base font-black text-kcs-blue-950 dark:text-white">{cardStudentName(card)}</p><p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-200">{card.student.studentNumber} · {[card.student.grade, card.student.section].filter(Boolean).join(' ')} · {academicPeriodLabel(card.term, language)}</p><p className="mt-3 text-sm font-bold text-kcs-blue-900 dark:text-sky-100">{tr('Moyenne :', 'Average:')} <strong className="text-lg text-emerald-700 dark:text-emerald-300">{readOnly&&!hasReportCardResults(card)?'—':card.average.toFixed(2)+'%'}</strong></p>{card.attendanceSummary ? <p className="mt-1 text-sm font-semibold text-slate-600 dark:text-slate-200">{tr('Présences', 'Present')}: <strong>{card.attendanceSummary.present}</strong> · {tr('Absences', 'Absences')}: <strong>{card.attendanceSummary.absent}</strong> · {tr('Retards', 'Late')}: <strong>{card.attendanceSummary.late}</strong> · {tr('Taux', 'Rate')}: <strong>{card.attendanceSummary.attendanceRate ?? '—'}%</strong></p> : null}</div><span className={card.publicationStatus === 'DRAFT' ? 'shrink-0 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-black text-amber-950 shadow-sm dark:border-amber-300 dark:bg-amber-300 dark:text-kcs-blue-950' : 'shrink-0 rounded-full border border-sky-200 bg-sky-100 px-3 py-1 text-xs font-black text-sky-950 dark:border-sky-700 dark:!bg-sky-900 dark:!text-sky-100'}>{reportStatusLabel(card.publicationStatus, language)}</span></div>
        {['APPROVED','POSTED_TO_PORTAL','EMAILED'].includes(card.publicationStatus) ? <div className="mt-4 rounded-xl border border-emerald-200 bg-white p-3 dark:border-emerald-800 dark:bg-kcs-blue-950"><p className="text-xs font-black uppercase tracking-wide text-emerald-800 dark:text-emerald-200">{tr('Parents destinataires', 'Parent recipients')}</p><div className="mt-2 grid gap-2">{(card.student.parentLinks ?? []).map(({ parent }) => <label key={parent.id} className="flex cursor-pointer items-start gap-2 rounded-lg bg-emerald-50 p-2 text-xs text-kcs-blue-950 dark:bg-emerald-950/40 dark:text-white"><input type="checkbox" className="mt-0.5 size-4" checked={(selectedParents[card.id] ?? []).includes(parent.id)} onChange={() => toggleParent(card.id, parent.id)}/><span><b>{[parent.lastName,parent.middleName,parent.firstName].filter(Boolean).join(' ')}</b><br/><span className="text-slate-500 dark:text-slate-300">{parent.email || tr('Aucun email — notification portail uniquement', 'No email — portal notification only')}</span></span></label>)}{!(card.student.parentLinks ?? []).length ? <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">{tr('Aucun parent lié à cet élève.', 'No parent is linked to this learner.')}</p> : null}</div></div> : null}
        <div className="mt-4 flex flex-wrap gap-2">{!readOnly && <button type="button" disabled={busy || cardReadOnly(card)} onClick={() => openEditorial(card)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-kcs-blue-300 bg-white px-3 py-2 text-sm font-black text-kcs-blue-800 disabled:opacity-50 dark:bg-kcs-blue-950 dark:text-sky-100"><Edit3 size={16}/>{tr('Modifier / toiletter', 'Edit / polish')}</button>}{!readOnly && card.publicationStatus === 'READY_FOR_REVIEW' ? <button disabled={busy} onClick={() => void approve(card.id)} className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-3 py-2 text-sm font-black text-white"><CheckCircle2 size={16} className="mr-1"/>{tr('Approuver et figer', 'Approve and freeze')}</button> : null}{!readOnly && card.publicationStatus === 'APPROVED' ? <button disabled={busy} onClick={() => void publish(card.id)} className="inline-flex items-center justify-center rounded-xl bg-kcs-gold-400 px-3 py-2 text-sm font-black text-kcs-blue-950">{tr('Publier dans les portails', 'Publish to portals')}</button> : null}<button type="button" aria-busy={reportPrintingId === card.id} disabled={Boolean(reportPrintingId)} onClick={() => printReportCard(card)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-kcs-gold-400 px-3 py-2 text-sm font-black text-kcs-blue-950 disabled:opacity-60">{reportPrintingId === card.id ? <Loader2 size={16} className="animate-spin"/> : <Printer size={16}/>} {reportPrintingId === card.id ? tr('Préparation du PDF…', 'Preparing PDF…') : tr('Imprimer / Enregistrer le bulletin PDF', 'Print / Save report card PDF')}</button></div>
      </article></Fragment>)}</div>
      {!visibleCards.length ? <p className="mt-4 rounded-xl bg-sky-50 p-4 text-sm font-semibold text-kcs-blue-800 dark:bg-kcs-blue-900 dark:text-sky-100">{tr('Aucun bulletin ne correspond à cette recherche.', 'No report card matches this search.')}</p> : null}
    </section>
    {((showTranscripts ? visibleRegistry.length : visibleCards.length) > visibleLimit) && <button type="button" onClick={() => setVisibleLimit(current => current + 50)} className="w-full rounded-xl border border-sky-200 bg-white px-4 py-3 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 dark:text-white">{tr('Afficher 50 résultats supplémentaires', 'Show 50 more results')}</button>}
  </section>
}
