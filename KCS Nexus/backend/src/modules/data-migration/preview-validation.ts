import { normalizeHeader, type ColumnMapping, type DryRunReport, type ImportEntityType } from '@ecosystem/shared-contracts'
const targets=new Set(['firstName','middleName','lastName','dateOfBirth','gender','phone','personalEmail','institutionalEmail','studentId','employeeId','grade','class','parent','guardian','father','mother','address','orbitId'])
export function validateMapping(value:unknown,columns:string[]):ColumnMapping[]{
 if(!Array.isArray(value)||value.length!==columns.length)throw new Error('Every source column must be mapped or explicitly ignored')
 const seen=new Set<string>(),mapped=new Set<string>()
 for(const item of value){if(!item||typeof item!=='object'||!columns.includes(item.sourceColumn)||seen.has(item.sourceColumn))throw new Error('Unknown or repeated source column');seen.add(item.sourceColumn);if(!['UNMAPPED','SUGGESTED','CONFIRMED'].includes(item.status))throw new Error('Invalid mapping status');if(item.status!=='UNMAPPED'){if(!targets.has(item.targetField)||mapped.has(item.targetField))throw new Error('Each destination field may be selected only once');mapped.add(item.targetField)}}
 return value as ColumnMapping[]
}
export function validatePreview(report:DryRunReport,entityType:ImportEntityType,canonical:boolean){
 const rowsByKey=new Map<string,typeof report.rows>()
 for(const row of report.rows){const n=row.normalized
  if(canonical&&entityType==='STUDENT'&&!/^(?:K[345]|Grade (?:[1-9]|1[0-2]))$/.test(n.grade||n.class||''))row.errors.push({field:'grade',code:'INVALID_GRADE',message:'Use K3–K5 or Grade 1–Grade 12; put a separate section in class'})
  if(canonical&&entityType==='STUDENT'&&!['MALE','FEMALE','OTHER'].includes(n.gender||''))row.errors.push({field:'gender',code:'REQUIRED_GENDER',message:'Student gender is required by the official registry: MALE, FEMALE or OTHER'})
  if(canonical&&['TEACHER','STAFF'].includes(entityType)&&n.institutionalEmail&&!/^[^@]+@ourkcs\.org$/i.test(n.institutionalEmail))row.errors.push({field:'institutionalEmail',code:'STAFF_EMAIL_DOMAIN',message:'Employee institutional email must use @ourkcs.org; personal email is separate'})
  if(row.duplicates.filter(item=>item.confidence>=85).length>1)row.errors.push({code:'AMBIGUOUS_IDENTITY',message:'Several existing identities match; provide one unique Orbit ID or legacy ID'})
  for(const [key,value]of [['orbitId',n.orbitId],['studentId',entityType==='STUDENT'?n.studentId:''],['employeeId',['TEACHER','STAFF'].includes(entityType)?n.employeeId:''],['email',n.institutionalEmail||(entityType==='PARENT'?n.personalEmail:'')]])if(value){const id=key+':'+String(value).trim().toLowerCase();rowsByKey.set(id,[...(rowsByKey.get(id)||[]),row])}
 }
 for(const rows of rowsByKey.values())if(rows.length>1)for(const row of rows)if(!row.errors.some(e=>e.code==='DUPLICATE_FILE_IDENTITY'))row.errors.push({code:'DUPLICATE_FILE_IDENTITY',message:'This identity occurs more than once in the file; consolidate its rows before importing'})
 for(const row of report.rows)if(row.errors.length){row.status='ERROR';row.action='REVIEW'}
 report.valid=report.rows.filter(r=>r.status==='VALID').length;report.warning=report.rows.filter(r=>r.status==='WARNING').length;report.error=report.rows.filter(r=>r.status==='ERROR').length;report.newRecords=report.rows.filter(r=>r.action==='IMPORT').length;report.updateCandidates=report.rows.filter(r=>r.action==='UPDATE').length
 return report
}
