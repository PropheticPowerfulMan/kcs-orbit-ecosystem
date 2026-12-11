import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,stat,realpath,readdir,unlink,rename,statfs} from 'node:fs/promises'
import sharp from 'sharp'
import {Router} from 'express'
import {uploadPath} from '../utils/uploadStorage.js'
import {ApiError,asyncHandler} from '../utils/api.js'

const widths=new Set([320,640,960,1600,2048]),root=uploadPath('media'),cache=uploadPath('.website-image-cache'),inflight=new Map<string,Promise<string>>()
const waiting:Array<()=>void>=[];let active=0,cleaning:Promise<void>|null=null
sharp.cache({memory:24,files:12,items:32});sharp.concurrency(1)
export function websiteImageRequest(filename:unknown,width:unknown){
 if(typeof filename!=='string'||filename.length>220||!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:jpe?g|png|webp|gif)$/i.test(filename)||filename.includes('..'))throw new ApiError(404,'Image unavailable')
 const target=Number(width??960);if(!widths.has(target))throw new ApiError(400,'Unsupported image width')
 return{filename,width:target}
}
async function cleanCache(){
 if(cleaning)return cleaning
 cleaning=(async()=>{let total=0;const rows=[];for(const name of await readdir(cache)){if(!/^[a-f0-9]{40}\.webp$/.test(name))continue;const file=path.join(cache,name),info=await stat(file).catch(()=>null);if(info){total+=info.size;rows.push({file,...info})}}
 for(const item of rows.sort((a,b)=>a.mtimeMs-b.mtimeMs)){if(total<=192*1024*1024)break;await unlink(item.file).catch(()=>{});total-=item.size}
 })().finally(()=>{cleaning=null});return cleaning
}
export async function optimizedWebsiteImage(filename:string,width:number){
 const validated=websiteImageRequest(filename,width);const source=path.join(root,validated.filename),resolved=await realpath(source).catch(()=>null),allowed=await realpath(root).catch(()=>null)
 if(!resolved||!allowed||path.dirname(resolved)!==allowed)throw new ApiError(404,'Image unavailable')
 const info=await stat(resolved);if(!info.isFile()||info.size>17*1024*1024)throw new ApiError(404,'Image unavailable')
 const key=createHash('sha256').update(filename+'|'+width+'|'+info.size+'|'+info.mtimeMs+'|webp-82-v1').digest('hex').slice(0,40),destination=path.join(cache,key+'.webp')
 if(await stat(destination).catch(()=>null))return{file:destination,etag:key}
 let work=inflight.get(key)
 if(!work){
  if(inflight.size>=16)throw new ApiError(503,'Image processing busy; retry shortly')
  work=(async()=>{if(active>=2)await new Promise<void>(resolve=>waiting.push(resolve));active++;await mkdir(cache,{recursive:true});const free=await statfs(cache);if(free.bavail*free.bsize<192*1024*1024)throw new ApiError(507,'Image cache storage unavailable');await cleanCache();const temporary=path.join(cache,randomUUID()+'.tmp');try{await sharp(resolved,{limitInputPixels:64000000,failOn:'error'}).rotate().resize({width,withoutEnlargement:true}).webp({quality:82,effort:3}).timeout({seconds:8}).toFile(temporary);await rename(temporary,destination);return destination}finally{await unlink(temporary).catch(()=>{})}})().finally(()=>{inflight.delete(key);active--;waiting.shift()?.()});inflight.set(key,work)
 }
 await work;return{file:destination,etag:key}
}
export const websiteImagesRouter=Router()
websiteImagesRouter.get('/:filename',asyncHandler(async(req,res)=>{const{filename,width}=websiteImageRequest(req.params.filename,req.query.width);const image=await optimizedWebsiteImage(filename,width);res.setHeader('Content-Type','image/webp');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','public, max-age=604800');res.setHeader('ETag','"'+image.etag+'"');if(req.get('if-none-match')==='"'+image.etag+'"')return res.status(304).end();return res.sendFile(image.file)}))