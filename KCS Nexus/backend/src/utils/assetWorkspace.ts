import {hasPrincipalWorkspaceAccess,hasSeniorWorkspaceAccess,hasDisciplineWorkspaceAccess,requestedWorkspaceRole} from './staffWorkspace.js'
type Account={role:string;email:string;permissions?:string[];teacherProfile?:unknown}
export function assetWorkspaceRole(user:Account,workspace:string,rootEmail:string){
 if(user.permissions?.includes('nexus:media-only'))return null
 if(workspace==='student'||workspace==='parent')return user.role===workspace.toUpperCase()?workspace:null
 if(workspace==='senior'&&hasSeniorWorkspaceAccess(user))return 'staff'
 if(workspace==='discipline'&&hasDisciplineWorkspaceAccess(user))return 'staff'
 if(workspace==='principal'&&hasPrincipalWorkspaceAccess(user))return 'admin'
 if(workspace==='superadmin'&&rootEmail&&user.email.toLowerCase()===rootEmail.toLowerCase())return 'admin'
 return requestedWorkspaceRole(user,workspace,Boolean(user.teacherProfile))
}
