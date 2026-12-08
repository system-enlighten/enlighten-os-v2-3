import PayrollAttendanceGrid from './PayrollAttendanceGrid.jsx';
import React,{useEffect,useState} from 'react';
import {readHolidayList} from './payroll-holidays.mjs';
import {readAttendanceReport} from './payroll-attendance.mjs';

const indiaDate=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
export default function PayrollAttendance({employees,request,readOnly}){
 const [month,setMonth]=useState(()=>indiaDate().slice(0,7));
 const [selectedEmployee,setEmployee]=useState('');
 const employee=employees.some(person=>String(person.id)===selectedEmployee)?selectedEmployee:String(employees[0]?.id||'');
 const [rows,setRows]=useState([]),[report,setReport]=useState(null);
 const [mapping,setMapping]=useState({}),[revision,refresh]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [holidayPreview,setHolidayPreview]=useState(null);
 const [entries,setEntries]=useState([]),[draft,setDraft]=useState(null);
 const [capabilities,setCapabilities]=useState({}),[loading,setLoading]=useState(true);
 const {machineAvailable,canImportMachine,canEditEntries}=capabilities;
 const year=month.slice(0,4);
 const latestMonth=12;
 useEffect(()=>{
  let live=true;
  setRows([]);setEntries([]);setError('');setLoading(true);setCapabilities({});
  if(!employee){setLoading(false);return;}
  request('getPayrollAttendanceRegister',{year,employeeId:employee,refresh:revision},'POST').then(data=>{
   if(live){setRows(data.rows);setEntries(data.entries);setCapabilities(data);}
  }).catch(error=>{if(live)setError(error.message);}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[year,employee,revision,request]);
 useEffect(()=>{
  const update=()=>refresh(value=>value+1);
  window.addEventListener('enlighten-attendance-change',update);
  return()=>window.removeEventListener('enlighten-attendance-change',update);
 },[]);
 async function open(event){
  const file=event.target.files[0];
  event.target.value='';
  if(!file)return;
  setBusy(true);setError('');setNotice('');setReport(null);
  try{
   const people=await readAttendanceReport(file);
   if(!people.length)throw Error('This report contains no punches.');
   const normalize=name=>name.trim().replace(/\s+/g,' ').toLowerCase();
   setMapping(Object.fromEntries(people.map(person=>{
    const named=employees.filter(employee=>normalize(employee.name)===normalize(person.name));
    return [person.id,named.length===1?named[0].id:''];
   })));
   setReport(people);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function save(){
  setBusy(true);setError('');setNotice('');
  const punches=report.flatMap(person=>person.days.map(day=>({...day,employeeId:mapping[person.id]})));
  try{
   const result=await request('importPayrollMachineAttendance',{rows:punches},'POST',90000);
   setEmployee(String(punches[0].employeeId));setMonth(punches[0].date.slice(0,7));
   setReport(null);refresh(value=>value+1);
   setNotice(result.saved?`${result.saved} employee days saved.`:'These punches are already up to date.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function openHolidayList(event){
  const file=event.target.files[0];
  event.target.value='';
  if(!file)return;
  setBusy(true);setError('');setNotice('');setHolidayPreview(null);
  try{
   const holidays=await readHolidayList(file);
   if(holidays.some(entry=>entry.date.slice(0,4)!==year))throw Error('Use holiday dates from '+year+' only. Change the calendar year before importing another year.');
   setHolidayPreview(holidays);
  }
  catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function saveHolidayList(){
  if(busy||!holidayPreview)return;
  setBusy(true);setError('');
  try{
   const result=await request('importPayrollHolidayList',{entries:holidayPreview},'POST',90000);
   if(!holidayPreview.some(entry=>entry.date.startsWith(month+'-')))setMonth(holidayPreview[0].date.slice(0,7));
   setHolidayPreview(null);
   refresh(value=>value+1);
   setNotice(result.saved+' holiday dates saved. They appear automatically in Attendance for all employees.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 function add(kind){
  setError('');setNotice('');
  const today=indiaDate();
  setDraft({kind,date:today.startsWith(month+'-')?today:month+'-01',employeeId:employee,details:'',work:'',start:'',end:'',
   ...(kind==='siteVisit'?{id:crypto.randomUUID()}: {})});
 }
 async function saveEntry(event){
  event.preventDefault();
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const entry=await request('savePayrollAttendanceEntry',draft,'POST');
   setMonth(entry.date.slice(0,7));
   if(entry.kind==='siteVisit')setEmployee(String(entry.employeeId));
   setDraft(null);
   refresh(value=>value+1);
   setNotice(entry.kind==='holiday'?'Holiday saved.':'Manual site visit saved.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const holidays=new Map(entries.filter(entry=>entry.kind==='holiday').map(entry=>[entry.date,entry]));
 const visits=new Map();
 for(const entry of entries){
  if(entry.kind!=='siteVisit'||String(entry.employeeId)!==employee)continue;
  if(!visits.has(entry.date))visits.set(entry.date,[]);
  visits.get(entry.date).push(entry);
 }
 const employeeRows=new Map(rows.filter(row=>String(row.employeeId)===employee&&row.date.startsWith(year+'-')).map(row=>[row.date,row]));
 const mapped=report?.map(person=>mapping[person.id])||[];
 return <section className="accounts-preview">
  <h2>Attendance</h2>
  <div className="accounts-toolbar">
   <label>Month <input type="month" value={month} onChange={event=>{if(event.target.value)setMonth(event.target.value);}}/></label>
   <a className="payroll-holiday-template" href="/holiday-template.csv" download>Download holiday CSV template</a>
   {!readOnly&&canEditEntries&&<><button type="button" disabled={busy} onClick={()=>add('holiday')}>+ Add holiday</button>
   <label>Upload yearly holiday list <input type="file" accept=".csv,.xls,.xlsx" disabled={busy} onChange={openHolidayList}/></label>
   <button type="button" disabled={busy} onClick={()=>add('siteVisit')}>+ Add site visit</button></>}
   {!readOnly&&<label>Upload machine attendance <input type="file" accept=".csv,.xls,.xlsx" disabled={busy||!canImportMachine} onChange={open}/></label>}
  </div>
  {loading&&<p role="status">Loading attendance…</p>}
  {!loading&&!error&&employee&&!machineAvailable&&<p role="status">Machine attendance storage is unavailable in this environment.</p>}
  {!loading&&!error&&employee&&machineAvailable&&!readOnly&&!canImportMachine&&<p role="status">Machine attendance is available to view. Uploads are disabled in this environment.</p>}
  {error&&<p role="alert" className="accounts-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {holidayPreview&&<section>
   <h3>Review yearly holiday list</h3>
   <div className="accounts-scroll"><table>
    <thead><tr><th>Date</th><th>Holiday</th></tr></thead>
    <tbody>{holidayPreview.map(entry=><tr key={entry.date}><td>{entry.date}</td><td>{entry.details}</td></tr>)}</tbody>
   </table></div>
   <div className="accounts-toolbar">
    <button type="button" disabled={busy} onClick={saveHolidayList}>Import {holidayPreview.length} holiday dates</button>
    <button type="button" disabled={busy} onClick={()=>setHolidayPreview(null)}>Cancel</button>
   </div>
  </section>}
  {draft&&<form className="accounts-form" onSubmit={saveEntry}>
   <h3>{draft.kind==='holiday'?'Holiday':'Manual site visit'}</h3>
   <div className="accounts-toolbar">
    <label>Date <input type="date" required value={draft.date} max={draft.kind==='siteVisit'?indiaDate():undefined}
     readOnly={draft.kind==='holiday'&&!!draft.id} onChange={event=>setDraft({...draft,date:event.target.value})}/></label>
    {draft.kind==='siteVisit'&&<label>Employee <select required value={draft.employeeId} onChange={event=>setDraft({...draft,employeeId:event.target.value})}>
     <option value="">Select employee</option>{employees.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>}
    <label>{draft.kind==='holiday'?'Holiday name':'Project / site'} <input required maxLength={240} value={draft.details} onChange={event=>setDraft({...draft,details:event.target.value})}/></label>
    {draft.kind==='siteVisit'&&<label>Work performed <input required maxLength={240} value={draft.work||''} onChange={event=>setDraft({...draft,work:event.target.value})}/></label>}
    {draft.kind==='siteVisit'&&[['start','Site check-in (IST)'],['end','Site check-out (IST)']].map(([key,label])=><label key={key}>{label} <input type="time" required value={draft[key]} onChange={event=>setDraft({...draft,[key]:event.target.value})}/></label>)}
    <button className="accounts-overview-primary" disabled={busy}>Save</button>
    <button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button>
   </div>
  </form>}
  {report&&<>
   <h3>Match machine users to employees</h3>
   <div className="accounts-scroll"><table>
    <thead><tr><th>Machine user</th><th>Days with punches</th><th>Employee</th></tr></thead>
    <tbody>{report.map(person=><tr key={person.id}>
     <td>{person.name} · {person.id}</td><td>{person.days.length}</td>
     <td><select aria-label={`Employee for ${person.name}`} disabled={busy} value={mapping[person.id]} onChange={event=>setMapping({...mapping,[person.id]:event.target.value})}>
      <option value="">Select employee</option>
      {employees.map(employee=><option key={employee.id} value={employee.id}>{employee.name}</option>)}
     </select></td>
    </tr>)}</tbody>
   </table></div>
   <div className="accounts-toolbar">
    <button type="button" disabled={busy||mapped.some(id=>!id)||new Set(mapped).size!==mapped.length} onClick={save}>Import attendance</button>
    <button type="button" disabled={busy} onClick={()=>setReport(null)}>Cancel</button>
   </div>
  </>}
  <PayrollAttendanceGrid year={year} month={month} latestMonth={latestMonth} employee={employee} employees={employees}
   overtime={entries.filter(entry=>entry.kind==='officeOvertime')}
   selectEmployee={setEmployee} rows={employeeRows} holidays={holidays} visits={visits} today={indiaDate()} machineAvailable={machineAvailable} loading={loading}
   busy={busy||loading} readOnly={readOnly||!canEditEntries} onEdit={setDraft}/>
 </section>;
}
