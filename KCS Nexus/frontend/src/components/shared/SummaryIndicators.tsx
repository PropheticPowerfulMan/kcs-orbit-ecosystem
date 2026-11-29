import type {CSSProperties,ElementType,ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight} from 'lucide-react'
import {academicPerformance} from '@/utils/academicPerformance'
export type IndicatorTone='blue'|'teal'|'violet'|'emerald'|'amber'|'rose'|'slate'
export type SummaryIndicatorItem={label:ReactNode;value:ReactNode;icon?:ElementType;detail?:ReactNode;tone?:IndicatorTone;performance?:number|null;percentage?:number|null;to?:string}
const palette:IndicatorTone[]=['blue','teal','violet','emerald','amber']
/** Map existing presentation tones, without interpreting or recalculating a result. */
export function indicatorTone(tone:string,value?:unknown):IndicatorTone{
 const result:IndicatorTone=/red|rose/.test(tone)?'rose':/orange|amber|gold|yellow/.test(tone)?'amber':/green|emerald/.test(tone)?'emerald':/violet|purple/.test(tone)?'violet':/cyan|teal/.test(tone)?'teal':'blue'
 return (result==='rose'||result==='amber')&&(value===0||value==='0')?'slate':result
}
export function SummaryIndicator({item,index=0}:{item:SummaryIndicatorItem;index?:number}){
 const Icon=item.icon,band=academicPerformance(item.performance),hasPerformance=item.performance!==undefined
 const tone=hasPerformance?(band?({excellent:'emerald',strong:'teal',passing:'emerald',follow:'amber',support:'rose'}as const)[band.key]:'slate'):(item.tone||palette[index%palette.length])
 const percent=typeof item.percentage==='number'&&Number.isFinite(item.percentage)&&item.percentage>=0&&item.percentage<=100?item.percentage:null
 const content=<><div className="nx-indicator-heading"><span className="nx-indicator-label">{item.label}</span>{Icon&&<span className="nx-indicator-icon" aria-hidden="true"><Icon size={20}/></span>}</div><strong className="nx-indicator-value" data-nx-value>{item.value}</strong>{item.detail!=null&&<span className="nx-indicator-detail">{item.detail}</span>}{percent!==null&&<span className="nx-indicator-track" aria-hidden="true"><span style={{width:percent+'%'}}/></span>}{item.to&&<ArrowUpRight className="nx-indicator-link-mark" size={14} aria-hidden="true"/>}</>
 const attrs={'data-nx-tile':true,'data-nx-tone':tone,'data-nx-band':hasPerformance?(band?.key||'pending'):undefined,className:'nx-indicator'}
 return item.to?<Link {...attrs} to={item.to}>{content}</Link>:<article {...attrs}>{content}</article>
}
export default function SummaryIndicators({items,className='',label}:{items:SummaryIndicatorItem[];className?:string;label?:string}){
 return <div data-nx-indicators="grid" data-nx-count={items.length} className={'nx-indicators '+className} style={{'--nx-columns':Math.min(Math.max(items.length,1),4)}as CSSProperties} role={label?'group':undefined} aria-label={label}>{items.map((item,index)=><SummaryIndicator key={typeof item.label==='string'?item.label:index} item={item} index={index}/>)}</div>
}
