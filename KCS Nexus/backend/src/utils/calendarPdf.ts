import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import {resolve} from 'node:path'
import {DRC_HOLIDAYS, type NonSchoolRange, type SchoolCalendar} from './schoolDayPolicy.js'

type Language = 'fr' | 'en'
type Event = NonSchoolRange & {kind:'holiday'|'break'}
const iso = (date:Date) => date.toISOString().slice(0,10)
const dateOf = (day:string) => new Date(day.slice(0,10)+'T12:00:00Z')
const dayOf = (year:number,month:number,day:number) => new Date(Date.UTC(year,month,day,12))
const code = (s:string) => s.slice(0,10)
const labels:Record<string,[string,string]> = {
  'Christmas Break':['Vacances de Noël','Christmas break'],
  'Spring Break':['Vacances de printemps','Spring break'],
  'Thanksgiving':['Fête de Thanksgiving','Thanksgiving'],
}
const navy='#112d46', teal='#11665f', berry='#963d51', gold='#e7bb66', ink='#1d384d', gray='#486477'
const softGold='#faedce', softBlue='#e5eff8', softRose='#f9e2e5', softTeal='#dff2ec'
const base = resolve(process.cwd(),'assets')
const seal = resolve(base,'calendar-kcs.png')

export function publishedYear<T extends SchoolCalendar & {isCurrent?:boolean}>(years:T[],year?:unknown) {
  const published=years.filter(c=>c.status!=='PLANNED')
  if (year!==undefined) return published.find(c=>c.name===year)
  return published.find(c=>c.isCurrent)??published.find(c=>c.status==='ACTIVE')
}

export function calendarPlan(c:SchoolCalendar,ranges:NonSchoolRange[],lang:Language) {
  const start=code(c.startDate),end=code(c.endDate),first=dateOf(start),last=dateOf(end)
  if (!Number.isFinite(first.valueOf()+last.valueOf()) || start>end ||
      last.valueOf()-first.valueOf()>731*86400000) throw Error('Invalid calendar dates')
  const months:Date[]=[],events:Event[]=[]
  for(let m=dayOf(first.getUTCFullYear(),first.getUTCMonth(),1);m<=last;m=dayOf(m.getUTCFullYear(),m.getUTCMonth()+1,1)) months.push(m)
  for(let year=first.getUTCFullYear();year<=last.getUTCFullYear();year++){
    for(const [md,fr,en] of DRC_HOLIDAYS){
      const day=year+'-'+md
      if(day>=start&&day<=end)events.push({kind:'holiday',startDate:day,endDate:day,label:lang==='fr'?fr:en})
    }
  }
  for(const range of ranges){
    const a=code(range.startDate),b=code(range.endDate)
    if (a>end||b<start||b<a) continue
    if (a===b && events.some(e=>e.kind==='holiday'&&e.startDate===a)) continue
    events.push({kind:'break',startDate:a<start?start:a,endDate:b>end?end:b,
      label:labels[range.label]?.[lang==='fr'?0:1]||range.label})
  }
  events.sort((a,b)=>a.startDate.localeCompare(b.startDate))
  const periods=[...(c.periods||[])].filter(p=>['QUARTER','SEMESTER'].includes(p.type)).sort((a,b)=>{
    // Quarter 3 may start on a Saturday before the first school day of Semester 2.
    const order=(p:typeof a)=>p.type==='SEMESTER' ? 3*(p.sequence-1) : p.sequence+Math.floor((p.sequence-1)/2)
    return order(a)-order(b)
  })
  function kind(day:string) {
    if(day<start||day>end)return 'outside'
    if(events.some(e=>e.kind==='holiday'&&e.startDate===day))return 'holiday'
    if(events.some(e=>e.startDate<=day&&e.endDate>=day))return 'break'
    if([0,6].includes(dateOf(day).getUTCDay()))return 'weekend'
    const semester=periods.find(p=>p.type==='SEMESTER'&&day>=code(p.startDate)&&day<=code(p.endDate))
    return semester?.sequence===1?'first':semester?.sequence===2?'second':'normal'
  }
  return {months,events,periods,kind,start,end}
}

export async function renderCalendar(c:SchoolCalendar,ranges:NonSchoolRange[],lang:Language) {
  const {months,events,periods,kind,start,end}=calendarPlan(c,ranges,lang)
  const tr=(fr:string,en:string)=>lang==='fr'?fr:en
  const locale=tr('fr-FR','en-GB')
  const format=new Intl.DateTimeFormat(locale,{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})
  const date=(s:string)=>format.format(dateOf(s))
  const span=(a:string,b:string)=>date(a)+(a===b?'':'  –  '+date(b))
  const link='https://kinshasachristianschool.org/api/published-school-calendar/pdf?lang='+lang+'&year='+encodeURIComponent(c.name)
  const qr=QRCode.create(link,{errorCorrectionLevel:'M'}).modules
  const doc=new PDFDocument({size:'A4',margin:0,bufferPages:true,autoFirstPage:false,
    info:{Title:tr('Calendrier scolaire','School calendar')+' · '+c.name,Author:'Kinshasa Christian School'}})
  const parts:Buffer[]=[]
  const output=new Promise<Buffer>((ok,fail)=>{
    doc.on('data',(b:Buffer)=>parts.push(b)).on('end',()=>ok(Buffer.concat(parts))).on('error',fail)
  })
  doc.registerFont('R',resolve(base,'report-fonts/selawk.ttf'))
  doc.registerFont('B',resolve(base,'report-fonts/selawkb.ttf'))
  const box=(x:number,y:number,w:number,h:number,color:string,r=5)=>{
    if(r)doc.roundedRect(x,y,w,h,r).fill(color)
    else doc.rect(x,y,w,h).fill(color)
  }
  function text(s:string,x:number,y:number,width:number,size:number,color=ink,bold=false,align:'center'|'left'|'right'='left'){
    doc.font(bold?'B':'R').fontSize(size)
    const length=doc.widthOfString(s)
    if(length>width)doc.fontSize(size*width/length)
    doc.fillColor(color).text(s,x,y,{width,align,lineBreak:false})
  }
  const line=(x:number,y:number,w:number)=>doc.moveTo(x,y).lineTo(x+w,y).lineWidth(.65).stroke('#c9d9e2')
  function page(title:string,subtitle:string){
    doc.addPage()
    box(0,0,596,113,navy,0);box(0,113,596,3,gold,0)
    doc.save().circle(64,56,30).fill('white').restore()
    doc.image(seal,36,28,{width:56})
    text('KINSHASA CHRISTIAN SCHOOL',111,19,283,10,gold,true)
    text(title,110,35,310,24,'white',true)
    text(subtitle,111,76,315,10,'#cfe6ea')
    text(tr('ANNÉE SCOLAIRE','ACADEMIC YEAR'),431,31,128,9,'#cfe6ea',true,'right')
    text(c.name,424,48,135,22,'white',true,'right')
  }
  const legend=[
    [softBlue,tr('Semestre 1','Semester 1')],[softTeal,tr('Semestre 2','Semester 2')],
    [softGold,tr('Congés','School breaks')],[softRose,tr('Jours fériés','Public holidays')],['#ebeff2',tr('Week-end','Weekend')]]
  for(let i=0;i<months.length;i+=12){
    page(tr('Calendrier scolaire','School calendar'),span(start,end))
    legend.forEach(([color,label],j)=>{
      const x=34+j*107
      box(x,137,13,13,color,3)
      text(label,x+18,136,87,9,ink,true)
    })
    const slice=months.slice(i,i+12)
    const rows=Math.ceil(slice.length/3),h=Math.min(178,580/rows)
    slice.forEach((m,j)=>{
      const y=168+Math.floor(j/3)*h,x=33+(j%3)*179,year=m.getUTCFullYear(),month=m.getUTCMonth()
      const label=m.toLocaleString(locale,{month:'long',timeZone:'UTC'})
      box(x,y,169,23,navy,5)
      text(label[0].toUpperCase()+label.slice(1),x+9,y+3,106,11,'white',true)
      text(String(year),x+117,y+4,43,10,gold,true,'right')
      const week=lang==='fr'?['Lu','Ma','Me','Je','Ve','Sa','Di']:['Mo','Tu','We','Th','Fr','Sa','Su']
      week.forEach((d,z)=>text(d,x+1+z*24,y+26,23,8,gray,true,'center'))
      const offset=(m.getUTCDay()+6)%7
      for(let n=1;n<=dayOf(year,month+1,0).getUTCDate();n++){
        const day=iso(dayOf(year,month,n)),k=kind(day),slot=offset+n-1
        const dx=x+1+(slot%7)*24,dy=y+41+Math.floor(slot/7)*16
        const color={outside:'',holiday:softRose,break:softGold,weekend:'#ebeff2',first:softBlue,second:softTeal,normal:'#f3f6f8'}[k]
        if(color)box(dx,dy,22,14,color,3)
        text(String(n),dx,dy+.3,22,9,k==='outside'?'#a0b1bc':k==='holiday'?berry:k==='weekend'?gray:ink,
          k!=='weekend'&&k!=='outside','center')
      }
    })
    if(slice.length===10 && months.length===10){
      const x=212,y=168+3*h
      box(x,y,348,121,'#f0f5f6',8)
      text(tr('REPÈRES  /  FIN DES TRIMESTRES','AT A GLANCE  /  QUARTER END DATES'),x+15,y+11,315,9,teal,true)
      periods.filter(p=>p.type==='QUARTER').slice(0,4).forEach((p,index)=>{
        const px=x+15+164*(index%2),py=y+37+38*Math.floor(index/2)
        box(px,py,29,26,index<2?navy:teal)
        text((lang==='fr'?'T':'Q')+p.sequence,px,py+5,29,10,'white',true,'center')
        text(date(p.endDate),px+37,py+4,114,11,navy,true)
      })
    }
  }
  const detail=()=>page(tr('Dates à retenir','Key dates'),tr('Périodes et jours sans cours','Academic periods and non-instructional days'))
  detail()
  let y=137
  function heading(title:string) {
    text(title,34,y,519,13,navy,true)
    y+=24
  }
  heading(tr('Périodes scolaires','Academic periods'))
  for(const p of periods) {
    if(y>704){detail();y=137}
    const semester=p.type==='SEMESTER'
    const label=(semester?tr('Semestre','Semester'):tr('Trimestre','Quarter'))+' '+p.sequence
    if(semester)box(34,y,527,27,p.sequence===1?softBlue:softTeal)
    else line(52,y+26,507)
    text(label,semester?44:55,y+5,160,10.5,semester?navy:gray,semester)
    text(span(p.startDate,p.endDate),219,y+5,330,10.5,ink,semester,'right')
    y+=28
  }
  y+=21
  const closureTitle=tr('Congés et jours fériés','School breaks and public holidays')
  heading(closureTitle)
  for(const e of events){
    const holiday=e.kind==='holiday'
    doc.font('R').fontSize(10)
    const label=e.label.replace(/\s+/g,' ').trim()
    const rowHeight=Math.max(28,Math.ceil(doc.heightOfString(label,{width:254}))+12)
    if(y+rowHeight>751){ detail();y=137;heading(closureTitle) }
    box(35,y+6,12,12,holiday?softRose:softGold,3)
    doc.font('R').fontSize(10).fillColor(ink).text(label,56,y+4,{width:254})
    text(span(e.startDate,e.endDate),317,y+4,233,10,holiday?berry:teal,true,'right')
    y+=rowHeight
    line(34,y-2,526)
  }
  const pages=doc.bufferedPageRange().count
  for(let index=0;index<pages;index++){
    doc.switchToPage(index)
    const {width,height}=doc.page
    doc.save().opacity(.058).image(seal,(width-256)/2,(height-256)/2,{width:256,height:256}).restore()
    line(33,766,529)
    // Vector runs keep modules sharp at print resolution and at any screen zoom.
    const unit=50/(qr.size+8)
    doc.save().translate(34+4*unit,776+4*unit).scale(unit)
    for(let row=0;row<qr.size;row++){
      for(let col=0;col<qr.size;){
        if(!qr.get(row,col)){col++;continue}
        const first=col++
        while(col<qr.size&&qr.get(row,col))col++
        doc.rect(first,row,col-first,1)
      }
    }
    doc.fill(navy).restore()
    text(tr('Calendrier officiel KCS','Official KCS calendar'),95,778,320,10,navy,true)
    text(tr('Scannez pour obtenir la dernière version publiée.','Scan for the latest published version.'),95,793,314,9,gray)
    text('kinshasachristianschool.org',95,808,286,9,teal,true)
    doc.link(34,775,358,51,link)
    text('KCS   /   '+lang.toUpperCase(),441,784,116,9,gray,true,'right')
    text(String(index+1).padStart(2,'0')+'    /    '+String(pages).padStart(2,'0'),400,797,157,13,navy,true,'right')
  }
  doc.end()
  return output
}
