import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCommunicationFiles, communicationFileManifest } from './messageAttachments.js'
const file=(name:string,text:string)=>({originalname:name,mimetype:'application/pdf',size:Buffer.byteLength(text),buffer:Buffer.from(text)})
test('validates every selected file and preserves order and bytes',()=>{const files=[file('Plan.pdf','first'),file('Note.pdf','second')];assert.deepEqual(validateCommunicationFiles(files),files);const manifest=communicationFileManifest(files);assert.equal(manifest.length,2);assert.notEqual(manifest[0].sha256,manifest[1].sha256)})
test('rejects an oversized combined envelope, nine files, and incomplete uploads',()=>{assert.throws(()=>validateCommunicationFiles(Array.from({length:9},()=>file('x.pdf','x'))));assert.throws(()=>validateCommunicationFiles([{...file('x.pdf','x'),size:25*1024*1024+1}]));assert.throws(()=>validateCommunicationFiles([{...file('x.pdf','x'),size:3}]));assert.throws(()=>validateCommunicationFiles([file('x.pdf','')]))})
