import {randomUUID,createHash} from 'node:crypto'
import {mkdir,writeFile,readFile,unlink,statfs} from 'node:fs/promises'
import path from 'node:path'
import {validateMediaUpload} from './mediaUpload.js'
import {uploadPath} from './uploadStorage.js'
import {validateNewsDocument} from './newsAttachments.js'
import {ApiError} from './api.js'
// Busboy decodes multipart parameter bytes as latin1; recover valid UTF-8 names only.
const displayFilename=(value:string)=>{const utf8=/^[\x00-\xff]*$/.test(value)?Buffer.from(value,'latin1').toString('utf8'):value;return(!utf8.includes('\ufffd')?utf8:value).normalize('NFC').replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,180)}
export const SUBMISSION_FILE_LIMIT=10*1024*1024
export type PrivateSubmissionFile={id:string;name:string;mime:string;size:number;filename:string}
export const submissionFileRoot=(kind:'contact'|'admission')=>uploadPath('.'+kind+'-documents')
export const submissionHash=(body:unknown,files:Express.Multer.File[])=>createHash('sha256').update(JSON.stringify(body)).update(JSON.stringify(files.map(f=>[f.fieldname,f.originalname,createHash('sha256').update(f.buffer).digest('hex')]))).digest('hex')
export async function validateSubmissionFile(file:Express.Multer.File){
 const ext=path.extname(file.originalname).toLowerCase()
 if(!file.buffer.length||file.buffer.length>SUBMISSION_FILE_LIMIT)throw new ApiError(400,'Each attachment must be at most 10 MB / Chaque pièce jointe doit faire 10 Mo maximum')
 if(['.jpg','.jpeg','.png','.webp'].includes(ext)){
  const mime=ext==='.jpg'||ext==='.jpeg'?'image/jpeg':'image/'+ext.slice(1)
  if(!validateMediaUpload({...file,mimetype:mime}))throw new ApiError(415,'Image content does not match its extension / Le contenu ne correspond pas au format de la photo')
  return {extension:ext,mime}
 }
 return validateNewsDocument(file.originalname,file.buffer)
}
export async function storeSubmissionFiles(kind:'contact'|'admission',files:Express.Multer.File[]){
 const formats=await Promise.all(files.map(validateSubmissionFile)),root=submissionFileRoot(kind),stored:PrivateSubmissionFile[]=[]
 if(!files.length)return stored
 await mkdir(root,{recursive:true});const space=await statfs(root),bytes=files.reduce((sum,f)=>sum+f.buffer.length,0)
 if(Number(space.bavail)*Number(space.bsize)<bytes+128*1024*1024)throw new ApiError(507,'Attachment storage is temporarily unavailable. Your form has not been cleared. / Stockage momentanément indisponible. Votre formulaire est conservé.')
 try{for(const[i,file]of files.entries()){
  const id=randomUUID(),filename=id+formats[i].extension,name=displayFilename(file.originalname)
  await writeFile(path.join(root,filename),file.buffer,{flag:'wx',mode:0o600});stored.push({id,filename,name,mime:formats[i].mime,size:file.buffer.length})
 }return stored}catch(error){await removeSubmissionFiles(kind,stored);throw error}
}
export function submissionFilePath(kind:'contact'|'admission',filename:string){
 if(!/^[a-f0-9-]{36}\.(?:pdf|docx|xlsx|pptx|txt|jpe?g|png|webp)$/.test(filename))throw new ApiError(404,'Attachment not found')
 return path.join(submissionFileRoot(kind),filename)
}
export async function readSubmissionFile(kind:'contact'|'admission',filename:string){return readFile(submissionFilePath(kind,filename)).catch(()=>{throw new ApiError(404,'Attachment unavailable / Pièce jointe indisponible')})}
export async function removeSubmissionFiles(kind:'contact'|'admission',files:PrivateSubmissionFile[]){for(const file of files)await unlink(submissionFilePath(kind,file.filename)).catch(()=>undefined)}
