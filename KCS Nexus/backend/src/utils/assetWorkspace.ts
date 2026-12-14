type Account={role:string;email:string;permissions?:string[];teacherProfile?:unknown}
export function isAssetSuperAdministrator(user:Account,rootEmail:string){
 return Boolean(rootEmail)&&user.role==='ADMIN'&&user.email.toLowerCase()===rootEmail.toLowerCase()&&!user.permissions?.includes('nexus:media-only')
}
export function assetWorkspaceRole(user:Account,_workspace:string,rootEmail:string){
 return isAssetSuperAdministrator(user,rootEmail)?'admin':null
}
