export const MEETING_KIND='KCS_MEETING';
export const MEETING_TERM='Institutional meeting';
export const MAX_MEETING_INVITEES=31;
export function meetingSnapshot(value:unknown):{kind:string;participantIds:string[];hostName:string;requestId:string}|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const m=value as Record<string,unknown>;
 return m.kind===MEETING_KIND&&Array.isArray(m.participantIds)&&m.participantIds.length<=MAX_MEETING_INVITEES&&m.participantIds.every(id=>typeof id==='string')
 ?{kind:MEETING_KIND,participantIds:m.participantIds as string[],hostName:String(m.hostName||''),requestId:String(m.requestId||'')}:null;
}
export function meetingPermission(snapshot:unknown,ownerId:string|null,actorId:string,root=false){
 const meeting=meetingSnapshot(snapshot);
 return {meeting,manages:Boolean(meeting&&(ownerId===actorId||root)),allowed:Boolean(meeting&&(ownerId===actorId||root||meeting.participantIds.includes(actorId)))};
}
