import{describe,it,expect}from'vitest';import{roleCanAccess as can}from'../src/rolePolicy';
describe('School-approved EduPay responsibility boundaries',()=>{
 for(const r of['SUPER_ADMIN','OWNER','ADMIN','FINANCIAL_MANAGER','ACCOUNTANT'])it(r+' reaches legacy finance operations',()=>{expect(can(r,['ADMIN','ACCOUNTANT'],'GET','/api/finance/overview')).toBe(true);expect(can(r,['ADMIN','ACCOUNTANT'],'POST','/api/payments')).toBe(true);expect(can(r,['PARENT'],'GET','/api/finance/me/profile')).toBe(false)});
 it('cashier collects without cancellation, identity mutation or expenses',()=>{for(const[m,p]of[['GET','/api/parents/options'],['GET','/api/payments/a/receipt/pdf'],['POST','/api/payments'],['POST','/api/finance/tuition-engine/payments']])expect(can('CASHIER',['ADMIN','ACCOUNTANT'],m,p)).toBe(true);for(const[m,p]of[['POST','/api/payments/a/cancel'],['PUT','/api/parents/a'],['POST','/api/expenses'],['POST','/api/bank-transfers/a/approve']])expect(can('CASHIER',['ADMIN','ACCOUNTANT','CASHIER'],m,p)).toBe(false)});
 it('HR sees payroll and employee data only',()=>{for(const[m,p]of[['GET','/api/expenses/payroll/profiles'],['POST','/api/expenses/payroll/runs'],['POST','/api/expenses/employee-finance/obligations'],['GET','/api/shared-directory/teachers']])expect(can('HR_MANAGER',['ADMIN','ACCOUNTANT','HR_MANAGER'],m,p)).toBe(true);for(const p of['/api/payments','/api/parents','/api/expenses','/api/expenses/cashflow-entries','/api/shared-directory'])expect(can('HR_MANAGER',['ADMIN','ACCOUNTANT','HR_MANAGER'],'GET',p)).toBe(false)});
 it('auditor is read-only including bank evidence',()=>{expect(can('AUDITOR',['ADMIN','ACCOUNTANT'],'GET','/api/payments')).toBe(true);expect(can('AUDITOR',['SUPER_ADMIN','ACCOUNTANT'],'GET','/api/bank-transfers/a/proofs/b')).toBe(true);for(const m of['POST','PUT','PATCH','DELETE'])expect(can('AUDITOR',['AUDITOR','ADMIN'],m,'/api/expenses')).toBe(false)});
 it('families and employees retain their own endpoint roles',()=>{expect(can('PARENT',['PARENT'],'GET','/api/finance/me/profile')).toBe(true);expect(can('EMPLOYEE',['EMPLOYEE'],'GET','/api/expenses/employee-finance/me')).toBe(true);expect(can('PARENT',['ADMIN','ACCOUNTANT'],'GET','/api/parents')).toBe(false);expect(can('SUPER_ADMIN',['PARENT'],'GET','/api/parents/me')).toBe(false)});
 it('financial manager cannot administer accounts',()=>{expect(can('FINANCIAL_MANAGER',['ADMIN'],'PUT','/api/payments/settings/notifications')).toBe(false);expect(can('FINANCIAL_MANAGER',['SUPER_ADMIN','OWNER','ADMIN'],'POST','/api/staff-accounts')).toBe(false)});
});

// These are the real Express mount paths, not display-menu names.
it('allows audit reads on the bank evidence register and export routes',()=>{
 expect(can('AUDITOR',['ACCOUNTANT'],'GET','/api/bank-transfer-requests/reference')).toBe(true);
 expect(can('AUDITOR',['ACCOUNTANT'],'GET','/api/export/payments')).toBe(true);
 expect(can('AUDITOR',['ACCOUNTANT'],'POST','/api/bank-transfer-requests/reference/approve')).toBe(false);
});
