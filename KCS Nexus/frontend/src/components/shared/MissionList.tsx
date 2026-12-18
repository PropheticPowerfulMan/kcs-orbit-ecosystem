import { BookOpen, Compass, GraduationCap, Library, MessagesSquare, Sparkles, Sun } from 'lucide-react'
import { schoolMission } from '@/utils/schoolMission'

const commitments = [
  ['light', Sun], ['discovery', Sparkles], ['education', GraduationCap], ['leadership', Compass],
  ['practice', MessagesSquare], ['reading', Library], ['bible', BookOpen],
] as const

export default function MissionList({ language, page }: {
  language: keyof typeof schoolMission
  page: 'about' | 'home'
}) {
  return <ol data-school-mission={page} lang={language} aria-label={language === 'fr' ? 'Les sept engagements de KCS' : 'The seven commitments of KCS'}
    className="m-0 list-none divide-y divide-slate-200/80 p-0 dark:divide-slate-600/60">
    {commitments.map(([key, Icon], index) => <li key={key} className="flex items-start gap-3 py-4 last:pb-0">
      <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kcs-gold-100 text-amber-900 dark:bg-kcs-gold-400/15 dark:text-kcs-gold-300" aria-hidden="true">
        <Icon size={19} strokeWidth={1.8}/>
      </span>
      <span data-site-text={page + '.mission.' + key}
        className="min-w-0 whitespace-pre-line break-words text-[0.98rem] leading-7 text-slate-800 dark:text-slate-100">
        {schoolMission[language][index]}
      </span>
    </li>)}
  </ol>
}
