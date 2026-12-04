import {z} from 'zod'
import type {Prisma} from '@prisma/client'
import {prisma} from '../config/prisma.js'
import {publicMediaUrl} from './mediaUpload.js'
export const newsPhotoSchema=z.object({
 url:z.string().trim().max(2048).refine(value=>/^https:\/\//i.test(value)||/^\/(?:api\/)?uploads\/media\/[a-z0-9._/-]+$/i.test(value)||/^\/images\/kcs\/[a-z0-9._-]+$/i.test(value),'Use an HTTPS image URL or an uploaded school image'),
 caption:z.string().trim().max(240).default(''),
})
export const newsAlbumSchema=z.array(newsPhotoSchema).max(24).refine(photos=>new Set(photos.map(p=>p.url)).size===photos.length,'Choose distinct album photos')
export type NewsPhoto=z.infer<typeof newsPhotoSchema>
const key=(id:string)=>'news-post-album-'+id
export async function saveNewsAlbum(tx:Prisma.TransactionClient,postId:string,photos:NewsPhoto[],actorId:string){
 const metadata={photos}
 await tx.auditLog.upsert({where:{id:key(postId)},create:{id:key(postId),actorId,action:'NEWS_POST_ALBUM',targetType:'NewsPost',targetId:postId,metadata},update:{actorId,metadata}})
}
export async function attachNewsAlbums<T extends {id:string}>(posts:T[]){
 const rows=posts.length?await prisma.auditLog.findMany({where:{id:{in:posts.map(p=>key(p.id))},action:'NEWS_POST_ALBUM'},select:{targetId:true,metadata:true}}):[]
 const albums=new Map(rows.map(row=>[row.targetId,(row.metadata as {photos?:NewsPhoto[]}|null)?.photos??[]]))
 return posts.map(post=>({...post,photos:(albums.get(post.id)??[]).map(photo=>({...photo,url:publicMediaUrl(photo.url)}))}))
}
