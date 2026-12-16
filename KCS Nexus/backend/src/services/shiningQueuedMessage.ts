import {notifyShiningFamilies} from '../utils/familyNoticePolicy.js'
import {prisma} from '../config/prisma.js';
import {shiningAssignmentMessage} from '../utils/shiningAssignmentMessage.js';
type QueueRow={metadata:unknown;recipientName:string|null};
export async function shiningQueuedMessage(row:QueueRow,db:Pick<typeof prisma,'shiningStudentSchedule'>=prisma){
 const m=row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata)?row.metadata as Record<string,unknown>:{};
 if(typeof m.shiningScheduleId!=='string')return undefined;
 const schedule=await db.shiningStudentSchedule.findUnique({where:{id:m.shiningScheduleId},select:{date:true,topic:true,student:{select:{grade:true,user:{select:{id:true,firstName:true,middleName:true,lastName:true}},parentLinks:{select:{parentId:true}}}}}});
 if(!schedule)return null;
 const parent=schedule.student.parentLinks.some(l=>l.parentId===m.recipientId),learner=schedule.student.user.id===m.recipientId;
 // Never address a guardian as the presenting learner, even if old queue metadata was incorrect.
 if((parent||m.shiningAudience==='PARENT')&&!notifyShiningFamilies())return 'paused' as const;
 if(!parent&&!learner||m.shiningAudience==='PARENT'&&!parent)return null;
 const child=schedule.student.user;
 return shiningAssignmentMessage({audience:parent?'PARENT':'LEARNER',language:m.language==='en'?'en':'fr',recipientName:row.recipientName||'',learnerName:[child.lastName,child.middleName,child.firstName].filter(Boolean).join(' '),grade:schedule.student.grade,date:schedule.date,topic:schedule.topic});
}
