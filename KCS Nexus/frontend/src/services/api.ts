import {beginNexusWrite,finishNexusWrite} from '@/utils/applicationUpdateSafety'
import {READ_RETRY_BUDGET_MS,readRetryDelay,isTemporaryFailure,isSessionRejection} from '@/utils/networkPolicy'
import { useUIStore } from '@/store/uiStore'
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { useAuthStore } from '@/store/authStore'
import { getRouteUrl } from '@/utils/assets'

const configuredApiBase = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5000/api' : '/api')
export const API_BASE = configuredApiBase.replace(/\/$/, '').endsWith('/api')
  ? configuredApiBase.replace(/\/$/, '')
  : `${configuredApiBase.replace(/\/$/, '')}/api`

export const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 40000,
})

type AuthenticatedUser = NonNullable<ReturnType<typeof useAuthStore.getState>['user']>
let refreshSessionPromise: Promise<{ token: string; user: AuthenticatedUser }> | null = null

const refreshSession = async () => {
  if (!refreshSessionPromise) {
    const { refreshToken } = useAuthStore.getState()
    if (!refreshToken) throw new Error('No refresh token')
    refreshSessionPromise = axios.post(`${API_BASE}/auth/refresh`, { refreshToken }, { timeout: 15_000 })
      .then((response) => response.data.data)
      .finally(() => { refreshSessionPromise = null })
  }
  return refreshSessionPromise
}

const decodeJwtExpiry = (token: string) => {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const decoded = JSON.parse(window.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))) as { exp?: number }
    return typeof decoded.exp === 'number' ? decoded.exp * 1000 : null
  } catch {
    return null
  }
}

const accessTokenNeedsRefresh = (token: string) => {
  const expiry = decodeJwtExpiry(token)
  return expiry !== null && expiry - Date.now() < 90_000
}

const mutationMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const feedbackExcludedPaths = ['/auth/login', '/auth/refresh']
type ResilientRequestConfig = InternalAxiosRequestConfig & {
  _applicationWriteKey?: string
  _retry?: boolean
  _networkRetryCount?: number
  _networkStartedAt?: number
}
let connectionWasDegraded = false
const dispatchConnectionDegraded=(attempt=0)=>{connectionWasDegraded=true;window.dispatchEvent(new CustomEvent('ecosystem:connection-degraded',{detail:{attempt}}))}
const dispatchConnectionRestored=()=>{if(connectionWasDegraded){connectionWasDegraded=false;window.dispatchEvent(new CustomEvent('ecosystem:connection-restored'))}}
const waitForNetworkRetry=(milliseconds:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{
 const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve()}
 const cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(new axios.CanceledError('Request canceled'))}
 const timer=window.setTimeout(finish,milliseconds)
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true})
})

const expectsMutationFeedback = (config?: InternalAxiosRequestConfig) => {
  const method = config?.method?.toUpperCase()
  const path = config?.url || ''
  const silent = config?.headers?.['x-silent-feedback'] === 'true'
  return Boolean(method && mutationMethods.has(method) && !silent && !feedbackExcludedPaths.some((entry) => path.includes(entry)))
}

const dispatchMutationFeedback = (type: 'success' | 'error', message: string) => {
  window.dispatchEvent(new CustomEvent(`ecosystem:mutation-${type}`, { detail: { message } }))
}

const defaultSuccessMessage = (method?: string) => {
  if (method === 'POST') return 'Opération créée et enregistrée avec succès.'
  if (method === 'DELETE') return 'Suppression effectuée avec succès.'
  return 'Modification enregistrée avec succès.'
}

const mutationErrorMessage = (error: AxiosError) => {
  const payload = error.response?.data as { message?: string; error?: string } | undefined
  if (payload?.message) return payload.message
  if (payload?.error) return payload.error
  if (error.code === 'ECONNABORTED') return 'Le service a mis trop de temps à répondre. Veuillez réessayer.'
  if (!error.response) return 'Connexion au service impossible. Vérifiez votre connexion puis réessayez.'
  return 'L’opération n’a pas pu être effectuée. Veuillez réessayer.'
}
// Request interceptor - attach JWT token
api.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    const resilient=config as ResilientRequestConfig
    if(mutationMethods.has((config.method||'GET').toUpperCase()))resilient._applicationWriteKey=beginNexusWrite(resilient._applicationWriteKey)
    try {
    resilient._networkStartedAt ??= performance.now()
    if(resilient._networkRetryCount)config.timeout=Math.max(1,Math.min(config.timeout||40000,READ_RETRY_BUDGET_MS-(performance.now()-resilient._networkStartedAt)))
    // Capture URL context before a refresh awaits; retries keep the original request's scope.
    if (!config.headers.has('X-Nexus-Workspace')) {
      const path = window.location.pathname
      if (/^\/portal\/senior(?:\/|$)/.test(path) && (config.url ?? '').startsWith('/academic-records/')) config.headers.set('X-Nexus-Academic-Consultation', 'senior')
      const workspace = /^\/admin(?:\/|$)/.test(path) ? 'admin' : /^\/portal\/staff(?:\/|$)/.test(path) ? 'staff' : /^\/portal\/teacher(?:\/|$)/.test(path) ? 'teacher' : ''
      if (workspace) config.headers.set('X-Nexus-Workspace', workspace)
    }
    if((config.url||'').startsWith('/classroom-passes')&&!config.headers.has('X-Nexus-Pass-Supervision')){const path=window.location.pathname;if(/^\/portal\/discipline(?:\/|$)/.test(path))config.headers.set('X-Nexus-Pass-Supervision','discipline');else if(/^\/portal\/senior(?:\/|$)/.test(path))config.headers.set('X-Nexus-Pass-Supervision','senior')}
    if (/^\/(?:lesson-plan|academy)\/launch$/.test(config.url||'') && !config.headers.has('X-Nexus-Academic-Workspace')) {
      const path=window.location.pathname,user=useAuthStore.getState().user
      const scope=/^\/admin(?:\/|$)/.test(path)?(user?.id==='configured-superadmin'?'superadmin':'principal'):/^\/portal\/senior(?:\/|$)/.test(path)?'senior':user?.role==='student'?'student':'teacher'
      config.headers.set('X-Nexus-Academic-Workspace',scope)
    }
    let { token } = useAuthStore.getState()
    const requestPath = config.url ?? ''
    if (token && !requestPath.includes('/auth/refresh') && !requestPath.includes('/auth/login') && accessTokenNeedsRefresh(token)) {
      const currentRefreshToken = useAuthStore.getState().refreshToken
      if (currentRefreshToken) {
        try {
          const refreshed = await refreshSession()
          token = refreshed.token
          useAuthStore.getState().login(refreshed.user, refreshed.token, currentRefreshToken)
        } catch {
          // The response interceptor remains the final authority for logout.
        }
      }
    }
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type']
    }
    return config
    } catch(error) {finishNexusWrite(resilient._applicationWriteKey);throw error}
  },
  (error) => Promise.reject(error)
)

// Response interceptor - handle token refresh
api.interceptors.response.use(
  (response) => {
    finishNexusWrite((response.config as ResilientRequestConfig)._applicationWriteKey)
    dispatchConnectionRestored()
    const method = response.config.method?.toUpperCase()
    if (expectsMutationFeedback(response.config)) {
      dispatchMutationFeedback('success', response.data?.message || defaultSuccessMessage(method))
    }
    return response
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as ResilientRequestConfig
    try {
    const skipAuthLogout = originalRequest?.headers?.['x-skip-auth-logout'] === 'true'

    // A 410 returned by a dashboard resource means that resource is gone; it
    // must not be interpreted as deletion of the signed-in identity. Only the
    // authentication endpoints are allowed to invalidate the whole session.
    const requestPath = originalRequest?.url ?? ''
    const identityNeedsRevalidation = error.response?.status === 410
      && requestPath.includes('/auth/me')
    if (error.response?.status === 401 && skipAuthLogout) {
      if (expectsMutationFeedback(originalRequest)) dispatchMutationFeedback('error', mutationErrorMessage(error))
      return Promise.reject(error)
    }

    if ((error.response?.status === 401 || identityNeedsRevalidation) && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true

      try {
        const { refreshToken, token: currentToken } = useAuthStore.getState()
        if (currentToken?.startsWith('demo-') || refreshToken?.startsWith('demo-')) {
          useAuthStore.getState().logout()
          window.location.replace(getRouteUrl('login'))
          return Promise.reject(new Error('Legacy demo session cleared. Please sign in again.'))
        }
        if (!refreshToken) throw new Error('No refresh token')

        const { token, user } = await refreshSession()

        useAuthStore.getState().login(user, token, refreshToken)
        originalRequest.headers.Authorization = `Bearer ${token}`
      } catch (refreshError) {
        if(!useAuthStore.getState().refreshToken||isSessionRejection(refreshError as AxiosError)){
          useAuthStore.getState().logout()
          window.location.replace(getRouteUrl('login'))
        }else dispatchConnectionDegraded()
        return Promise.reject(refreshError)
      }
      // Only a refused token refresh ends a session. A retried operation can fail independently.
      return await api(originalRequest)
    }
    const delay=originalRequest&&originalRequest.headers?.['x-no-network-retry']!=='true'?readRetryDelay({
      method:originalRequest.method,attempt:originalRequest._networkRetryCount||0,
      elapsed:performance.now()-(originalRequest._networkStartedAt??performance.now()),status:error.response?.status,code:error.code,
      retryAfter:error.response?.headers?.['retry-after'],
    }):null
    if(delay!==null&&delay!==undefined){
      originalRequest._networkRetryCount=(originalRequest._networkRetryCount||0)+1
      dispatchConnectionDegraded(originalRequest._networkRetryCount)
      await waitForNetworkRetry(delay,originalRequest.signal as AbortSignal|undefined)
      return await api(originalRequest)
    }
    if(isTemporaryFailure(error))dispatchConnectionDegraded()

    if (expectsMutationFeedback(originalRequest)) dispatchMutationFeedback('error', mutationErrorMessage(error))
    return Promise.reject(error)
    } finally {finishNexusWrite(originalRequest?._applicationWriteKey)}
  }
)

// --- Auth API ---
export const authAPI = {
  login: async (identifier: string, password: string, twoFactorCode?: string) => {
    const payload = { email: identifier, password, ...(twoFactorCode ? { twoFactorCode } : {}) }
    try {
      // A rejected sign-in or 2FA attempt belongs to this form, not to session refresh.
      return await api.post('/auth/login', payload, { headers: { 'x-skip-auth-logout': 'true' } })
    } catch (error) {
      const status = (error as AxiosError)?.response?.status
      // Older installed bundles could briefly resolve authentication against
      // the SPA origin during an update. Retry the canonical API URL once.
      if (status !== 405 && status !== 502 && status !== 503 && status !== 504 && (error as AxiosError)?.code !== 'ERR_NETWORK' && (error as AxiosError)?.code !== 'ECONNABORTED') throw error
      return axios.post(window.location.origin + getRouteUrl('api/auth/login'), payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 25_000,
      })
    }
  },
  register: (data: object) =>
    api.post('/auth/register', data),
  googleAuth: (token: string) =>
    api.post('/auth/google', { token }),
  forgotPassword: (email: string, channel: 'email' | 'sms' = 'email') =>
    api.post('/auth/forgot-password', { email, channel }, {headers:{'Accept-Language': useUIStore.getState().language}}),
  resetPassword: (token: string, password: string) =>
    api.post('/auth/reset-password', { token, password }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.put('/auth/change-password', { currentPassword, newPassword }),
  me: () =>
    api.get('/auth/me'),
  avatar: (id: string) =>
    api.get('/auth/avatar/' + encodeURIComponent(id)+'?scope=nexus-personal-v2', { responseType: 'blob' }),
  updateProfile: (data: { firstName?: string; middleName?: string | null; lastName?: string; phone?: string; avatar?: string; bio?: string }) =>
    api.put('/auth/profile', data, { timeout: 90_000 }),
  signature: () => api.get('/auth/signature'),
  updateSignature: (signatureImage: string) => api.put('/auth/signature', { signatureImage }),
  documentAssets: () => api.get('/auth/document-assets'),
  updateDocumentAssets: (data: { signatureImage: string; officialSealImage: string }) => api.put('/auth/document-assets', data),
  updateEmail: (data: { newEmail: string; currentPassword?: string }) =>
    api.put('/auth/email', data),
  toggle2FA: (enabled: boolean) =>
    api.post('/auth/2fa/toggle', { enabled }),
  setup2FA: () => api.post('/auth/2fa/setup'),
  verify2FA: (code: string) =>
    api.post('/auth/2fa/verify', { code }),
}

// --- News API ---
export const newsAPI = {
  uploadAttachment:(file:File)=>{const data=new FormData();data.append('file',file);return api.post('/news/attachments',data,{headers:{'Content-Type':'multipart/form-data'}})},
  getAll: (params?: object) => api.get('/news', { params }),
  getById: (id: string) => api.get(`/news/${id}`),
  getBySlug: (slug: string) => api.get(`/news/slug/${slug}`),
  create: (data: object) => api.post('/news', data),
  update: (id: string, data: object) => api.put(`/news/${id}`, data),
  delete: (id: string) => api.delete(`/news/${id}`),
}

// --- Events API ---
export const eventsAPI = {
  getAll: (params?: object) => api.get('/events', { params }),
  getById: (id: string) => api.get(`/events/${id}`),
  create: (data: object) => api.post('/events', data),
  update: (id: string, data: object) => api.put(`/events/${id}`, data),
  updateLiveStream: (id: string, data: object) => api.patch(`/events/${id}/live-stream`, data),
  delete: (id: string) => api.delete(`/events/${id}`),
}

// --- Students API ---
export const studentsAPI = {
  getAll: (params?: object, config?: object) => api.get('/students', { timeout: 60_000, params, ...config }),
  getMyChildren: () => api.get('/students/me/children', { timeout: 30_000 }),
  getMyOverview: () => api.get('/students/me/overview'),
  getById: (id: string) => api.get(`/students/${id}`),
  create: (data: object, config?: object) => api.post('/students', data, config),
  getGrades: (id: string) => api.get(`/students/${id}/grades`),
  getAssignments: (id: string) => api.get(`/students/${id}/assignments`),
  getTimetable: (id: string) => api.get(`/students/${id}/timetable`),
  getAttendance: (id: string) => api.get(`/students/${id}/attendance`),
  getAnalytics: (id: string) => api.get(`/students/${id}/analytics`),
  getMyAssignments: () => api.get('/students/me/assignments'),
  getMyTimetable: () => api.get('/students/me/timetable'),
  startInteractiveAssignment: (submissionId: string) => api.post(`/students/me/assignments/${submissionId}/start`),
  submitInteractiveAssignment: (submissionId: string, answers: Array<{ questionId: string; answer: unknown }>) => api.post(`/students/me/assignments/${submissionId}/submit-quiz`, { answers }, { timeout: 60_000 }),
  submitMyAssignment: (submissionId: string, fileName: string) => api.patch(`/students/me/assignments/${submissionId}/submit`, { fileName }),
  update: (id: string, data: object, config?: object) => api.put(`/students/${id}`, data, config),
  delete: (id: string, data?: object) => api.post('/entity-archives', { ...data, kind: 'student', identifier: id }),
}

// --- Registry API ---
export const registryAPI = {
  getFamilies: () => api.get('/registry/families'),
  getDirectory: (forceRefresh = false, requireFresh = false, compact = false) => api.get('/registry/directory', {
    timeout: compact ? 15_000 : 60_000,
    ...(compact ? { headers: { 'x-no-network-retry': 'true' } } : {}),
    params: forceRefresh || requireFresh || compact
      ? { ...(compact ? { compact: '1' } : {}), ...(forceRefresh || requireFresh ? { force: '1', _fresh: Date.now() } : {}), ...(requireFresh ? { requireFresh: '1' } : {}) }
      : undefined,
  }),

  createEntity: (entityType: 'parent' | 'student' | 'teacher', data: object) => api.post(`/registry/entities/${entityType}`, data),
  updateEntity: (entityType: 'parent' | 'student' | 'teacher', identifier: string, data: object, identifierType: 'orbitId' | 'externalId' = 'orbitId', config?: object) => api.patch(`/registry/entities/${entityType}/${identifier}`, data, { ...config, params: { identifierType } }),
  resetAccess: (entityType: 'parent' | 'student' | 'teacher', identifier: string) => api.post(`/registry/entities/${entityType}/${encodeURIComponent(identifier)}/reset-access`),
  parentAccessStatuses: () => api.get('/registry/parents/access-statuses'),
  setParentAccess: (identifier: string, blocked: boolean, reason?: string) => api.patch('/registry/parents/' + encodeURIComponent(identifier) + '/account-access', { blocked, reason }),
  deleteEntity: (entityType: 'parent' | 'student' | 'teacher', identifier: string, _identifierType: 'orbitId' | 'externalId' = 'orbitId', data?: object) => api.post('/entity-archives', { ...data, kind: entityType === 'teacher' ? 'employee' : entityType, identifier }),
  registerFamily: (data: object) => api.post('/registry/families', data),
}

export const diagnosticAPI = {
  getTests: () => api.get('/diagnostic-tests'),
  createTest: (data: object) => api.post('/diagnostic-tests', data),
  publishTest: (id: string) => api.post(`/diagnostic-tests/${id}/publish`),
  assignTest: (id: string, data: object) => api.post(`/diagnostic-tests/${id}/assign`, data),
  getMyAssignments: () => api.get('/diagnostic-assignments/me'),
  getSubmissions: () => api.get('/diagnostic-submissions'),
  getReport: (id: string) => api.get(`/diagnostic-submissions/${id}/report`),
  startSubmission: (data: object) => api.post('/diagnostic-submissions/start', data),
  submit: (id: string, answers: object[]) => api.post(`/diagnostic-submissions/${id}/submit`, { answers }),
  approve: (id: string, data: object) => api.post(`/diagnostic-submissions/${id}/approve`, data),
  requestRetake: (id: string, data: object) => api.post(`/diagnostic-submissions/${id}/request-retake`, data),
  getAnalytics: () => api.get('/diagnostic-analytics'),
}

// --- Parent Forum API ---
export const forumAPI = {
  getPosts: () => api.get('/forum/posts'),
  createPost: (data: object) => api.post('/forum/posts', data),
  addComment: (postId: string, data: object) => api.post(`/forum/posts/${postId}/comments`, data),
  getPostAttachment: (id: string) => api.get(`/forum/posts/${id}/attachment`, { responseType: 'blob' }),
  getCommentAttachment: (id: string) => api.get(`/forum/comments/${id}/attachment`, { responseType: 'blob' }),
  getAIReport: () => api.get('/forum/ai-report'),
}

// --- Student Forum API ---
export const studentForumAPI = {
  getPosts: (audience?:'SCHOOL'|'CLASS') => api.get('/student-forum/posts',{params:audience?{audience}:undefined,headers:{'x-silent-feedback':'true'}}),
  getContext: () => api.get('/student-forum/context'),
  createPost: (data: object) => api.post('/student-forum/posts', data),
  addComment: (postId: string, data: object) => api.post(`/student-forum/posts/${postId}/comments`, data),
  getPostAttachment: (id: string) => api.get(`/student-forum/posts/${id}/attachment`, { responseType: 'blob' }),
  getCommentAttachment: (id: string) => api.get(`/student-forum/comments/${id}/attachment`, { responseType: 'blob' }),
  toggleLike: (postId: string) => api.post('/student-forum/posts/' + postId + '/likes'),
  getAIReport: () => api.get('/student-forum/ai-report'),
}

// --- Teachers API ---
export const teachersAPI = {
  getAll: (params?: object) => api.get('/teachers', { params }),
  getById: (id: string) => api.get(`/teachers/${id}`),
  create: (data: object) => api.post('/teachers', data),
  update: (id: string, data: object) => api.put(`/teachers/${id}`, data),
}

export const employeesAPI = {
  getAll: () => api.get('/employees'),
  getById: (id: string) => api.get('/employees/' + id),
  create: (data: object) => api.post('/employees', data),
  update: (id: string, data: object) => api.patch('/employees/' + id, data),
  delete: (id: string, data: {confirmation: string; reason: string; identifier?: string}) => api.post('/entity-archives', { ...data, kind: 'employee', identifier: data.identifier || id }),
  resetAccess: (id: string) => api.post(`/registry/entities/teacher/${encodeURIComponent(id)}/reset-access`),
}

export const teacherWorkspaceAPI = {
  gradebookOverview: () => api.get('/teachers/me/gradebook-overview'),
  saveGradebookWeights: (data: object) => api.put('/teachers/me/gradebook-weights', data, { headers: { 'x-silent-feedback': 'true' } }),
  overview: () => api.get('/teachers/me/overview'),
  get: () => api.get('/teachers/me/workspace'),
  save: (state: Record<string, unknown>, revision?: number, silent = false) => api.put('/teachers/me/workspace', { state, revision }, silent ? { headers: { 'x-silent-feedback': 'true' } } : undefined),
  syncCourse: (data: object, silent = false) => api.put('/teachers/me/courses/sync', data, silent ? {headers:{'x-silent-feedback':'true'}} : undefined),
  deleteCourse: (courseId: string) => api.delete('/teachers/me/courses/' + encodeURIComponent(courseId)),
  attendance: (courseId: string, date?: string) => api.get('/teachers/me/attendance', { params: { courseId, date } }),
  saveAttendance: (data: object) => api.post('/teachers/me/attendance/bulk', data),
  createAssignment: (data: object) => api.post('/teachers/me/assignments', data),
  generateAssignmentDraft: (data: object) => api.post('/teachers/me/assignments/ai-draft', data, { timeout: 60_000 }),
  gradeSubmission: (assignmentId: string, studentId: string, data: object) => api.patch(`/teachers/me/assignments/${assignmentId}/submissions/${studentId}`, data),
  syncAssignmentToGradebook: (assignmentId: string, cycle: { academicYear: string; term: string }) => api.post(`/teachers/me/assignments/${assignmentId}/sync-gradebook`, cycle),
  deleteAssignment: (assignmentId: string) => api.delete(`/teachers/me/assignments/${assignmentId}`),
  generateActivityReport: (data: object) => api.post('/teachers/me/activity-reports/generate', data),
  activityReports: () => api.get('/teachers/me/activity-reports'),
  updateActivityReport: (reportId: string, data: object) => api.patch(`/teachers/me/activity-reports/${reportId}`, data),
  submitActivityReport: (reportId: string) => api.post(`/teachers/me/activity-reports/${reportId}/submit`),
  submittedActivityReports: () => api.get('/teachers/activity-reports/submitted'),
}

export const attendanceAPI = {
  dayAccess: (date: string) => api.get('/attendance/day-access', {params:{date}}),
  teacherHomeroom: (date: string, grade?: string, section?: string) => api.get('/attendance/teacher/homeroom', { params: { date, grade, section } }),
  saveTeacherHomeroom: (data: object) => api.post('/attendance/teacher/homeroom', data, { headers: { 'x-silent-feedback': 'true' } }),
  history: (from?: string, to?: string, options?: { page: number; pageSize?: number; q?: string }) => api.get('/attendance/history', { params: { from, to, ...options } }),
  students: (date: string) => api.get('/attendance/students', { params: { date } }),
  studentAnalytics: (studentId: string) => api.get('/attendance/students/' + studentId + '/analytics'),
  saveStudents: (data: object) => api.post('/attendance/students', data),
  staff: (date?: string) => api.get('/attendance/staff', { params: date ? { date } : undefined }),
  staffHistory: (from?: string, to?: string) => api.get('/attendance/staff/history', { params: { from, to } }),
  saveStaff: (data: object) => api.post('/attendance/staff', data),
  mine: () => api.get('/attendance/staff/me'),
}

export const suggestionsAPI = {
  submit: (data: { category: string; message: string }) => api.post('/suggestions', data),
  getAll: () => api.get('/suggestions'),
  updateStatus: (id: string, status: 'New' | 'Under review' | 'Resolved') => api.patch(`/suggestions/${id}/status`, { status }),
}

// --- Courses API ---
export const coursesAPI = {
  getAll: (params?: object) => api.get('/courses', { params }),
  getById: (id: string) => api.get(`/courses/${id}`),
  create: (data: object) => api.post('/courses', data),
  update: (id: string, data: object) => api.put(`/courses/${id}`, data),
  delete: (id: string) => api.delete(`/courses/${id}`),
}

// --- Admissions API ---
export const admissionsAPI = {
  getAll: (params?: object) => api.get('/admissions', { params }),
  getById: (id: string) => api.get(`/admissions/${id}`),
  getByNumber: (number: string) => api.get(`/admissions/track/${number}`),
  create: (data: object | FormData, options?: {silent?:boolean}) =>
    api.post('/admissions', data, {headers:{...(data instanceof FormData?{'Content-Type':'multipart/form-data'}:{}),...(options?.silent?{'x-silent-feedback':'true'}:{})},timeout:90000}),
  updateStatus: (id: string, status: string, notes?: string) =>
    api.patch(`/admissions/${id}/status`, { status, notes }),
  deleteRejected: (id: string) => api.delete('/admissions/' + encodeURIComponent(id), { data: { confirmed: true }, timeout: 20000 }),
  approve: (id: string, options?: { language?: 'fr' | 'en'; includeAuthentication?: boolean; academicYear?: string }) => api.post('/admissions/' + id + '/approve', options ?? {}),
  uploadDocument: (id: string, formData: FormData) =>
    api.post(`/admissions/${id}/documents`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
}

// --- Media API ---
const mediaUploadPreflight=(data:FormData)=>{const file=data.get('file');return api.get('/media/uploads/access',{params:{kind:file instanceof Blob&&file.type.startsWith('video/')?'VIDEO':'IMAGE',...(file instanceof Blob?{size:file.size}:{})},headers:{'x-ui-language':useUIStore.getState().language}})}
export const mediaAPI = {
  replace: async(id:string,data:FormData) => {await mediaUploadPreflight(data);return api.post(`/media/uploads/${encodeURIComponent(id)}/file`,data,{headers:{'Content-Type':'multipart/form-data'},timeout:3600000})},
  update: (id:string,data:object) => api.put(`/media/${encodeURIComponent(id)}`,data),
  getAll: (params?: object) => api.get('/media', { params }),
  getCategories: () => api.get('/media/categories'),
  upload: async(formData: FormData,onProgress?:(percent:number)=>void,options?:{silent?:boolean}) => {
    await mediaUploadPreflight(formData)
    return api.post('/media/uploads/file',formData,{headers:{'Content-Type':'multipart/form-data',...(options?.silent?{'x-silent-feedback':'true'}:{})},timeout:3600000,onUploadProgress:event=>{if(event.total)onProgress?.(Math.min(99,Math.round(100*event.loaded/event.total)))}})
  },
  delete: (id: string) => api.delete(`/media/${id}`),
}

// --- Contact API ---
export const contactAPI = {
  send: (data: object | FormData) => api.post('/contact', data, {headers:{...(data instanceof FormData?{'Content-Type':'multipart/form-data'}:{}),'x-silent-feedback':'true'},timeout:90000}),
  getAll: (params?:object) => api.get('/contact',{params}),
  getById: (id:string) => api.get('/contact/'+encodeURIComponent(id)),
}

// --- Notifications API ---
export const notificationsAPI = {
  getAll: () => api.get('/notifications'),
  markRead: (id: string) => api.patch(`/notifications/${id}/read`),
  markAllRead: () => api.patch('/notifications/read-all'),
  deleteMany: (ids: string[]) => api.post('/notifications/bulk-delete', { ids }),
}

// --- AI API ---
export const aiAPI = {
  chat: (messages: object[], language?: string) =>
    api.post('/ai/chat', { messages, language }, { headers: { 'x-silent-feedback': 'true' } }),
  teacherAssistant: (
    task: 'dashboard-insights' | 'lesson-plan' | 'quiz' | 'feedback' | 'intervention' | 'meeting-summary',
    context?: string,
  ) => api.post('/ai/teacher-assistant', { task, context }, { timeout: 45000, headers: { 'x-silent-feedback': 'true' } }),
  tutor: (subject: string, question: string, studentId?: string, options?: { language: 'fr' | 'en'; mode: 'coach' | 'practice' | 'review'; history: { role: 'user' | 'assistant'; content: string }[] }) =>
    api.post('/ai/tutor', { subject, question, studentId, ...options }, { timeout: 65000, headers: { 'x-silent-feedback': 'true' } }),
  generateQuiz: (subject: string, topic: string, difficulty: string) =>
    api.post('/ai/quiz', { subject, topic, difficulty }),
  getRecommendations: (studentId: string) =>
    api.get(`/ai/recommendations/${studentId}`),
  analyzePerformance: (studentId: string) =>
    api.get(`/ai/analytics/${studentId}`),
}

// --- Admin API ---
export const adminAPI = {
  getOverview: () => api.get('/admin/overview'),
  getStaffOverview: () => api.get('/admin/staff-overview'),
  getDashboardStats: () => api.get('/admin/stats'),
  getAnalytics: (period?: string) => api.get('/admin/analytics', { params: { period } }),
  exportData: (type: string) => api.get(`/admin/export/${type}`, { responseType: 'blob' }),
}

export const dataMigrationAPI = {
  preview: (data: FormData) => api.post('/data-migration/preview', data),
  jobs: () => api.get('/data-migration/jobs'),
  job: (id: string) => api.get(`/data-migration/jobs/${id}`),
  confirmation: (id: string) => api.get(`/data-migration/jobs/${id}/confirmation`),
  confirm: (id: string, data: { confirmation: string; batchSize?: number; background?: boolean }) => api.post(`/data-migration/jobs/${id}/confirm`, data, { timeout: 30_000, headers: { 'x-no-network-retry': 'true' } }),
  rollback: (id: string, confirmation: string) => api.post(`/data-migration/jobs/${id}/rollback`, { confirmation }),
  mappingTemplates: () => api.get('/data-migration/mapping-templates'),
  saveMappingTemplate: (data: object) => api.post('/data-migration/mapping-templates', data),
  errorReport: (id: string) => api.get(`/data-migration/jobs/${id}/errors.csv`, { responseType: 'blob' }),
  successReport: (id: string) => api.get(`/data-migration/jobs/${id}/success.csv`, { responseType: 'blob' }),
  rollbackReport: (id: string) => api.get(`/data-migration/jobs/${id}/rollback.csv`, { responseType: 'blob' }),
  template: (entity: string, format: 'xlsx' | 'csv' = 'xlsx') => api.get(`/data-migration/templates/${entity}`, { params: { format }, responseType: 'blob' }),
}

export const financeAPI = {
  getEduPaySummary: () => api.get('/finance/edupay-summary'),
  getParentProfile: () => api.get('/finance/parent-profile'),
  getStudentClearance: () => api.get('/finance/student-clearance'),
}

export const messagesAPI = {
  getAll: (params?: { q?: string; box?: string; limit?: number; cursor?: string; from?: string; to?: string }) => api.get('/messages', { params, timeout: 20_000 }),
  getHistory: async (params?: { q?: string; box?: string; from?: string; to?: string }) => {
    const records: any[] = []
    const seen = new Set<string>()
    let cursor = ''
    let lastResponse: any = null
    for (let page = 0; page < 40; page += 1) {
      const response = await api.get('/messages', { params: { ...params, limit: 250, ...(cursor ? { cursor } : {}) }, timeout: 25_000 })
      lastResponse = response
      const batch = Array.isArray(response.data?.data) ? response.data.data : []
      batch.forEach((message: any) => {
        if (!seen.has(message.id)) { seen.add(message.id); records.push(message) }
      })
      const hasMore = String(response.headers?.['x-has-more'] ?? '').toLowerCase() === 'true'
      const nextCursor = String(response.headers?.['x-next-cursor'] ?? '')
      if (!hasMore || !nextCursor || nextCursor === cursor) break
      cursor = nextCursor
    }
    if (!lastResponse) return api.get('/messages', { params: { ...params, limit: 250 }, timeout: 25_000 })
    return { ...lastResponse, data: { ...lastResponse.data, data: records } }
  },
  getContacts: () => api.get('/messages/contacts'),
  getParentContacts: () => api.get('/messages/parent-contacts', { timeout: 15_000 }),
  deliverToParents: (data: FormData) => { if (!data.has('language')) data.set('language', useUIStore.getState().language); return api.post('/messages/parent-delivery', data, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180_000 }) },
  attachment: (id: string, fileId?: string) => api.get('/messages/' + id + (fileId ? '/attachments/' + encodeURIComponent(fileId) : '/attachment'), { responseType: 'blob' }),
  send: (data: FormData | { recipientId: string; subject: string; body: string; language?: 'fr' | 'en' }) => { if (data instanceof FormData) { if (!data.has('language')) data.set('language', useUIStore.getState().language); return api.post('/messages', data, { headers: { 'Content-Type': 'multipart/form-data' } }) }; return api.post('/messages', { language: useUIStore.getState().language, ...data }) },
  broadcast: (data: { audience: 'ALL' | 'PARENTS' | 'STUDENTS' | 'TEACHERS' | 'STAFF' | 'GRADE_9_12_FAMILIES'; subject: string; body: string; language?: 'fr' | 'en' }) => api.post('/messages/broadcast', { language: useUIStore.getState().language, ...data }),
  markRead: (id: string) => api.patch(`/messages/${id}/read`),
  deleteMany: (ids: string[]) => api.post('/messages/bulk-delete', { ids }),
}


export const incidentReportsAPI = {
  list: (params?: Record<string, string | number>) => api.get('/incident-reports', { params }),
  create: (data: FormData) => api.post('/incident-reports', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  attachment: (id: string) => api.get(`/incident-reports/${id}/attachment`, { responseType: 'blob' }),
  updateStatus: (id: string, data: { status: 'SUBMITTED' | 'UNDER_REVIEW' | 'CLOSED'; adminNotes?: string }) => api.patch(`/incident-reports/${id}/status`, data),
  verify: (reference: string) => api.get(`/incident-reports/verify/${encodeURIComponent(reference)}`),
}

export const electivesAPI = {
  list: () => api.get('/electives'),
  teachers: () => api.get('/electives/teachers'),
  createCycle: (data: object) => api.post('/electives', data),
  setStatus: (id: string, status: string) => api.patch('/electives/' + id + '/status', { status }),
  addOffering: (id: string, data: object) => api.post('/electives/' + id + '/offerings', data),
  updateOffering: (id: string, data: object) => api.patch('/electives/offerings/' + id, data),
  removeOffering: (id: string) => api.delete('/electives/offerings/' + id),
  submitChoices: (id: string, offeringIds: string[]) => api.put('/electives/' + id + '/choices', { offeringIds }),
  allocate: (id: string) => api.post('/electives/' + id + '/allocate'),
  publish: (id: string) => api.post('/electives/' + id + '/publish'),
  report: (id: string) => api.get('/electives/' + id + '/report'),
}

export const mainTeacherAPI = {
  list: () => api.get('/school-management/teachers/main-assignments'),
  assign: (teacherId: string, data: { status: 'HOMEROOM_TEACHER' | 'ASSISTANT_TEACHER' | 'TEACHER'; homeroomGrade?: string; homeroomSection?: string }, silent=false) => api.patch('/school-management/teachers/' + teacherId + '/status', data, silent?{headers:{'x-silent-feedback':'true'}}:{}),
  roster: () => api.get('/school-management/teachers/class-rosters'),
  assignStudentSections: (studentIds: string[], section: string, silent=false) => api.patch('/school-management/teachers/class-rosters', { studentIds, section },silent?{headers:{'x-silent-feedback':'true'}}:{}),
  assignStudentSection: (studentId: string, section: string, silent=false) => api.patch('/school-management/teachers/class-rosters/' + studentId, { section },silent?{headers:{'x-silent-feedback':'true'}}:{}),
}

export const disciplineAPI = {
  list: () => api.get('/school-management/discipline-cases'),
  create: (data: object) => api.post('/school-management/discipline-cases', data),
  updateResolution: (id: string, data: object) => api.patch(`/school-management/discipline-cases/${id}/resolution`, data),
  suspensions: () => api.get('/school-management/discipline-suspensions'),
  createSuspension: (data: object) => api.post('/school-management/discipline-suspensions', data),
  cancelSuspension: (id: string) => api.patch(`/school-management/discipline-suspensions/${id}/cancel`),
  dismissals: () => api.get('/school-management/discipline-dismissals'),
  createDismissal: (data: object) => api.post('/school-management/discipline-dismissals', data),
  archiveBackup: (id: string) => api.get(`/school-management/student-archives/${id}/backup`, { responseType: 'blob' }),
  deleteArchive: (id: string, data: { confirmation: 'SUPPRIMER ARCHIVE'; studentNumber: string }) => api.delete(`/school-management/student-archives/${id}`, { data }),
}


const preserveNexusReturn=<T extends {data:{data:{url:string}}}>(response:T):T=>{
 const destination=new URL(response.data.data.url,window.location.origin)
 destination.searchParams.set('nexusReturn',window.location.pathname)
 response.data.data.url=destination.toString()
 return response
}
export const academyAPI = {
  launch: (workspace?:string) => api.post<{ data: { url: string } }>("/academy/launch",{entryMode:"login"},{headers:{'x-silent-feedback':'true',...(workspace?{'X-Nexus-Academic-Workspace':workspace}:{})}}).then(preserveNexusReturn),
}

export const lessonPlanAPI = {
  launch: () => api.post<{ data: { url: string } }>("/lesson-plan/launch").then(preserveNexusReturn),
}

export const electionsAPI = {
 launch:(audience:'PARENT'|'STUDENT'|'ADMIN')=>api.post<{data:{url:string}}>('/elections/launch',{audience,language:useUIStore.getState().language,theme:useUIStore.getState().theme,returnPath:window.location.pathname},{headers:{'x-silent-feedback':'true'}}),
}

export const academicCalendarAPI = {
  attendanceSettings: (academicYear: string) => api.get('/academic-calendar/attendance-settings', {params:{academicYear}}),
  saveAttendanceSettings: (data: unknown) => api.put('/academic-calendar/attendance-settings', data),
  reopenings: () => api.get('/academic-calendar/reopenings'),
  reopenPeriod: (data: object) => api.post('/academic-calendar/reopen-period', data, { headers: { 'x-ui-language': useUIStore.getState().language } }),
  periodAccess: () => api.get('/academic-calendar/period-access'),
  closePeriod: (academicYear: string, term: string, confirmation: string) => api.post('/academic-calendar/close-period', { academicYear, term, confirmation }, { timeout: 90_000, headers: { 'x-silent-feedback': 'true', 'x-ui-language': useUIStore.getState().language } }),
  current: () => api.get('/academic-calendar/current'),
  list: () => api.get('/academic-calendar'),
  save: (data: object) => api.put('/academic-calendar', data, { headers: { 'x-silent-feedback': 'true', 'x-ui-language': useUIStore.getState().language } }),
  schedule: (academicYear: string, semester: number) => api.get('/academic-calendar/schedule', { params: { academicYear, semester } }),
  publishSchedule: (data: object) => api.put('/academic-calendar/schedule', data, {timeout:90000}),
  previewPromotion: (data: object) => api.post('/academic-calendar/rollover/preview', data, { headers: { 'x-silent-feedback': 'true' } }),
  runPromotion: (data: object) => api.post('/academic-calendar/rollover/run', data),
}

export const shiningStudentsAPI = {
  list: (params?: { from?: string; to?: string }) => api.get('/shining-students', { params }),
  generate: (data: { startDate: string; endDate: string; excludedDates: string[] }) => api.post('/shining-students/generate', data, {headers:{'Accept-Language':useUIStore.getState().language}}),
  saveTopic: (id: string, data: { topic: string; topicNotes?: string | null }) => api.patch(`/shining-students/${id}/topic`, data),
  updateStatus: (id: string, status: 'SCHEDULED' | 'TOPIC_SUBMITTED' | 'PRESENTED' | 'EXCUSED') => api.patch(`/shining-students/${id}/status`, { status }),
  remove: (id: string) => api.delete(`/shining-students/${id}`),
}

export const academicRecordsAPI = {
  officialSignatures: (studentId?: string,documentType?:string) => api.get('/academic-records/official-signatures', { params: {studentId,documentType} }),
  documentAuthorities:()=>api.get('/academic-records/document-authorities'),
  saveDocumentAuthorities:(data:{defaultName:string;overrides:Record<string,string>})=>api.put('/academic-records/document-authorities',data),
  studentRegistry: () => api.get('/academic-records/student-registry', { timeout: 60_000 }),
  submitFinalGrades: (data: object) => api.post('/academic-records/final-grades/submit', data),
  myFinalGrades: () => api.get('/academic-records/final-grades/me'),
  teacherReportDashboard: (params: { academicYear: string; term: string }) => api.get('/academic-records/report-cards/teacher-dashboard', { params, timeout: 30_000 }),
  teacherReportStudentPhoto: (studentId: string) => api.get('/academic-records/report-cards/student-photo/' + studentId, { timeout: 15_000 }),
  saveTeacherReportDraft: (studentId: string, data: object, silentFeedback = false) => api.put(`/academic-records/report-cards/teacher-draft/${studentId}`, data, {headers:{'x-silent-feedback':String(silentFeedback)}}),
  restoreTeacherReportVisibility: (studentId:string,data:{academicYear:string;term:string;confirmed:true}) => api.post('/academic-records/report-cards/teacher-visibility/restore/'+encodeURIComponent(studentId),data,{headers:{'x-silent-feedback':'true'}}),
  updateTeacherReportVisibilityBulk: (data: { academicYear: string; term: string; action: 'HIDE' | 'RESTORE'; studentIds: string[]; courseIds: string[] }) => api.post('/academic-records/report-cards/teacher-visibility/bulk', data),
  submitTeacherReport: (studentId: string, data: object, silentFeedback = false) => api.post(`/academic-records/report-cards/teacher-submit/${studentId}`, data, {headers:{'x-silent-feedback':String(silentFeedback)}}),
  review: (params?: object) => api.get('/academic-records/review', { params, timeout: 60_000 }),
  generateReportCards: (data: object) => api.post('/academic-records/report-cards/generate', data),
  reportCards: (params?: object) => api.get('/academic-records/report-cards', { params, timeout: 60_000 }),
  approveReportCard: (id: string, silentFeedback = false) => api.patch(`/academic-records/report-cards/${id}/approve`, undefined, { headers: { 'x-silent-feedback': String(silentFeedback) } }),
  publishReportCard: (id: string) => api.patch(`/academic-records/report-cards/${id}/publish`),
  updateReportCardEditorial: (id: string, data: { teacherComment: string; conduct: string; average: number; attendanceSummary: object | null; subjects: Array<{ courseId: string; courseName?: string; percentage: number }> }, silentFeedback = false) => api.patch(`/academic-records/report-cards/${id}/editorial`, data, { headers: { 'x-silent-feedback': String(silentFeedback) } }),
  reportCardOfficialSettings: () => api.get('/academic-records/report-cards/official-settings'),
  saveReportCardOfficialSettings: (data: { principalName: string; signatureImage: string; officialSealImage: string }) => api.put('/academic-records/report-cards/official-settings', data),
  reportCardPrintDocument: (id: string, language: 'fr' | 'en', review?: {teacherComment: string; conduct: string}) => review ? api.post(`/academic-records/report-cards/${id}/print-document`, {...review, language}, {timeout:60000, headers:{'x-silent-feedback':'true'}}) : api.get(`/academic-records/report-cards/${id}/print-document`, {params:{language}, timeout:60000}),
  reportCardPdf: (id: string, language: 'fr' | 'en') => api.get(`/academic-records/report-cards/${id}/pdf`, { params: { language }, responseType: 'blob', timeout: 60_000 }),
  deliverReportCards: (deliveries: Array<{ reportCardId: string; parentIds: string[] }>, language: 'fr' | 'en', requestId?: string) => api.post('/academic-records/report-cards/deliver', { deliveries, language, requestId }, { timeout: 180_000 }),
  transcriptRecipients: () => api.get('/academic-records/transcripts/recipients', { timeout: 60000 }),
  transcriptDocument: (studentId: string) => api.get('/academic-records/transcripts/' + studentId + '/document', { timeout: 60000, headers: { 'x-silent-feedback': 'true' } }),
  deliverTranscripts: (data: { requestId: string; academicYear: string; language: 'fr' | 'en'; includeAuthentication: boolean; deliveries: { studentId: string; parentIds: string[] }[] }) => api.post('/academic-records/transcripts/deliver', data, { timeout: 180000, headers: { 'x-silent-feedback': 'true' } }),
  transcript: (studentId: string) => api.get('/academic-records/transcripts/' + studentId, { timeout: 60_000 }),
  legacyTemplate: (format: 'csv' | 'xlsx') => api.get('/academic-records/legacy-records/template', { params: { format }, responseType: 'blob', timeout: 60_000 }),
  importLegacyRecords: (data: FormData) => api.post('/academic-records/legacy-records/import', data, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 }),
  setTranscriptVisibility: (studentId: string, visible: boolean) => api.patch('/academic-records/transcripts/' + studentId + '/visibility', { visible }),
  registerTranscriptVerification: (data: { documentId: string; fingerprint: string; studentId: string }) => api.post('/academic-records/transcripts/verification', data),
  registerReportCardVerification: (data: { documentId: string; fingerprint: string; reportCardId: string }) => api.post('/academic-records/report-cards/verification', data),
  registerGradebookVerification: (data: { documentId: string; fingerprint: string; courseId: string; academicYear: string; term: string }) => api.post('/academic-records/gradebooks/verification', data),
  certificateWorkflow: (academicYear: string, documentType: 'completion' | 'attendance') => api.get('/academic-records/certificates/workflow', { params: { academicYear, documentType }, timeout: 60_000 }),
  prepareCertificates: (data: { academicYear: string; documentType: 'completion' | 'attendance'; language: 'fr' | 'en'; includeAuthentication: boolean; studentIds: string[] }) => api.post('/academic-records/certificates/prepare', data, { timeout: 120_000, headers: { 'x-silent-feedback': 'true' } }),
  certificateRecipients: () => api.get('/academic-records/certificates/recipients', { timeout: 60_000 }),
  deliverCertificates: (data: { requestId: string; academicYear: string; documentType: 'completion' | 'attendance'; language: 'fr' | 'en'; includeAuthentication: boolean; deliveries: { studentId: string; parentIds: string[] }[] }) => api.post('/academic-records/certificates/deliver', data, { timeout: 120_000, headers: { 'x-silent-feedback': 'true' } }),
  registerCertificateVerification: (data: { documentId: string; fingerprint: string; studentId: string; academicYear: string }) => api.post('/academic-records/certificates/verification', data),
  verifyReportCard: (document: string, fingerprint: string) => api.get('/academic-records/report-cards/verify', { params: { document, fingerprint } }),
  registerReportCardAnalytics: (data: object) => api.post('/academic-records/report-card-analytics/verification', data),
  verifyReportCardAnalytics: (document: string, fingerprint: string) => api.get('/academic-records/report-card-analytics/verify', { params: { document, fingerprint } }),
  verifyGradebook: (document: string, fingerprint: string) => api.get('/academic-records/gradebooks/verify', { params: { document, fingerprint } }),
  verifyTranscript: (document: string, fingerprint: string) => api.get('/academic-records/transcripts/verify', { params: { document, fingerprint } }),
  verifyCertificate: (document: string, fingerprint: string) => api.get('/academic-records/certificates/verify', { params: { document, fingerprint } }),
}


export const syllabiAPI = {
  // Address the collection directly. Older clients may have cached a redirect for /syllabi.
  list: () => api.get('/syllabi/', { headers: { 'Cache-Control': 'no-cache' } }),
  teacherCourses: () => api.get('/syllabi/teacher-courses'),
  recipientDirectory: () => api.get('/syllabi/recipient-directory'),
  publish: (courseId: string, data: FormData) => api.post('/syllabi/' + courseId, data, { timeout: 300_000, headers: { 'Content-Type': 'multipart/form-data' } }),
  download: (courseId: string, version?: string, attachment = 0) => api.get('/syllabi/' + courseId + '/download', { params: { version, attachment }, responseType: 'blob' }),
  remove: (courseId: string) => api.delete('/syllabi/' + courseId),
}

export const academicVisibilityAPI = { get: () => api.get('/academic-visibility'), save: (data: unknown) => api.put('/academic-visibility', data), deleteRule: (id: string, revision: number) => api.delete('/academic-visibility/rules/'+encodeURIComponent(id), {data:{revision,confirmed:true},headers:{'x-silent-feedback':'true'}}) }

export const academicPortalAPI = {reportCards:(studentId:string)=>api.get('/academic-records/portal-report-cards/'+encodeURIComponent(studentId)),reportDocument:(id:string)=>api.get('/academic-records/report-cards/'+encodeURIComponent(id)+'/portal-document',{params:{language:'en'}})}

export const parentMeetingsAPI = {
 context: () => api.get('/teachers/parent-meetings/context'),
 list: () => api.get('/teachers/parent-meetings'),
 save: (data: object) => api.post('/teachers/parent-meetings/save', data, { headers: { 'x-silent-feedback': 'true' } }),
 submit: (id: string, updatedAt: string) => api.post(`/teachers/parent-meetings/${id}/submit`, { updatedAt }, { headers: { 'x-silent-feedback': 'true' } }),
 document: (id: string, language: 'fr' | 'en') => api.get(`/teachers/parent-meetings/${id}/document`, { params: { language } }),
 review: (id: string, data: object) => api.post(`/teachers/parent-meetings/${id}/review`, data),
 verify: (document: string, fingerprint: string) => api.get('/teachers/parent-meetings/verify', { params: { document, fingerprint } }),
}

// This register never writes the daily attendance/report-card data.
const teachingMutation = { headers: { 'x-silent-feedback': 'true' } }
export const teachingAttendanceAPI = {
 campus:()=>api.get('/teaching-attendance/campus'),
 saveCampus:(data:object)=>api.put('/teaching-attendance/campus',data,teachingMutation),
 challenge:(data:object)=>api.post('/teaching-attendance/location-challenge',data,teachingMutation),
 verifyPresence:(id:string,data:object)=>api.post('/teaching-attendance/sessions/'+encodeURIComponent(id)+'/verify-presence',data,teachingMutation),
 clock: () => api.get('/teaching-attendance/clock', {timeout:10000}),
 mine: (params:object) => api.get('/teaching-attendance/mine',{params,timeout:30000}),
 principal: (params:object) => api.get('/teaching-attendance/principal',{params,timeout:30000}),
 mark: (data:object) => api.post('/teaching-attendance/mark',data,teachingMutation),
 register: (id:string) => api.get('/teaching-attendance/sessions/'+encodeURIComponent(id)+'/learners'),
 saveRegister: (id:string,data:object) => api.put('/teaching-attendance/sessions/'+encodeURIComponent(id)+'/learners',data,teachingMutation),
 review: (data:object) => api.post('/teaching-attendance/review',data,teachingMutation),
 regularity: (params:object) => api.get('/teaching-attendance/regularity',{params}),
 schedule: (params:object) => api.get('/teaching-attendance/schedule',{params}),
 publishSchedule: (data:object) => api.put('/teaching-attendance/schedule',data,teachingMutation),
}

export const entityArchivesAPI = {
 list:()=>api.get('/entity-archives'),
 resume:(id:string)=>api.post('/entity-archives/'+encodeURIComponent(id)+'/resume',{confirmation:'ARCHIVER'}),
 restore:(id:string,reason:string)=>api.post('/entity-archives/'+encodeURIComponent(id)+'/restore',{confirmation:'RESTAURER',reason}),
}


export const schoolAwardsAPI={
 signatureStudio:()=>api.get('/school-awards/signatures',{headers:{'Cache-Control':'no-store','x-silent-feedback':'true'}}),
 saveSignature:(data:object)=>api.post('/school-awards/signatures',data,{timeout:40000,headers:{'x-silent-feedback':'true','x-no-network-retry':'true'}}),
 printSignatures:(kind:'attendance'|'completion',ink:boolean)=>api.get('/school-awards/signatures/print',{params:{kind,ink:ink?'1':'0'},headers:{'x-silent-feedback':'true'}}),

 catalog:(includeArchived=false)=>api.get('/school-awards/catalog',{params:includeArchived?{includeArchived:'1'}:{},timeout:30000}),
 list:(academicYear:string)=>api.get('/school-awards',{params:{academicYear},timeout:30000}),
 issue:(data:object)=>api.post('/school-awards/issue',data,{timeout:120000,headers:{'x-silent-feedback':'true','x-no-network-retry':'true'}}),
 document:(id:string,language:'fr'|'en')=>api.get('/school-awards/'+encodeURIComponent(id)+'/document',{params:{language},responseType:'blob',timeout:30000}),
 recipients:(id:string)=>api.get('/school-awards/'+encodeURIComponent(id)+'/recipients',{timeout:30000}),
 receipts:(id:string)=>api.get('/school-awards/'+encodeURIComponent(id)+'/receipts',{timeout:30000}),
 deliver:(id:string,data:object)=>api.post('/school-awards/'+encodeURIComponent(id)+'/deliver',data,{timeout:60000,headers:{'x-silent-feedback':'true','x-no-network-retry':'true'}}),
}
