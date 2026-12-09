import React,{useEffect,useState} from 'react';
import {defaultPayrollPolicy,hasPriorOfficeOvertimeApproval,officeOvertimeStart,payrollPolicyStart} from './payroll-policy.mjs';

const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const clocks=[['arrival','Shift start'],['grace','Warning through'],
 ['halfDayAfter','Half day after'],['lunchStart','Lunch and rest start'],['lunchEnd','Lunch and rest end'],['departure','Shift end']];

export function PayrollOvertime({request,month,employees=[],canReview=false,readOnly=false}){
 const [rows,setRows]=useState([]),[draft,setDraft]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const currentDate=today();
 const firstAvailableDate=currentDate.startsWith(month)?currentDate:month+'-01';
 useEffect(()=>{
  if(!month)return;
  let live=true;
  setRows([]);setError('');
  request('listPayrollOfficeOvertime',{month},'POST').then(data=>{if(live)setRows(data);})
   .catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[month,revision,request]);
 async function save(data){
  if(busy)return;
  setBusy(true);setError('');
  try{await request('savePayrollOfficeOvertime',data,'POST');setDraft(null);setRevision(number=>number+1);}
  catch(error){setError(error.message);}finally{setBusy(false);}
 }
 return <section className="accounts-preview">
  <h3>Office overtime</h3>
  <p>Office overtime must be requested and approved before the work starts.</p>
  {!readOnly&&<button type="button" disabled={busy||!employees.length||!month||month<currentDate.slice(0,7)} onClick={()=>setDraft({
   id:crypto.randomUUID(),date:firstAvailableDate,employeeId:employees[0]?.id||'',start:'',end:'',details:''
  })}>Record approval request</button>}
  {error&&<p className="accounts-error" role="alert">{error}</p>}
  {draft&&<form className="accounts-form" onSubmit={event=>{event.preventDefault();save(draft);}}>
   <div className="accounts-fields">
    <label>Employee<select required value={draft.employeeId} onChange={e=>setDraft({...draft,employeeId:e.target.value})}>{employees.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
    <label>Date<input required type="date" min={firstAvailableDate} max={month+'-'+new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()} value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
    {[['start','From (IST)'],['end','To (IST)']].map(([key,label])=><label key={key}>{label}<input required type="time" value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}
    <label>Planned work<input required maxLength={240} value={draft.details} onChange={e=>setDraft({...draft,details:e.target.value})}/></label>
   </div>
   <div className="accounts-actions"><button disabled={busy}>Save request</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></div>
  </form>}
  <div className="accounts-scroll"><table>
   <thead><tr><th>Employee</th><th>Date</th><th>Time</th><th>Work</th><th>Approval</th></tr></thead>
   <tbody>{rows.map(row=>{const started=officeOvertimeStart(row.date,row.start)<=Date.now();return <tr key={row.id}>
    <td>{employees.find(person=>person.id===row.employeeId)?.name||row.employeeId}</td>
    <td>{row.date}</td><td>{row.start}–{row.end}</td><td>{row.details}</td>
    <td>{hasPriorOfficeOvertimeApproval(row)?'Approved':row.approved===false?'Rejected':started?'Not approved before start':'Pending'}
      {canReview&&!readOnly&&row.approved==null&&<div className="accounts-actions">{[true,false].map(approved=><button key={String(approved)} type="button" disabled={busy||approved&&started}
        onClick={()=>save({id:row.id.replace(/^office-ot-/,''),action:'decide',approved})}>{approved?'Approve':'Reject'}</button>)}</div>}
    </td>
   </tr>;})}</tbody>
  </table></div>
  {!rows.length&&!error&&<p>No office overtime requests for this month.</p>}
 </section>;
}

export default function PayrollSetup({request,readOnly,section}){
 const [month,setMonth]=useState(()=>today().slice(0,7)),[data,setData]=useState(null),[selected,setSelected]=useState('');
 const [policy,setPolicy]=useState(defaultPayrollPolicy),[salary,setSalary]=useState({gross:'',method:'Working days',multiplier:1});
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!month)return;
  let live=true;
  setData(null);setError('');
  request('getPayrollSetup',{month},'POST').then(result=>{
   if(live){setData(result);setPolicy(result.policy);setSelected(current=>result.people.some(p=>p.id===current)?current:result.people[0]?.id||'');}
  }).catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[month,revision,request]);
 useEffect(()=>{
  const saved=data?.people.find(person=>person.id===selected)?.salary;
  setSalary(saved?{gross:saved.gross,method:saved.method,multiplier:saved.multiplier,payslipProfile:saved.payslipProfile||{}}:{gross:'',method:'Working days',multiplier:1,payslipProfile:{}});
 },[data,selected]);
 async function save(fields){
  if(busy||!month)return;
  setBusy(true);setError('');setNotice('');
  try{await request('savePayrollSetup',{...fields,month},'POST');setRevision(number=>number+1);setNotice('Saved from '+month+'.');}
  catch(error){setError(error.message);}finally{setBusy(false);}
 }
 const locked=busy||readOnly;
 return <section className="accounts">
  <label>Effective month <input type="month" value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);setNotice('');}}}/></label>
  {error&&<p role="alert" className="accounts-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!data&&!error&&<p role="status">{section==='salary'?'Loading salaries…':'Loading pay settings…'}</p>}
  {data&&<>
   {section==='salary'&&<form className="accounts-form accounts-preview" onSubmit={e=>{e.preventDefault();save({kind:'salary',employeeId:selected,...salary});}}>
    <h2>Fixed monthly salary</h2>
    <div className="accounts-fields">
     <label>Employee<select value={selected} required onChange={e=>setSelected(e.target.value)}>
      {data.people.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
     </select></label>
     <label>Monthly gross (INR)<input required disabled={locked} type="number" min=".01" step=".01" value={salary.gross} onChange={e=>setSalary({...salary,gross:e.target.value})}/></label>
     <label>Daily wage basis<select disabled={locked} value={salary.method} onChange={e=>setSalary({...salary,method:e.target.value})}><option>Working days</option><option>Calendar days</option></select></label>
     <label>Overtime multiplier<input required disabled={locked} type="number" min="0" max="5" step=".01" value={salary.multiplier} onChange={e=>setSalary({...salary,multiplier:e.target.value})}/></label>
    </div>
    <details>
     <summary>Payslip details</summary>
     <div className="accounts-fields">
      {[['employeeCode','Employee ID',50],['address','Mailing address',500],['state','State',100],['pin','PIN code',20]].map(([key,label,maxLength])=>{
       const props={disabled:locked,maxLength,value:salary.payslipProfile?.[key]||'',
        onChange:event=>setSalary({...salary,payslipProfile:{...salary.payslipProfile,[key]:event.target.value}})};
       return <label key={key}>{label}{key==='address'?<textarea rows={2} {...props}/>:<input {...props}/>}</label>;
      })}
     </div>
    </details>
    <div className="accounts-actions"><button disabled={locked||!selected}>Save salary</button></div>
   </form>}
   {section==='policy'&&<>
   <form className="accounts-form accounts-preview" onSubmit={e=>{e.preventDefault();save({...policy,kind:'policy'});}}>
    <h2>Pay timing rules</h2>
    <p>The January timing rules shift checkout with arrival by up to 30 minutes. Late arrivals over 20 minutes are deducted in half-hour increments. A short completed shift or an arrival after the half-day cutoff can qualify as a half day. After lunch, payroll uses actual attendance up to the office cutoff.</p>
    <div className="accounts-fields">
     {clocks.map(([key,label])=><label key={key}>{label} (IST)<input required disabled={locked} type="time" value={policy[key]} onChange={e=>setPolicy({...policy,[key]:e.target.value})}/></label>)}
    </div>
    <label><input type="checkbox" disabled={locked||month<payrollPolicyStart.slice(0,7)} checked={policy.noticeIssued===true} onChange={e=>setPolicy({...policy,noticeIssued:e.target.checked})}/> Office notice has been issued</label>
    <div className="accounts-actions"><button disabled={locked||month<payrollPolicyStart.slice(0,7)||!policy.noticeIssued}>Activate timing rules</button></div>
   </form>
   <PayrollOvertime request={request} month={month} employees={data.people} canReview readOnly={readOnly}/>
   </>}
  </>}
 </section>;
}
