import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateInstitutionalBuild} from './validate-cloud-build.mjs'
const jwt=role=>'test.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.synthetic'
const valid={VITE_BASE_PATH:'/lesson-plan/',VITE_PUBLIC_APP_URL:'https://school.example/lesson-plan/',VITE_SUPABASE_URL:'https://project.example',VITE_SUPABASE_ANON_KEY:jwt('anon'),VITE_FEDERATED_AUTH_URL:'/lesson-plan/api/auth/ecosystem-login'}
test('an institutional build accepts public anon and publishable keys',()=>{assert.equal(validateInstitutionalBuild(valid),true);assert.equal(validateInstitutionalBuild({...valid,VITE_SUPABASE_ANON_KEY:'sb_publishable_synthetic_test_key'}),true)})
test('missing and placeholder configuration cannot produce a demo production image',()=>{for(const key of Object.keys(valid))assert.throws(()=>validateInstitutionalBuild({...valid,[key]:''}));assert.throws(()=>validateInstitutionalBuild({...valid,VITE_SUPABASE_URL:'https://your-project-ref.supabase.co'}))})
test('server administration keys are rejected before compilation',()=>{for(const key of [jwt('service_role'),'sb_secret_synthetic_test_key','your-supabase-anon-public-key'])assert.throws(()=>validateInstitutionalBuild({...valid,VITE_SUPABASE_ANON_KEY:key}))})
test('an insecure project or app origin is rejected',()=>{for(const key of ['VITE_PUBLIC_APP_URL','VITE_SUPABASE_URL'])assert.throws(()=>validateInstitutionalBuild({...valid,[key]:valid[key].replace('https:','http:')}))})
test('a login endpoint outside the school origin cannot receive launch requests',()=>{for(const value of ['https://other.example/lesson-plan/api/auth/ecosystem-login','/untrusted','/lesson-plan/api/auth/ecosystem-login?token=wrong'])assert.throws(()=>validateInstitutionalBuild({...valid,VITE_FEDERATED_AUTH_URL:value}))})
test('a changed app scope is rejected',()=>assert.throws(()=>validateInstitutionalBuild({...valid,VITE_BASE_PATH:'/'})))
