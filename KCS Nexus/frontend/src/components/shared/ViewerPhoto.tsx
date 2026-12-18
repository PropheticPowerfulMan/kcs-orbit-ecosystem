import { useEffect, useState } from 'react'
import { Loader2, RotateCcw } from 'lucide-react'
import { useUIStore } from '@/store/uiStore'
import { websiteImageUrl } from './WebsiteImage'

// Match the image that is prefetched to the one the viewer actually requests.
// Never promote a thumbnail to the main photo, even on a narrow screen.
export function viewerWidth() {
  const pixels = Math.min(1100, window.innerWidth * 0.94) * (window.devicePixelRatio || 1)
  return pixels <= 960 ? 960 : pixels <= 1600 ? 1600 : 2048
}

type Props = { src: string; alt: string; className: string; onReady?: () => void }

// The caller keys the viewer by the source URL to isolate rapid photo changes.
export default function ViewerPhoto({ src, alt, className, onReady }: Props) {
  const fr = useUIStore(s => s.language) === 'fr'
  const [width, setWidth] = useState(viewerWidth)
  const [original, setOriginal] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    const resize = () => setWidth(previous => Math.max(previous, viewerWidth()))
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const url = original ? src : websiteImageUrl(src, width)

  if (state === 'failed') return <button type="button"
    className="mx-auto flex items-center gap-2 rounded-lg border border-slate-400 bg-slate-900 px-3 py-2 text-sm text-white"
    onClick={() => { setOriginal(false); setState('loading') }}>
    <RotateCcw size={16}/>{fr ? 'Photo indisponible · Réessayer' : 'Photo unavailable · Retry'}
  </button>

  return <>
    <img src={url} alt={alt} fetchPriority="high" loading="eager" decoding="async" className={className}
      aria-busy={state === 'loading'}
      onLoad={() => { setState('ready'); onReady?.() }}
      onError={() => {
        if (url === src) setState('failed')
        else setOriginal(true)
      }}/>
    {state === 'loading' && <span role="status"
      className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-slate-900/90 px-3 py-2 text-xs text-white">
      <Loader2 size={17} className="shrink-0 animate-spin"/>{fr ? 'Affichage de la photo…' : 'Loading photo…'}
    </span>}
  </>
}
