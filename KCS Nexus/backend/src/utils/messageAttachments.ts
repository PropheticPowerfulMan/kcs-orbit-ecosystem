import { createHash } from 'node:crypto'
import { ApiError } from './api.js'
export type CommunicationFile = { originalname: string; mimetype: string; size: number; buffer: Buffer }
export const MAX_COMMUNICATION_FILES = 8
export const MAX_COMMUNICATION_BYTES = 25 * 1024 * 1024
export function validateCommunicationFiles(files: CommunicationFile[]): CommunicationFile[] {
 if (files.length > MAX_COMMUNICATION_FILES || files.reduce((total, file) => total + file.size, 0) > MAX_COMMUNICATION_BYTES) throw new ApiError(400, 'Maximum 8 fichiers et 25 Mo au total. / Maximum 8 files and 25 MB in total.')
 if (files.some(file => file.size !== file.buffer.length || !file.size || !file.originalname.trim())) throw new ApiError(400, 'Pièce jointe vide ou incomplète. / Empty or incomplete attachment.')
 return files
}
export const communicationFileManifest = (files: CommunicationFile[]) => files.map(file => ({ name: file.originalname, mime: file.mimetype, bytes: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex') }))
