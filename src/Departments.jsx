import {useWorkspaceNavigation} from './workspace-navigation.mjs';
import AttendancePunchCorrections from './AttendancePunchCorrections.jsx';
import AttendanceLateCheckIn,{MachineLateExplanations} from './AttendanceLateCheckIn.jsx';
import PayrollSetup from './PayrollSetup.jsx';
import HRLetters from './HROfferLetters.jsx';
import AttendanceReopen from './AttendanceReopen.jsx';
import AccountsTasks from './AccountsTasks.jsx';
import AccountsEntriesReview from './AccountsEntriesReview.jsx';
import AccountsRecurringTasks from './AccountsRecurringTasks.jsx';
import AccountsWorkTimers from './AccountsWorkTimers.jsx';
import SalesCRM, {salesNavigation} from './SalesCRM.jsx';
import AgentDesk from './AgentDesk.jsx';
import AgentDashboard from './AgentDashboard.jsx';
import TeamDirectory,{MarketingTeam} from './TeamDirectory.jsx';
import MarketingLibrary from './MarketingLibrary.jsx';
import MarketingPerformance from './MarketingPerformance.jsx';
import Marketing, {marketingNavigation} from './Marketing.jsx';
import {LegalContracts} from './ProjectBilling.jsx';
import OfficePolicy from './OfficePolicy.jsx';
import CompanyNotices from './CompanyNotices.jsx';
import ExecutiveAssistant from './ExecutiveAssistant.jsx';
import StudioHeading, {StudioHeadingText} from './StudioHeading.jsx';
import Accounts, {accountsPages} from './Accounts.jsx';
import TeamAvailability from './TeamAvailability.jsx';
import './DepartmentDirectory.css';
import React,{useCallback,useEffect,useState} from 'react';
import {BookOpen, ChartNoAxesColumnIncreasing, ClipboardList, FileText, Landmark, Receipt, ReceiptIndianRupee, Timer, Users, Wallet} from 'lucide-react';
import PerformanceAttendance,{MissedCheckoutNotice} from './PerformanceAttendance.jsx';
export const departments={
 studio:['Studio · Operations',[]],
 sales:['Business Development & Sales',salesNavigation.map(item=>item.id)],
 marketing:['Marketing',marketingNavigation.map(item=>item.id)],
 accounts:['Accounts',[...accountsPages,'Agents']],
 legal:['Legal & Contracts',['Contracts','Policies','Renewals']],
 management:['Management',['Dashboard','Agents']],
 hr:['HR & Team Building',['Onboarding','Offer Letters','Experience Letters','Salary','Training modules','Office Policy']]
};
export function departmentFor(name){const s=String(name||'').toLowerCase();return s==='management'?'management':/account|finance/.test(s)?'accounts':/legal|contract/.test(s)?'legal':/marketing|showcase/.test(s)?'marketing':/\bhr\b|human resources|team building/.test(s)?'hr':/sales|business development/.test(s)?'sales':'studio';}
const labels={management:'Daily briefing and decisions',studio:'Projects, drawings and delivery',sales:'Relationships and design opportunities',marketing:'Project narratives and showcase',accounts:'Attendance and finance',legal:'Contracts and policies',hr:'People and learning'};
export function DepartmentPicker({choose,directory=departments}){
 return <main className="department-directory"><header><span>enLIGHTen OS / WORKSPACE INDEX</span><h1>Choose a department</h1><p>Open the workspace you want to work in.</p></header><div className="department-grid">{Object.entries(directory).map(([id,[name]],i)=><button type="button" key={id} onClick={()=>choose(id)}><span className="department-number">{String(i+1).padStart(2,'0')} / {id.toUpperCase()}</span><svg viewBox="0 0 60 44" width="60" height="44" aria-hidden="true" fill="none" stroke="currentColor"><path d={['M3 40V8h45v32H3m0-16h45M22 8v32','M5 40L30 6l25 34H5m10-12h30','M3 39h53V7H3v32m8-7L34 13l15 19','M6 38h48M9 31V12h10v19m8 0V6h10v25m8 0V19h10v12','M5 38h50M9 34V17l21-11 21 11v17M22 34V18m16 16V18','M7 39V10h46v29M7 25h46M23 10v29m13-29v29'][id==='management'?3:Object.keys(departments).indexOf(id)]}/></svg><strong>{name}</strong><small>{labels[id]}</small><span className="department-arrow" aria-hidden="true">↗</span></button>)}</div></main>;
}
const accountsNavigation=[
 {id:'Agents',label:'Agents',group:'BILLING',icon:Users},
 {id:'Payment Dashboard',label:'Payment Dashboard',group:'BILLING',icon:Wallet},
 {id:'Projects & Clients',label:'Projects & Clients',group:'BILLING',icon:Users},
 {id:'Estimates',label:'Estimates',group:'BILLING',icon:FileText},
 {id:'Invoices',label:'Invoices',group:'BILLING',icon:Receipt},
 {id:'Debit / Credit',label:'Debit / Credit',group:'BOOKKEEPING',icon:Receipt},
 {id:'Petty Cash Reconciliation',label:'Petty Cash Reconciliation',group:'BOOKKEEPING',icon:Wallet},
 {id:'Banking',label:'Banking',group:'BOOKKEEPING',icon:Landmark},
 {id:'Chart of Accounts',label:'Chart of Accounts',group:'BOOKKEEPING',icon:BookOpen},
 {id:'Party Ledger',label:'Party Ledger',group:'BOOKKEEPING',icon:BookOpen},
 {id:'Financial Reports',label:'Financial Reports',group:'BOOKKEEPING',icon:ChartNoAxesColumnIncreasing},
 {id:'GST',label:'GST',group:'FILING & COMPLIANCE',icon:ReceiptIndianRupee},
 {id:'Payroll',label:'Payroll',group:'PEOPLE',icon:Users},
 {id:'Performance',label:'Performance',group:'PEOPLE',icon:ChartNoAxesColumnIncreasing},
 {id:'Timeline',label:'Timeline',group:'PEOPLE',icon:Timer},
 {id:'Team & Tasks',label:'Team & Tasks',group:'PEOPLE',icon:ClipboardList},
];

export function DepartmentWorkspace({id,name=departments[id][0],user,teamMaster=null,peopleAccess=null,request:apiRequest,buttonStyle,switchDepartment,PerformanceView,performanceState,JournalView,FeedbackView,WorkspaceShell,theme,inputStyle}){
 const [attendanceDay,setAttendanceDay]=useState('');
 const [pipelineTab,setPipelineTab]=useState('Overview');
 const [assigned,setAssigned]=useState(false),[teamBusy,setTeamBusy]=useState(false),[teamVersion,setTeamVersion]=useState(0);
 const [payrollPeriod,setPayrollPeriod]=useState('');
 const [reconciliationBank,setReconciliationBank]=useState(),[reconciliationTransaction,setReconciliationTransaction]=useState(null);
 const [savedPage,setPage]=useWorkspaceNavigation(user,`department-page:${id}`,'Home');
 // Team Master (departments, roles, team members and IDs) is kept in HR and shown only to whoever Studio showed it to.
 const availablePages=id==='hr'&&teamMaster?['Team Master',...departments[id][1]]:departments[id][1];
 const page=availablePages.includes(savedPage)||['Timeline','Performance','Journal','Team & Tasks','Tasks','Feedback'].includes(savedPage)?savedPage:'Home';
 const [log,setLog]=useState(null),[team,setTeam]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const isAccounts=id==='accounts',isHR=id==='hr';
 const readOnly=/^viewer$/i.test(user?.appAccess);
 const activityPage=isAccounts?'accounts:'+page:undefined;
 const request=useCallback((action,payload,method,timeout)=>apiRequest(action,payload,method,timeout,action==='getAccounts'&&isAccounts?'accounts:shared':activityPage),[apiRequest,activityPage,isAccounts]);
 const [lateArrival,setLateArrival]=useState('');
 const load=async(action,extra={})=>{setBusy(true);setError('');try{const result=await request(action?'saveStudioDay':'getStudioDay',action?{action,...extra}:{},'POST');if(result.lateReasonRequired){setLateArrival(result.arrival);return;}if(action==='in')setLateArrival('');setLog(action?{...result,missedDay:log?.missedDay,pendingMachineExplanations:log?.pendingMachineExplanations}:result);if(action)window.dispatchEvent(new Event('enlighten-attendance-change'));}catch(e){setError(e.message);}finally{setBusy(false);}};
 useEffect(()=>{if(page==='Home'&&!['marketing','sales','management'].includes(id))load();},[id,page]);
 useEffect(()=>{if(page==='Team & Tasks'||page==='Tasks'||page==='Pipeline'||page==='Home'&&assigned){let live=true;setTeamBusy(true);request('departmentTeam',{department:id},'POST').then(result=>{if(live)setTeam(result);}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setTeamBusy(false);});return()=>{live=false;};}},[page,id,assigned,request,teamVersion]);
 // People, Project & Agent Access for this department's people (system admin only), on every department's Team & Tasks.
 const accessPanel=peopleAccess?peopleAccess(id):null;
 const personalAssistant=<ExecutiveAssistant profileApi={request} workRequest={request} workUser={user} workProjects={performanceState.projects||[]} userId={user.userId} theme={theme} buttonStyle={buttonStyle} inputStyle={inputStyle}/>;
 const [choice,setChoice]=useState('');
 const go=(next,bank,transactionId)=>{setError('');setAttendanceDay('');setPayrollPeriod(next==='Payroll'?bank||'':'');setReconciliationBank(next==='Banking'?bank:undefined);setReconciliationTransaction(transactionId||null);setPage(next);setPipelineTab('Overview');};
 const fmt=s=>new Date(s).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
 if(id==='management'){
  if(!user.canChooseDepartment)return null;
  const view=page==='Agents'||page==='Team & Tasks'?page:'Dashboard';
  return <WorkspaceShell name={name} switchDepartment={switchDepartment} currentUser={user} view={view} viewLabel={view==='Dashboard'?'Agent dashboard':view}
   items={[{id:'Dashboard',label:'Agent dashboard',group:'MANAGEMENT',icon:ChartNoAxesColumnIncreasing},{id:'Agents',label:'Agents',group:'MANAGEMENT',icon:Users},{id:'Team & Tasks',label:'Team & Tasks',group:'PEOPLE',icon:ClipboardList}]}
   onChange={next=>{if(next==='home')switchDepartment();else go(next)}}>
   {view==='Agents'?<AgentDesk department="Management" user={user} request={request}/>:view==='Team & Tasks'?<>
    <section className="studio-home-card"><h2>People</h2>
     {error&&<p role="alert">{error}</p>}{teamBusy&&!team&&<p role="status">Loading people…</p>}
     {team?.people.length?team.people.map(p=><p key={p.id}><strong>{p.name}</strong> · {p.role||'Team member'}</p>):team&&<p>No employees assigned to this department.</p>}
     <h2 style={{marginTop:20}}>Tasks</h2>
     {team?.tasks.length?team.tasks.map(t=><p key={t.id}>{t.title} · {t.status}</p>):team&&<p>No tasks to show.</p>}
    </section>{accessPanel}</>:<AgentDashboard request={request}/>}</WorkspaceShell>;
 }
 if(id==='sales')return <WorkspaceShell name={name} switchDepartment={switchDepartment} currentUser={user}
   view={page==='Home'?'home':page} viewLabel={page} items={salesNavigation}
   onChange={next=>go(next==='home'?'Home':next)}>
   {page==='Home'&&<>{personalAssistant}<AttendancePunchCorrections request={request} mode="own"/></>}
   {page==='Pipeline'&&<nav className="studio-worksheet-tabs sales-pipeline-tabs" aria-label="Pipeline views">{['Overview','Tasks'].map(t=><button key={t} aria-pressed={pipelineTab===t} onClick={()=>setPipelineTab(t)}>{t}</button>)}</nav>}{page==='Agents'?<AgentDesk department="Sales" user={user} request={request}/>:page==='Journal'?<JournalView state={performanceState}/>:page==='Timeline'?<PerformanceAttendance key={attendanceDay} initialDay={attendanceDay} request={request} user={user} department="Sales"/>:page==='Performance'?<PerformanceView state={performanceState} request={request}/>:page==='Feedback'?<FeedbackView state={performanceState} request={request} initialSection='Sales'/>:page==='Team & Tasks'?<><SalesTeamWork team={team} loading={teamBusy} error={error} peopleView/>{accessPanel}</>:<SalesCRM page={page} pipelineTab={pipelineTab} onNavigate={go} request={request} user={user}/>}
 </WorkspaceShell>;
 if(id==='marketing')return <WorkspaceShell name={name} switchDepartment={switchDepartment} currentUser={user}
   view={page==='Home'?'home':page} viewLabel={page} items={marketingNavigation}
   onChange={next=>go(next==='home'?'Home':next)}>
   {page==='Home'&&<>{personalAssistant}<AttendancePunchCorrections request={request} mode="own"/></>}
   {page==='Documents'?<MarketingLibrary request={request} key={user.userId}/>:page==='Meetings & Incentives'?<MarketingPerformance request={request}/>:page==='Agents'?<AgentDesk request={request} department="Marketing" user={user} initial={choice}/>:page==='Directory'?<TeamDirectory request={request} user={user}/>:page==='Timeline'?<PerformanceAttendance key={attendanceDay} initialDay={attendanceDay} request={request} user={user} department="Marketing"/>:page==='Team & Tasks'?<><MarketingTeam team={team} go={(next,id)=>{setChoice(id);go(next)}} loading={teamBusy} error={error}/>{accessPanel}</>:page==='Performance'?<PerformanceView state={performanceState} request={request}/>:page==='Feedback'?<FeedbackView state={performanceState} request={request} initialSection="Marketing"/>:<Marketing page={page} onNavigate={go} request={request} user={user}/>}
 </WorkspaceShell>;
 const content=<>
 {isAccounts&&page==='Team & Tasks'&&<StudioHeading title="Team & Tasks" deskLabel="Accounts team and tasks"/>}
 {page!=='Timeline'&&(!isAccounts||!['Home','Performance','Payment Dashboard','Projects & Clients','Banking','Party Ledger','Payroll','Financial Reports','Team & Tasks'].includes(page))&&<h1 className={isAccounts?'studio-page-heading':undefined}>{page==='Home'?name:page}</h1>}
 {error&&<p role="alert">{error}</p>}
 {isAccounts&&page==='Home'&&<div className="studio-home accounts-home-intro">
   <header className="studio-home-intro">
     <StudioHeadingText title="Accounts overview" department="Accounts"/>
     <div className="studio-home-attendance-stack"><section aria-label="Attendance" className="studio-home-attendance">
   <div><p className="studio-home-kicker">Attendance</p><strong>{!log?'—':log.checkOut?'Checked out':log.breakStart?'On break':log.checkIn?'Checked in':'Ready to check in'}</strong>{log?.checkIn&&<small>{fmt(log.checkIn)}{log.checkOut?' – '+fmt(log.checkOut):' · IST'}</small>}</div>
   <div style={{display:'grid',gap:6}}>
     {log?.checkIn&&!log.checkOut&&<button type="button" style={buttonStyle} disabled={busy} onClick={()=>load(log.breakStart?'resume':'break')}>{log.breakStart?'Resume work':'Pause for break'}</button>}
     {log?.lateWarning&&<small role="status">Late arrival warning recorded.</small>}
     {lateArrival&&!log?.checkIn?<AttendanceLateCheckIn arrival={lateArrival} busy={busy}
       onSubmit={lateReason=>load('in',{lateReason})} onCancel={()=>setLateArrival('')}/>:log?.checkOut&&/^(admin|user)$/i.test(user.appAccess)?
      <AttendanceReopen key={log.checkOut} busy={busy} buttonClassName="studio-home-check"
        onReopen={reason=>load('reopen',{day:log.day,reason,expectedCheckout:log.checkOut})}/>:
      <button type="button" className="studio-home-check" disabled={!log||busy||!!log.checkOut}
        onClick={()=>load(log.checkIn?'out':'in')}>{busy?'Saving…':log?.checkOut?'Day closed':log?.checkIn?'Check out':'Check in'}</button>}
   </div>
 </section>
       <AccountsWorkTimers request={request} readOnly={/^viewer$/i.test(user.appAccess)}/>
       <MachineLateExplanations pending={log?.pendingMachineExplanations} request={request} onResolved={pendingMachineExplanations=>setLog(prior=>({...prior,pendingMachineExplanations}))}/>
       <MissedCheckoutNotice day={log?.missedDay} onReview={day=>{setAttendanceDay(day);setPage('Timeline');}} buttonStyle={buttonStyle}/>
     </div>
     <div className="studio-home-utilities">
       <ExecutiveAssistant profileApi={request} workRequest={request} workUser={user} workProjects={performanceState.projects||[]} userId={user.userId}
         sections={accountsNavigation} onNavigate={go} theme={theme} buttonStyle={buttonStyle} inputStyle={inputStyle}/>
       <button type="button" style={buttonStyle} aria-expanded={assigned} aria-controls="accounts-assigned-requests" onClick={()=>setAssigned(!assigned)}>Assigned requests</button>
     </div>
   </header>
   {assigned&&<section id="accounts-assigned-requests" className="studio-home-card">
     <h2>Assigned requests</h2>
     {team?.tasks?.length?team.tasks.map((task,index)=><div key={task.id||index} className="studio-home-task-row"><div><strong>{task.title}</strong><p>{[task.assigneeName,task.status].filter(Boolean).join(' · ')}</p></div></div>):team&&!teamBusy&&<p>No assigned requests to show.</p>}
   </section>}
 </div>}
 {page==='Home'&&!isAccounts&&<section className="studio-home-attendance"><div><strong>Attendance</strong><p>{!log?'Loading attendance…':log.checkOut?'Checked out':log.breakStart?'On break':log.checkIn?'Checked in':'Ready to check in'}</p>{log?.checkIn&&<p>{fmt(log.checkIn)}{log.checkOut?' – '+fmt(log.checkOut):''} · IST</p>}</div><div>{log?.checkIn&&!log.checkOut&&<button style={buttonStyle} disabled={busy} onClick={()=>load(log.breakStart?'resume':'break')}>{log.breakStart?'Resume work':'Pause for break'}</button>} {log?.lateWarning&&<small role="status">Late arrival warning recorded.</small>} {lateArrival&&!log?.checkIn?
   <AttendanceLateCheckIn arrival={lateArrival} busy={busy} onSubmit={lateReason=>load('in',{lateReason})} onCancel={()=>setLateArrival('')}/>:
   <button style={buttonStyle} disabled={!log||busy||!!log.checkOut} onClick={()=>load(log.checkIn?'out':'in')}>{log?.checkOut?'Day closed':log?.checkIn?'Check out':'Check in'}</button>}</div></section>}
 {page==='Home'&&!isAccounts&&<MachineLateExplanations pending={log?.pendingMachineExplanations} request={request} onResolved={pendingMachineExplanations=>setLog(prior=>({...prior,pendingMachineExplanations}))}/>}
 {page==='Home'&&!isAccounts&&<MissedCheckoutNotice day={log?.missedDay} onReview={day=>{setAttendanceDay(day);setPage('Timeline');}} buttonStyle={buttonStyle}/>}
 {isAccounts&&(page==='Home'||accountsPages.includes(page))&&<Accounts page={page} request={request} user={user} onNavigate={go} reconciliationBank={reconciliationBank} reconciliationTransaction={reconciliationTransaction} payrollPeriod={payrollPeriod}/>}
 {page==='Home'&&<AttendancePunchCorrections request={request} mode="own"/>}
 {page==='Home'&&<TeamAvailability request={request} department={id} buttonStyle={buttonStyle}/>}
 {isAccounts&&page==='Petty Cash Reconciliation'&&<div className="accounts-tasks-board accounts-petty-cash"><AccountsRecurringTasks kind="petty" request={request} user={user} onNavigate={go}/></div>}
 {page==='Timeline'&&<PerformanceAttendance key={attendanceDay} initialDay={attendanceDay} request={request} user={user} department={isAccounts?'Accounts':name}/>}
 {page==='Performance'&&(!isAccounts ? <PerformanceView state={performanceState} request={request}/> : (
  <section className="studio-home-card">
    <h2>Accounts Operational Performance</h2>
    <p>Department KPIs for billing speed, collections, and compliance.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:12,margin:'16px 0'}}>
      <div style={{background:'#f9f9f9',padding:12,border:'1px solid #ddd'}}>
        <strong style={{fontSize:14}}>Billing Turnaround</strong>
        <p style={{margin:'4px 0',fontSize:13}}>Milestones invoiced within 2 working days</p>
      </div>
      <div style={{background:'#f9f9f9',padding:12,border:'1px solid #ddd'}}>
        <strong style={{fontSize:14}}>Bank Reconciliation</strong>
        <p style={{margin:'4px 0',fontSize:13}}>IDFC statement matched weekly</p>
      </div>
      <div style={{background:'#f9f9f9',padding:12,border:'1px solid #ddd'}}>
        <strong style={{fontSize:14}}>Payroll Punctuality</strong>
        <p style={{margin:'4px 0',fontSize:13}}>Disbursed on or before 1st of month</p>
      </div>
      <div style={{background:'#f9f9f9',padding:12,border:'1px solid #ddd'}}>
        <strong style={{fontSize:14}}>GST Compliance</strong>
        <p style={{margin:'4px 0',fontSize:13}}>Quarterly CMP-08 paid on schedule</p>
      </div>
    </div>
  </section>
 ))}
 {isAccounts&&page==='Team & Tasks'&&<AccountsEntriesReview request={request}/>}
 {isAccounts&&page==='Team & Tasks'&&<AccountsTasks request={request} user={user} onNavigate={go} team={team} teamBusy={teamBusy} onTeamChanged={()=>setTeamVersion(n=>n+1)}/>}
 {isAccounts&&page==='Team & Tasks'&&accessPanel}
 {page==='Team & Tasks'&&!isAccounts&&<section className="studio-home-card">
    <h2>People</h2>
    {team?.people.length?team.people.map(p=><p key={p.id}><strong>{p.name}</strong> · {p.role||'Team member'}</p>):team&&<p>No employees assigned to this department.</p>}
    <h2 style={{marginTop:20}}>Tasks</h2>
    {team?.tasks.length?team.tasks.map(t=><p key={t.id}>{t.title} · {t.status}</p>):team&&<p>No tasks to show.</p>}
 </section>}
 {page==='Team & Tasks'&&!isAccounts&&accessPanel}
 {id==='legal'&&page==='Contracts'&&<LegalContracts request={request} user={user}/>}
 {isHR&&page==='Onboarding'&&<section className="studio-home-card">
   {teamMaster&&<><button type="button" style={buttonStyle} onClick={()=>go('Team Master')}>Open Team Master</button>{' '}</>}
   <button type="button" style={buttonStyle} onClick={()=>go('Offer Letters')}>Open Offer Letters</button>{' '}
   <button type="button" style={buttonStyle} onClick={()=>go('Experience Letters')}>Open Experience Letters</button>{' '}
   <button type="button" style={buttonStyle} onClick={()=>go('Salary')}>Open Salary</button>
 </section>}
 {isHR&&page==='Team Master'&&teamMaster}
 {isHR&&page==='Offer Letters'&&<HRLetters key="offer" request={request} readOnly={readOnly}/>}
 {isHR&&page==='Experience Letters'&&<HRLetters key="experience" kind="experience" request={request} readOnly={readOnly}/>}
 {isHR&&page==='Salary'&&<PayrollSetup request={request} section="salary" readOnly={readOnly}/>}
 {isHR&&page==='Office Policy'&&<>
   <OfficePolicy/>
   <CompanyNotices request={request} manage/>
   <details className="studio-home-card">
     <summary>Payroll settings</summary>
     <PayrollSetup request={request} section="policy" readOnly={readOnly}/>
   </details>
 </>}
 {!['Home','Performance','Timeline','Team & Tasks'].includes(page)&&!isAccounts&&!(id==='legal'&&page==='Contracts')&&
  !(isHR&&['Team Master','Onboarding','Offer Letters','Experience Letters','Salary','Office Policy'].includes(page))&&<p>This section is reserved for the department’s next workflow update.</p>}

 </>;
 if(isAccounts)return <WorkspaceShell isAccounts name={name} switchDepartment={switchDepartment} currentUser={user}
   view={page==='Home'?'home':page} viewLabel={page} activityPage={activityPage} items={accountsNavigation}
   onChange={next=>go(next==='home'?'Home':next)}>{page==='Agents'?<AgentDesk request={request} department="Accounts" user={user}/>:content}</WorkspaceShell>;
 const departmentNavigation=[
  ...availablePages.map(item=>({id:item,label:item,group:id.toUpperCase(),icon:item==='Team Master'?Users:FileText})),
  {id:'Timeline',label:'Timeline',group:'PEOPLE',icon:Timer},
  {id:'Team & Tasks',label:'Team & Tasks',group:'PEOPLE',icon:ClipboardList},
  {id:'Performance',label:'Performance',group:'PEOPLE',icon:ChartNoAxesColumnIncreasing},
 ];
 return <WorkspaceShell name={name} switchDepartment={switchDepartment} currentUser={user}
   view={page==='Home'?'home':page} viewLabel={page} items={departmentNavigation}
   onChange={next=>go(next==='home'?'Home':next)}>{content}</WorkspaceShell>;
}

export function DepartmentHeading({name,onChoose}){
 const shortNames={management:'Management',studio:'Studio',sales:'Sales',marketing:'Marketing',accounts:'Accounts',legal:'Legal',hr:'Human Resources'};
 const heading=shortNames[departmentFor(name)];
 return onChoose?<button type="button" onClick={onChoose} aria-label={name+' — choose a department'} style={{border:0,padding:0,background:'transparent',color:'inherit',font:'inherit',fontWeight:650,textAlign:'left',cursor:'pointer',display:'inline-flex',alignItems:'center',gap:6}}>{heading}</button>:<strong>{heading}</strong>;
}

function SalesTeamWork({team,loading,error,peopleView}){
 const [person,setPerson]=useState(''),[status,setStatus]=useState('Pending');
 const tasks=team?.tasks||[],people=team?.people||[];
 const done=t=>/complete|done|closed/i.test(t.status||'');
 const selected=tasks.filter(t=>(!person||t.assigneeId===person)&&(status==='All'||(status==='Completed'?done(t):!done(t))));
 return <section className="sales-dashboard"><h1>{peopleView?'Team & Tasks':'Tasks'}</h1>{loading&&<p>Loading department work…</p>}{error&&<p role="alert">{error}</p>}<div className="sales-pipeline">{people.map(p=><article key={p.id}><h3>{p.name}</h3><p>{p.role}</p><strong>{tasks.filter(t=>t.assigneeId===p.id&&!done(t)).length}</strong><button onClick={()=>setPerson(p.id)}>View tasks</button></article>)}</div><div className="accounts-toolbar"><select aria-label="Employee" value={person} onChange={e=>setPerson(e.target.value)}><option value="">All team members</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>{['Pending','Completed','All'].map(s=><button key={s} aria-pressed={status===s} onClick={()=>setStatus(s)}>{s}</button>)}</div><div className="accounts-scroll"><table><thead><tr><th>Task</th><th>Assigned to</th><th>Status</th></tr></thead><tbody>{selected.map(t=><tr key={t.id}><td>{t.title}</td><td>{people.find(p=>p.id===t.assigneeId)?.name||'—'}</td><td>{t.status}</td></tr>)}{!loading&&!selected.length&&<tr><td colSpan={3}>No tasks found.</td></tr>}</tbody></table></div></section>;
}
