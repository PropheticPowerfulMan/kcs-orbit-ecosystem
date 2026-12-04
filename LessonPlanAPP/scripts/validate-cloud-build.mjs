import {pathToFileURL} from 'node:url'

/** Public browser configuration only. Never accept a Supabase administration key. */
export function validateInstitutionalBuild(env) {
  const value = key => String(env[key] || '').trim()
  const app = new URL(value('VITE_PUBLIC_APP_URL'))
  const project = new URL(value('VITE_SUPABASE_URL'))
  if (app.protocol !== 'https:' || project.protocol !== 'https:' || app.username || app.password || project.username || project.password || project.href.includes('your-project-ref')) throw Error('A valid HTTPS institutional app and Supabase project are required')
  const key = value('VITE_SUPABASE_ANON_KEY')
  let publicKey = key.startsWith('sb_publishable_') && key.length > 20
  if (!publicKey) {
    try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon' } catch { /* Invalid public key. */ }
  }
  if (!publicKey || key.startsWith('sb_secret_')) throw Error('A public Supabase anon/publishable key is required; server keys must never enter the browser build')
  if (value('VITE_BASE_PATH') !== '/lesson-plan/' || app.pathname !== '/lesson-plan/') throw Error('The institutional Eduplanner application scope must be /lesson-plan/')
  const login = new URL(value('VITE_FEDERATED_AUTH_URL'), app)
  if (login.origin !== app.origin || login.pathname !== '/lesson-plan/api/auth/ecosystem-login' || login.username || login.password || login.search || login.hash) throw Error('The institutional login endpoint must use the same school origin')
  return true
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { validateInstitutionalBuild(process.env); console.log('Eduplanner institutional browser configuration validated.') }
  catch { console.error('Eduplanner production build blocked: configure the public project URL/key and institutional login. No demo fallback is allowed.'); process.exitCode = 1 }
}
