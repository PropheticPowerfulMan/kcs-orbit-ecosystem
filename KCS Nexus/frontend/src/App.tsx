import MobileWorkspaceNavigator from '@/components/shared/MobileWorkspaceNavigator'
import {portalHome} from '@/utils/accountScope'
import AdminWorkspaceTheme from '@/components/admin/AdminWorkspaceTheme'
import PortalDialogTheme from '@/components/shared/PortalDialogTheme'
import ParentMeetingVerification from '@/components/shared/ParentMeetingVerification'
import { useUIStore } from '@/store/uiStore'
import { Component, Suspense, lazy, useEffect, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from '@/components/layout/Layout'
import ProtectedRoute from '@/components/shared/ProtectedRoute'
import { useAuthStore } from '@/store/authStore'
import GlobalTextTranslator from '@/components/shared/GlobalTextTranslator'
import { academicRecordsAPI } from '@/services/api'
const CHUNK_RELOAD_KEY = 'kcs-nexus:last-chunk-recovery'

const lazyWithRecovery = <T extends ComponentType<any>>(importer: () => Promise<{ default: T }>) => lazy(async () => {
  try {
    const module = await importer()
    sessionStorage.removeItem(CHUNK_RELOAD_KEY)
    return module
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const chunkFailed = /ChunkLoadError|Loading chunk|Unable to preload CSS|Failed to fetch dynamically imported module|Importing a module script failed/i.test(message)
    const recoveryKey = `${window.location.pathname}${window.location.search}`
    if (chunkFailed && sessionStorage.getItem(CHUNK_RELOAD_KEY) !== recoveryKey) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, recoveryKey)
      window.location.reload()
      await new Promise<never>(() => undefined)
    }
    throw error
  }
})

const SchoolHandbookPage = lazyWithRecovery(() => import('@/pages/SchoolHandbook'))
const HomePage = lazyWithRecovery(() => import('@/pages/Home'))
const AboutPage = lazyWithRecovery(() => import('@/pages/About'))
const AcademicsPage = lazyWithRecovery(() => import('@/pages/Academics'))
const NewsPage = lazyWithRecovery(() => import('@/pages/News'))
const AdmissionsPage = lazyWithRecovery(() => import('@/pages/Admissions'))
const GalleryPage = lazyWithRecovery(() => import('@/pages/Gallery'))
const ContactPage = lazyWithRecovery(() => import('@/pages/Contact'))
const ApplicationAccessPage = lazyWithRecovery(() => import('@/pages/ApplicationAccess'))
const LoginPage = lazyWithRecovery(() => import('@/pages/Auth/Login'))
const StudentPortal = lazyWithRecovery(() => import('@/pages/StudentPortal'))
const AITutorPage = lazyWithRecovery(() => import('@/pages/StudentPortal/AITutor'))
const StudentForumPage = lazyWithRecovery(() => import('@/pages/StudentForum'))
const ParentPortal = lazyWithRecovery(() => import('@/pages/ParentPortal'))
const ParentForumPage = lazyWithRecovery(() => import('@/pages/ParentForum'))
const TeacherPortal = lazyWithRecovery(() => import('@/pages/TeacherPortal'))
const MediaPortal = lazyWithRecovery(() => import('@/pages/MediaPortal'))
const DisciplineDirectorPortal = lazyWithRecovery(() => import('@/pages/DisciplineDirectorPortal'))
const SeniorTeacherPortal = lazyWithRecovery(() => import('@/pages/SeniorTeacherPortal'))
const StaffPortal = lazyWithRecovery(() => import('@/pages/StaffPortal'))
const IncidentReportsPage = lazyWithRecovery(() => import('@/pages/IncidentReports'))
const ElectivesPage = lazyWithRecovery(() => import('@/pages/Electives'))
const ValueWordPage = lazyWithRecovery(() => import('@/pages/ValueWord'))
const ClassroomPassesPage = lazyWithRecovery(() => import('@/pages/ClassroomPasses'))
const ShiningStudentsPage = lazyWithRecovery(() => import('@/pages/ShiningStudents'))
const CourseSyllabiPage = lazyWithRecovery(() => import('@/pages/CourseSyllabi'))
const AdminDashboard = lazyWithRecovery(() => import('@/pages/Admin'))
const DataMigrationCenter = lazyWithRecovery(() => import('@/pages/Admin/DataMigrationCenter'))

class RouteErrorBoundary extends Component<{ children: ReactNode; routeKey: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Nexus route render failed', error, info)
  }

  componentDidUpdate(previousProps: { routeKey: string }) {
    if (previousProps.routeKey !== this.props.routeKey && this.state.error) {
      this.setState({ error: null })
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="portal-shell flex">
        <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6 dark:bg-kcs-blue-950">
          <section className="w-full max-w-2xl rounded-2xl border border-red-100 bg-white p-6 shadow-xl dark:border-red-900/40 dark:bg-kcs-blue-900">
            <p className="text-xs font-bold uppercase tracking-wide text-red-600 dark:text-red-300">Nexus page error</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-kcs-blue-900 dark:text-white">Cette section n'a pas pu s'afficher.</h1>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{this.state.error.message}</p>
            <button
              type="button"
              className="mt-5 rounded-xl bg-kcs-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-kcs-blue-800"
              onClick={() => this.setState({ error: null })}
            >
              Reessayer
            </button>
          </section>
        </main>
      </div>
    )
  }
}

const AdminDashboardRoute = () => {
  const location = useLocation()
  const { user } = useAuthStore()
  const isSuperAdministrator = user?.id === 'configured-superadmin'

  return (
    <RouteErrorBoundary routeKey={location.pathname}>
      {isSuperAdministrator ? <AdminDashboard /> : <StaffPortal />}
    </RouteErrorBoundary>
  )
}

const PortalRedirect = () => {
  const { user, token, refreshToken } = useAuthStore()

  if (!user || !token || !refreshToken) {
    return <Navigate to="/login" replace />
  }

  return <Navigate to={portalHome(user)} replace />
}

const TranscriptVerificationPage = () => {
  const language=useUIStore(state=>state.language)
  const tr=(fr:string,en:string)=>language==='fr'?fr:en
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const documentId = params.get('document') ?? ''
  const fingerprint = params.get('fingerprint') ?? ''
  const isReportAnalytics = location.pathname.includes('report-card-analytics')
  const isReportCard = !isReportAnalytics && location.pathname.includes('report-card')
  const isGradebook = location.pathname.includes('gradebook')
  const isCertificate = location.pathname.includes('certificate')
  const referenceIsValid = (isReportAnalytics ? /^KCS-RA-\d{8}-[A-Z0-9-]+$/i : isReportCard ? /^KCS-RC-\d{8}-[A-Z0-9-]+$/i : isGradebook ? /^KCS-GB-\d{8}-[A-Z0-9-]+$/i : isCertificate ? /^KCS-(?:CERT|ATT)-\d{8}-[A-Z0-9-]+$/i : /^KCS-TR-(?:PREVIEW-)?\d{8}-[A-Z0-9-]+$/i).test(documentId) && /^[A-F0-9]{6,}$/i.test(fingerprint)
  const [verification,setVerification]=useState<any>(null)
  const [checking,setChecking]=useState(true)
  useEffect(()=>{let active=true;setVerification(null);setChecking(true);if(!referenceIsValid){setChecking(false);return}(isReportAnalytics ? academicRecordsAPI.verifyReportCardAnalytics(documentId,fingerprint) : isReportCard ? academicRecordsAPI.verifyReportCard(documentId,fingerprint) : isGradebook ? academicRecordsAPI.verifyGradebook(documentId,fingerprint) : isCertificate ? academicRecordsAPI.verifyCertificate(documentId,fingerprint) : academicRecordsAPI.verifyTranscript(documentId,fingerprint)).then(response=>{if(active)setVerification(response.data.data)}).catch(()=>{if(active)setVerification(null)}).finally(()=>{if(active)setChecking(false)});return()=>{active=false}},[documentId,fingerprint,referenceIsValid,isReportAnalytics,isReportCard,isGradebook,isCertificate])
  const registeredPreview=verification?.registered===true&&verification?.preview===true

  return (
    <main className="mx-auto min-h-[70vh] w-full max-w-3xl px-4 py-12 sm:px-6">
      <section className="overflow-hidden rounded-3xl border border-kcs-gold-300 bg-white shadow-2xl dark:bg-kcs-blue-900">
        <div className="h-3 bg-kcs-blue-900" />
        <div className="p-6 sm:p-10">
          <p className="text-xs font-black uppercase tracking-[0.24em] text-kcs-gold-600">KCS Nexus · Academic Records</p>
          <h1 className="mt-3 font-display text-3xl font-bold text-kcs-blue-900 dark:text-white">{isReportAnalytics ? 'Report-card analysis verification' : isReportCard ? 'Report-card verification' : isGradebook ? 'Gradebook verification' : isCertificate ? 'Certificate verification' : 'Transcript verification'}</h1>
          <div className={`mt-6 rounded-2xl border p-5 ${registeredPreview ? 'border-amber-300 bg-amber-50 text-amber-950' : verification?.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : checking ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
            <p className="font-bold">{checking ? tr('Vérification en cours…','Verification in progress...') : registeredPreview ? tr('Aperçu enregistré par KCS : ce document n’est pas un relevé académique officiel délivré.','Registered KCS preview: this is not an issued official academic transcript.') : verification?.valid ? tr('Document authentique : vérifié dans le registre officiel KCS.','Authentic document: verified against the official KCS registry.') : tr('Ce document n’est pas enregistré ou n’est pas valide.','This document is not registered or is invalid.')}</p>
            <p className="mt-2 text-sm">The QR code performs a live verification against the official KCS Nexus registry.</p>
          </div>
          {verification?.valid&&isReportAnalytics&&<p className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">{verification.academicYear} · {verification.term} · {verification.rankedCount} ranked learners · {new Date(verification.issuedAt).toLocaleString()}</p>}
          <dl className="mt-6 grid gap-4 text-sm">
            <div className="rounded-xl bg-gray-50 p-4 dark:bg-kcs-blue-800/40"><dt className="font-bold text-gray-500">Document ID</dt><dd className="mt-1 break-all text-kcs-blue-900 dark:text-white">{documentId || 'Not supplied'}</dd></div>
            <div className="rounded-xl bg-gray-50 p-4 dark:bg-kcs-blue-800/40"><dt className="font-bold text-gray-500">Integrity fingerprint</dt><dd className="mt-1 break-all text-kcs-blue-900 dark:text-white">{fingerprint || 'Not supplied'}</dd></div>
          {(verification?.valid||registeredPreview)&&!isReportAnalytics&&<div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900"><b>{verification.recipientName||verification.studentName}</b><p>{[verification.studentNumber,verification.grade].filter(Boolean).join(' · ')}</p><p>{tr('Émetteur','Issuer')}: {verification.issuer||'Kinshasa Christian School'}</p><p>{tr('Enregistré le','Registered')}: {new Date(verification.issuedAt).toLocaleString(language==='fr'?'fr-FR':'en-GB')}</p><p>{tr('Statut','Status')}: {registeredPreview?'PREVIEW':'OFFICIAL'}</p></div>}
          </dl>
          <p className="mt-6 text-xs leading-5 text-gray-500">Security notice: this public page validates the reference format. It does not expose student grades or personal data.</p>
        </div>
      </section>
    </main>
  )
}

const RouteFallback = () => (
  <div className="flex min-h-[40vh] items-center justify-center bg-sky-50 px-4 dark:bg-kcs-blue-950">
    <div className="rounded-2xl border border-kcs-blue-100 bg-white/90 px-6 py-5 text-center shadow-lg dark:border-kcs-blue-800 dark:bg-kcs-blue-900">
      <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-kcs-blue-100 border-t-kcs-blue-700 dark:border-kcs-blue-700 dark:border-t-kcs-gold-400" />
      <p className="mt-3 text-sm font-bold text-kcs-blue-900 dark:text-white">Chargement sécurisé de la page…</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-300">Secure page loading…</p>
    </div>
  </div>
)

const RouteScrollReset = () => {
  const location = useLocation()

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const reset = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      document.querySelectorAll<HTMLElement>('.portal-shell > main').forEach((container) => {
        container.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      })
    }
    reset()
    const frame = window.requestAnimationFrame(reset)
    return () => window.cancelAnimationFrame(frame)
  }, [location.pathname])

  return null
}

const App = () => {
  // Refresh legacy display-only locale helpers without remounting routes or losing drafts.
  useUIStore(state => state.language)
  const location = useLocation()
  return (
    <>
      <AdminWorkspaceTheme/><PortalDialogTheme /><MobileWorkspaceNavigator/>
      <RouteScrollReset />
      <GlobalTextTranslator />
      <RouteErrorBoundary routeKey={location.pathname}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
{['/admin/value-word','/portal/teacher/value-word','/portal/student/value-word','/portal/parent/value-word','/portal/staff/value-word','/portal/senior/value-word','/portal/discipline/value-word','/portal/media/value-word'].map(path=><Route key={path} path={path} element={<ProtectedRoute allowedRoles={['admin','staff','teacher','student','parent']}><ValueWordPage/></ProtectedRoute>}/>)}
{['/portal/teacher/classroom-passes','/portal/student/classroom-passes','/portal/parent/classroom-passes','/admin/classroom-passes','/portal/senior/classroom-passes','/portal/discipline/classroom-passes'].map(path=><Route key={path} path={path} element={<ProtectedRoute allowedRoles={['admin','staff','teacher','student','parent']}><ClassroomPassesPage/></ProtectedRoute>}/>)}
          {['/portal/staff/incident-reports','/admin/incident-reports'].map(path=><Route key={path} path={path} element={<ProtectedRoute allowedRoles={path.startsWith('/admin')?['admin']:['staff']}><IncidentReportsPage/></ProtectedRoute>}/>)}
          {['/portal/staff/shining-students','/admin/shining-students'].map(path=><Route key={path} path={path} element={<ProtectedRoute allowedRoles={path.startsWith('/admin')?['admin']:['staff']}><ShiningStudentsPage/></ProtectedRoute>}/>)}
          {['/portal/teacher/electives','/admin/electives'].map(path=><Route key={path} path={path} element={<ProtectedRoute allowedRoles={path.startsWith('/admin')?['admin']:['teacher']}><ElectivesPage/></ProtectedRoute>}/>)}
          <Route path="/portal/teacher/course-syllabi" element={<ProtectedRoute allowedRoles={['teacher']}><CourseSyllabiPage/></ProtectedRoute>}/>
          <Route path="/shining-students" element={<ProtectedRoute allowedRoles={['admin','staff','teacher','student','parent']}><ShiningStudentsPage /></ProtectedRoute>} />
          <Route path="/course-syllabi" element={<ProtectedRoute allowedRoles={['admin','staff','teacher','student']}><CourseSyllabiPage /></ProtectedRoute>} />
          <Route path="/electives" element={<ProtectedRoute allowedRoles={['admin','teacher','student']}><ElectivesPage /></ProtectedRoute>} />
          <Route
            path="/incident-reports"
            element={
              <ProtectedRoute allowedRoles={['admin', 'staff', 'teacher', 'student', 'parent']}>
                <IncidentReportsPage />
              </ProtectedRoute>
            }
          />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/portal/senior/handbook" element={<ProtectedRoute><SchoolHandbookPage portal /></ProtectedRoute>} />
            <Route path="/portal/discipline/handbook" element={<ProtectedRoute><SchoolHandbookPage portal /></ProtectedRoute>} />
            <Route path="/portal/discipline/*" element={<ProtectedRoute><DisciplineDirectorPortal /></ProtectedRoute>} />
            <Route path="/portal/senior/*" element={<ProtectedRoute><SeniorTeacherPortal /></ProtectedRoute>} />
            <Route path="/school-handbook" element={<SchoolHandbookPage />} />
            <Route path="/admin/handbook" element={<ProtectedRoute allowedRoles={['admin']}><SchoolHandbookPage portal /></ProtectedRoute>} />
            {(['student','parent','teacher','staff'] as const).map(role => <Route key={`handbook-${role}`} path={`/portal/${role}/handbook`} element={<ProtectedRoute allowedRoles={[role]}><SchoolHandbookPage portal /></ProtectedRoute>} />)}
            <Route path="/academics" element={<AcademicsPage />} />
            <Route path="/news" element={<NewsPage />} />
            <Route path="/news/:id" element={<NewsPage />} />
            <Route path="/admissions" element={<AdmissionsPage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/privacy" element={<ContactPage />} />
            <Route path="/terms" element={<AboutPage />} />
            <Route path="/sitemap" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/application-access" element={<ApplicationAccessPage />} />
            <Route path="/verify/parent-meeting" element={<ParentMeetingVerification />} />
            <Route path="/verify/transcript" element={<TranscriptVerificationPage />} />
            <Route path="/verify/report-card-analytics" element={<TranscriptVerificationPage />} />
            <Route path="/verify/report-card" element={<TranscriptVerificationPage />} />
            <Route path="/verify/gradebook" element={<TranscriptVerificationPage />} />
            <Route path="/verify/certificate" element={<TranscriptVerificationPage />} />


            <Route
              path="/portal"
              element={
                <ProtectedRoute>
                  <PortalRedirect />
                </ProtectedRoute>
              }
            />

            <Route
              path="/portal/notifications"
              element={
                <ProtectedRoute>
                  <PortalRedirect />
                </ProtectedRoute>
              }
            />

            <Route
              path="/portal/student"
              element={
                <ProtectedRoute allowedRoles={['student']}>
                  <StudentPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/student/dashboard"
              element={
                <ProtectedRoute allowedRoles={['student']}>
                  <StudentPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/student/ai-tutor"
              element={
                <ProtectedRoute allowedRoles={['student']}>
                  <AITutorPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/student/forum"
              element={
                <ProtectedRoute allowedRoles={['student', 'admin']}>
                  <StudentForumPage />
                </ProtectedRoute>
              }
            />
            {['grades', 'assignments', 'diagnostics', 'timetable', 'messages', 'profile', 'settings'].map((segment) => (
              <Route
                key={segment}
                path={`/portal/student/${segment}`}
                element={
                  <ProtectedRoute allowedRoles={['student']}>
                    <StudentPortal />
                  </ProtectedRoute>
                }
              />
            ))}
            <Route
              path="/portal/student/*"
              element={
                <ProtectedRoute allowedRoles={['student']}>
                  <StudentPortal />
                </ProtectedRoute>
              }
            />

            <Route
              path="/portal/parent"
              element={
                <ProtectedRoute allowedRoles={['parent']}>
                  <ParentPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/parent/dashboard"
              element={
                <ProtectedRoute allowedRoles={['parent']}>
                  <ParentPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/parent/forum"
              element={
                <ProtectedRoute allowedRoles={['parent', 'admin']}>
                  <ParentForumPage />
                </ProtectedRoute>
              }
            />
            {['performance', 'notifications', 'messages', 'calendar', 'profile', 'grades', 'finance', 'settings'].map((segment) => (
              <Route
                key={segment}
                path={`/portal/parent/${segment}`}
                element={
                  <ProtectedRoute allowedRoles={['parent']}>
                    <ParentPortal />
                  </ProtectedRoute>
                }
              />
            ))}
            <Route
              path="/portal/parent/*"
              element={
                <ProtectedRoute allowedRoles={['parent']}>
                  <ParentPortal />
                </ProtectedRoute>
              }
            />

            <Route
              path="/portal/teacher"
              element={
                <ProtectedRoute allowedRoles={['teacher']}>
                  <TeacherPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/teacher/dashboard"
              element={
                <ProtectedRoute allowedRoles={['teacher']}>
                  <TeacherPortal />
                </ProtectedRoute>
              }
            />
            {['courses', 'students', 'attendance', 'assignments', 'grades', 'report-card', 'reports', 'diagnostics', 'timetable', 'resources', 'discipline', 'messages', 'settings'].map((segment) => (
              <Route
                key={segment}
                path={`/portal/teacher/${segment}`}
                element={
                  <ProtectedRoute allowedRoles={['teacher']}>
                    <TeacherPortal />
                  </ProtectedRoute>
                }
              />
            ))}
            <Route
              path="/portal/teacher/*"
              element={
                <ProtectedRoute allowedRoles={['teacher']}>
                  <TeacherPortal />
                </ProtectedRoute>
              }
            />

            <Route path="/portal/media/*" element={<ProtectedRoute allowedRoles={['staff']}><MediaPortal/></ProtectedRoute>}/>
            <Route
              path="/portal/staff"
              element={
                <ProtectedRoute allowedRoles={['staff']}>
                  <StaffPortal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portal/staff/dashboard"
              element={
                <ProtectedRoute allowedRoles={['staff']}>
                  <StaffPortal />
                </ProtectedRoute>
              }
            />
            {['records', 'admissions', 'announcements', 'reports', 'finance', 'messages', 'permissions', 'settings'].map((segment) => (
              <Route
                key={segment}
                path={`/portal/staff/${segment}`}
                element={
                  <ProtectedRoute allowedRoles={['staff']}>
                    <StaffPortal />
                  </ProtectedRoute>
                }
              />
            ))}
            <Route
              path="/portal/staff/*"
              element={
                <ProtectedRoute allowedRoles={['staff']}>
                  <StaffPortal />
                </ProtectedRoute>
              }
            />

            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboardRoute />
                </ProtectedRoute>
              }
            />
            <Route path="/portal/admin" element={<Navigate to="/admin" replace />} />
            <Route path="/portal/admin/student-archives" element={<Navigate to={"/admin/student-archives"+location.search+location.hash} replace />} />
            <Route path="/admin/dashboard" element={<Navigate to="/admin" replace />} />
            <Route
              path="/admin/data-migration"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <DataMigrationCenter />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/*"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboardRoute />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
      </RouteErrorBoundary>
    </>
  )
}

export default App
