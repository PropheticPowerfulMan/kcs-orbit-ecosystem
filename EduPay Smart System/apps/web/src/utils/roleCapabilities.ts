import type{Role}from'../store/auth';
export const accountAdministrators:Role[]=['SUPER_ADMIN','OWNER','ADMIN'];
export const financeOperators:Role[]=['SUPER_ADMIN','OWNER','ADMIN','FINANCIAL_MANAGER','ACCOUNTANT'];
export const canCollect=(role:Role|null)=>Boolean(role&&(financeOperators.includes(role)||role==='CASHIER'));
export const canCancelPayment=(role:Role|null)=>Boolean(role&&financeOperators.includes(role));
export function canVisitFinancePage(role:Role|null,path:string){
 if(!role)return false;
 if(path==='/accounts')return accountAdministrators.includes(role);
 if(role==='PARENT')return path==='/parent'||path==='/parent/bank-transfers';
 if(role==='EMPLOYEE')return path==='/employee';
 if(role==='CASHIER')return path==='/payments';
 if(role==='HR_MANAGER')return path==='/employees'||path==='/operations';
 if(role==='AUDITOR')return['/','/reports','/payments','/operations','/students','/employees'].includes(path);
 return financeOperators.includes(role);
}
export const homeForRole=(role:Role|null)=>!role?'/login':role==='PARENT'?'/parent':role==='EMPLOYEE'?'/employee':role==='CASHIER'?'/payments':role==='HR_MANAGER'?'/employees':'/';
