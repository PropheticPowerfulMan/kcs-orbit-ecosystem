import {confirmPortalAction} from '@/utils/portalActionDialogs'
import SyllabusAudiencePicker,{type SyllabusTargetMode,syllabusLearnerName} from '@/components/teacher/SyllabusAudiencePicker'
import SyllabusDocumentPreview,{warmSyllabusReader} from '@/components/shared/SyllabusDocumentPreview'
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Download, Eye, FileText, Loader2, Pencil, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import PublishedCalendarStrip from '@/components/shared/PublishedCalendarStrip';
import { usePublishedAcademicCalendar } from '@/hooks/usePublishedAcademicCalendar';
import PortalSidebar from '@/components/layout/PortalSidebar';
import { syllabiAPI } from '@/services/api';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { getLocalizedGreeting, getLocalizedPortalDate } from '@/utils/portalGreeting';

import SubmissionFiles, { fileProblem } from './SubmissionFiles';
import SubmissionFilters from './SubmissionFilters';
import { documents, emptyFilters, indexHistory, searchHistory, type DisplayItem, type Item } from './submissionHistory';

type Learner = {
  userId: string;
  studentNumber: string;
  grade: string;
  section: string;
  user: { firstName: string; middleName?: string; lastName: string };
};
type Course = {
  id: string;
  name: string;
  code: string;
  grade: string;
  syllabus?: Item | null;
  enrollments?: Array<{ student: Learner }>;
};
type EcosystemRecipient = {
  id: string;
  name: string;
  email: string;
  role: string;
  detail?: string;
};
const card = 'nexus-workspace-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-kcs-blue-800 dark:bg-kcs-blue-900';
const field = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm dark:border-kcs-blue-700 dark:bg-kcs-blue-950 dark:text-white';

export default function CourseSyllabi() {
  const account = useAuthStore(s => s.user);
  return account ? <DocumentsWorkspace key={account.id + ':' + account.role}/> : null;
}

function DocumentsWorkspace() {
  const user = useAuthStore((s) => s.user);
  const language = useUIStore((s) => s.language);
  const fr = language === 'fr';
  const teacher = user?.role === 'teacher';
  const { calendar: publishedCalendar } = usePublishedAcademicCalendar();
  const request = useRef(0);
  const [published, setPublished] = useState<Item[] | null>(null),
    [courses, setCourses] = useState<Course[]>([]),
    [listState, setListState] = useState<'pending' | 'ok' | 'failed'>('pending'),
    [courseState, setCourseState] = useState<'pending' | 'ok' | 'failed'>(teacher ? 'pending' : 'ok'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [courseId, setCourseId] = useState(''),
    [year, setYear] = useState(''),
    [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [files, setFiles] = useState<File[]>([]);
  const [targetMode, setTargetMode] = useState<SyllabusTargetMode>('selected'),
    [targetClass, setTargetClass] = useState(''),
    [targetUserIds, setTargetUserIds] = useState<string[]>([]);
  const [ecosystemRecipients, setEcosystemRecipients] = useState<EcosystemRecipient[]>([]),
    [sharedUserIds, setSharedUserIds] = useState<string[]>([]),
    [recipientQuery, setRecipientQuery] = useState(''),
    [recipientRole, setRecipientRole] = useState('ALL');
  const [notice, setNotice] = useState(''),
    [filters, setFilters] = useState({...emptyFilters}),
    [shown, setShown] = useState(12),
    [editing, setEditing] = useState<Item | null>(null),
    [deleting, setDeleting] = useState<Item | null>(null);
  const [preview,setPreview]=useState<DisplayItem|null>(null);
  const [editYear, setEditYear] = useState(''),
    [editTitle, setEditTitle] = useState(''),
    [editDescription, setEditDescription] = useState(''),
    [editFiles, setEditFiles] = useState<File[]>([]);
  const tr = (a: string, b: string) => (fr ? a : b);
  useEffect(() => { if (publishedCalendar?.name) setYear(current => current || publishedCalendar.name) }, [publishedCalendar?.name]);
  const loading = listState === 'pending' || courseState === 'pending';
  const load = async () => {
    const current = ++request.current;
    setError('');
    setListState('pending');
    if (teacher) setCourseState('pending');

    // Render each successful response immediately, even when the other endpoint is slow.
    const historyRequest = syllabiAPI.list().then(({data}) => {
      if (current !== request.current) return;
      if (!Array.isArray(data?.data)) throw new Error('Invalid document list');
      setPublished(data.data);
      setListState('ok');
    }).catch((e) => {
      if (current !== request.current) return;
      if ([401, 403].includes(e?.response?.status)) setPublished(null);
      setListState('failed');
    });
    const courseRequest = teacher && syllabiAPI.teacherCourses().then(({data}) => {
      if (current !== request.current) return;
      if (!Array.isArray(data?.data)) throw new Error('Invalid course list');
      setCourses(data.data);
      setCourseState('ok');
    }).catch(() => {
      if (current !== request.current) return;
      setCourseState('failed');
    });
    await Promise.allSettled([historyRequest, courseRequest]);
  };
  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, []);

  // Only the teacher's own authenticated course response contains this backup view.
  // Students always see exactly the versions returned by the access-filtered list.
  const items = useMemo(() => {
    if (listState === 'ok' || !teacher || courseState !== 'ok') return published ?? [];
    return courses.flatMap(({id, name, code, grade, syllabus}) => syllabus?.fileName
      ? [{...syllabus, id, course: {name, code, grade}}]
      : []);
  }, [published, listState, courseState, teacher, courses]);
  const retry = (
    <button type="button" disabled={loading || busy} onClick={() => void load()}
      className="ml-2 rounded-lg border border-current px-3 py-1 font-bold disabled:opacity-60">
      {tr('Réessayer', 'Retry')}
    </button>
  );
  useEffect(() => {
    if (teacher)
      void syllabiAPI
        .recipientDirectory()
        .then((response) => setEcosystemRecipients(response.data.data || []))
        .catch(() => setEcosystemRecipients([]));
  }, [teacher]);
  const name = (i: Item) => {
    const u = i.course.teacher?.user;
    return u ? [u.lastName, u.middleName, u.firstName].filter(Boolean).join(' ') : tr('Enseignant du cours', 'Course teacher');
  };
  const selected = useMemo(() => courses.find((c) => c.id === courseId), [courses, courseId]);
  const learners = useMemo(() => selected?.enrollments?.map((entry) => entry.student).sort((a, b) => [a.user.lastName, a.user.middleName, a.user.firstName].filter(Boolean).join(' ').localeCompare([b.user.lastName, b.user.middleName, b.user.firstName].filter(Boolean).join(' '), 'fr')) ?? [], [selected]);
  const filteredEcosystemRecipients = useMemo(() => {
    const q = recipientQuery.trim().toLocaleLowerCase();
    return ecosystemRecipients.filter((recipient) => (recipientRole === 'ALL' || recipient.role === recipientRole) && (!q || [recipient.name, recipient.email, recipient.role, recipient.detail].filter(Boolean).join(' ').toLocaleLowerCase().includes(q)));
  }, [ecosystemRecipients, recipientQuery, recipientRole]);
  const history = useMemo(() => {
    const contacts = new Map(ecosystemRecipients.map(p => [p.id, [p.name, p.email, p.detail].filter(Boolean).join(' ')]))
    for (const c of courses) for (const {student} of c.enrollments ?? []) {
      if (!contacts.has(student.userId)) contacts.set(student.userId, [syllabusLearnerName(student), student.studentNumber].join(' '))
    }
    return indexHistory(items, contacts)
  }, [items, courses, ecosystemRecipients])
  const searchableItems = useMemo(() => searchHistory(history, filters), [history, filters])
  const isOwner = (i: DisplayItem) => teacher && courseState === 'ok' && listState === 'ok' && i.isCurrent && courses.some(c => c.id === i.id)
  const updateFilters = (next: typeof filters) => {setFilters(next);setShown(12)}
  const jumpToHistory = () => document.getElementById('document-history')?.scrollIntoView({block:'start'})
  useEffect(() => {
    if (selected) {
      setTitle(tr('Document de ', 'Document for ') + selected.name);
      // A new publication never inherits a previous class-wide audience invisibly.
      setTargetMode('selected');setTargetClass('');setTargetUserIds([]);setSharedUserIds([]);setRecipientQuery('');setRecipientRole('ALL');
    }
  }, [courseId]);
  const learnerTargets = targetMode === 'all' ? [] : targetMode === 'class' ? learners.filter((student) => [student.grade, student.section].filter(Boolean).join(' ') === targetClass).map((student) => student.userId) : targetMode==='single'?targetUserIds.slice(0,1):targetUserIds;
  const resolvedTargets = [...new Set([...learnerTargets, ...sharedUserIds])];
  const publish = async () => {
    setNotice('')
    if (!selected || !files.length || title.trim().length < 2 || !/^\d{4}-\d{4}$/.test(year.trim())) {
      setError(tr('Vérifiez le cours, l’année scolaire, le titre (2 caractères minimum) et les fichiers.', 'Check the course, school year, title (at least 2 characters) and files.'))
      return
    }
    const problem = fileProblem(files, fr)
    if (problem) { setError(problem); return }
    if(targetMode==='class'&&!targetClass){setError(tr('Choisissez la classe ciblée.','Choose the target class.'));return;}
    if (targetMode !== 'all' && !resolvedTargets.length) {
      setError(tr('Sélectionnez au moins un élève destinataire.', 'Select at least one learner recipient.'));
      return;
    }
    const effectiveIds=[...new Set([...(targetMode==='all'?learners.map(s=>s.userId):learnerTargets),...sharedUserIds])];
    const recipients=effectiveIds.map(id=>{const student=learners.find(s=>s.userId===id);return student?syllabusLearnerName(student):ecosystemRecipients.find(p=>p.id===id)?.name||tr('Compte sélectionné','Selected account')});
    if (!effectiveIds.length) {setError(tr('Aucun destinataire pour cet envoi.', 'There are no recipients for this submission.'));return}
    const summary = [selected.name + ' · ' + selected.grade, title.trim(), files.length + tr(' fichier(s)', ' file(s)'), ...files.map(f => '• ' + f.name)].join('\n')
    if(!await confirmPortalAction(summary + '\n\n' + tr('Confirmer la publication pour ','Confirm publication for ')+effectiveIds.length+tr(' compte(s) Nexus ?',' Nexus account(s)?')+'\n'+(targetMode==='all'?tr('Tous les inscrits + destinataires complémentaires.','All enrolled + additional recipients.'):tr('Uniquement les destinataires choisis. Aucun autre élève du cours.','Selected recipients only. No other course learner.'))+'\n\n'+recipients.join('\n')))return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('academicYear', year);
      form.append('title', title);
      form.append('description', description);
      form.append('audienceMode',targetMode==='all'?'COURSE':'SELECTED');
      if(targetMode==='all')form.append('confirmWholeCourse','true');
      if (selected.syllabus?.publishedAt) form.append('expectedPublishedAt',selected.syllabus.publishedAt)
      else form.append('expectEmpty','true')
      form.append('targetUserIds', JSON.stringify(learnerTargets));
      form.append('sharedUserIds', JSON.stringify(sharedUserIds));
      for (const file of files) form.append('file', file);
      const response=await syllabiAPI.publish(courseId, form);
      setFiles([]);
      updateFilters({...emptyFilters});
      setDescription('');
      setTargetMode('selected');setTargetUserIds([]);setTargetClass('');setSharedUserIds([]);
      const delivery = response.data.data.delivery
      setNotice(tr(`${delivery.fileCount} fichier(s) publiés pour ${delivery.recipients} compte(s) Nexus.`, `${delivery.fileCount} file(s) published for ${delivery.recipients} Nexus account(s).`));
      await load();
    } catch (e: any) {
      setError(e.response?.data?.message || tr('Publication impossible.', 'Publication failed.'));
    } finally {
      setBusy(false);
    }
  };
  const download = async (item: DisplayItem) => {
    try {
      const response = await syllabiAPI.download(item.id, item.publishedAt, item.attachment);
      const url = URL.createObjectURL(response.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(tr('Téléchargement impossible.', 'Download failed.'));
    }
  };
  const openEdit = (item: Item) => {
    setEditing(item);
    setEditYear(item.academicYear);
    setEditTitle(item.title);
    setEditDescription(item.description || '');
    setEditFiles([]);
    setError('');
    setNotice('');
  };
  const saveEdit = async () => {
    if (!editing || !editTitle.trim()) {
      setError(tr('Indiquez un titre pour le document.', 'Enter a title for the document.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('academicYear', editYear);
      form.append('title', editTitle.trim());
      form.append('description', editDescription.trim());
      form.append('audienceMode',editing.audienceMode??(editing.targetUserIds?.length||editing.sharedUserIds?.length?'SELECTED':'COURSE'));
      if((editing.audienceMode??(editing.targetUserIds?.length||editing.sharedUserIds?.length?'SELECTED':'COURSE'))==='COURSE')form.append('confirmWholeCourse','true');
      form.append('expectedPublishedAt',editing.publishedAt);
      form.append('targetUserIds', JSON.stringify(editing.targetUserIds ?? []));
      form.append('sharedUserIds', JSON.stringify(editing.sharedUserIds ?? []));
      for (const file of editFiles) form.append('file', file);
      await syllabiAPI.publish(editing.id, form);
      setEditing(null);
      setNotice(editFiles.length ? tr('Les fichiers ont été remplacés. La version précédente reste dans l’historique.', 'Files replaced. The previous version remains in the history.') : tr('Les informations du document ont été mises à jour.', 'The document information was updated.'));
      await load();
    } catch (e: any) {
      setError(e.response?.data?.message || tr('Modification impossible.', 'Update failed.'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      await syllabiAPI.remove(deleting.id);
      setDeleting(null);
      setNotice(tr('Le document a été retiré des espaces élèves.', 'The document was removed from learner dashboards.'));
      await load();
    } catch (e: any) {
      setError(e.response?.data?.message || tr('Suppression impossible.', 'Deletion failed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="portal-shell flex min-h-screen bg-slate-50 dark:bg-kcs-blue-950">
      <PortalSidebar />
      <main data-portal-workspace="syllabus" className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="portal-dashboard-topbar sticky top-0 z-20 border-b px-4 py-3 backdrop-blur-2xl sm:px-6 sm:py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <h1 className="portal-dashboard-title font-display text-xl font-bold leading-tight sm:text-2xl">
                {getLocalizedGreeting(language)}, {user?.firstName || 'KCS'}
              </h1>
              <p className="mt-1 text-sm font-medium text-kcs-blue-700 dark:text-kcs-blue-100">
                {getLocalizedPortalDate(language)} - {teacher ? tr('Publiez des documents et retrouvez vos envois.', 'Publish documents and find previous submissions.') : tr('Retrouvez les documents qui vous sont destinés.', 'Find documents shared with you.')}
              </p>
            </div>
            <button onClick={() => void load()} disabled={loading || busy} className="rounded-xl bg-kcs-blue-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
              <RefreshCw size={16} className={loading ? 'mr-2 inline animate-spin' : 'mr-2 inline'} />
              {tr('Actualiser', 'Refresh')}
            </button>
          </div>
        </div>
        <div className="w-full max-w-none p-4 sm:p-6 lg:p-8">
          <PublishedCalendarStrip/>
          <header className="nexus-workspace-heading nexus-syllabus-hero mb-6">
            <p className="nexus-workspace-kicker">{tr('KCS Nexus · Documents académiques', 'KCS Nexus · Academic documents')}</p>
            <h1 className="mt-2 text-3xl font-bold text-kcs-blue-950 dark:text-white">{tr('Documents des cours', 'Course documents')}</h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">{tr('Documents officiels publiés par chaque enseignant pour les élèves réellement inscrits à son cours.', 'Official documents published by each teacher for learners actually enrolled in the course.')}</p>
            {teacher && <button type="button" onClick={jumpToHistory} className="mt-3 inline-flex items-center gap-2 rounded-xl border border-current px-4 py-2 text-sm font-bold">
              <BookOpen size={16}/>{tr('Historique des envois','Submission history')} · {history.length || listState === 'ok' ? history.length : '…'}
            </button>}
          </header>
          {error && <p className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p>}
          {notice && (
            <p role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 size={18} />
              {notice}
            </p>
          )}
          {teacher && (
            <section className={card}>
              <h2 className="flex items-center gap-2 text-xl font-bold text-kcs-blue-950 dark:text-white">
                <Upload size={20} />
                {tr('Publier des documents', 'Publish documents')}
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-200">{tr('Les fichiers d’un envoi partagent le même titre, la même note et les mêmes destinataires. Chaque compte reçoit une seule notification.', 'All files in a submission share a title, note and audience. Each account receives one notification.')}</p>
              {courseState === 'failed' && (
                <p role="alert" className="mt-3 text-sm text-amber-900 dark:text-amber-200">
                  {tr('Cours indisponibles. Réessayez avant de publier.', 'Courses unavailable. Retry before publishing.')} {retry}
                </p>
              )}
              <fieldset disabled={busy || courseState !== 'ok'} className="mt-5 grid min-w-0 items-start gap-4 md:grid-cols-2">
                <label className="grid gap-1 text-sm font-semibold text-kcs-blue-950 dark:text-white">
                  {tr('Cours concerné', 'Course')}
                  <select className={`${field} h-11 py-2`} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                    <option value="">{tr('Choisir un de mes cours', 'Choose one of my courses')}</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.grade} · {c.code}
                      </option>
                    ))}
                  </select>
                  <small className="font-normal text-slate-500 dark:text-slate-300">{tr('Seuls vos cours officiels sont proposés.', 'Only your official courses are listed.')}</small>
                </label>
                <label className="grid gap-1 text-sm font-semibold text-kcs-blue-950 dark:text-white">
                  {tr('Année scolaire du document', 'Document academic year')}
                  <input className={field} value={year} onChange={(e) => setYear(e.target.value)} pattern="\d{4}-\d{4}" placeholder="2026-2027" />
                  <small className="font-normal text-slate-500 dark:text-slate-300">{tr('Exemple : 2026-2027. Cette année identifie la période scolaire couverte par le document.', 'Example: 2026-2027. This identifies the school year covered by the document.')}</small>
                </label>
                <label className="grid gap-1 text-sm font-semibold text-kcs-blue-950 dark:text-white">{tr('Titre de l’envoi', 'Submission title')}<input className={field} maxLength={180} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Titre de l’envoi', 'Submission title')} /></label>
                <div className="min-w-0 md:col-span-2"><SubmissionFiles files={files} onChange={setFiles} fr={fr} disabled={busy}/></div>
                <SyllabusAudiencePicker learners={learners} mode={targetMode} onMode={mode=>{setTargetMode(mode);setTargetUserIds([]);setTargetClass('')}} category={targetClass} onCategory={setTargetClass} selectedIds={targetUserIds} onSelected={setTargetUserIds} fr={fr}/>
                <fieldset data-syllabus-recipients className="md:col-span-2 rounded-2xl border border-kcs-blue-200 p-4 dark:border-kcs-blue-700">
                  <legend className="px-2 text-sm font-black text-kcs-blue-950 dark:text-white">{tr('Autres destinataires de l’écosystème (facultatif)', 'Other ecosystem recipients (optional)')}</legend>
                  <p className="mb-3 text-xs text-slate-500">{tr('Partagez aussi ce document avec le SuperAdministrateur, le Principal, d’autres enseignants, des parents ou toute autre identité autorisée.', 'Also share this document with Super Administration, the Principal, other teachers, parents, or any other authorised identity.')}</p>
                  <div className="grid gap-2 sm:grid-cols-[1fr_190px]">
                    <input className={field} value={recipientQuery} onChange={(event) => setRecipientQuery(event.target.value)} placeholder={tr('Nom, e-mail, rôle ou classe…', 'Name, email, role or class…')} />
                    <select className={field} value={recipientRole} onChange={(event) => setRecipientRole(event.target.value)}>
                      <option value="ALL">{tr('Tous les rôles', 'All roles')}</option>
                      <option value="ADMIN">Super Administration</option>
                      <option value="STAFF">{tr('Principal / personnel', 'Principal / staff')}</option>
                      <option value="TEACHER">{tr('Enseignants', 'Teachers')}</option>
                      <option value="PARENT">{tr('Parents', 'Parents')}</option>
                      <option value="STUDENT">{tr('Élèves', 'Learners')}</option>
                    </select>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs font-bold text-slate-500">
                    <span>
                      {sharedUserIds.length} {tr('sélectionné(s)', 'selected')}
                    </span>
                    <button type="button" onClick={() => setSharedUserIds([])} className="text-kcs-blue-700 dark:text-sky-200">
                      {tr('Effacer', 'Clear')}
                    </button>
                  </div>
                  <div className="mt-2 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
                    {filteredEcosystemRecipients.map((recipient) => (
                      <label key={recipient.id} data-syllabus-recipient data-selected={sharedUserIds.includes(recipient.id)} className="nxt-recipient">
                        <input type="checkbox" className="mt-1" checked={sharedUserIds.includes(recipient.id)} onChange={() => {if(!sharedUserIds.includes(recipient.id)&&targetMode==='all')setTargetMode('selected');setSharedUserIds((current) => (current.includes(recipient.id) ? current.filter((id) => id !== recipient.id) : [...current, recipient.id]));}} />
                        <span>
                          <b className="block">{recipient.name}</b>
                          <small className="block text-slate-500 dark:text-slate-300">
                            {recipient.role} · {recipient.detail || recipient.email}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="md:col-span-2 rounded-xl border border-teal-300 bg-teal-50 p-4 text-sm text-teal-950 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-100" aria-live="polite"><strong>{tr('2. Vérifier le public avant publication','2. Review the audience before publishing')}</strong><p className="mt-1">{targetMode==='all'?tr('Tous les inscrits à ce cours','All enrolled course learners'):tr('Seulement les destinataires choisis ci-dessus','Only the recipients chosen above')} · {[...new Set([...(targetMode==='all'?learners.map(s=>s.userId):learnerTargets),...sharedUserIds])].length} {tr('compte(s) au total','account(s) in total')}</p>{sharedUserIds.length>0&&<p className="mt-2 text-xs">{tr('Contacts complémentaires : ','Additional contacts: ')}{sharedUserIds.map(id=>ecosystemRecipients.find(p=>p.id===id)?.name||tr('Compte sélectionné','Selected account')).join(' · ')}</p>}<p className="mt-2 text-xs">{tr('Les noms seront demandés à la confirmation. Aucun autre élève ne sera inclus en mode ciblé.','You will review the names in the confirmation. No other learner is included in targeted mode.')}</p></div>
                <label className="md:col-span-2 grid gap-1 text-sm font-semibold text-kcs-blue-950 dark:text-white">
                  {tr('Note d’accompagnement (facultative)', 'Accompanying note (optional)')}
                  <textarea className={[field, 'min-h-24 resize-y'].join(' ')} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tr('Contexte, objectifs, consignes ou message utile aux élèves…', 'Context, objectives, instructions or a helpful message for learners…')} />
                  <small className="font-normal text-slate-500 dark:text-slate-300">{tr('Cette note sera conservée avec cette version dans l’historique.', 'This note will remain attached to this version in the history.')}</small>
                </label>
                {error && <p role="alert" className="break-words text-sm font-semibold text-rose-800 dark:text-rose-200 md:col-span-2">{error}</p>}
                {notice && <p role="status" className="text-sm font-semibold text-emerald-800 dark:text-emerald-200 md:col-span-2">{notice}</p>}
                <button disabled={busy || loading} onClick={() => void publish()} className="md:col-span-2 rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white disabled:opacity-50">
                  {busy ? tr('Publication…', 'Publishing…') : tr('Publier et avertir les destinataires', 'Publish and notify recipients')}
                  {files.length > 0 && ' (' + files.length + ')'}
                </button>
              </fieldset>
            </section>
          )}
          <section className="mt-6 scroll-mt-40" id="document-history">
            <h2 className="mb-3 text-xl font-bold text-kcs-blue-950 dark:text-white">{tr('Historique des envois', 'Submission history')}</h2>
            {listState === 'failed' && (
              <p role="alert" className={card + ' mb-3 text-sm text-amber-900 dark:text-amber-200'}>
                {teacher && courseState === 'ok' && items.length
                  ? tr('Seuls les envois de vos cours sont affichés. Réessayez pour les autres documents.', 'Showing your own course submissions. Retry to load other documents.')
                  : items.length
                    ? tr('Actualisation impossible. La dernière liste chargée reste affichée.', 'Refresh failed. Showing the last loaded list.')
                    : tr('Impossible de charger l’historique. Vérifiez votre connexion et réessayez.', 'History unavailable. Check your connection and retry.')} {retry}
              </p>
            )}
            {(items.length > 0 || listState === 'ok') && <SubmissionFilters items={items} filters={filters} onChange={updateFilters} teacher={teacher} fr={fr} matches={searchableItems.length} total={history.length}/>}
            {!items.length && listState === 'failed' ? null : !items.length && listState === 'pending' ? (
              <div className={card}>{tr('Chargement…', 'Loading…')}</div>
            ) : searchableItems.length === 0 ? (
              <div className={card}>
                <BookOpen className="text-kcs-blue-500" />
                <p className="mt-3 font-bold dark:text-white">{history.length ? tr('Aucun envoi ne correspond à ces critères.', 'No submissions match these filters.') : tr('Aucun document publié pour le moment.', 'No document has been published yet.')}</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {searchableItems.slice(0, shown).map((i) => (
                  <article key={i.id + i.publishedAt} className={card + " min-w-0 [overflow-wrap:anywhere]"}>
                    <div className="flex items-start justify-between gap-3">
                      <FileText className="text-kcs-blue-600" />
                      <span className="rounded-full bg-kcs-blue-50 px-3 py-1 text-xs font-bold text-kcs-blue-700">{i.academicYear}</span>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-kcs-blue-950 dark:text-white">{i.title}</h3>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${i.isCurrent ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600 dark:bg-kcs-blue-800 dark:text-slate-200'}`}>{i.isCurrent ? tr('Version actuelle', 'Current version') : tr('Version archivée', 'Archived version')}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-600 dark:text-slate-300">
                      {i.course.name} · {i.course.grade}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{name(i)}</p>
                    {i.description && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{i.description}</p>}
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-200">
                      {tr('Envoyé le', 'Submitted')} {new Date(i.publishedAt).toLocaleString(fr ? 'fr-FR' : 'en-US',{timeZone:'Africa/Kinshasa'})} · Kinshasa
                    </p>
                    <ul className="mt-3 space-y-2">
                      {documents(i).map((f, attachment) => {
                        const document = {...i, ...f, attachment}
                        return <li key={attachment} className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-600">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">{f.fileName}</div>
                          <small className="block text-slate-600 dark:text-slate-300">{Math.ceil(f.fileSize / 1024)} {tr('Ko','KB')}</small>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {/\.pdf$/i.test(f.fileName) && <button type="button" onMouseEnter={()=>void warmSyllabusReader().catch(()=>undefined)} onFocus={()=>void warmSyllabusReader().catch(()=>undefined)} onClick={()=>setPreview(document)} className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500 px-3 py-2 text-xs font-bold text-teal-900 dark:text-teal-100"><Eye size={15}/>{tr('Lire le PDF','Read PDF')}</button>}
                            <button type="button" onClick={()=>void download(document)} className="inline-flex items-center gap-1.5 rounded-lg bg-kcs-blue-700 px-3 py-2 text-xs font-bold text-white">
                              <Download size={15}/>{tr('Télécharger','Download')}
                            </button>
                          </div>
                        </li>
                      })}
                    </ul>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {isOwner(i) && (
                        <button onClick={() => openEdit(i)} className="rounded-xl border-2 border-kcs-blue-300 px-4 py-2.5 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-600 dark:text-blue-100">
                          <Pencil size={15} className="mr-2 inline" />
                          {tr('Modifier', 'Edit')}
                        </button>
                      )}
                      {isOwner(i) && (
                        <button
                          onClick={() => {
                            setDeleting(i);
                            setError('');
                            setNotice('');
                          }}
                          className="rounded-xl border-2 border-red-200 px-4 py-2.5 text-sm font-bold text-red-700 dark:border-red-800 dark:text-red-200"
                        >
                          <Trash2 size={15} className="mr-2 inline" />
                          {tr('Supprimer', 'Delete')}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
                {shown < searchableItems.length && <button className="col-span-full rounded-xl border border-teal-500 p-3 font-bold dark:text-white" onClick={()=>setShown(n => n+12)}>
                  {tr('Afficher plus', 'Show more')} · {searchableItems.length-shown}
                </button>}
              </div>
            )}
          </section>
        </div>
      </main>
      {preview&&<SyllabusDocumentPreview item={preview} onClose={()=>setPreview(null)} language={language}/>}
      {editing && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onMouseDown={() => {
            if (!busy) setEditing(null);
          }}
        >
          <section data-nexus-dialog-preserve role="dialog" aria-modal="true" aria-labelledby="syllabus-edit-title" className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-kcs-blue-200 bg-[#f4f9ff] shadow-2xl dark:border-kcs-blue-700 dark:bg-kcs-blue-950" onMouseDown={(event) => event.stopPropagation()}>
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 bg-gradient-to-r from-kcs-blue-950 to-kcs-blue-700 px-5 py-4 text-white sm:px-7">
              <div>
                <p className="text-xs font-bold uppercase tracking-[.18em] text-kcs-gold-300">
                  {editing.course.code} · {editing.course.grade}
                </p>
                <h2 id="syllabus-edit-title" className="mt-1 text-xl font-bold sm:text-2xl">
                  {tr('Modifier le document', 'Edit document')}
                </h2>
                <p className="mt-1 text-sm text-blue-100">{editing.course.name}</p>
              </div>
              <button disabled={busy} onClick={() => setEditing(null)} className="rounded-full bg-white/10 p-2 hover:bg-white/20">
                <X size={20} />
              </button>
            </header>
            <div className="grid gap-4 p-5 sm:p-7">
              <label className="grid gap-1 text-sm font-semibold dark:text-white">
                {tr('Année académique', 'Academic year')}
                <input className={field} value={editYear} onChange={(event) => setEditYear(event.target.value)} pattern="\d{4}-\d{4}" />
              </label>
              <label className="grid gap-1 text-sm font-semibold dark:text-white">
                {tr('Titre', 'Title')}
                <input className={field} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm font-semibold dark:text-white">
                {tr('Description', 'Description')}
                <textarea className={[field, 'min-h-28 resize-y'].join(' ')} value={editDescription} onChange={(event) => setEditDescription(event.target.value)} />
              </label>
              <div className="grid min-w-0 gap-2 text-sm dark:text-white">
                <p className="font-bold">{tr('Fichiers actuels','Current files')} · {documents(editing).length}</p>
                <p className="break-words">{documents(editing).map(f=>f.fileName).join(' · ')}</p>
                <p>{tr('Sans ajout, tous les fichiers sont conservés. Une nouvelle sélection remplace le lot complet. La version précédente reste consultable.', 'Leave empty to keep all files. A new selection replaces the entire set. The previous version stays available.')}</p>
                <SubmissionFiles files={editFiles} onChange={setEditFiles} fr={fr} disabled={busy}/>
                {error && <p role="alert" className="text-rose-700 dark:text-rose-200">{error}</p>}
              </div>
              <div className="flex flex-col-reverse gap-3 border-t border-kcs-blue-100 pt-5 sm:flex-row sm:justify-end dark:border-kcs-blue-800">
                <button disabled={busy} onClick={() => setEditing(null)} className="rounded-xl border-2 border-kcs-blue-300 px-5 py-3 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-600 dark:text-blue-100">
                  {tr('Annuler', 'Cancel')}
                </button>
                <button disabled={busy} onClick={() => void saveEdit()} className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
                  {busy ? <Loader2 size={17} className="mr-2 inline animate-spin" /> : <CheckCircle2 size={17} className="mr-2 inline" />}
                  {tr('Enregistrer et notifier', 'Save and notify')}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {deleting && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onMouseDown={() => {
            if (!busy) setDeleting(null);
          }}
        >
          <section role="alertdialog" aria-modal="true" aria-labelledby="syllabus-delete-title" className="w-full max-w-lg rounded-3xl border border-red-200 bg-white p-6 shadow-2xl dark:border-red-900 dark:bg-kcs-blue-950" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200">
              <AlertTriangle />
            </div>
            <h2 id="syllabus-delete-title" className="mt-4 text-xl font-bold text-kcs-blue-950 dark:text-white">
              {tr('Supprimer tous les envois de ce cours ?', 'Delete all submissions for this course?')}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{tr('Tous les fichiers de ce cours, y compris les versions archivées, seront définitivement supprimés. Cette action sera consignée.', 'All files for this course, including archived versions, will be permanently deleted. This action will be logged.')}</p>
            <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800 dark:bg-red-950/40 dark:text-red-200">
              {deleting.title} · {deleting.course.name}
            </p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button disabled={busy} onClick={() => setDeleting(null)} className="rounded-xl border-2 border-kcs-blue-300 px-5 py-3 text-sm font-bold text-kcs-blue-800 dark:border-kcs-blue-600 dark:text-blue-100">
                {tr('Conserver', 'Keep')}
              </button>
              <button disabled={busy} onClick={() => void remove()} className="rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
                {busy ? <Loader2 size={17} className="mr-2 inline animate-spin" /> : <Trash2 size={17} className="mr-2 inline" />}
                {tr('Supprimer définitivement', 'Delete permanently')}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
