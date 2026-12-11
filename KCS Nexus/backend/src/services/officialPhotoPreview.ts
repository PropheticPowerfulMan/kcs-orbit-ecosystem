import { createHash } from 'node:crypto'
import sharp from 'sharp'

// Derived, bounded previews only. No read ever writes the official original or
// substitutes a personal User.avatar for a missing registry photograph.
const cache = new Map<string, string>()
const pending = new Map<string, Promise<string>>()
let active = 0
const waiting: Array<() => void> = []
async function slot() { if (active >= 2) await new Promise<void>(resolve => waiting.push(resolve)); active++ }
function release() { active--; waiting.shift()?.() }
export async function officialPhotoPreview(value: string | null | undefined): Promise<string | null | undefined> {
  if (!value || !/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(value)) return value
  const key = createHash('sha256').update(value).digest('hex')
  const cached = cache.get(key)
  if (cached) { cache.delete(key); cache.set(key, cached); return cached }
  if (pending.has(key)) return pending.get(key)!
  const work = (async () => {
    await slot()
    try {
      const bytes = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64')
      const preview = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 160, height: 200, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#eef0eb' }).jpeg({ quality: 76 }).toBuffer()
      const data = 'data:image/jpeg;base64,' + preview.toString('base64')
      cache.set(key, data); while (cache.size > 512) cache.delete(cache.keys().next().value!)
      return data
    } catch { return value } finally { release(); pending.delete(key) }
  })()
  pending.set(key, work)
  return work
}
export async function withOfficialPhotoPreview<T extends {photoData?: string | null}>(entity:T):Promise<T> {
  return { ...entity, ...(Object.prototype.hasOwnProperty.call(entity, 'photoData') ? { photoData: await officialPhotoPreview(entity.photoData) } : {}) }
}
