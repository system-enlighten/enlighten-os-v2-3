import AttendancePunchCorrections,{MissedPunchReason} from './AttendancePunchCorrections.jsx';
import PayrollAttendanceGrid from './PayrollAttendanceGrid.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,CalendarPlus,ClipboardCheck,FileDown,Lock,Upload} from 'lucide-react';
import {readHolidayList} from './payroll-holidays.mjs';
import {attendanceDaySelected,attendanceReviewMissingPunches,attendanceSelectionStatus,frozenAttendanceSummaryStatus,needsAttendanceChoices} from './payroll-attendance-review.mjs';
import {machineAttendanceCutoff} from './payroll-work-schedule.mjs';
import {readAttendanceReport} from './payroll-attendance.mjs';

const indiaDate=(now=Date.now())=>new Date(now).toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
export default function PayrollAttendance({employees,request,readOnly,initialMonth,initialEmployee,
 payrollRuns=[],payrollWork,onOpenPayroll,onClosePayroll,onReviewUpdated}){
 const [month,setMonth]=useState(()=>initialMonth||indiaDate().slice(0,7));
 const [selectedEmployee,setEmployee]=useState(initialEmployee||'');
 const employee=employees.some(person=>String(person.id)===selectedEmployee)?selectedEmployee:String(employees[0]?.id||'');
 const [rows,setRows]=useState([]),[report,setReport]=useState(null);
 const [mapping,setMapping]=useState({}),[revision,refresh]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [holidayPreview,setHolidayPreview]=useState(null);
 const [missedMenu,setMissedMenu]=useState(null);
 const missedCloseTimer=useRef(null);
 const [entries,setEntries]=useState([]);
 const [reviewMode,setReviewMode]=useState(false),[reviewRead,setReviewRead]=useState(null);
 const [drafts,setDrafts]=useState({}),[reviewRevision,reloadReview]=useState(0);
 const [now,setNow]=useState(Date.now);
 const holidayFile=useRef(null),machineFile=useRef(null);
 const payrollPanel=useRef(null);
 const reviewKey=JSON.stringify([employee,month]);
 const reviewResult=reviewRead?.key===reviewKey?reviewRead:null;
 const selection=reviewResult?.data;
 const draftKey=reviewKey+':'+selection?.version;
 const locked=['underReview','finalized'].includes(selection?.review?.status);
 const choices=locked?selection.sources?.days||{}:drafts[draftKey]||selection?.sources?.days||{};
 const remaining=selection?.days.filter(day=>!attendanceDaySelected(day,choices[day.date])).length;
 const monthOpen=month>=indiaDate(now).slice(0,7);
 const missingPunches=locked?[]:selection?.days.flatMap(day=>attendanceReviewMissingPunches(day)
  .map(endpoint=>({date:day.date,endpoint,status:day.punchCorrection})))||[];

 const [capabilities,setCapabilities]=useState({}),[loading,setLoading]=useState(true);
 const {machineAvailable,canImportMachine,canEditEntries,canReviewAttendance}=capabilities;
 const year=month.slice(0,4);
 const latestMonth=12;
 useEffect(()=>{
  const timer=setInterval(()=>setNow(Date.now()),30000);
  return()=>{clearInterval(timer);clearTimeout(missedCloseTimer.current);};
 },[]);
 useEffect(()=>{
  if(!employee||!reviewMode)return;
  let live=true;
  setReviewRead(null);
  request('getPayrollAttendanceSelection',{employeeId:employee,date:month+'-01',refresh:reviewRevision+revision},'POST')
   .then(data=>{if(live)setReviewRead({key:reviewKey,data});})
   .catch(error=>{if(live)setReviewRead({key:reviewKey,error:error.message});});
  return()=>{live=false;};
 },[employee,month,request,reviewKey,reviewMode,reviewRevision,revision]);

 function selectPunch(date,endpoint,source){
  setDrafts(previous=>{
   const current=previous[draftKey]||selection?.sources?.days||{};
   return {...previous,[draftKey]:{...current,[date]:{...current[date],[endpoint]:source}}};
  });
 }
 async function updateReview(action){
  setBusy(true);setError('');setNotice('');
  try{
   const result=await request('updatePayrollAttendanceReview',{action,employeeId:employee,date:month+'-01',
    version:selection.version,draftVersion:selection.draftVersion,sources:{days:choices}},'POST',90000);
   if(action==='saveDraft'){
    setReviewRead(current=>current?.data===selection?{...current,
     data:{...selection,draftVersion:result.draftVersion,sources:{days:choices}}}:current);
    setNotice('Attendance draft saved.');
    return;
   }
   setDrafts(previous=>{const next={...previous};delete next[draftKey];return next;});
   reloadReview(value=>value+1);
   refresh(value=>value+1);
   onReviewUpdated?.();
   setNotice({freeze:'Attendance frozen and sent for review.',return:'Attendance returned for corrections.',finalize:'Attendance finalized.'}[action]);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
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
   setHolidayPreview({year,holidays});
  }
  catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function saveHolidayList(){
  if(busy||!holidayPreview)return;
  setBusy(true);setError('');
  try{
   const result=await request('importPayrollHolidayList',{year:holidayPreview.year,entries:holidayPreview.holidays},'POST',90000);
   setHolidayPreview(null);
   refresh(value=>value+1);
   setNotice(holidayPreview.year+' holidays replaced. '+(result.removed||0)+' old dates removed.');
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
 const frozenMonths=new Set();
 const employeeRows=new Map(rows.filter(row=>String(row.employeeId)===employee&&row.date.startsWith(year+'-')).map(row=>[row.date,row]));
 function displayDay(day,status,frozen=false){
  if(Object.hasOwn(day,'holiday')){
   if(day.holiday)holidays.set(day.date,{details:day.holiday});
   else holidays.delete(day.date);
  }
  if(day.visits)visits.set(day.date,day.visits);
  employeeRows.set(day.date,{...employeeRows.get(day.date),system:day.system,machine:day.machine,overtimeVisits:day.overtimeVisits,...status,frozen});
 }
 for(const day of capabilities.frozenDays||[]){
  if(String(day.employeeId)!==employee||!day.date.startsWith(year+'-'))continue;
  frozenMonths.add(day.date.slice(0,7));
  displayDay(day,day,true);
 }
 if(reviewMode&&selection&&(locked||!frozenMonths.has(month))){
  if(locked)frozenMonths.add(month);
  const summaries=new Map(selection.frozenSummary?.map(day=>[day.date,day]));
  for(const day of selection.days){
   const summary=summaries.get(day.date);
   const status=summary?frozenAttendanceSummaryStatus(summary):
    attendanceSelectionStatus(day,choices[day.date],selection.timingPolicy);
   displayDay(day,status,locked);
  }
 }
 const mapped=report?.map(person=>mapping[person.id])||[];
 const reviewLabel=reviewMode?'Back to yearly attendance':canReviewAttendance?'Freeze attendance':'View attendance review';
 const ReviewIcon=reviewMode?ArrowLeft:canReviewAttendance?Lock:ClipboardCheck;
 const posted=payrollRuns.find(run=>String(run.employeeId)===employee&&run.date.startsWith(month+'-'));
 const frozen=frozenMonths.has(month);
 const payrollOpen=payrollWork?.month===month&&String(payrollWork.employeeId)===employee;
 const showPayroll=!readOnly&&!!onOpenPayroll&&(frozen||posted);
 const keepMissedMenu=()=>clearTimeout(missedCloseTimer.current);
 const closeMissedMenu=()=>{keepMissedMenu();setMissedMenu(null);};
 const leaveMissedMenu=()=>{
  keepMissedMenu();
  missedCloseTimer.current=setTimeout(()=>setMissedMenu(current=>current?.pinned?current:null),180);
 };
 const openMissedMenu=(date,endpoint,anchor,focus)=>{
  keepMissedMenu();
  setMissedMenu(current=>!focus&&current?.pinned?current:
   {date,endpoint,anchor,pinned:focus,focus});
 };
 useEffect(()=>{
  if(showPayroll&&payrollOpen)payrollPanel.current?.scrollIntoView({block:'start',behavior:'smooth'});
 },[showPayroll,payrollOpen]);
 return <section className="accounts-preview" aria-label="Attendance">
  <div className="payroll-attendance-tools" role="group" aria-label="Attendance tools">
   <input type="month" aria-label="Attendance month" disabled={busy} value={month}
    onChange={event=>{if(event.target.value){closeMissedMenu();setMonth(event.target.value);setHolidayPreview(null);}}}/>
   <a className="payroll-attendance-tool" href="/holiday-template.csv" download
    aria-label="Download holiday CSV template" title="Download holiday CSV template"><FileDown aria-hidden="true"/>Holiday template</a>
   {!readOnly&&canEditEntries&&<>
    <input ref={holidayFile} hidden type="file" accept=".csv,.xls,.xlsx" disabled={busy} onChange={openHolidayList}/>
    <button className="payroll-attendance-tool" type="button" disabled={busy} aria-label="Upload yearly holiday list"
     title="Upload yearly holiday list" onClick={()=>holidayFile.current?.click()}><CalendarPlus aria-hidden="true"/>Upload holidays</button>
   </>}
   {!readOnly&&<>
    <input ref={machineFile} hidden type="file" accept=".csv,.xls,.xlsx" disabled={busy||!canImportMachine} onChange={open}/>
    <button className="payroll-attendance-tool" type="button" disabled={busy||!canImportMachine} aria-label="Upload machine attendance"
     title="Upload machine attendance" onClick={()=>machineFile.current?.click()}><Upload aria-hidden="true"/>Upload machine attendance</button>
   </>}
   {employee&&(machineAvailable||reviewMode)&&<button className="payroll-attendance-tool" type="button" disabled={busy}
    aria-pressed={reviewMode} aria-label={reviewLabel} title={reviewLabel}
    onClick={()=>{closeMissedMenu();setReviewMode(value=>!value);setError('');setNotice('');}}><ReviewIcon aria-hidden="true"/>{reviewLabel}</button>}
   {showPayroll&&<button className="payroll-attendance-tool payroll-review-primary" type="button" disabled={busy}
    aria-expanded={payrollOpen} aria-controls={payrollOpen?'attendance-payroll-work':undefined}
    onClick={()=>payrollOpen?onClosePayroll():onOpenPayroll(employee,month,posted)}>
    {posted?'Payroll details':'Prepare payroll'}
   </button>}
  </div>
  {missedMenu&&<MissedPunchReason key={employee+':'+missedMenu.date+':'+missedMenu.endpoint} request={request} employeeId={employee} date={missedMenu.date}
   anchor={missedMenu.anchor} focusOnOpen={missedMenu.focus} onClose={closeMissedMenu} onEnter={keepMissedMenu} onLeave={leaveMissedMenu}
   onInteract={()=>setMissedMenu(current=>current&&!current.pinned?{...current,pinned:true}:current)} onSaved={message=>{
    closeMissedMenu();setNotice(message);window.dispatchEvent(new Event('enlighten-attendance-change'));
   }}/>}
  {!reviewMode&&employee&&<AttendancePunchCorrections request={request} mode="accounts" month={month} employeeId={employee} lazy/>}
  {reviewMode&&<section className="payroll-grid-review" aria-label="Attendance review">
   <h3>{selection?.review?.status==='finalized'?'Attendance finalized':locked?'Attendance under review':'Freeze attendance'}</h3>
   {reviewResult?.error&&<><p role="alert" className="accounts-error">{reviewResult.error}</p>
    <button type="button" onClick={()=>reloadReview(value=>value+1)}>Try again</button></>}
   {!reviewResult&&<p role="status">Loading daily attendance choices…</p>}
   {selection&&(locked?<div className="accounts-toolbar">
    {canReviewAttendance&&selection.review.status==='underReview'&&<>
     <button className="payroll-review-primary" type="button" disabled={busy} onClick={()=>updateReview('finalize')}>Finalize attendance</button>
     <button type="button" disabled={busy} onClick={()=>updateReview('return')}>Return for corrections</button>
    </>}
   </div>:<>
    <p>Choose System or Machine for each punch. You can save a draft and finish later.</p>
    <p role="status">{remaining} of {selection.days.filter(needsAttendanceChoices).length} dates still need choices.</p>
    {missingPunches.length>0&&<div className="accounts-error" role="status">
     <p>These punches are missing from both System and Machine. Resolve them before sending this month for review.</p>
     <ul>{missingPunches.map(({date,endpoint,status})=><li key={date+endpoint}>
      {date} · Check-{endpoint}
      {now<machineAttendanceCutoff(date)?' · Awaiting Monday upload':status==='submitted'?' · Awaiting admin approval':
       canEditEntries&&!readOnly&&<> · <button type="button" disabled={busy}
        onClick={event=>openMissedMenu(date,endpoint,event.currentTarget,true)}>Review missed punch</button></>}
     </li>)}</ul>
    </div>}
    <div className="accounts-toolbar">
     <button type="button" disabled={busy||!canReviewAttendance} onClick={()=>updateReview('saveDraft')}>Save draft</button>
     <button className="payroll-review-primary" type="button" disabled={busy||!canReviewAttendance||remaining!==0||missingPunches.length>0||monthOpen} onClick={()=>updateReview('freeze')}>Complete and send for review</button>
     <button type="button" disabled={busy} onClick={()=>{setDrafts(previous=>{const next={...previous};delete next[draftKey];return next;});reloadReview(value=>value+1);}}>Reload punches</button>
    </div>
    {monthOpen&&<p>Complete attendance after the month ends.</p>}
   </>)}
  </section>}
  {loading&&<p role="status">Loading attendance…</p>}
  {!loading&&!error&&employee&&!machineAvailable&&<p role="status">Machine attendance storage is unavailable in this environment.</p>}
  {!loading&&!error&&employee&&machineAvailable&&!readOnly&&!canImportMachine&&<p role="status">Machine attendance is available to view. Uploads are disabled in this environment.</p>}
  {error&&<p role="alert" className="accounts-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {holidayPreview&&<section>
   <h3>Replace {holidayPreview.year} holidays</h3>
   <p>Dates omitted from this file will be removed from the {holidayPreview.year} calendar.</p>
   <div className="accounts-scroll"><table>
    <thead><tr><th>Date</th><th>Holiday</th></tr></thead>
    <tbody>{holidayPreview.holidays.map(entry=><tr key={entry.date}><td>{entry.date}</td><td>{entry.details}</td></tr>)}</tbody>
   </table></div>
   <div className="accounts-toolbar">
    <button type="button" disabled={busy} onClick={saveHolidayList}>Replace with {holidayPreview.holidays.length} holiday dates</button>
    <button type="button" disabled={busy} onClick={()=>setHolidayPreview(null)}>Cancel</button>
   </div>
  </section>}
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
  <PayrollAttendanceGrid year={year} month={month} latestMonth={latestMonth} employee={employee} employees={employees} frozenMonths={frozenMonths}
   overtime={entries.filter(entry=>entry.kind==='officeOvertime')}
   onMissedPunch={!readOnly&&canEditEntries?openMissedMenu:undefined} onLeaveMissedPunch={leaveMissedMenu} missedMenu={missedMenu}
   selectEmployee={id=>{closeMissedMenu();setEmployee(id);}} rows={employeeRows} holidays={holidays} visits={visits} now={now} machineAvailable={machineAvailable} loading={loading}
   review={reviewMode?{days:new Map(selection?.days.map(day=>[day.date,day])),choices,locked,onSelect:selectPunch,
    editable:!!selection&&canReviewAttendance&&!locked&&!busy&&!loading}:null}/>
  {showPayroll&&payrollOpen&&<section id="attendance-payroll-work" ref={payrollPanel} aria-label="Payroll preparation">
   {payrollWork.content}
  </section>}
 </section>;
}
