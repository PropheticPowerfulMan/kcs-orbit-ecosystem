import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Image as Images, X } from 'lucide-react'
import { useUIStore } from '@/store/uiStore'
import WebsiteImage, { websiteImageUrl } from './WebsiteImage'
import ViewerPhoto, { viewerWidth } from './ViewerPhoto'
import './articlePhotoAlbum.css'

type Photo = { url: string; caption: string }

export default function ArticlePhotoAlbum({ photos, title }: { photos: Photo[]; title: string }) {
  const fr = useUIStore(s => s.language) === 'fr'
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState<number | null>(null)
  const warmed = useRef(new Set<string>())
  const current = index === null ? undefined : photos[index]

  function warm(i: number) {
    if (!photos[i]) return
    const src = websiteImageUrl(photos[i].url, viewerWidth())
    if (warmed.current.has(src)) return
    warmed.current.add(src)
    const image = new Image()
    image.decoding = 'async'
    image.fetchPriority = 'low'
    image.onerror = () => warmed.current.delete(src)
    image.src = src
  }

  function warmNeighbours() {
    const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection
    if (index === null || photos.length < 2 || connection?.saveData || connection?.effectiveType?.includes('2g')) return
    warm((index + 1) % photos.length)
    warm((index + photos.length - 1) % photos.length)
  }

  function move(step: number) {
    if (index !== null && photos.length > 1) setIndex((index + step + photos.length) % photos.length)
  }

  useEffect(() => {
    if (!current) {
      dialog.current?.close()
      return
    }
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [current])

  if (!photos.length) return null
  return <section className="mt-9" data-public-news-album>
    <h2 className="flex items-center gap-2 text-xl font-bold">
      <Images size={21}/>{fr ? 'Album photo' : 'Photo album'} <span className="text-sm font-normal">· {photos.length}</span>
    </h2>
    <div className="article-photo-grid">
      {photos.map((photo, i) => <figure key={photo.url} className="min-w-0 overflow-hidden rounded-xl border border-sky-200 bg-sky-100/40 dark:border-sky-800 dark:bg-sky-950/40">
        <button type="button" onPointerEnter={event => {if (event.pointerType === 'mouse') warm(i)}} onFocus={() => warm(i)}
          onClick={() => setIndex(i)} className="block w-full" aria-label={(fr ? 'Agrandir la photo ' : 'Enlarge photo ') + (i + 1)}>
          <WebsiteImage src={photo.url} alt={photo.caption || title + ' · ' + (i + 1)} loading="lazy"
            sizes="(max-width:639px) 50vw, (max-width:1024px) 33vw, 320px" className="article-photo-thumb"/>
        </button>
        {photo.caption && <figcaption className="break-words p-3 text-xs leading-5">{photo.caption}</figcaption>}
      </figure>)}
    </div>
    <dialog ref={dialog} onClose={() => setIndex(null)} onClick={e => {if (e.target === e.currentTarget) setIndex(null)}}
      onKeyDown={e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          move(e.key === 'ArrowRight' ? 1 : -1)
        }
      }}
      aria-label={fr ? 'Visionneuse de l’album' : 'Album viewer'}
      className="fixed inset-0 m-auto max-h-[94dvh] w-[min(1100px,94vw)] max-w-none overflow-y-auto rounded-2xl border border-slate-500 bg-[#1c3446] p-4 text-white shadow-2xl backdrop:bg-slate-950/80">
      <header className="mb-3 flex items-center justify-between gap-3">
        <strong className="min-w-0 truncate">{title} · {(index ?? 0) + 1}/{photos.length}</strong>
        <button type="button" onClick={() => setIndex(null)} aria-label={fr ? 'Fermer' : 'Close'} className="rounded-lg border border-slate-400 p-2"><X size={20}/></button>
      </header>
      {current && <>
        <div className="article-photo-stage">
          <ViewerPhoto key={current.url} src={current.url} alt={current.caption || title} className="article-photo-full" onReady={warmNeighbours}/>
        </div>
        <p className="mt-3 break-words text-center text-sm">{current.caption}</p>
      </>}
      <nav className="mt-3 flex justify-between gap-3">
        <button type="button" disabled={photos.length < 2} className="flex items-center gap-2 rounded-lg border border-slate-400 px-3 py-2" onClick={() => move(-1)}><ChevronLeft size={18}/>{fr ? 'Précédente' : 'Previous'}</button>
        <button type="button" disabled={photos.length < 2} className="flex items-center gap-2 rounded-lg border border-slate-400 px-3 py-2" onClick={() => move(1)}>{fr ? 'Suivante' : 'Next'}<ChevronRight size={18}/></button>
      </nav>
    </dialog>
  </section>
}
