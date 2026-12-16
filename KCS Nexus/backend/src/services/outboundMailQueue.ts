import {pausedRecordEmail} from '../utils/familyNoticePolicy.js'
import {shiningQueuedMessage} from './shiningQueuedMessage.js'
import {certificateReceiptUrl}from '../utils/certificateReceipt.js'
import {messageReceiptUrl} from '../utils/messageReceipt.js'
import {transcriptReceiptUrl}from '../utils/transcriptReceipt.js'
import {createHash} from 'node:crypto'
import { deliveryRecipientUnavailable } from './deliveryRecipientAccess.js'
import { reportCardReceiptUrl } from '../utils/reportCardReceipt.js'
import { env } from '../config/env.js'
import { claimQueuedDelivery } from './deliveryLease.js'
import { Prisma } from '@prisma/client'
import { prisma } from '../config/prisma.js'
import { sendSchoolMail } from '../utils/mail.js'

const OFFICIAL_REPLY_TO = process.env.SCHOOL_EMAIL || 'kinshasachristianschool@gmail.com'

export const MAIL_QUEUE_VERSION = 1
// Brevo handles campaign traffic; process a controlled batch on each worker pass.
export const MAIL_QUEUE_INTERVAL_MS = 5_000
export const MAIL_QUEUE_BATCH_SIZE = 20
export const MAIL_RATE_LIMIT_DELAY_MS = 66 * 60_000

type QueueMetadata = {
  mailQueueVersion?: number
  internalMessageId?: string
  recipientId?: string
  attempts?: number
  nextAttemptAt?: string
  lastAttemptAt?: string
  priority?: 'HIGH' | 'NORMAL' | 'BULK'
  language?: 'fr' | 'en'
}

const queueMetadata = (value: unknown): QueueMetadata => value && typeof value === 'object' && !Array.isArray(value) ? value as QueueMetadata : {}
const rateLimited = (detail = '') => /max\s*(?:120|240)|rate.?limit|too many messages|sender.*(?:limit|rate)|4\.7\.1/i.test(detail)
const connectionLimited = (detail = '') => /too many connections|4\.7\.0/i.test(detail)

export function isRetryableMailFailure(reason?: string, detail?: string) {
  const value = `${reason ?? ''} ${detail ?? ''}`
  return reason === 'SMTP_NOT_CONFIGURED' || /\b4(?:21|22|23|24|25|50|51|52)\b|timeout|timed out|connection|ECONN|EAI_AGAIN|temporar|rate.?limit|too many/i.test(value)
}

export function mailRetryDelayMs(detail: string | undefined, attempts: number) {
  if (rateLimited(detail)) return MAIL_RATE_LIMIT_DELAY_MS
  if (connectionLimited(detail)) return 5 * 60_000
  return Math.min(60 * 60_000, Math.max(5 * 60_000, 5 * 60_000 * 2 ** Math.max(0, attempts - 1)))
}

let processing = false

export async function processOutboundMailQueue() {
  if (processing) return
  processing = true
  try {
    const [oldestRows, newestRows] = await Promise.all([prisma.correspondenceLog.findMany({ where: { channel: 'EMAIL', status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 100 }), prisma.correspondenceLog.findMany({ where: { channel: 'EMAIL', status: 'QUEUED' }, orderBy: { createdAt: 'desc' }, take: 100 })])
    const rows = [...new Map([...oldestRows, ...newestRows].map(row => [row.id, row])).values()]
    // A sender-hour rejection applies to the whole SMTP account, not only to the
    // rejected recipient. Honour the longest active rate-limit delay globally so
    // the worker does not hammer LWS for every remaining campaign recipient.
    const globalRateLimitUntil = rows.reduce<Date | null>((latest, candidate) => {
      if (!rateLimited(candidate.failureReason ?? '')) return latest
      const nextAttemptAtValue = queueMetadata(candidate.metadata).nextAttemptAt
      if (!nextAttemptAtValue) return latest
      const nextAttemptAt = new Date(nextAttemptAtValue)
      const now = new Date()
      if (Number.isNaN(nextAttemptAt.getTime()) || nextAttemptAt <= now) return latest
      return !latest || nextAttemptAt > latest ? nextAttemptAt : latest
    }, null)
    if (globalRateLimitUntil) return
    const rank = (row: typeof rows[number]) => ({ HIGH: 0, NORMAL: 1, BULK: 2 }[queueMetadata(row.metadata).priority ?? 'BULK'])
    rows.sort((left, right) => rank(left) - rank(right) || left.createdAt.getTime() - right.createdAt.getTime())
    const now = new Date()
    const eligibleRows = rows.filter((candidate) => {
      const metadata = queueMetadata(candidate.metadata)
      if (metadata.mailQueueVersion !== MAIL_QUEUE_VERSION) return false
      const nextAttemptAt = metadata.nextAttemptAt ? new Date(metadata.nextAttemptAt) : null
      return !nextAttemptAt || Number.isNaN(nextAttemptAt.getTime()) || nextAttemptAt <= now
    }).slice(0, MAIL_QUEUE_BATCH_SIZE)
    if (!eligibleRows.length) return
    for (const row of eligibleRows) {
    const claimed = await claimQueuedDelivery(row)
    if (!claimed) continue
    const metadata = queueMetadata(claimed)
    if(await deliveryRecipientUnavailable(row)){await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:'RECIPIENT_ARCHIVED_OR_BLOCKED'}});continue}
    if (!row.recipientEmail) {
      await prisma.correspondenceLog.update({ where: { id: row.id }, data: { status: 'FAILED', failureReason: 'RECIPIENT_EMAIL_MISSING' } })
      continue
    }
    if(row.reportCardId){const card=await prisma.reportCard.findUnique({where:{id:row.reportCardId},select:{publicationStatus:true}});if(!card||!['APPROVED','EMAILED','POSTED_TO_PORTAL'].includes(card.publicationStatus)){await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:'REPORT_CARD_SUPERSEDED'}});continue}}
    if(pausedRecordEmail(metadata)){
      await prisma.correspondenceLog.updateMany({where:{id:row.id,status:'QUEUED'},data:{status:'FAILED',failureReason:'FAMILY_RECORD_EMAIL_PAUSED'}})
      continue
    }
    const shining=await shiningQueuedMessage({...row,metadata});
    if(shining==='paused'){
      await prisma.correspondenceLog.updateMany({where:{id:row.id,status:'QUEUED'},data:{status:'FAILED',failureReason:'SHINING_PARENT_NOTICES_PAUSED'}})
      continue
    }
    if(shining===null){await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:'SHINING_ASSIGNMENT_OR_RECIPIENT_UNAVAILABLE'}});continue}
    if(shining){row.subject=shining.title;row.body=shining.body;await prisma.correspondenceLog.updateMany({where:{id:row.id,status:'QUEUED'},data:{subject:row.subject,body:row.body}})}
    const message = metadata.internalMessageId ? await prisma.internalMessage.findUnique({
      where: { id: metadata.internalMessageId },
      select: { attachmentName: true, attachmentMime: true, attachmentData: true, sharedAttachment: { select: { data: true } }, attachmentLinks: { orderBy: { position: 'asc' }, select: { attachment: { select: { name: true, mime: true, data: true, size: true } } } } },
    }) : null
    const attachmentData = message?.attachmentData ?? message?.sharedAttachment?.data
    const mailFiles = message?.attachmentLinks?.length ? message.attachmentLinks.map(link => ({ filename: link.attachment.name, content: Buffer.from(link.attachment.data), contentType: link.attachment.mime })) : attachmentData && message?.attachmentName ? [{ filename: message.attachmentName, content: Buffer.from(attachmentData), contentType: message.attachmentMime ?? undefined }] : []
    if (mailFiles.some(file => !file.content.length)) { await prisma.correspondenceLog.update({ where: { id: row.id }, data: { status: 'FAILED', failureReason: 'EMAIL_ATTACHMENT_MISSING' } }); continue }
    const mailManifest = mailFiles.map(file => ({ name: file.filename, bytes: file.content.length, sha256: createHash('sha256').update(file.content).digest('hex') }))
    const certificateReceipt=Number((metadata as Record<string,unknown>).certificateReceiptVersion)===2
    const transcriptReceipt=Number((metadata as Record<string,unknown>).transcriptReceiptVersion)===2
    if ((row.reportCardId||transcriptReceipt||certificateReceipt) && (!attachmentData?.length || message?.attachmentMime !== 'application/pdf')) { await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:certificateReceipt?'CERTIFICATE_PDF_ATTACHMENT_MISSING':transcriptReceipt?'TRANSCRIPT_PDF_ATTACHMENT_MISSING':'REPORT_CARD_PDF_ATTACHMENT_MISSING'}}); continue }
    const attachmentHash=attachmentData?.length?createHash('sha256').update(attachmentData).digest('hex'):null
    const expectedHash=(metadata as Record<string,unknown>)[certificateReceipt?'certificateAttachmentSha256':transcriptReceipt?'transcriptAttachmentSha256':'reportCardAttachmentSha256']
    if((row.reportCardId||transcriptReceipt||certificateReceipt)&&expectedHash&&expectedHash!==attachmentHash){await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:certificateReceipt?'CERTIFICATE_PDF_INTEGRITY_MISMATCH':transcriptReceipt?'TRANSCRIPT_PDF_INTEGRITY_MISMATCH':'REPORT_CARD_PDF_INTEGRITY_MISMATCH'}});continue}
    if(message?.attachmentName&&!attachmentData?.length){await prisma.correspondenceLog.update({where:{id:row.id},data:{status:'FAILED',failureReason:'EMAIL_ATTACHMENT_MISSING'}});continue}
    if(!row.reportCardId&&!transcriptReceipt&&!certificateReceipt){
      const extras={messageReceiptVersion:1,messageAttachmentName:attachmentData?.length?message?.attachmentName??null:null,messageAttachmentSha256:attachmentHash,messageAttachmentBytes:attachmentData?.length??null,messageAttachments:mailManifest}
      const leaseId=String((metadata as Record<string,unknown>).leaseId||'')
      const stamped=await prisma.$executeRaw(Prisma.sql`UPDATE "CorrespondenceLog" SET metadata=COALESCE(metadata,'{}'::jsonb)||${JSON.stringify(extras)}::jsonb WHERE id=${row.id} AND status='QUEUED' AND metadata->>'leaseId'=${leaseId}`)
      if(!stamped)continue
      Object.assign(metadata,extras)
    }
    const receiptRow={...row,metadata}
    const language = metadata.language === 'en' ? 'en' : 'fr'
    const attachmentNote = mailFiles.length ? (language === 'fr' ? '\n\nDocuments joints : ' : '\n\nAttached documents: ') + mailFiles.map(f => f.filename).join(', ') : ''
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] || character))
    const messageHtml = (row.body + attachmentNote).split(/\r?\n/).map((line) => line.trim() ? `<p style="margin:0 0 16px;line-height:1.72;color:#334155">${escapeHtml(line)}</p>` : '<div style="height:12px">&nbsp;</div>').join('')
    const trackingUrl = `${process.env.FRONTEND_URL?.replace(/\/$/, '') || ''}/api/messages/tracking/email/${encodeURIComponent(row.id)}.gif`
    const receiptUrl = certificateReceiptUrl(receiptRow,env.FRONTEND_URL,env.JWT_SECRET,language)||transcriptReceiptUrl(receiptRow,env.FRONTEND_URL,env.JWT_SECRET,language)||reportCardReceiptUrl(receiptRow,env.FRONTEND_URL,env.JWT_SECRET,language)||messageReceiptUrl(receiptRow,env.FRONTEND_URL,env.JWT_SECRET,language)
    const receiptLabel=Number((metadata as any).certificateReceiptVersion)===2?(language==='fr'?'J’ai reçu le mail et le certificat PDF':'I received the email and attached certificate PDF'):transcriptReceipt?(language==='fr'?'J’ai reçu le mail et le relevé académique PDF':'I received the email and attached transcript PDF'):row.reportCardId?(language==='fr'?'J’ai reçu le mail et le bulletin PDF':'I received the email and attached report card PDF'):attachmentData?.length?(language==='fr'?'J’ai reçu le mail et toutes ses pièces jointes':'I received the email and all its attachments'):(language==='fr'?'J’ai bien reçu cet e-mail':'I received this email')
    const receiptText = receiptUrl ? '\n\n' + receiptLabel + ': ' + receiptUrl : ''
    const result = await sendSchoolMail({
      to: row.recipientEmail,
      replyTo: OFFICIAL_REPLY_TO,
      subject: row.subject,
      text: row.body + attachmentNote + receiptText,
      html: `${messageHtml}${receiptUrl ? `<p style="margin:24px 0"><a href="${escapeHtml(receiptUrl)}" style="display:inline-block;padding:13px 20px;border-radius:10px;background:#086785;color:#fff;text-decoration:none;font-weight:bold">${receiptLabel}</a></p>` : ''}<img src="${trackingUrl}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0" />`,
      attachments: mailFiles.length ? mailFiles : undefined,
      branded: true,
      language,
    })
    const attempts = (metadata.attempts ?? 0) + 1
    if (result.sent) {
      await prisma.$transaction(async tx => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM "CorrespondenceLog" WHERE id = ${row.id} FOR UPDATE`)
        const latest = await tx.correspondenceLog.findUniqueOrThrow({ where: {id:row.id} })
        await tx.correspondenceLog.update({ where:{id:row.id}, data:{ status:latest.status === 'DELIVERED' ? 'DELIVERED' : 'SENT', sentAt:new Date(), failureReason:null, metadata:{ ...metadata, ...queueMetadata(latest.metadata), leaseId:null, leaseUntil:null, attempts, smtpAcceptedAt:new Date().toISOString(), smtpMessageId:result.messageId??null, smtpAcceptedRecipients:result.acceptedRecipients??[], ...(row.reportCardId?{reportCardAttachmentName:message?.attachmentName??null,reportCardAttachmentBytes:attachmentData?.length??null,reportCardAttachmentSha256:attachmentHash}:{}), lastAttemptAt:now.toISOString(), nextAttemptAt:null } as Prisma.InputJsonValue } })
      })
      continue
    }
    const retryable = isRetryableMailFailure(result.reason, result.providerDetail)
    const delay = mailRetryDelayMs(result.providerDetail, attempts)
    await prisma.$transaction(async tx=>{
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "CorrespondenceLog" WHERE id = ${row.id} FOR UPDATE`)
      const latest=await tx.correspondenceLog.findUniqueOrThrow({where:{id:row.id}}),m=queueMetadata(latest.metadata) as Record<string,unknown>
      const acknowledged=Boolean(m.reportCardReceiptConfirmedAt||m.transcriptReceiptConfirmedAt||m.messageReceiptConfirmedAt)
      await tx.correspondenceLog.update({where:{id:row.id},data:{status:acknowledged?'DELIVERED':retryable?'QUEUED':'FAILED',failureReason:acknowledged?null:result.providerDetail||result.reason,metadata:{...metadata,...m,leaseId:null,leaseUntil:null,attempts,lastAttemptAt:now.toISOString(),nextAttemptAt:!acknowledged&&retryable?new Date(now.getTime()+delay).toISOString():null} as Prisma.InputJsonValue}})
    })

    }
  } catch (error) {
    console.error('[mail-queue] Worker iteration failed', error)
  } finally {
    processing = false
  }
}

export function startOutboundMailQueue() {
  const initial = setTimeout(() => void processOutboundMailQueue(), 5_000)
  initial.unref()
  const timer = setInterval(() => void processOutboundMailQueue(), MAIL_QUEUE_INTERVAL_MS)
  timer.unref()
  console.log(`[mail-queue] Persistent worker started (${MAIL_QUEUE_INTERVAL_MS / 1000}s interval, up to ${MAIL_QUEUE_BATCH_SIZE} messages per batch)`)
}
