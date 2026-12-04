import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {prisma} from '../config/prisma.js'
export const galleryAlbumTag=(id:string)=>'kcs-album:'+id
export const isGalleryAlbumTag=(tag:string)=>/^kcs-album:[a-f0-9-]{36}$/.test(tag)
export const visibleMediaTags=(tags:string[])=>tags.filter(tag=>!isGalleryAlbumTag(tag))
export const preserveGalleryAlbumTags=(tags:string[],current:string[])=>[...new Set([...visibleMediaTags(tags),...current.filter(isGalleryAlbumTag)])]
export type GalleryAlbum={id:string;title:string;description:string;mediaIds:string[];createdAt:string}
export async function attachGalleryAlbums<T extends {id:string;category:string;type:string;tags:string[]}>(items:T[]){
 const ids=[...new Set(items.flatMap(item=>item.tags.filter(isGalleryAlbumTag).map(tag=>'gallery-album-'+tag.slice('kcs-album:'.length))))]
 const rows=ids.length?await prisma.auditLog.findMany({where:{id:{in:ids},action:'GALLERY_ALBUM_PUBLISHED'},select:{metadata:true}}):[]
 const albums=new Map(rows.map(row=>{const album=row.metadata as unknown as GalleryAlbum;return[album.id,album]as const}))
 return items.map(item=>{const id=item.tags.find(isGalleryAlbumTag)?.slice('kcs-album:'.length),album=id?albums.get(id):undefined,members=album?.mediaIds.filter(id=>items.some(row=>row.id===id&&row.type==='IMAGE'&&row.category.toLowerCase()==='gallery'))??[];return{...item,tags:visibleMediaTags(item.tags),album:album&&members.includes(item.id)?{id:album.id,title:album.title,description:album.description,position:members.indexOf(item.id),count:members.length}:null}})
}
