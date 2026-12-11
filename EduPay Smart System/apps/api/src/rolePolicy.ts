export const STAFF_ROLES=['SUPER_ADMIN','OWNER','ADMIN','FINANCIAL_MANAGER','ACCOUNTANT','CASHIER','HR_MANAGER','AUDITOR'] as const;
export const ADMIN_ROLES=['SUPER_ADMIN','OWNER','ADMIN'] as const;
export const isAdministrativeRole=(role:string)=>ADMIN_ROLES.some(r=>r===role);
const privileged=(roles:readonly string[])=>roles.some(r=>STAFF_ROLES.some(s=>s===r));
/** Compatibility for older finance routes with the school's confirmed role boundaries. */
export function roleCanAccess(role:string,roles:readonly string[],method:string,url:string){
 const path=url.split('?')[0].replace(/\/+$/,'')||'/',read=['GET','HEAD'].includes(method.toUpperCase()),staff=privileged(roles);
 if(role==='AUDITOR')return read&&staff&&/^\/api\/(finance|expenses|analytics|payments|bank-transfers|bank-transfer-requests|parents|students|classes|export|exports|notifications|shared-directory)(\/|$)/.test(path);
 if(role==='CASHIER'){
  if(!staff)return false;
  if(read)return /^\/api\/(payments|parents|students|classes|analytics)(\/|$)/.test(path)||/^\/api\/finance\/(catalog|overview|parents\/[^/]+\/profile|reductions)$/.test(path)||path==='/api/shared-directory';
  return method==='POST'&&(/^\/api\/payments(?:\/[^/]+\/receipt\/printed)?$/.test(path)||/^\/api\/finance\/tuition-engine\/(preview-allocation|payments)$/.test(path));
 }
 if(role==='HR_MANAGER')return staff&&(path==='/api/shared-directory/teachers'&&read||/^\/api\/expenses\/(payroll\/|employee-finance\/)/.test(path)&&!path.endsWith('/me'));
 if((role==='SUPER_ADMIN'||role==='OWNER')&&staff)return true;
 if(role==='FINANCIAL_MANAGER'&&roles.includes('ACCOUNTANT'))return true;
 return roles.includes(role);
}
