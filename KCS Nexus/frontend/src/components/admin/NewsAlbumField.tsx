import {useState} from 'react'
import {ArrowUp,ArrowDown,Image as Images,Upload,X} from 'lucide-react'
import {mediaAPI} from '@/services/api'
import {useUIStore} from '@/store/uiStore'
import {IMAGE_UPLOAD_LIMIT} from '@/utils/mediaUploadPolicy'
export type ArticlePhoto={url:string;caption:string}
export default function NewsAlbumField({photos,onChange,onBusy,disabled}:{photos:ArticlePhoto[];onChange:(photos:ArticlePhoto[])=>void;onBusy:(busy:boolean)=>void;disabled:boolean}){
 const fr=useUIStore(s=>s.language)==='fr',tr=(a:string,b:string)=>fr?a:b
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState('')
 const upload=async(files:File[])=>{
  if(!files.length)return
  setError('')
  if(files.length+photos.length>24){setError(tr('Un album peut contenir 24 photos au maximum.','An album can contain up to 24 photographs.'));return}
  if(files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>IMAGE_UPLOAD_LIMIT)){setError(tr('Utilisez des images JPG, PNG ou WebP de 17 Mo maximum chacune.','Use JPG, PNG or WebP images of up to 17 MB each.'));return}
  setBusy(true);onBusy(true);const next=[...photos]
  try{for(const [i,file] of files.entries()){
   setProgress(`${i+1}/${files.length}`);const data=new FormData();data.set('file',file);data.set('title',file.name);data.set('category','News & Events');data.set('type','IMAGE');data.set('tags','news,event,article-album')
   const response=await mediaAPI.upload(data),url=response.data?.data?.url
   if(typeof url!=='string'||!url)throw new Error('Missing image URL')
   if(!next.some(p=>p.url===url)){next.push({url,caption:''});onChange([...next])}
  }}catch(e:any){setError(e?.response?.data?.message||tr('Une photo n’a pas pu être ajoutée. Les photos déjà téléversées sont conservées dans le brouillon.','A photo could not be added. Successfully uploaded photos remain in the draft.'))}finally{setBusy(false);onBusy(false);setProgress('')}
 }
 const move=(i:number,delta:number)=>{const next=[...photos];[next[i],next[i+delta]]=[next[i+delta],next[i]];onChange(next)}
 return <fieldset disabled={disabled||busy} className="min-w-0 rounded-2xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-800 dark:bg-kcs-blue-950/40" data-news-album-editor><legend className="px-2 text-sm font-bold"><Images size={16} className="mr-1 inline"/>{tr('Album de l’article','Article photo album')} · {photos.length}/24</legend><p className="text-xs text-slate-600 dark:text-slate-300">{tr('Ajoutez plusieurs photos, leurs légendes et leur ordre. La couverture reste indépendante. Publiez ou mettez à jour l’article pour enregistrer l’album.','Add photographs, captions and their display order. The cover stays separate. Publish or update the article to save its album.')}</p><label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-kcs-blue-700 px-4 py-2.5 text-xs font-bold text-white"><Upload size={16}/>{busy?tr('Téléversement','Uploading')+' '+progress:tr('Ajouter des photos','Add photographs')}<input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={tr('Photos de l’album de l’article','Article album photographs')} disabled={disabled||busy||photos.length>=24} onChange={e=>{void upload(Array.from(e.target.files||[]));e.currentTarget.value=''}}/></label>
 <ol className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">{photos.map((photo,i)=><li key={photo.url} className="min-w-0 overflow-hidden rounded-xl border border-sky-200 p-2 dark:border-sky-800"><img src={photo.url} alt={photo.caption||tr('Photo','Photo')+' '+(i+1)} className="aspect-video w-full rounded-lg bg-sky-100 object-cover dark:bg-kcs-blue-900"/><label className="mt-2 grid gap-1 text-xs font-semibold">{tr('Légende','Caption')} {i+1}<input value={photo.caption} maxLength={240} onChange={e=>onChange(photos.map((p,n)=>n===i?{...p,caption:e.target.value}:p))} className="min-w-0 rounded-lg border border-sky-200 bg-white p-2 text-slate-950 dark:border-sky-700 dark:bg-kcs-blue-950 dark:text-white"/></label><div className="mt-2 flex justify-end gap-2">{[[-1,ArrowUp],[1,ArrowDown]].map(([delta,Icon]:any)=><button key={delta} type="button" disabled={disabled||busy||i+delta<0||i+delta>=photos.length} aria-label={tr('Déplacer la photo ','Move photo ')+(i+1)+(delta<0?tr(' avant',' earlier'):tr(' après',' later'))} onClick={()=>move(i,delta)} className="rounded-lg border border-sky-300 p-2 disabled:opacity-30 dark:border-sky-700"><Icon size={15}/></button>)}<button type="button" aria-label={tr('Retirer la photo ','Remove photo ')+(i+1)} onClick={()=>onChange(photos.filter((_,n)=>n!==i))} className="rounded-lg border border-rose-300 p-2 text-rose-700 dark:border-rose-700 dark:text-rose-200"><X size={15}/></button></div></li>)}</ol>{error&&<p role="alert" className="mt-3 text-sm font-semibold text-rose-700 dark:text-rose-200">{error}</p>}
 </fieldset>
}
