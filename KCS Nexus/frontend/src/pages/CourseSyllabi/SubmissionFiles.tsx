import { useState } from 'react'
import { FileText, Plus, X } from 'lucide-react'

export function fileProblem(files: File[], fr: boolean) {
  if (files.length > 10) return fr ? 'Choisissez 10 documents au maximum.' : 'Choose up to 10 documents.'
  for (const file of files) {
    if (!/\.(pdf|docx?)$/i.test(file.name) || !file.size || file.size > 15 * 1024 * 1024)
      return file.name + (fr ? ' — PDF, DOC ou DOCX non vide de 15 Mo maximum.' : ' — Nonempty PDF, DOC or DOCX up to 15 MB.')
  }
  if (files.reduce((n,f)=>n+f.size,0) > 50 * 1024 * 1024)
    return fr ? 'La sélection dépasse 50 Mo.' : 'The selection exceeds 50 MB.'
  return ''
}
const key = (f:File) => JSON.stringify([f.name, f.size, f.lastModified])
export default function SubmissionFiles({files, onChange, fr, disabled}: {
  files: File[]; onChange: (files: File[]) => void; fr: boolean; disabled: boolean
}) {
  const tr = (a:string,b:string) => fr ? a : b
  const [message, setMessage] = useState('')
  const bytes = files.reduce((n,f) => n + f.size, 0)
  const size = (n:number) => n < 1024*1024 ? Math.ceil(n / 1024) + tr(' Ko',' KB') : (n / 1048576).toFixed(1) + tr(' Mo',' MB')
  function append(list: FileList | null) {
    const selected = Array.from(list ?? [])
    const unique = [...new Map([...files, ...selected].map(file=>[key(file),file])).values()]
    const problem = fileProblem(unique, fr)
    if (problem) {
      setMessage(problem + tr(' Sélection précédente conservée.', ' Previous selection kept.'))
      return
    }
    setMessage(unique.length !== files.length + selected.length ? tr('Doublons ignorés.', 'Duplicates skipped.') : '')
    onChange(unique)
  }
  return <div className="min-w-0 rounded-2xl border border-dashed border-teal-500 p-3 dark:border-teal-400">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white focus-within:ring-2 focus-within:ring-teal-400">
        <Plus size={16}/>{tr('Ajouter des documents','Add documents')}
        <input className="sr-only" disabled={disabled} type="file" multiple accept=".pdf,.doc,.docx"
          onChange={e=>{append(e.target.files);e.target.value=''}}/>
      </label>
      <span className="text-sm font-semibold dark:text-white" aria-live="polite">{files.length} / 10 · {size(bytes)}</span>
    </div>
    <p className="mt-2 text-xs text-slate-600 dark:text-slate-200">{tr('PDF, DOC ou DOCX · 15 Mo par fichier · 50 Mo par envoi','PDF, DOC or DOCX · 15 MB per file · 50 MB per submission')}</p>
    {!!files.length && <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto">
      {files.map((file,index)=><li key={key(file)} className="flex items-center gap-2 rounded-lg bg-slate-100 p-2 text-sm text-slate-800 dark:bg-[#153347] dark:text-slate-100">
        <FileText className="shrink-0" size={16}/>
        <span className="min-w-0 flex-1 break-words">{file.name}</span>
        <small className="shrink-0">{size(file.size)}</small>
        <button type="button" disabled={disabled} aria-label={tr('Retirer ','Remove ')+file.name} className="rounded-lg p-2 hover:bg-rose-100 hover:text-rose-900"
          onClick={()=>{onChange(files.filter((_,i)=>i!==index));setMessage('')}}><X size={16}/></button>
      </li>)}
    </ul>}
    {message && <p role="alert" className="mt-2 break-words text-sm font-semibold text-amber-800 dark:text-amber-200">{message}</p>}
  </div>
}
