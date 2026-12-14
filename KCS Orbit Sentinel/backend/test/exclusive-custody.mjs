
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import client from '../generated/client/index.js';
import {execute} from '../src/transactions.mjs';
import {saveCatalogue,createAsset} from '../src/assets.mjs';
import {createWorkflow,transitionWorkflow} from '../src/workflows.mjs';
if(!/_(qa|test)$/.test(new URL(process.env.DATABASE_URL).pathname))throw Error('Named QA database required');
const db=new client.PrismaClient(),organizationId='QA_CUSTODY_'+randomUUID(),manager={organizationId,ref:'asset-manager:'+randomUUID(),grants:[{role:'ASSET_MANAGER',departmentIds:[]}]},owner={organizationId,ref:'nexus:qa_owner',grants:[{role:'SUPER_ADMIN',departmentIds:[]}]},recipient='nexus:qa_non_login_teacher',results=[];
const op=(actor,input,fn)=>execute(db,actor,randomUUID(),input,fn);
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS',name)}catch(e){results.push({name,pass:false,error:e.code||e.message});console.error('FAIL',name,e.code||e.message)}}
try{
 const category=await op(manager,{},tx=>saveCatalogue(tx,manager,{kind:'CATEGORY',name:'QA custody equipment',code:'QA-CUSTODY',properties:{assetKind:'PHYSICAL'}}));
 const asset=await op(manager,{},tx=>createAsset(tx,manager,{name:'QA handover item',kind:'PHYSICAL',categoryId:category.id,condition:'GOOD',metadata:{lendable:true}}));
 let row=await op(manager,{},tx=>createWorkflow(tx,manager,{type:'ASSIGNMENT',title:'QA documented physical receipt',assetIds:[asset.id],recipientRef:recipient,data:{reason:'Equipment assigned to a non-login custodian'}}));
 row=await op(owner,{},tx=>transitionWorkflow(tx,owner,row.id,{version:row.version,action:'APPROVE',reason:'Independently approved documented assignment'}));
 row=await op(manager,{},tx=>transitionWorkflow(tx,manager,row.id,{version:row.version,action:'HANDOVER',reason:'Equipment physically presented to the custodian'}));
 const act=(extra,actor=manager)=>op(actor,extra,tx=>transitionWorkflow(tx,actor,row.id,{version:row.version,action:'ACCEPT',reason:'Recorded physical receipt with signed evidence',...extra}));
 await test('manager cannot silently impersonate the intended recipient',async()=>{await assert.rejects(()=>act({}),e=>e.code==='RECEIPT_ATTESTATION_REQUIRED')});
 await test('physical acknowledgement without a signed document is rejected',async()=>{await assert.rejects(()=>act({recipientAcknowledged:true,identityChecked:true,assetsChecked:true}),e=>e.code==='RECEIPT_EVIDENCE_REQUIRED')});
 await test('a document from another request cannot authorize receipt',async()=>{await assert.rejects(()=>act({recipientAcknowledged:true,identityChecked:true,assetsChecked:true,receiptEvidenceId:randomUUID()}),e=>e.code==='RECEIPT_EVIDENCE_REQUIRED')});
 const evidence=await db.attachment.create({data:{organizationId,workflowId:row.id,originalName:'qa-signed-receipt.pdf',storageName:randomUUID()+'.pdf',mime:'application/pdf',size:256,checksum:'a'.repeat(64),uploadedByRef:manager.ref}});
 await test('documented officer receipt preserves true custodian and audit actor',async()=>{row=await act({recipientAcknowledged:true,identityChecked:true,assetsChecked:true,receiptEvidenceId:evidence.id});assert.equal(row.status,'ACTIVE');assert.equal(row.data.custodyReceipt.recipientRef,recipient);assert.equal(row.data.custodyReceipt.recordedByRef,manager.ref);assert.equal(row.data.custodyReceipt.evidenceId,evidence.id);assert.equal((await db.asset.findUnique({where:{id:asset.id}})).custodianRef,recipient);assert.equal((await db.auditEvent.findFirst({where:{organizationId,resourceId:row.id},orderBy:{sequence:'desc'}})).actorRef,manager.ref)});
}finally{await writeFile(process.env.QA_RESULT_FILE||'/tmp/custody-results.json',JSON.stringify({passed:results.every(r=>r.pass),checks:results},null,2));await db.$disconnect()}
if(results.some(r=>!r.pass))process.exitCode=1;
