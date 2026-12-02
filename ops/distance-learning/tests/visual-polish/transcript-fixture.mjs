import {writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const from = file => import(pathToFileURL(process.cwd()+'/dist/'+file))
const {officialTranscriptDocument}=await from('utils/officialTranscriptPdf.js')
const {buildTranscriptRecords}=await from('utils/transcriptRecords.js')
const {enhanceOfficialDocument}=await from('utils/officialDocumentPresentation.js')
const legacy=[]
for(let level=9;level<=12;level++)for(let course=0;course<8;course++)for(let quarter=1;quarter<=4;quarter++){
 const academicYear=`${2014+level}-${2015+level}`
 legacy.push({id:`history-${level}-${course}-${quarter}`,studentId:'synthetic-learner',academicYear,gradeLevel:'Grade '+level,term:`Semester ${quarter<3?1:2} · Quarter ${quarter}`,courseCode:`COURSE-${course}`,courseName:['English Language and Literature','Algebra and Mathematical Applications','Biology and Environmental Science','World History and Civilizations','French Language','Information and Communication Technology','Biblical Studies','Physical Education'][course],credits:course%2?1:2,percentage:75+(course+quarter+level)%20,letterGrade:'B',verificationStatus:'VERIFIED',sourceSchool:'Kinshasa Christian School',sourceDocument:'Synthetic visual test fixture',updatedAt:new Date('2026-12-02T00:00:00Z')})
}
const records=buildTranscriptRecords({studentGrade:'Grade 12',activeAcademicYear:'2026-2027',grades:[],legacy})
const doc=await officialTranscriptDocument({...records,student:{id:'synthetic-learner',studentNumber:'QA-TRANSCRIPT-01',name:'Synthetic Academic Learner',grade:'Grade 12',transcriptVisible:false,photoUrl:null},sourceVersion:'synthetic-visual-test',activeAcademicYear:'2026-2027',generatedAt:'2026-12-02T00:00:00Z',dataPolicy:'APPROVED_AND_VERIFIED_LEGACY_RECORDS_ONLY',principalName:'Authorized Principal'})
const edition=process.argv[2]||'candidate'
await writeFile('/qa/transcript-'+edition+'.html',enhanceOfficialDocument(doc.html))
await writeFile('/qa/transcript-'+edition+'-identity.json',JSON.stringify({documentId:doc.documentId,fingerprint:doc.fingerprint,summary:records.summary,rows:records.rows.length},null,2))
console.log(JSON.stringify({edition,rows:records.rows.length,documentId:doc.documentId}))
