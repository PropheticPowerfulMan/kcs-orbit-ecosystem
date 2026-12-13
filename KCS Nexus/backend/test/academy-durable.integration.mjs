import fs from 'node:fs';
const fixtures=JSON.parse(fs.readFileSync(process.env.ACADEMY_QA_FIXTURES||'/qa/academy-fixtures.json','utf8'));
if(fixtures.users.some(x=>!/^academy[.].*[.]review[.]20261213@kcs[.]invalid$/.test(x.email)))throw Error('Only isolated Academy review fixtures are allowed');
import assert from 'node:assert/strict';
import {prisma} from './dist/config/prisma.js';
import {durableAcademySessions as sessions} from './dist/services/durableAcademySessions.js';
import {readNexusAcademySession} from './dist/services/academyNexusSessions.js';
if(!new URL(process.env.DATABASE_URL).pathname.includes('staging'))throw Error('Staging tests only');
const u=fixtures.users.find(x=>x.workspace==='teacher'),original=await prisma.user.findUnique({where:{id:u.id}});
let count=0;
try{
 assert.equal(await sessions.exchange('invalid'),null);count++;
 const ticket=await sessions.issue(u.id,'teacher');
 const pair=await Promise.all([sessions.exchange(ticket),sessions.exchange(ticket)]),issued=pair.find(Boolean);
 assert.equal(pair.filter(Boolean).length,1);count++;
 assert.equal((await sessions.read(issued.token)).id,u.id);count++;
 const fresh=(await import('./dist/services/durableAcademySessions.js?recreated-module=1')).durableAcademySessions;
 assert.equal((await fresh.read(issued.token)).id,u.id);count++;
 await sessions.revoke(issued.token);assert.equal(await sessions.read(issued.token),null);count++;
 const pending=await sessions.issue(u.id,'teacher'),active=await sessions.exchange(await sessions.issue(u.id,'teacher'));
 await prisma.user.update({where:{id:u.id},data:{passwordHash:original.passwordHash+'qa-changed'}});
 assert.equal(await sessions.exchange(pending),null);count++;
 assert.equal(await sessions.read(active.token),null);count++;
 await prisma.user.update({where:{id:u.id},data:{passwordHash:original.passwordHash}});
 const blocked=await sessions.exchange(await sessions.issue(u.id,'teacher'));
 await prisma.user.update({where:{id:u.id},data:{accountBlockedAt:new Date()}});
 let denied=false;try{await readNexusAcademySession(blocked.token)}catch(e){denied=e.statusCode===403}
 assert.equal(denied,true);count++;
 await prisma.user.update({where:{id:u.id},data:{accountBlockedAt:null}});
 const expired=await sessions.issue(u.id,'teacher'),crypto=await import('node:crypto'),hash=crypto.createHash('sha256').update(expired).digest('hex');
 await prisma.$executeRawUnsafe('UPDATE "NexusAcademyLaunchTicket" SET "expiresAt"=CURRENT_TIMESTAMP-INTERVAL \'1 second\' WHERE "tokenHash"=$1',hash);
 assert.equal(await sessions.exchange(expired),null);count++;
 console.log(JSON.stringify({passed:count,scope:'isolated staging fixtures',checks:['malformed ticket','concurrent single-use exchange','read','fresh process module','revocation','password change ticket','password change session','blocked account','expired ticket']}));
}finally{
 await prisma.user.update({where:{id:u.id},data:{passwordHash:original.passwordHash,accountBlockedAt:original.accountBlockedAt}});
 await prisma.$disconnect();
}
