import {academicWorkspaceFor,selectedAcademicWorkspace,type AcademicWorkspace} from './academicApplicationAccess.js'
import {hasDisciplineWorkspaceAccess,hasStaffWorkspaceAccess} from './staffWorkspace.js'
export type AcademyWorkspace=AcademicWorkspace|'parent'|'staff'|'media'|'discipline'
type Account={role:string;permissions?:string[];teacherProfile?:unknown}
export function academyWorkspaceFor(account:Account|null|undefined,root=false):AcademyWorkspace|null{
 if(!account)return null
 if(root)return 'superadmin'
 if(account.permissions?.includes('nexus:media-only'))return 'media'
 const academic=academicWorkspaceFor(account,false)
 if(academic)return academic
 if(account.role.toUpperCase()==='PARENT')return 'parent'
 if(account.role.toUpperCase()==='STAFF')return 'staff'
 return null
}
export function selectedAcademyWorkspace(account:Account|null|undefined,root=false,requested?:unknown):AcademyWorkspace|null{
 const current=academyWorkspaceFor(account,root);if(!current)return null
 if(requested===undefined||requested===null||requested==='')return selectedAcademicWorkspace(account,root)||current
 if(requested==='media')return current==='media'?'media':null
 if(current==='media')return null
 if(requested==='parent')return account?.role.toUpperCase()==='PARENT'?'parent':null
 if(requested==='staff')return hasStaffWorkspaceAccess(account)?'staff':null
 if(requested==='discipline')return hasDisciplineWorkspaceAccess(account)?'discipline':null
 return selectedAcademicWorkspace(account,root,requested)
}
export const academyRoleFor=(workspace:AcademyWorkspace)=>({superadmin:'SUPER_ADMIN',principal:'ADMIN',senior:'ADMIN',teacher:'TEACHER',student:'STUDENT',parent:'PARENT',staff:'STAFF',media:'MEDIA',discipline:'DISCIPLINE'} as const)[workspace]
export const academyNexusHome=(workspace:AcademyWorkspace)=>workspace==='superadmin'||workspace==='principal'?'/admin':workspace==='staff'?'/portal/staff':workspace==='media'?'/portal/media':'/portal/'+workspace
