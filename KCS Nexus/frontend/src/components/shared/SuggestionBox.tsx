import './suggestionBox.css'
import * as Dialog from '@radix-ui/react-dialog'
import {uiLocale} from '@/utils/uiLocale'
import { showOfficialDocument } from '@/utils/officialDocumentPreview'
import DateSelect from '@/components/shared/DateSelect'
import { useEffect, useMemo, useState, useRef } from 'react'
import { CheckCircle2, Clock3, Eye, LockKeyhole, MessageSquareText, Printer, Search, Send, ShieldCheck, X, HeartHandshake, GraduationCap, Wallet, Sparkles, Loader2, ChevronRight } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { useUIStore } from '@/store/uiStore'
import { getAssetUrl } from '@/utils/assets'
import { suggestionsAPI } from '@/services/api'

type SuggestionStatus = 'New' | 'Under review' | 'Resolved'
type SuggestionRecord = {
  id: string; createdAt: string; category: string; message: string; anonymousRole: string
  status?: SuggestionStatus; privateIdentity: { userId: string; fullName: string; email: string; role: string }
}

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[character] ?? character))

export default function SuggestionBox() {
  const { user } = useAuthStore()
  const language = useUIStore((state) => state.language)
  const tr = (fr: string, en: string) => language === 'fr' ? fr : en
  const submitting = useRef(false)
  const [visibleCount,setVisibleCount] = useState(12)
  const [statusBusy,setStatusBusy] = useState(false)
  const [loading,setLoading] = useState(false)
  const topics = [
    {id:'wellbeing',icon:HeartHandshake,label:tr('Bien-être','Wellbeing')},
    {id:'discipline',icon:ShieldCheck,label:tr('Vie scolaire','School life')},
    {id:'teaching',icon:GraduationCap,label:tr('Apprentissage','Learning')},
    {id:'finance',icon:Wallet,label:tr('Finances','Finance')},
    {id:'safety',icon:LockKeyhole,label:tr('Sécurité','Safety')},
    {id:'other',icon:Sparkles,label:tr('Autre idée','Another idea')},
  ]
  const topicLabel = (id: string) => topics.find(t=>t.id===id)?.label || id
  const statusLabel = (status?: SuggestionStatus) => status === 'Resolved' ? tr('Résolue','Resolved') : status === 'Under review' ? tr('En cours d’examen','Under review') : tr('Nouvelle','New')
  const [category, setCategory] = useState('wellbeing')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const [records, setRecords] = useState<SuggestionRecord[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [requestError, setRequestError] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('All')
  const [authorFilter, setAuthorFilter] = useState('All')
  const [categoryFilter, setCategoryFilter] = useState('All')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selected, setSelected] = useState<SuggestionRecord | null>(null)
  const [identityVisible, setIdentityVisible] = useState(false)
  const isAdmin = user?.role === 'admin'

  useEffect(() => {
    if (!isAdmin) return
    let active = true
    setLoading(true)
    suggestionsAPI.getAll().then((response) => {
      if (!active) return
      const data = (response.data?.data ?? []).map((record: any) => ({
        id: record.id,
        createdAt: record.createdAt,
        category: record.category,
        message: record.message,
        anonymousRole: String(record.anonymousRole ?? '').toLowerCase(),
        status: record.status,
        privateIdentity: {
          userId: record.author?.id ?? '',
          fullName: `${record.author?.firstName ?? ''} ${record.author?.lastName ?? ''}`.trim(),
          email: record.author?.email ?? '',
          role: String(record.author?.role ?? '').toLowerCase(),
        },
      }))
      setRecords(data)
    }).catch((error) => {
      if (active) setRequestError(error?.response?.data?.message || tr('Le registre confidentiel est momentanément indisponible.','The confidential registry is temporarily unavailable.'))
    })
    .finally(()=>{if(active)setLoading(false)})
    return () => { active = false }
  }, [isAdmin])

  const filtered = useMemo(() => records.filter((record) => {
    const haystack = `${record.id} ${record.message} ${record.category} ${record.anonymousRole} ${record.privateIdentity.fullName} ${record.privateIdentity.email} ${record.createdAt}`.toLowerCase()
    const day = record.createdAt.slice(0, 10)
    return (!query.trim() || haystack.includes(query.trim().toLowerCase())) && (categoryFilter === 'All' || record.category === categoryFilter) && (authorFilter === 'All' || record.privateIdentity.userId === authorFilter) && (roleFilter === 'All' || record.anonymousRole === roleFilter) && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo)
  }), [authorFilter, categoryFilter, dateFrom, dateTo, query, records, roleFilter])

  const categories = useMemo(() => Array.from(new Set(records.map((record) => record.category))).sort(), [records])
  const authors = useMemo(() => Array.from(new Map(records.map((record) => [record.privateIdentity.userId, record.privateIdentity])).values()).sort((a, b) => a.fullName.localeCompare(b.fullName)), [records])
  const resetFilters = () => { setQuery(''); setCategoryFilter('All'); setAuthorFilter('All'); setRoleFilter('All'); setDateFrom(''); setDateTo('') }

  const printOfficialRegistry = () => {
    const output = window.open('', '_blank', 'width=1200,height=900')
    if (!output) return
    const logo = new URL(getAssetUrl('images/kcs.jpg'), window.location.origin).href
    const scope = `Category: ${categoryFilter} | Author: ${authorFilter === 'All' ? 'All' : authors.find((author) => author.userId === authorFilter)?.fullName} | Role: ${roleFilter} | Period: ${dateFrom || 'Beginning'} to ${dateTo || 'Today'} | Search: ${query || 'None'}`
    const rows = filtered.map((record, index) => `<tr><td>${index + 1}</td><td><b>${escapeHtml(record.id)}</b><br><small>${escapeHtml(new Date(record.createdAt).toLocaleString(uiLocale()))}</small></td><td>${escapeHtml(record.category)}</td><td>${escapeHtml(record.anonymousRole)}</td><td><b>${escapeHtml(record.privateIdentity.fullName)}</b><br><small>${escapeHtml(record.privateIdentity.email)}</small></td><td>${escapeHtml(record.message)}</td><td>${escapeHtml(record.status ?? 'New')}</td></tr>`).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>KCS Official Suggestion Registry</title><style>@page{size:A4 landscape;margin:13mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#10234f;margin:0}.watermark{position:fixed;left:50%;top:50%;width:430px;height:430px;transform:translate(-50%,-50%);object-fit:contain;opacity:.045;z-index:-1}.header{display:flex;align-items:center;gap:20px;border-bottom:4px solid #d8a928;padding-bottom:14px}.logo{width:105px;height:105px;object-fit:contain}.school{font-size:24px;font-weight:800;margin:0}.title{font-size:18px;font-weight:700;margin:6px 0;color:#167aaa}.seal{margin-left:auto;border:2px solid #a61b1b;color:#a61b1b;padding:8px 12px;font-weight:800;transform:rotate(-2deg)}.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0}.card{border:1px solid #dce3ee;border-radius:8px;padding:10px}.card small{color:#65738b;text-transform:uppercase}.scope{font-size:10px;background:#f3f7fb;border-left:4px solid #167aaa;padding:9px;margin-bottom:12px}table{width:100%;border-collapse:collapse;font-size:9px}th{background:#10234f;color:#fff;padding:8px;text-align:left}td{border:1px solid #dce3ee;padding:7px;vertical-align:top;line-height:1.35}tbody tr:nth-child(even){background:#f7f9fc}small{color:#65738b}.signature{margin:30px 0 12px auto;width:260px;border-top:1px solid #10234f;padding-top:6px;text-align:center;font-size:10px}.footer{display:flex;justify-content:space-between;border-top:1px solid #bcc7d8;padding-top:8px;font-size:9px;color:#65738b}</style></head><body><img class="watermark" src="${logo}" alt=""><header class="header"><img class="logo" src="${logo}" alt="KCS logo"><div><p class="school">KINSHASA CHRISTIAN SCHOOL</p><p class="title">OFFICIAL CONFIDENTIAL SUGGESTION REGISTRY</p><small>KCS Nexus AI · Super Administration</small></div><div class="seal">CONFIDENTIAL</div></header><div class="meta"><div class="card"><small>Total registry</small><br><b>${records.length}</b></div><div class="card"><small>Included</small><br><b>${filtered.length}</b></div><div class="card"><small>Categories</small><br><b>${new Set(filtered.map((record) => record.category)).size}</b></div><div class="card"><small>Roles</small><br><b>${new Set(filtered.map((record) => record.anonymousRole)).size}</b></div></div><div class="scope"><b>Applied scope:</b> ${escapeHtml(scope)}</div><table><thead><tr><th>#</th><th>Reference / Date</th><th>Category</th><th>Role</th><th>Confidential identity</th><th>Suggestion</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="7">No suggestion matches the selected scope.</td></tr>'}</tbody></table><div class="signature">Super Administrator signature and official seal</div><footer class="footer"><span>Generated ${escapeHtml(new Date().toLocaleString(uiLocale()))} · www.kinshasachristianschool.org</span><span>Official KCS Nexus AI confidential document · Unauthorized disclosure prohibited</span></footer><script>window.onload=()=>setTimeout(()=>window.print(),350)</script></body></html>`
    void showOfficialDocument(output, html, { filename: 'KCS-confidential-suggestion-register' })
  }

  const submit = async () => {
    if (message.trim().length < 5 || message.trim().length > 5000 || !user || submitting.current) return
    submitting.current = true
    setIsSubmitting(true)
    setRequestError('')
    setSent(false)
    try {
      await suggestionsAPI.submit({ category, message: message.trim() })
      setMessage('')
      setSent(true)
    } catch (error: any) {
      setRequestError(error?.response?.data?.message || tr('Envoi non confirmé. Votre texte est conservé ; réessayez.','Sending was not confirmed. Your text is preserved; please retry.'))
    } finally {
      submitting.current = false
      setIsSubmitting(false)
    }
  }

  const updateStatus = async (id: string, status: SuggestionStatus) => {
    if(statusBusy)return
    setStatusBusy(true)
    setRequestError('')
    try {
      await suggestionsAPI.updateStatus(id, status)
      const next = records.map((record) => record.id === id ? { ...record, status } : record)
      setRecords(next); setSelected((record) => record?.id === id ? { ...record, status } : record)
    } catch (error: any) {
      setRequestError(error?.response?.data?.message || tr('Le statut n’a pas pu être mis à jour.','The suggestion status could not be updated.'))
    } finally { setStatusBusy(false) }
  }

  const heading = <header className="nxs-sbox-banner"><div className="nxs-sbox-emblem"><MessageSquareText size={25}/></div><div><span className="nxs-sbox-eyebrow">{tr('VOTRE VOIX COMPTE','YOUR VOICE MATTERS')}</span><h2>{isAdmin ? tr('Écouter. Comprendre. Améliorer.','Listen. Understand. Improve.') : tr('Une idée peut tout changer.','One idea can make a difference.')}</h2><p>{isAdmin ? tr('Un espace de suivi attentif des suggestions de notre communauté.','A thoughtful space to follow up on our community’s suggestions.') : tr('Partagez ce qui fonctionne, ce qui vous préoccupe ou ce qui pourrait rendre KCS encore meilleure.','Share what works, what concerns you, or what could make KCS even better.')}</p></div><span className="nxs-sbox-seal"><LockKeyhole size={14}/>{tr('Espace confidentiel','Confidential space')}</span></header>
  if (isAdmin) return <section className="nxs-sbox" data-suggestion-box>
    {heading}<div className="nxs-sbox-content"><div className="nxs-sbox-toolbar"><div><h3>{tr('Registre des suggestions','Suggestion registry')}</h3><p>{tr('Les identités sont réservées au suivi par l’administration autorisée.','Identities are reserved for follow-up by authorized administrators.')}</p></div><button type="button" onClick={printOfficialRegistry} className="nxs-sbox-secondary"><Printer size={16}/>{tr('Imprimer / PDF','Print / PDF')}</button></div>
    <div data-nx-indicators="accent" className="nxs-sbox-counts">{[[tr('Suggestions reçues','Received'),records.length],[tr('Dans cette sélection','In this selection'),filtered.length],[tr('À examiner','To review'),records.filter(r=>!r.status||r.status==='New').length],[tr('Résolues','Resolved'),records.filter(r=>r.status==='Resolved').length]].map(([label,value])=><div key={String(label)}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <label className="nxs-sbox-search"><Search size={17}/><span className="sr-only">{tr('Rechercher les suggestions','Search suggestions')}</span><input value={query} onChange={e=>{setQuery(e.target.value);setVisibleCount(12)}} placeholder={tr('Rechercher un mot, une identité, une référence…','Search a word, an identity, a reference…')}/></label>
    <details className="nxs-sbox-filters"><summary>{tr('Affiner la sélection','Refine selection')}<span>{filtered.length} / {records.length}</span></summary><div className="nxs-sbox-filter-grid">
    <label>{tr('Catégorie','Category')}<select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="All">{tr('Toutes les catégories','All categories')}</option>{categories.map(c=><option key={c} value={c}>{topicLabel(c)}</option>)}</select></label>
    <label>{tr('Auteur','Author')}<select value={authorFilter} onChange={e=>setAuthorFilter(e.target.value)}><option value="All">{tr('Tous les auteurs','All authors')}</option>{authors.map(c=><option key={c.userId} value={c.userId}>{c.fullName}</option>)}</select></label>
    <label>{tr('Rôle','Role')}<select value={roleFilter} onChange={e=>setRoleFilter(e.target.value)}><option value="All">{tr('Tous les rôles','All roles')}</option>{[['student',tr('Élèves','Students')],['parent',tr('Parents','Parents')],['teacher',tr('Enseignants','Teachers')],['staff',tr('Personnel','Staff')],['admin',tr('Administration','Administration')]].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <label>{tr('Du','From')}<DateSelect aria-label={tr('Date de début','Start date')} value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label><label>{tr('Au','To')}<DateSelect aria-label={tr('Date de fin','End date')} value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label></div><button type="button" className="nxs-sbox-text-button" onClick={resetFilters}>{tr('Effacer les filtres','Clear filters')}</button></details>
    {requestError&&<p className="nxs-sbox-error" role="alert">{requestError}</p>}
    <div className="nxs-sbox-records" aria-busy={loading}>{loading?<p className="nxs-sbox-empty"><Loader2 size={18} className="animate-spin"/>{tr('Chargement sécurisé…','Loading securely…')}</p>:filtered.length?filtered.slice(0,visibleCount).map(record=><button type="button" className="nxs-sbox-record" key={record.id} onClick={()=>{setSelected(record);setIdentityVisible(false)}}><span className="nxs-sbox-record-icon"><MessageSquareText size={19}/></span><span className="nxs-sbox-record-copy"><small>{topicLabel(record.category)} · {new Date(record.createdAt).toLocaleDateString(language==='fr'?'fr-FR':'en-GB')}</small><span>{record.message}</span></span><span className="nxs-sbox-status" data-status={record.status||'New'}>{statusLabel(record.status)}</span><ChevronRight size={16}/></button>):<p className="nxs-sbox-empty">{tr('Aucune suggestion dans cette sélection.','No suggestions in this selection.')}</p>}</div>
    {visibleCount<filtered.length&&<button type="button" className="nxs-sbox-secondary" onClick={()=>setVisibleCount(n=>n+12)}>{tr('Afficher davantage','Show more')}</button>}</div>
    <Dialog.Root open={Boolean(selected)} onOpenChange={open=>{if(!open)setSelected(null)}}><Dialog.Portal><Dialog.Overlay className="nxs-sbox-overlay"/><Dialog.Content className="nxs-sbox-dialog" aria-describedby="suggestion-detail-description">{selected&&<><div className="nxs-sbox-dialog-top"><span className="nxs-sbox-eyebrow">{topicLabel(selected.category)}</span><Dialog.Close className="nxs-sbox-icon-button" aria-label={tr('Fermer','Close')}><X size={19}/></Dialog.Close></div><Dialog.Title>{tr('Une voix de notre communauté','A voice from our community')}</Dialog.Title><Dialog.Description id="suggestion-detail-description">{tr('Reçue le','Received on')} {new Date(selected.createdAt).toLocaleString(language==='fr'?'fr-FR':'en-GB')} · {statusLabel(selected.status)}</Dialog.Description><p className="nxs-sbox-full-message">{selected.message}</p><small className="nxs-sbox-reference">{tr('Référence','Reference')}: {selected.id}</small>{identityVisible&&<div className="nxs-sbox-private"><strong>{tr('Identité confidentielle','Confidential identity')}</strong><span>{selected.privateIdentity.fullName}</span><span>{selected.privateIdentity.email}</span><small>{selected.privateIdentity.role} · {selected.privateIdentity.userId}</small></div>}{requestError&&<p className="nxs-sbox-error" role="alert">{requestError}</p>}<div className="nxs-sbox-dialog-actions"><button type="button" className="nxs-sbox-secondary" onClick={()=>setIdentityVisible(v=>!v)}><Eye size={16}/>{identityVisible?tr('Masquer l’identité','Hide identity'):tr('Voir l’identité','View identity')}</button><button type="button" className="nxs-sbox-secondary" disabled={statusBusy} onClick={()=>void updateStatus(selected.id,'Under review')}><Clock3 size={16}/>{tr('Examiner','Review')}</button><button type="button" className="nxs-sbox-send" disabled={statusBusy} onClick={()=>void updateStatus(selected.id,'Resolved')}><CheckCircle2 size={16}/>{tr('Résoudre','Resolve')}</button></div></>}</Dialog.Content></Dialog.Portal></Dialog.Root>
  </section>

  return <section className="nxs-sbox" data-suggestion-box>{heading}<div className="nxs-sbox-content nxs-sbox-compose"><div className="nxs-sbox-main"><h3>{tr('Boîte à suggestions confidentielle','Confidential Suggestion Box')}</h3><p className="nxs-sbox-invitation">{tr('Quel sujet souhaitez-vous aborder ?','What would you like to talk about?')}</p><div className="nxs-sbox-topics" role="group" aria-label={tr('Catégorie de suggestion','Suggestion category')}>{topics.map(({id,icon:Icon,label})=><button key={id} type="button" aria-pressed={category===id} onClick={()=>{setCategory(id);setSent(false)}}><Icon size={17}/>{label}</button>)}</div><label className="nxs-sbox-message-label" htmlFor="confidential-suggestion-message">{tr('Votre point de vue','Your perspective')}</label><textarea id="confidential-suggestion-message" value={message} onChange={e=>{setMessage(e.target.value);setSent(false)}} rows={4} maxLength={5000} placeholder={tr('Décrivez votre idée ou votre préoccupation. Qu’aimeriez-vous voir évoluer ?','Describe your idea or concern. What would you like to see improve?')} aria-describedby="suggestion-writing-help"/><div className="nxs-sbox-compose-bottom"><small id="suggestion-writing-help">{tr('5 caractères minimum','At least 5 characters')} · {message.length.toLocaleString()} / 5,000</small><button type="button" className="nxs-sbox-send" onClick={()=>void submit()} disabled={isSubmitting||message.trim().length<5} aria-busy={isSubmitting}>{isSubmitting?<Loader2 size={17} className="animate-spin"/>:<Send size={17}/>} {isSubmitting?tr('Transmission…','Sending…'):tr('Partager ma suggestion','Share my suggestion')}</button></div>{requestError&&<p className="nxs-sbox-error" role="alert">{requestError}</p>}{sent&&<div className="nxs-sbox-success" role="status"><CheckCircle2 size={21}/><div><strong>{tr('Merci de faire entendre votre voix.','Thank you for sharing your voice.')}</strong><span>{tr('Votre suggestion a bien été enregistrée dans le registre confidentiel.','Your suggestion has been saved in the confidential registry.')}</span></div></div>}</div><aside className="nxs-sbox-trust"><div className="nxs-sbox-trust-icon"><ShieldCheck size={25}/></div><h4>{tr('S’exprimer en confiance','Speak with confidence')}</h4><p>{tr('Votre message est traité confidentiellement par l’administration scolaire autorisée.','Your message is handled confidentially by authorized school administrators.')}</p><p>{tr('Il n’est pas publié auprès des autres utilisateurs. Les administrateurs autorisés peuvent consulter votre identité pour le suivi.','It is not published to other users. Authorized administrators can access your identity for follow-up.')}</p><span><HeartHandshake size={17}/>{tr('Respect · Écoute · Amélioration','Respect · Listening · Improvement')}</span></aside></div></section>
}
