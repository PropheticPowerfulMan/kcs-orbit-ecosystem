import {createServer} from 'node:http'
import express from 'express'
import jwt from 'jsonwebtoken'
import {prisma} from '../dist/config/prisma.js'
import {schoolAwardsRouter} from '../dist/routes/school-awards.routes.js'
import {academicRecordsRouter} from '../dist/routes/academic-records.routes.js'
export const ids={admin:'qa-awards-admin',parentA:'qa-awards-parent-a',parentB:'qa-awards-parent-b',parentC:'qa-awards-parent-c',student:'qa-awards-g12',k4:'qa-awards-k4',archived:'qa-awards-archived',teacher:'qa-awards-teacher'}
export function guard(){const url=new URL(process.env.DATABASE_URL||'http://missing');if(process.env.RUN_AWARD_DB_TESTS!=='1'||url.hostname!=='certificates-awards-db-qa'||url.pathname!=='/awards_qa')throw new Error('Award tests require their isolated synthetic database')}
export async function seed(){
 guard()
 const users=[
 {id:ids.admin,email:'qa-awards-admin@example.invalid',role:'ADMIN',firstName:'ADMIN',lastName:'QA',orbitUserId:null},
 {id:ids.parentA,email:'parent-a@example.invalid',role:'PARENT',firstName:'SAMPLE PARENT',lastName:'QA',orbitUserId:'qa-op-a'},
 {id:ids.parentB,email:'parent-b@example.invalid',role:'PARENT',firstName:'SECOND GUARDIAN',lastName:'QA',orbitUserId:'qa-op-b'},
 {id:ids.parentC,email:'parent-c@example.invalid',role:'PARENT',firstName:'UNRELATED GUARDIAN',lastName:'QA',orbitUserId:'qa-op-c'},
 {id:ids.teacher,email:'teacher@example.invalid',role:'TEACHER',firstName:'TEACHER',lastName:'QA',orbitUserId:null},
 ...[['g12','SAMPLE LEARNER'],['k4','K4 SAMPLE'],['archived','ARCHIVED SAMPLE']].map(([key,firstName])=>({id:'qa-awards-user-'+key,email:key+'@example.invalid',role:'STUDENT',firstName,lastName:'QA',orbitUserId:'qa-os-'+key})),
 ]
 for(const row of users)await prisma.user.upsert({where:{id:row.id},create:{...row,accessCode:row.id.toUpperCase(),passwordHash:'synthetic-test-only',permissions:[]},update:{...row,accountBlockedAt:null}})
 for(const[key,id,grade,code]of[['g12',ids.student,'Grade 12','QA-G12-001'],['k4',ids.k4,'K4','QA-K4-001'],['archived',ids.archived,'Grade 12','QA-ARCH-001']])await prisma.studentProfile.upsert({where:{id},create:{id,userId:'qa-awards-user-'+key,studentNumber:code,grade,section:'A',status:key==='archived'?'archived':'active'},update:{grade,section:'A',status:key==='archived'?'archived':'active'}})
 await prisma.user.update({where:{id:'qa-awards-user-archived'},data:{accountBlockedAt:new Date('2026-01-01T00:00:00Z'),accountBlockedReason:'Synthetic QA archive'}})
 await prisma.studentArchive.upsert({where:{studentId:ids.archived},create:{studentId:ids.archived,userId:'qa-awards-user-archived',studentNumber:'QA-ARCH-001',fullName:'QA ARCHIVED SAMPLE',grade:'Grade 12',section:'A',reason:'Synthetic fixture archive',effectiveDate:new Date('2026-01-01'),archivedSnapshot:{qa:true},archivedById:ids.admin},update:{}})
 for(const[parentId,studentId]of[[ids.parentA,ids.student],[ids.parentB,ids.student],[ids.parentA,ids.k4],[ids.parentC,ids.k4],[ids.parentA,ids.archived]])await prisma.parentStudentLink.upsert({where:{parentId_studentId:{parentId,studentId}},create:{parentId,studentId,relation:'GUARDIAN'},update:{}})
}
export const directory={source:'orbit',organizationId:'qa-awards',parents:[
 {id:'qa-op-a',fullName:'QA SAMPLE PARENT',firstName:'SAMPLE PARENT',lastName:'QA',email:'parent-a@example.invalid',additionalEmails:['extra-a@example.invalid'],familyContacts:[{firstName:'QA',lastName:'AGENT',email:'agent-a@example.invalid',relationship:'AGENT'}],studentIds:['qa-os-g12','qa-os-k4'],externalIds:[{appSlug:'KCS_NEXUS',externalId:ids.parentA}]},
 {id:'qa-op-b',fullName:'QA SECOND GUARDIAN',firstName:'SECOND GUARDIAN',lastName:'QA',email:'parent-b@example.invalid',additionalEmails:['extra-a@example.invalid'],familyContacts:[],studentIds:['qa-os-g12'],externalIds:[{appSlug:'KCS_NEXUS',externalId:ids.parentB}]},
 {id:'qa-op-c',fullName:'QA UNRELATED GUARDIAN',firstName:'UNRELATED GUARDIAN',lastName:'QA',email:'parent-c@example.invalid',additionalEmails:[],familyContacts:[],studentIds:['qa-os-k4'],externalIds:[{appSlug:'KCS_NEXUS',externalId:ids.parentC}]},
 ],students:[{id:'qa-os-g12',fullName:'QA SAMPLE LEARNER',studentNumber:'QA-G12-001',className:'Grade 12',parentId:'qa-op-a',externalIds:[{appSlug:'KCS_NEXUS',externalId:'qa-awards-user-g12'}]},{id:'qa-os-k4',fullName:'QA K4 SAMPLE',studentNumber:'QA-K4-001',className:'K4',parentId:'qa-op-a',externalIds:[{appSlug:'KCS_NEXUS',externalId:'qa-awards-user-k4'}]}],teachers:[{id:'qa-ot-1',fullName:'QA TEACHER',externalIds:[]}],deletedEntities:[]}
export const token=(sub='configured-superadmin',role='admin')=>jwt.sign({sub,role},process.env.JWT_SECRET,{expiresIn:'1h'})
export async function start(){
 guard()
 const orbit=createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url.startsWith('/api/integration/read/shared-directory'))res.end(JSON.stringify(directory));else if(req.url.startsWith('/api/integration/read/account-access/snapshot'))res.end(JSON.stringify({blockedHashes:[]}));else res.end(JSON.stringify({data:[]}))})
 await new Promise(resolve=>orbit.listen(8088,'0.0.0.0',resolve))
 const app=express();app.use(express.json({limit:'1mb'}));app.use('/api/school-awards',schoolAwardsRouter);app.use('/api/academic-records',academicRecordsRouter)
 app.use((error,req,res,next)=>res.status(error.statusCode||error.status||(error.name==='ZodError'?400:500)).json({success:false,message:error.message}))
 const server=app.listen(5007,'0.0.0.0');await new Promise(resolve=>server.once('listening',resolve))
 return{close:async()=>{await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>orbit.close(resolve));await prisma.$disconnect()}}
}
