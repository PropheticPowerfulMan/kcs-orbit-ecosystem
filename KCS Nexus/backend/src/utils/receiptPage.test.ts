import test from 'node:test'
import assert from 'node:assert/strict'
import {receiptPage,receiptClientScript,type ReceiptKind} from './receiptPage.js'
for(const kind of ['report-card','transcript','certificate','message'] as ReceiptKind[]) for(const fr of [true,false]) test(`${kind} receipt keeps official crest and confirmation controls (${fr?'fr':'en'})`,()=>{
 const html=receiptPage(kind,'synthetic-receipt',fr,'synthetic-nonce')
 assert.match(html,/https:\/\/kinshasachristianschool.org\/images\/kcs.jpg/)
 assert.doesNotMatch(html,/nexus-192.png/)
 assert.match(html,/name="emailReceived"/)
 assert.match(html,/https:\/\/kinshasachristianschool.org\/images\/kcs.jpg/)
})
