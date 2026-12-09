export const salaryReference=run=>`SALARY-${run.date.slice(0,7)}-${run.employee.trim().split(/\s+/)[0].toUpperCase()}`;

const normalized=value=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');

export function salaryDisbursed(run,records){
  return records.some(record=>{
    if(record.kind!=='transaction'||record.head!=='Payroll Payable'||record.direction==='Inflow')return false;
    if(record.payrollId)return record.payrollId===run.id;
    const month=run.date.slice(0,7);
    return normalized(record.beneficiary)===normalized(run.employee)&&
      (normalized(record.reference)===normalized(salaryReference(run))||
        normalized(record.description)===normalized(`Salary disbursement for ${run.employee} (${month})`)||
        record.date?.startsWith(month+'-'));
  });
}
