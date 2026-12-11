import {useEffect,useState,type ComponentProps} from 'react'
/** Local website uploads get a bounded display variant; the original remains available. */
export function websiteImageUrl(value:string,width=960){
 try{const parsed=new URL(value,location.origin);if(![location.hostname,'api-nexus.kinshasachristianschool.org'].includes(parsed.hostname)||!['http:','https:'].includes(parsed.protocol))return value;const match=parsed.pathname.match(/^\/(?:(?:nexus\/)?api\/)?uploads\/media\/([a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp|gif))$/i);if(!match)return value;return'/api/media-images/'+encodeURIComponent(match[1])+'?width='+width}catch{return value}
}
export default function WebsiteImage({src='',sizes='(max-width: 640px) 100vw, 50vw',onError,...props}:ComponentProps<'img'>){
 const[original,setOriginal]=useState(false);useEffect(()=>setOriginal(false),[src]);const optimized=websiteImageUrl(src),local=optimized!==src&&!original
 return <img {...props} src={local?optimized:src} srcSet={local?[320,640,960,1600,2048].map(width=>websiteImageUrl(src,width)+' '+width+'w').join(', '):undefined} sizes={local?sizes:undefined} decoding="async" onError={event=>{if(local)setOriginal(true);else onError?.(event)}}/>
}