// Full source snapshots may contain an old image. Existing official portraits
// change only when a trusted source records an explicit validated photo edit.
// Legacy queued events retain their previous semantics until drained. Protocol 2
// snapshots are explicitly marked SNAPSHOT and cannot overwrite a portrait.
// New source identities receive their initial image in the create branch.
export function sourcePortraitFields(payload:{photoData?:string|null;photoSource?:string|null},action:unknown=undefined){
 if(action==='REMOVE')return {photoData:null,photoSource:null}
 if((action!==undefined&&action!=='REPLACE')||typeof payload.photoData!=='string'||!payload.photoData.trim())return {}
 return {photoData:payload.photoData,...(payload.photoSource?{photoSource:payload.photoSource}:{})}
}
