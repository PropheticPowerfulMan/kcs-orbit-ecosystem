import EmailReceiptTracking from '@/components/admin/EmailReceiptTracking'
import '@/components/admin/adminOverview.css'
import { confirmPortalAction } from '@/utils/portalActionDialogs'
import React, { useRef, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, CheckSquare, Download, Eye, Mail, MessageSquare, Paperclip, Send, Square, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import MessageAttachment from '../../components/shared/MessageAttachment'
import AudioRecorder from '../../components/shared/AudioRecorder'
import { messagesAPI } from '../../services/api'
import { useAuthStore } from '../../store/authStore'

const fieldClass = 'w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-kcs-blue-950 outline-none focus:border-kcs-blue-500 dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white'
const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-kcs-blue-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-kcs-blue-800 disabled:cursor-not-allowed disabled:opacity-45'
const requiredGradeOptions = ['K3', 'K4', 'K5', ...Array.from({ length: 12 }, (_, index) => `Grade ${index + 1}`)]
const normalizeGrade = (value: unknown) => {
  const grade = String(value ?? '').trim()
  const kindergarten = grade.match(/(?:kindergarten\s*)?(?:k|grade)?\s*([3-5])\b/i)
  if (kindergarten && /kindergarten|\bk\s*[3-5]\b/i.test(grade)) return `K${kindergarten[1]}`
  const numbered = grade.match(/(?:grade\s*)?(1[0-2]|[1-9])\b/i)
  return numbered ? `Grade ${Number(numbered[1])}` : grade
}

const normalizeClassTarget = (value: unknown) => {
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim()
  const kindergarten = raw.match(/(?:kindergarten\s*)?(?:k|grade)?\s*([3-5])(?:\s*[- ]?\s*([a-z]))?\b/i)
  if (kindergarten && /kindergarten|\bk\s*[3-5]\b/i.test(raw)) {
    return 'K' + kindergarten[1] + (kindergarten[2] ? ' ' + kindergarten[2].toUpperCase() : '')
  }
  const numbered = raw.match(/(?:grade|g)?\s*(1[0-2]|[1-9])(?:\s*[- ]?\s*([a-z]))?\b/i)
  return numbered
    ? 'Grade ' + Number(numbered[1]) + (numbered[2] ? ' ' + numbered[2].toUpperCase() : '')
    : raw
}

const parentClassTargets = (parent: any): string[] => {
  const preciseClasses = (parent.classes ?? []).map((value: unknown) => normalizeClassTarget(value)).filter((value: string) => Boolean(value))
  const fallbackGrades = (parent.grades ?? []).map((value: unknown) => normalizeClassTarget(value)).filter((value: string) => Boolean(value))
  return Array.from(new Set<string>(preciseClasses.length ? preciseClasses : fallbackGrades))
}

const displayName = (parent: any) => [parent.lastName, parent.middleName, parent.firstName].filter(Boolean).join(' ') || 'Destinataire'
const messageRecipient = (message: any) => {
  const person = message.sender?.role === 'PARENT' ? message.sender : message.recipient
  return person
    ? `${[person.lastName, person.middleName, person.firstName].filter(Boolean).join(' ')} — ${person.role}`
    : 'Parent'
}
const isParentIncoming = (message: any) => message.sender?.role === "PARENT"
const messageParentName = (message: any) => isParentIncoming(message) ? displayName(message.sender) : ""
const messageFamilyContext = (message: any) => { const parts = String(message.subject || "").split(" — "); return parts.length > 1 ? parts.at(-1) || "" : "" }

const copy = {
  fr: {
    loadFailed: 'Chargement impossible.', selectParent: 'Sélectionnez au moins un destinataire.', selectChannel: 'Sélectionnez Email ou SMS.', enterMessage: 'Saisissez un sujet et un message.',
    confirmSend: (count: number) => 'Confirmer l’envoi à ' + count + ' destinataire(s) ?', recorded: (count: number, es: number, ef: number, ss: number, sf: number) => 'Message enregistré pour ' + count + ' destinataire(s). Emails placés dans la file sécurisée : ' + es + ', erreurs immédiates : ' + ef + '. SMS placés dans la file sécurisée : ' + ss + ', échecs : ' + sf + '.',
    sendFailed: 'Échec de l’envoi.', confirmDelete: (count: number) => 'Supprimer définitivement ' + count + ' ancien(s) message(s) ?', deleted: (count: number) => count + ' message(s) supprimé(s).', deleteFailed: 'Suppression impossible.',
    recipients: 'Destinataires', families: 'Toutes les entités de l’écosystème', selected: 'sélectionné(s)', parentSearch: 'Nom, email, téléphone, identifiant, classe ou département...', deselect: 'Désélectionner', selectResults: 'Sélectionner les résultats', clear: 'Effacer', noEmail: 'Email absent', noPhone: 'Téléphone absent',
    official: 'Communication officielle', channels: 'Email, SMS et boîte Nexus', subject: 'Sujet', exactMessage: 'Message exact à envoyer...', copyStored: 'Sans préfixe applicatif ; une copie est conservée dans Nexus.', sending: 'Envoi...', sendTo: (count: number) => 'Envoyer à ' + count + ' destinataire(s)',
    history: 'Historique', oldMessages: 'Historique des messages reçus et envoyés', historySearch: 'Parent, sujet, contenu, email, téléphone ou date...', startDate: 'Date de début', endDate: 'Date de fin', results: 'résultat(s)', deleting: 'Suppression...', deleteSelection: 'Supprimer la sélection',
    choice: 'Choix', parent: 'Correspondant', date: 'Date', action: 'Action', view: 'Voir', sentMessage: 'Message envoyé', close: 'Fermer', nexus: 'Nexus', sent: 'Envoyé', failed: 'Échec', logged: 'Enregistré', deliveryTitle: 'Résultat de l’envoi', deliveryIntro: 'Résultat technique reçu pour chaque destinataire.', providerAccepted: 'Accepté par le fournisseur', notSent: 'Non envoyé', finalPending: 'Réception finale à confirmer', deliveryNote: 'Un statut accepté confirme la prise en charge par le serveur email ou l’opérateur SMS. La réception finale dans la boîte mail ou sur le téléphone dépend ensuite du fournisseur.', emailLabel: 'E-mail', smsLabel: 'SMS',
    attachDocument: 'Joindre un fichier audio, vidéo ou document', fileTooLarge: 'Le fichier ne doit pas dépasser 25 Mo.', removeAttachment: 'Retirer la pièce jointe', download: 'Télécharger',
    quickAudience: 'Sélection rapide par classe', quickAudienceHelp: 'Choisissez une ou plusieurs classes : les parents réellement liés aux élèves concernés sont sélectionnés immédiatement, sans parcourir la liste.', allParents: 'Tous les parents', classesChosen: 'classe(s) ciblée(s)', familiesReady: 'famille(s) prête(s)'
    ,cachedData: 'Connexion lente : le dernier registre fiable reste affich\u00e9 pendant la synchronisation.', refresh: 'Actualiser', loadOlder: 'Charger des messages plus anciens', loadingOlder: 'Chargement des archives...', archiveCount: (shown: number, total: number) => shown + ' message(s) affich\u00e9(s) sur ' + total
  },
  en: {
    loadFailed: 'Unable to load communications.', selectParent: 'Select at least one recipient.', selectChannel: 'Select Email or SMS.', enterMessage: 'Enter a subject and a message.',
    confirmSend: (count: number) => 'Confirm delivery to ' + count + ' recipient(s)?', recorded: (count: number, es: number, ef: number, ss: number, sf: number) => 'Message recorded for ' + count + ' recipient(s). Emails placed in the secure queue: ' + es + ', immediate errors: ' + ef + '. SMS placed in the secure queue: ' + ss + ', failed: ' + sf + '.',
    sendFailed: 'Delivery failed.', confirmDelete: (count: number) => 'Permanently delete ' + count + ' old message(s)?', deleted: (count: number) => count + ' message(s) deleted.', deleteFailed: 'Unable to delete messages.',
    recipients: 'Recipients', families: 'All ecosystem entities', selected: 'selected', parentSearch: 'Name, email, phone, ID, class or department...', deselect: 'Deselect', selectResults: 'Select results', clear: 'Clear', noEmail: 'No email', noPhone: 'No phone number',
    official: 'Official communication', channels: 'Email, SMS and Nexus inbox', subject: 'Subject', exactMessage: 'Exact message to send...', copyStored: 'No application prefix; a copy is retained in Nexus.', sending: 'Sending...', sendTo: (count: number) => 'Send to ' + count + ' recipient(s)',
    history: 'History', oldMessages: 'Received and sent message history', historySearch: 'Parent, subject, content, email, phone number or date...', startDate: 'Start date', endDate: 'End date', results: 'result(s)', deleting: 'Deleting...', deleteSelection: 'Delete selection',
    choice: 'Select', parent: 'Contact', date: 'Date', action: 'Action', view: 'View', sentMessage: 'Sent message', close: 'Close', nexus: 'Nexus', sent: 'Sent', failed: 'Failed', logged: 'Recorded', deliveryTitle: 'Delivery result', deliveryIntro: 'Technical result received for each recipient.', providerAccepted: 'Accepted by provider', notSent: 'Not sent', finalPending: 'Final receipt pending confirmation', deliveryNote: 'An accepted status confirms processing by the email server or SMS operator. Final arrival in the inbox or on the phone then depends on the provider.', emailLabel: 'Email', smsLabel: 'SMS',
    attachDocument: 'Attach audio, video or document', fileTooLarge: 'The file must not exceed 25 MB.', removeAttachment: 'Remove attachment', download: 'Download',
    quickAudience: 'Quick selection by class', quickAudienceHelp: 'Choose one or more classes: parents truly linked to the relevant learners are selected immediately, without browsing the list.', allParents: 'All parents', classesChosen: 'class(es) targeted', familiesReady: 'family/families ready'
    ,cachedData: 'Slow connection: the last reliable directory remains visible while synchronization continues.', refresh: 'Refresh', loadOlder: 'Load older messages', loadingOlder: 'Loading archives...', archiveCount: (shown: number, total: number) => shown + ' message(s) shown out of ' + total
  },
} as const

const communicationCachePrefix = 'kcs:nexus:communications:v3'
const readCommunicationCache = (cacheKey: string) => {
  try {
    const raw = window.sessionStorage.getItem(cacheKey) || window.localStorage.getItem(cacheKey) || 'null'
    const parsed = JSON.parse(raw)
    return parsed && Array.isArray(parsed.parents) && Array.isArray(parsed.history) ? parsed : null
  } catch {
    return null
  }
}
const mergeMessages = (current: any[], incoming: any[]) => {
  const byId = new Map(current.map((message) => [message.id, message]))
  incoming.forEach((message) => byId.set(message.id, { ...byId.get(message.id), ...message }))
  return Array.from(byId.values()).sort((left, right) => {
    const dateOrder = new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    return dateOrder || String(right.id).localeCompare(String(left.id))
  })
}

export default function ParentCommunicationPanel() {
  const { i18n } = useTranslation()
  const isTeacher=useAuthStore(state=>state.user?.role==='teacher')
  const isSuperAdmin=useAuthStore(state=>state.user?.id==='configured-superadmin')
  const authenticatedUserId = useAuthStore((state) => state.user?.id || state.user?.email || 'anonymous')
  const communicationCacheKey = `${communicationCachePrefix}:${authenticatedUserId}`
  const cachedCommunication = useMemo(() => readCommunicationCache(communicationCacheKey), [communicationCacheKey])
  const language = (i18n.resolvedLanguage || i18n.language || 'en').startsWith('fr') ? 'fr' : 'en'
  const c = copy[language]
  const [parents, setParents] = useState<any[]>(() => cachedCommunication?.parents ?? [])
  const [selectedParents, setSelectedParents] = useState<string[]>([])
  const [parentQuery, setParentQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState(isTeacher?'STUDENT':'ALL')
  const [gradeFilter, setGradeFilter] = useState('ALL')
  const [contactFilter, setContactFilter] = useState('ALL')
  const [quickClasses, setQuickClasses] = useState<string[]>([])
  const deliveryIntent = useRef<{ signature: string; requestId: string } | null>(null)
  const sendingRef = useRef(false)
  const [channels, setChannels] = useState<Array<'email' | 'sms' | 'nexus'>>(isTeacher?['nexus']:['email','sms'])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const attachmentInput = useRef<HTMLInputElement>(null)
  const addAttachments = (files: File[]) => {
    const next = [...attachments, ...files]
    if (next.length > 8 || next.reduce((sum, file) => sum + file.size, 0) > 25 * 1024 * 1024) { setNotice(language === 'fr' ? 'Maximum 8 fichiers et 25 Mo au total.' : 'Maximum 8 files and 25 MB in total.'); return }
    setAttachments(next); deliveryIntent.current = null
  }
  const [history, setHistory] = useState<any[]>(() => cachedCommunication?.history ?? [])
  const [historyCursor, setHistoryCursor] = useState('')
  const [historyHasMore, setHistoryHasMore] = useState(true)
  const [historyTotal, setHistoryTotal] = useState(() => Number(cachedCommunication?.total || 0))
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [usingCachedData, setUsingCachedData] = useState(() => Boolean(cachedCommunication))
  const [historyQuery, setHistoryQuery] = useState('')
  const [workspaceStep,setWorkspaceStep]=useState('communication-recipients')
  const [receiptCount,setReceiptCount]=useState<number|null>(null)
  useEffect(()=>{if(!isSuperAdmin&&workspaceStep==='communication-receipts')setWorkspaceStep('communication-recipients')},[isSuperAdmin,workspaceStep])
  const [historyFrom, setHistoryFrom] = useState('')
  const [historyTo, setHistoryTo] = useState('')
  const [remoteHistory, setRemoteHistory] = useState<any[] | null>(null)
  const [searchingArchive, setSearchingArchive] = useState(false)
  const [selectedHistory, setSelectedHistory] = useState<string[]>([])
  const [viewingMessage, setViewingMessage] = useState<any | null>(null)
  const [deliveryReport, setDeliveryReport] = useState<any | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState('')

  const load = async () => {
    const [contactsResult, historyResult] = await Promise.allSettled([
      messagesAPI.getParentContacts(),
      messagesAPI.getAll({ box: 'all', limit: 100 }),
    ])
    let refreshed = false
    if (contactsResult.status === 'fulfilled') {
      setParents(contactsResult.value.data?.data ?? [])
      refreshed = true
    }
    if (historyResult.status === 'fulfilled') {
      const next = historyResult.value.data?.data ?? []
      setHistory((current) => mergeMessages(current, next))
      setHistoryCursor(String(historyResult.value.headers['x-next-cursor'] || ''))
      setHistoryHasMore(String(historyResult.value.headers['x-has-more']) === 'true')
      setHistoryTotal(Number(historyResult.value.headers['x-total-count'] || next.length))
      refreshed = true
    }
    if (refreshed) {
      setUsingCachedData(contactsResult.status === 'rejected' || historyResult.status === 'rejected')
      if (contactsResult.status === 'fulfilled' && historyResult.status === 'fulfilled') setNotice('')
    }
    if (!refreshed) throw contactsResult.status === 'rejected' ? contactsResult.reason : historyResult.status === 'rejected' ? historyResult.reason : new Error('Communication refresh failed')
  }

  useEffect(() => {
    void load().catch(() => setNotice(c.loadFailed))
  }, [])

  useEffect(() => {
    const availableIds = new Set(parents.map((parent) => parent.id))
    setSelectedParents((current) => current.filter((id) => availableIds.has(id)))
  }, [parents])

  useEffect(() => {
    if (!parents.length && !history.length) return
    try {
      const reliableSnapshot = { parents, history: history.slice(0, 500), total: historyTotal, savedAt: new Date().toISOString() }
      window.sessionStorage.setItem(communicationCacheKey, JSON.stringify(reliableSnapshot))
      window.localStorage.setItem(communicationCacheKey, JSON.stringify({ ...reliableSnapshot, history: reliableSnapshot.history.slice(0, 200) }))
    } catch {
      // A full browser cache must never prevent the live communication screen.
    }
  }, [communicationCacheKey, history, historyTotal, parents])

  const loadOlderHistory = async () => {
    if (!historyHasMore || !historyCursor || loadingOlder) return
    setLoadingOlder(true)
    try {
      const response = await messagesAPI.getAll({ box: 'all', limit: 100, cursor: historyCursor })
      const rows = response.data?.data ?? []
      setHistory((current) => mergeMessages(current, rows))
      setHistoryCursor(String(response.headers['x-next-cursor'] || ''))
      setHistoryHasMore(String(response.headers['x-has-more']) === 'true')
      setHistoryTotal(Number(response.headers['x-total-count'] || historyTotal))
      setUsingCachedData(false)
    } catch {
      setUsingCachedData(true)
      setNotice(c.loadFailed)
    } finally {
      setLoadingOlder(false)
    }
  }

  const gradeOptions = useMemo(() => {
    const available = new Set<string>(parents.flatMap((person) => person.grades ?? []).map(normalizeGrade).filter(Boolean))
    return [...requiredGradeOptions, ...[...available].filter((grade) => !requiredGradeOptions.includes(grade))]
  }, [parents])


  const parentAudienceGroups = useMemo(() => {
    const groups = new Map<string, Set<string>>()
    parents.filter((person) => person.role === 'PARENT').forEach((parent) => {
      parentClassTargets(parent).forEach((className) => {
        if (!groups.has(className)) groups.set(className, new Set())
        groups.get(className)?.add(parent.id)
      })
    })
    const rank = (label: string) => {
      const k = label.match(/^K([3-5])/)
      if (k) return Number(k[1]) - 3
      const grade = label.match(/^Grade\s+(\d+)/i)
      return grade ? 10 + Number(grade[1]) : 100
    }
    return Array.from(groups.entries())
      .map(([label, ids]) => ({ label, count: ids.size }))
      .sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label, language === 'fr' ? 'fr' : 'en', { numeric: true }))
  }, [language, parents])

  const selectQuickAudience = (nextClasses: string[]) => {
    setQuickClasses(nextClasses)
    setRoleFilter('PARENT')
    setGradeFilter('ALL')
    setContactFilter('ALL')
    setParentQuery('')
    const ids = parents
      .filter((parent) => parent.role === 'PARENT' && nextClasses.some((className) => parentClassTargets(parent).includes(className)))
      .map((parent) => parent.id)
    setSelectedParents(Array.from(new Set(ids)))
  }

  const selectAllParents = () => {
    setQuickClasses([])
    setRoleFilter('PARENT')
    setGradeFilter('ALL')
    setContactFilter('ALL')
    setParentQuery('')
    setSelectedParents(Array.from(new Set(parents.filter((person) => person.role === 'PARENT').map((person) => person.id))))
  }

  const parentRows = useMemo(() => {
    const tokens = parentQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return parents.filter((parent) => {
      const haystack = [displayName(parent), parent.email, parent.phone, parent.accessCode, parent.role, parent.department, parent.function, ...(parent.grades ?? []), ...(parent.classes ?? []), ...((parent.relatedStudents ?? []).flatMap((student: any) => [student.name, student.studentNumber, student.className]))].filter(Boolean).join(' ').toLowerCase()
      return (roleFilter === 'ALL' || parent.role === roleFilter)
        && (gradeFilter === 'ALL' || (parent.grades ?? []).map(normalizeGrade).includes(gradeFilter))
        && (contactFilter === 'ALL' || (contactFilter === 'EMAIL' ? Boolean(parent.email) : contactFilter === 'SMS' ? Boolean(parent.phone) : Boolean(parent.email && parent.phone)))
        && tokens.every((token) => haystack.includes(token))
    })
  }, [parentQuery, parents, roleFilter, gradeFilter, contactFilter])

  useEffect(() => {
    const active = Boolean(historyQuery.trim() || historyFrom || historyTo)
    if (!active) {
      setRemoteHistory(null)
      setSearchingArchive(false)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setSearchingArchive(true)
      void messagesAPI.getAll({
        box: 'all',
        limit: 250,
        q: historyQuery.trim() || undefined,
        from: historyFrom || undefined,
        to: historyTo || undefined,
      }).then((response) => {
        if (!cancelled) setRemoteHistory(response.data?.data ?? [])
      }).catch(() => {
        if (!cancelled) setUsingCachedData(true)
      }).finally(() => {
        if (!cancelled) setSearchingArchive(false)
      })
    }, 450)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [historyFrom, historyQuery, historyTo])

  const historyRows = useMemo(() => {
    const tokens = historyQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const from = historyFrom ? new Date(`${historyFrom}T00:00:00`) : null
    const to = historyTo ? new Date(`${historyTo}T23:59:59.999`) : null
    return (remoteHistory ?? history).filter((message) => {
      const createdAt = new Date(message.createdAt)
      const haystack = [message.subject, message.body, messageRecipient(message), message.recipient?.email, message.recipient?.phone, createdAt.toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US')].filter(Boolean).join(' ').toLowerCase()
      return tokens.every((token) => haystack.includes(token))
        && (!from || createdAt >= from)
        && (!to || createdAt <= to)
    })
  }, [history, historyFrom, historyQuery, historyTo, language, remoteHistory])

  const allParentsSelected = parentRows.length > 0 && parentRows.every((parent) => selectedParents.includes(parent.id))
  const allHistorySelected = historyRows.length > 0 && historyRows.every((message) => selectedHistory.includes(message.id))
  const toggle = (setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) =>
    setter((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])

  const send = async () => {
    if (sendingRef.current) return
    if (!selectedParents.length) return setNotice(c.selectParent)
    if (!channels.length) return setNotice(c.selectChannel)
    if (!subject.trim() || !body.trim()) return setNotice(c.enterMessage)
    if (selectedParents.length > 1 && !await confirmPortalAction(c.confirmSend(selectedParents.length))) return
    sendingRef.current = true
    setBusy(true)
    setNotice('')
    try {
      const signature = JSON.stringify({ recipients: [...selectedParents].sort(), channels: [...channels].sort(), subject: subject.trim(), body: body.trim(), attachment: attachments.map(file => [file.name, file.size, file.lastModified]) })
      if (deliveryIntent.current?.signature !== signature) deliveryIntent.current = { signature, requestId: crypto.randomUUID() }
      const formData = new FormData()
      formData.append('requestId', deliveryIntent.current!.requestId)
      formData.append('language', language === 'fr' ? 'fr' : 'en')
      formData.append('recipientIds', JSON.stringify(selectedParents))
      formData.append('channels', JSON.stringify(channels))
      formData.append('subject', subject.trim())
      formData.append('body', body.trim())
      attachments.forEach(file => formData.append('attachments', file))
      const response = await messagesAPI.deliverToParents(formData)
      const data = response.data?.data
      const delivery = Array.isArray(data?.delivery) ? data.delivery : []
      const emailSent = delivery.filter((row: any) => row.email?.sent || row.email?.queued).length
      const smsSent = delivery.filter((row: any) => row.sms?.sent || row.sms?.queued).length
      const emailFailed = channels.includes('email') ? delivery.length - emailSent : 0
      const smsFailed = channels.includes('sms') ? delivery.length - smsSent : 0
      setNotice(channels.includes('nexus')?(language==='fr'?`Message enregistré dans ${data?.primaryRecipients??0} comptes Nexus. Aucun e-mail ni SMS envoyé.`:`Message stored in ${data?.primaryRecipients??0} Nexus accounts. No email or SMS sent.`):c.recorded(data?.recipients ?? 0, emailSent, emailFailed, smsSent, smsFailed))
      setDeliveryReport({ delivery, channels: data?.channels ?? channels, recipients: data?.recipients ?? delivery.length })
      deliveryIntent.current = null
      setSubject('')
      setBody('')
      setAttachments([])
      setSelectedParents([])
      await load()
    } catch (error: any) {
      setNotice(error?.response?.data?.message ?? c.sendFailed)
    } finally {
      sendingRef.current = false
      setBusy(false)
    }
  }

  const deleteSelected = async () => {
    if (!selectedHistory.length || deleting) return
    if (!await confirmPortalAction(c.confirmDelete(selectedHistory.length))) return
    setDeleting(true)
    setNotice('')
    try {
      const response = await messagesAPI.deleteMany(selectedHistory)
      const deletedCount = response.data?.data?.deletedCount ?? 0
      const selected = new Set(selectedHistory)
      setHistory((current) => current.filter((message) => !selected.has(message.id)))
      setSelectedHistory([])
      setViewingMessage(null)
      setNotice(c.deleted(deletedCount))
    } catch (error: any) {
      setNotice(error?.response?.data?.message ?? c.deleteFailed)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6" data-communications-workspace>
      <header className="nexus-workspace-heading"><Mail size={34}/><div><span className="nexus-workspace-kicker">KCS ORBIT · {language==='fr'?'Communication institutionnelle':'Institutional communications'}</span><h2>{language==='fr'?'Un message précis, les bons destinataires':'A precise message, the right recipients'}</h2><p className="mt-2 max-w-3xl text-sm">{language==='fr'?'Ciblez les familles et les entités, préparez votre message et consultez l’historique des échanges et de leur livraison.':'Target families and identities, prepare your message and review correspondence and delivery history.'}</p></div></header>
      <nav className={"communications-workspace-tabs"+(isSuperAdmin?" has-receipts":"")} role="tablist" aria-label={language==='fr'?'Espaces de communication':'Communication workspaces'}>{[['communication-recipients',language==='fr'?'Destinataires':'Recipients',selectedParents.length],['communication-compose',language==='fr'?'Rédiger et envoyer':'Compose and send',attachments.length],['communication-history',language==='fr'?'Messages et historique':'Messages and history',historyTotal],...(isSuperAdmin?[['communication-receipts',language==='fr'?'Accusés de réception':'Receipt tracking',receiptCount??'…']]:[])].map(([key,label,count])=><button key={key} type="button" role="tab" id={String(key)+'-tab'} aria-controls={String(key)} aria-selected={workspaceStep===key} tabIndex={workspaceStep===key?0:-1} onClick={()=>setWorkspaceStep(String(key))} onKeyDown={event=>{const tabs=Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role=tab]')),i=tabs.indexOf(event.currentTarget),next=event.key==='ArrowRight'?(i+1)%tabs.length:event.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;if(next>=0){event.preventDefault();tabs[next].click();tabs[next].focus()}}}><span>{label}</span><b>{count}</b></button>)}</nav>
      {isSuperAdmin&&workspaceStep==='communication-receipts'&&<section id="communication-receipts" role="tabpanel" aria-labelledby="communication-receipts-tab"><EmailReceiptTracking language={language} onCount={setReceiptCount}/></section>}
      {notice ? <div className="rounded-2xl border border-kcs-blue-200 bg-kcs-blue-50 p-4 text-sm font-semibold text-kcs-blue-800 dark:border-kcs-blue-700 dark:bg-kcs-blue-900/60 dark:text-kcs-blue-100">{notice}</div> : null}
      {usingCachedData ? <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex items-center gap-2"><AlertTriangle size={18} />{c.cachedData}</span>
        <button type="button" className={primaryButton + ' shrink-0'} onClick={() => void load()}>
          {c.refresh}
        </button>
      </div> : null}

      <div className="communications-active-panel min-w-0" hidden={workspaceStep==='communication-history'}>
        <section id="communication-recipients" data-communications-recipient-picker data-communications-step role="tabpanel" aria-labelledby="communication-recipients-tab" hidden={workspaceStep!=='communication-recipients'} className="min-w-0 rounded-2xl border border-sky-200 bg-sky-50 p-5 shadow-sm dark:border-sky-800 dark:bg-kcs-blue-900/50">
          <div className="flex justify-between gap-3">
            <div><p className="text-xs font-bold uppercase text-kcs-gold-600">{c.recipients}</p><h2 className="text-2xl font-bold dark:text-white">{c.families}</h2></div>
            <b className="text-kcs-blue-700 dark:text-white">{selectedParents.length} {c.selected}</b>
          </div>
          <div className="mt-4 rounded-2xl border border-kcs-blue-200 bg-kcs-blue-50/80 p-4 dark:border-kcs-blue-700 dark:bg-kcs-blue-950/60">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div><h3 className="font-black text-kcs-blue-950 dark:text-white">{c.quickAudience}</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-kcs-blue-700 dark:text-kcs-blue-200">{c.quickAudienceHelp}</p></div>
              <button type="button" className={primaryButton + ' shrink-0'} onClick={selectAllParents}><CheckSquare size={17}/>{c.allParents} ({parents.filter((person) => person.role === 'PARENT').length})</button>
            </div>
            <div className="mt-3 flex max-h-40 flex-wrap gap-2 overflow-y-auto pr-1">
              {parentAudienceGroups.map((group) => {
                const active = quickClasses.includes(group.label)
                return <button type="button" key={group.label} data-communication-class data-selected={active} aria-pressed={active} onClick={() => selectQuickAudience(active ? quickClasses.filter((item) => item !== group.label) : [...quickClasses, group.label])} className={'inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition ' + (active ? 'border-kcs-gold-500 bg-kcs-gold-300 text-kcs-blue-950 shadow-sm' : 'border-kcs-blue-200 bg-white text-kcs-blue-900 hover:border-kcs-blue-500 dark:border-kcs-blue-700 dark:bg-kcs-blue-900 dark:text-white')}>
                  {active ? <CheckSquare size={16}/> : <Square size={16}/>}<span data-class-label>{group.label}</span><span className={'rounded-full px-2 py-0.5 text-[11px] ' + (active ? 'bg-kcs-blue-950 text-white' : 'bg-kcs-blue-100 text-kcs-blue-800 dark:bg-kcs-blue-700 dark:text-white')}>{group.count}</span>
                </button>
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-kcs-blue-800 dark:text-kcs-blue-100"><span>{quickClasses.length} {c.classesChosen}</span><span aria-hidden="true">·</span><span>{selectedParents.length} {c.familiesReady}</span></div>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3"><select className={fieldClass} value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setQuickClasses([]); setSelectedParents([]) }}><option value="ALL">{language === 'fr' ? 'Toutes les catégories' : 'All categories'}</option><option value="PARENT">{language === 'fr' ? 'Parents' : 'Parents'}</option><option value="STUDENT">{language === 'fr' ? 'Élèves' : 'Students'}</option><option value="TEACHER">{language === 'fr' ? 'Enseignants' : 'Teachers'}</option><option value="STAFF">{language === 'fr' ? 'Personnel' : 'Staff'}</option><option value="ADMIN">{language === 'fr' ? 'Administrateurs' : 'Administrators'}</option></select><select className={fieldClass} value={gradeFilter} onChange={(event) => { setGradeFilter(event.target.value); setQuickClasses([]); setSelectedParents([]) }}><option value="ALL">{language === 'fr' ? 'Tous les grades' : 'All grades'}</option>{gradeOptions.map((grade) => <option key={String(grade)} value={String(grade)}>{String(grade)}</option>)}</select><select className={fieldClass} value={contactFilter} onChange={(event) => { setContactFilter(event.target.value); setQuickClasses([]); setSelectedParents([]) }}><option value="ALL">{language === 'fr' ? 'Tous les contacts' : 'All contacts'}</option><option value="EMAIL">{language === 'fr' ? 'Avec email' : 'Has email'}</option><option value="SMS">{language === 'fr' ? 'Avec téléphone' : 'Has phone'}</option><option value="BOTH">{language === 'fr' ? 'Email et téléphone' : 'Email and phone'}</option></select></div><input className={fieldClass + ' mt-3'} aria-label={c.parentSearch} value={parentQuery} onChange={(event) => setParentQuery(event.target.value)} placeholder={c.parentSearch} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={primaryButton} onClick={() => { setQuickClasses([]); setSelectedParents(allParentsSelected ? [] : parentRows.map((parent) => parent.id)) }}>
              {allParentsSelected ? <CheckSquare size={17} /> : <Square size={17} />} {allParentsSelected ? c.deselect : c.selectResults}
            </button>
            <button className={primaryButton} onClick={() => { setQuickClasses([]); setSelectedParents([]) }}>{c.clear}</button>
          </div>
          <div className="mt-4 max-h-[480px] space-y-2 overflow-y-auto pr-1">
            {parentRows.map((parent) => {
              const selected = selectedParents.includes(parent.id)
              return <button key={parent.id} data-communication-recipient data-selected={selected} aria-pressed={selected} onClick={() => { setQuickClasses([]); toggle(setSelectedParents, parent.id) }} className={`w-full rounded-xl border p-4 text-left transition ${selected ? 'border-kcs-gold-400 bg-kcs-gold-50 shadow-[inset_4px_0_0_#eab308] dark:bg-kcs-gold-900/20' : 'border-gray-100 bg-gray-50 dark:border-kcs-blue-800 dark:bg-kcs-blue-800/30'}`}>
                <b className="flex items-center gap-2 dark:text-white">{selected ? <CheckSquare size={18} /> : <Square size={18} />}{displayName(parent)}</b>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-300">{parent.email || c.noEmail} · {parent.phone || c.noPhone}</p>
                <div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-full bg-kcs-blue-100 px-2 py-1 text-[11px] font-bold text-kcs-blue-800 dark:bg-kcs-blue-700 dark:text-white">{parent.role}</span>{(parent.grades ?? []).map((grade: string) => <span key={grade} className="rounded-full bg-kcs-gold-100 px-2 py-1 text-[11px] font-bold text-kcs-blue-900 dark:bg-kcs-gold-300 dark:text-kcs-blue-950">{grade}</span>)}{parent.department ? <span className="rounded-full bg-slate-200 px-2 py-1 text-[11px] font-bold text-slate-700 dark:bg-slate-600 dark:text-white">{parent.department}</span> : null}</div><p className="mt-1 text-xs font-semibold text-kcs-blue-600 dark:text-kcs-blue-100">{parent.accessCode}</p>{parent.relatedStudents?.length ? <p className="mt-1 line-clamp-2 text-xs text-violet-700 dark:text-violet-200">{language === 'fr' ? 'Enfant(s) : ' : 'Child/children: '}{parent.relatedStudents.map((student: any) => [student.name, student.className].filter(Boolean).join(' · ')).join('; ')}</p> : null}
              </button>
            })}
          </div>
        </section>

        <section id="communication-compose" data-communications-step role="tabpanel" aria-labelledby="communication-compose-tab" hidden={workspaceStep!=='communication-compose'} className="min-w-0 rounded-2xl border border-sky-200 bg-sky-50 p-5 shadow-sm dark:border-sky-800 dark:bg-kcs-blue-900/50">
          <p className="text-xs font-bold uppercase text-kcs-gold-600">{c.official}</p>
          <h2 className="text-2xl font-bold dark:text-white">{isTeacher?(language==='fr'?'Choisir le canal de communication':'Choose the communication channel'):c.channels}</h2>
          <div className="communications-audience-summary"><span>{selectedParents.length} {c.selected}</span><p>{parents.filter(person=>selectedParents.includes(person.id)).slice(0,5).map(displayName).join(' · ')}{selectedParents.length>5?' …':''}</p><button type="button" onClick={()=>setWorkspaceStep('communication-recipients')}>{language==='fr'?'Modifier les destinataires':'Review recipients'}</button></div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {isTeacher&&<button type="button" aria-pressed={channels.includes('nexus')} onClick={()=>setChannels(['nexus'])} className={primaryButton+' col-span-2 '+(channels.includes('nexus')?'ring-2 ring-kcs-gold-400':'opacity-65')}><MessageSquare size={18}/>{language==='fr'?'Comptes Nexus de mes élèves uniquement':'My learners’ Nexus accounts only'}</button>}{(['email', 'sms'] as const).map((channel) => <button key={channel} onClick={() => setChannels(current=>current.includes(channel)?current.filter(c=>c!==channel):[...current.filter(c=>c!=='nexus'),channel])} className={`${primaryButton} ${channels.includes(channel) ? 'ring-2 ring-kcs-gold-400' : 'opacity-65'}`}>{channel === 'email' ? <Mail size={18} /> : <MessageSquare size={18} />}{channels.includes(channel) ? '✓ ' : ''}{channel.toUpperCase()}</button>)}
          </div>
          <input className={fieldClass + ' mt-4'} aria-label={c.subject} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={c.subject} />
          <textarea className={fieldClass + ' mt-3 min-h-44 resize-y'} aria-label={c.exactMessage} value={body} onChange={(event) => setBody(event.target.value)} placeholder={c.exactMessage} />
          <div className="mt-3 rounded-2xl border border-dashed border-kcs-blue-300 p-4 dark:border-kcs-blue-600">
 <input ref={attachmentInput} type="file" multiple hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,image/jpeg,image/png,image/webp,audio/*,video/mp4,video/webm,video/quicktime" onChange={event => { addAttachments(Array.from(event.target.files || [])); event.target.value = '' }}/>
 <button type="button" className={primaryButton} disabled={busy} onClick={() => attachmentInput.current?.click()}><Paperclip size={18}/>{language === 'fr' ? 'Ajouter des pièces jointes' : 'Add attachments'}</button>
 <p className="mt-2 text-xs text-gray-600 dark:text-gray-200">{attachments.length}/8 · {(attachments.reduce((sum, file) => sum + file.size, 0) / 1048576).toFixed(1)} / 25 {language === 'fr' ? 'Mo au total — documents, images, audio ou vidéo. Tous les fichiers seront joints au même e-mail et accessibles dans Nexus.' : 'MB total — documents, images, audio or video. All files will be attached to the same email and available in Nexus.'}</p>
 <ul className="mt-3 space-y-2">{attachments.map((file, index) => <li key={index} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-kcs-blue-200 p-3 dark:border-kcs-blue-700"><span className="min-w-0 break-words text-sm font-semibold dark:text-white">{file.name} <small className="font-normal">({(file.size / 1048576).toFixed(2)} {language === 'fr' ? 'Mo' : 'MB'})</small></span><button type="button" disabled={busy} className="shrink-0 rounded-lg border border-red-400 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-200" aria-label={(language === 'fr' ? 'Retirer ' : 'Remove ') + file.name} onClick={() => { setAttachments(current => current.filter((_, i) => i !== index)); deliveryIntent.current = null }}>{language === 'fr' ? 'Retirer' : 'Remove'}</button></li>)}</ul>
 </div><AudioRecorder language={language} disabled={busy} onRecorded={file => addAttachments([file])}/>
          <p className="my-3 text-xs text-gray-500 dark:text-gray-300">{c.copyStored}</p>
          <button className={primaryButton + ' w-full'} disabled={busy || !selectedParents.length} onClick={() => void send()}><Send size={18} />{busy ? c.sending : c.sendTo(selectedParents.length)}</button>
        </section>
      </div>

      <section id="communication-history" data-communications-step role="tabpanel" aria-labelledby="communication-history-tab" hidden={workspaceStep!=='communication-history'} className="min-w-0 rounded-2xl border border-sky-200 bg-sky-50 p-5 shadow-sm dark:border-sky-800 dark:bg-kcs-blue-900/50">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div><p className="text-xs font-bold uppercase text-kcs-gold-600">{c.history}</p><h2 className="text-2xl font-bold dark:text-white">{c.oldMessages}</h2><p className="mt-1 text-xs font-semibold text-kcs-blue-600 dark:text-kcs-blue-200">{c.archiveCount(history.length, historyTotal || history.length)}</p></div>
          <div className="grid w-full gap-2 sm:grid-cols-2 xl:max-w-4xl xl:grid-cols-3">
            <input className={fieldClass} aria-label={language==='fr'?'Rechercher dans tous les messages':'Search all messages'} value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder={c.historySearch} />
            <input type="date" className={fieldClass} value={historyFrom} onChange={(event) => setHistoryFrom(event.target.value)} aria-label={c.startDate} />
            <input type="date" className={fieldClass} value={historyTo} onChange={(event) => setHistoryTo(event.target.value)} aria-label={c.endDate} />
          </div>
        </div>
        <div className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 p-3 dark:bg-kcs-blue-800/30">
          <button className={primaryButton} onClick={() => setSelectedHistory((current) => allHistorySelected ? current.filter((id) => !historyRows.some((message) => message.id === id)) : Array.from(new Set([...current, ...historyRows.map((message) => message.id)])))}>
            {allHistorySelected ? <CheckSquare size={17} /> : <Square size={17} />} {allHistorySelected ? c.deselect : c.selectResults}
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-gray-500 dark:text-gray-300">{searchingArchive ? (language === 'fr' ? 'Recherche dans toutes les archives...' : 'Searching all archives...') : historyRows.length + ' ' + c.results} · {selectedHistory.length} {c.selected}</span>
            <button className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40" disabled={!selectedHistory.length || deleting} onClick={() => void deleteSelected()}><Trash2 size={17} />{deleting ? c.deleting : c.deleteSelection}</button>
          </div>
        </div>
        <div className="communications-history-list overflow-x-auto" tabIndex={0} aria-label={c.oldMessages}>
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b text-left text-gray-500 dark:border-kcs-blue-700 dark:text-gray-300"><th className="p-3">{c.choice}</th><th className="p-3">{c.parent}</th><th className="p-3">{c.subject}</th><th className="p-3">{c.date}</th><th className="p-3">{c.action}</th></tr></thead>
            <tbody>{historyRows.map((message) => {
              const selected = selectedHistory.includes(message.id)
              const fromParent = isParentIncoming(message)
              return <tr key={message.id} className={`border-b transition dark:border-kcs-blue-800 ${selected ? 'bg-kcs-gold-50 shadow-[inset_4px_0_0_#eab308] dark:bg-kcs-gold-900/20' : 'hover:bg-gray-50 dark:hover:bg-kcs-blue-800/30'}`}>
                <td className="p-3"><button aria-pressed={selected} onClick={() => toggle(setSelectedHistory, message.id)} className={`rounded-lg border p-2 ${selected ? 'border-kcs-gold-500 bg-kcs-gold-400 text-kcs-blue-950' : 'border-gray-300 dark:border-kcs-blue-700 dark:text-white'}`}>{selected ? <CheckSquare size={19} /> : <Square size={19} />}</button></td>
                <td className="p-3 font-semibold dark:text-white"><span className={`mb-1 inline-flex rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-wide ${fromParent ? "bg-violet-600 text-white" : "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-100"}`}>{fromParent ? (language === "fr" ? "Parent vers école" : "Parent to school") : (language === "fr" ? "École vers destinataire" : "School to recipient")}</span><p>{messageRecipient(message)}</p></td>
                <td className="p-3"><b className="dark:text-white">{message.subject}</b><p className="mt-1 line-clamp-1 text-xs text-gray-500">{message.body}</p></td>
                <td className="p-3 text-gray-500 dark:text-gray-300">{new Date(message.createdAt).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US')}</td>
                <td className="p-3"><button className={primaryButton} onClick={() => setViewingMessage(message)}><Eye size={17} />{c.view}</button></td>
              </tr>
            })}</tbody>
          </table>
        </div>
        {historyHasMore && remoteHistory === null ? <div className="mt-5 flex justify-center">
          <button type="button" className={primaryButton} disabled={loadingOlder || !historyCursor} onClick={() => void loadOlderHistory()}>
            {loadingOlder ? c.loadingOlder : c.loadOlder}
          </button>
        </div> : null}
      </section>

      {deliveryReport ? <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm" onClick={() => setDeliveryReport(null)} role="dialog" aria-modal="true" aria-labelledby="delivery-result-title">
        <section className="max-h-[calc(100vh-2rem)] w-full max-w-3xl overflow-y-auto rounded-3xl border border-kcs-blue-300/30 bg-white p-6 shadow-2xl dark:bg-kcs-blue-950" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-kcs-gold-600">{c.official}</p><h3 id="delivery-result-title" className="mt-2 text-2xl font-bold text-kcs-blue-950 dark:text-white">{c.deliveryTitle}</h3><p className="mt-1 text-sm text-gray-500 dark:text-gray-300">{c.deliveryIntro}</p></div><button className={primaryButton} onClick={() => setDeliveryReport(null)}><X size={17}/>{c.close}</button></div>
          <div className="mt-5 space-y-3">{deliveryReport.delivery.map((row: any) => <article key={`${row.userId}-${row.relationship ?? 'PRIMARY'}`} className="rounded-2xl border border-gray-200 p-4 dark:border-kcs-blue-700 dark:bg-kcs-blue-900/50"><h4 className="font-bold text-kcs-blue-950 dark:text-white">{row.name}</h4><div className="mt-3 grid gap-3 sm:grid-cols-2">{deliveryReport.channels.map((channel: 'email' | 'sms' | 'nexus') => { const result = row[channel]; const accepted = Boolean(result?.sent || result?.queued); const reason = result?.reason === 'SMS_INSUFFICIENT_BALANCE' ? (language === 'fr' ? 'Solde SMS du fournisseur insuffisant.' : 'SMS provider balance is insufficient.') : result?.reason === 'SMS_INVALID_PHONE' ? (language === 'fr' ? 'Numéro de téléphone invalide.' : 'Invalid phone number.') : result?.reason === 'SMTP_SEND_FAILED' ? (language === 'fr' ? 'Le serveur e-mail a temporairement refusé l’envoi.' : 'The email server temporarily rejected delivery.') : result?.reason; return <div key={channel} className={`rounded-xl border p-3 ${accepted ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/30' : 'border-red-300 bg-red-50 dark:border-red-700 dark:bg-red-950/30'}`}><div className="flex items-center gap-2">{accepted ? <CheckCircle2 className="text-emerald-600" size={20}/> : <AlertTriangle className="text-red-600" size={20}/>}<b className="text-kcs-blue-950 dark:text-white">{channel==='nexus'?c.nexus:channel === 'email' ? c.emailLabel : c.smsLabel}</b></div><p className={`mt-2 text-sm font-bold ${accepted ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>{result?.queued ? (language === 'fr' ? 'Enregistré dans la file d’envoi' : 'Recorded in the delivery queue') : accepted ? (channel==='nexus'?(language==='fr'?'Disponible dans la messagerie Nexus':'Available in the Nexus inbox'):c.providerAccepted) : c.notSent}</p>{accepted&&channel!=='nexus' ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{c.finalPending}</p> : reason ? <p className="mt-1 text-xs text-red-700 dark:text-red-300">{reason}</p> : null}</div> })}</div></article>)}</div>
          <div className="mt-5 flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"><AlertTriangle className="mt-0.5 shrink-0" size={20}/><p>{c.deliveryNote}</p></div>
        </section>
      </div> : null}

      {viewingMessage ? <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm" onClick={() => setViewingMessage(null)} role="dialog" aria-modal="true">
        <section className="max-h-[calc(100vh-2rem)] w-full max-w-3xl overflow-y-auto rounded-3xl border border-sky-200 bg-sky-50 p-6 shadow-2xl dark:border-kcs-blue-700 dark:bg-kcs-blue-950" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase text-kcs-gold-600">{isParentIncoming(viewingMessage) ? (language === "fr" ? "Message reçu d’un parent" : "Message received from a parent") : c.sentMessage}</p><h3 className="mt-2 text-2xl font-bold text-kcs-blue-950 dark:text-white">{viewingMessage.subject}</h3><p className="mt-1 text-sm text-gray-500 dark:text-gray-300">{messageRecipient(viewingMessage)} · {new Date(viewingMessage.createdAt).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US')}</p></div><button className={primaryButton} onClick={() => setViewingMessage(null)}><X size={17} />{c.close}</button></div>
          {isParentIncoming(viewingMessage) ? <div className="mt-5 rounded-2xl border border-violet-300 bg-violet-100 p-4 text-violet-950 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-100"><p className="font-bold">{language === "fr" ? "Envoyé par le parent :" : "Sent by parent:"} {messageParentName(viewingMessage)}</p>{messageFamilyContext(viewingMessage) ? <p className="mt-1 text-sm">{language === "fr" ? "Élève ou famille concerné(e) :" : "Student or family concerned:"} {messageFamilyContext(viewingMessage)}</p> : null}</div> : null}
          <div className="mt-5 whitespace-pre-wrap rounded-2xl border border-sky-100 bg-sky-100/70 p-5 leading-7 text-kcs-blue-950 dark:border-kcs-blue-800 dark:bg-kcs-blue-900 dark:text-gray-100">{viewingMessage.body}</div>
          <div className="mt-4 flex flex-wrap gap-2"><span className="rounded-full bg-green-100 px-3 py-1.5 text-xs font-bold text-green-700">{c.nexus} · {viewingMessage.deliveries?.some((item: any) => item.status === 'FAILED') ? c.failed : viewingMessage.deliveries?.some((item: any) => item.status === 'SENT' || item.status === 'DELIVERED') ? c.sent : c.logged}</span></div>
          {viewingMessage.hasAttachment?<MessageAttachment message={viewingMessage}/>:null}
        </section>
      </div> : null}
    </div>
  )
}
