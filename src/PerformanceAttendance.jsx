import AttendanceReopen from './AttendanceReopen.jsx';
import PersonalMeetingCalendar from './TimelineCalendar.jsx';
import ManualWorkFields,{emptyWork,manualWorkLabel} from './ManualWorkFields.jsx';
import React,{useEffect,useState} from 'react';
import './Attendance.css';
const tz='Asia/Kolkata',today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const stamp=x=>x?new Date(x).toLocaleTimeString('en-IN',{timeZone:tz,hour:'numeric',minute:'2-digit'}):'—';
const clock=x=>x?new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(x)):'';
const dur=ms=>{const m=Math.floor(Math.max(0,ms)/60000);return m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');};
function totals(d){
 const points=[d.lo,d.hi,...[...d.breaks,...d.tracked,...d.entries].flatMap(x=>[x.start,x.end])].filter(x=>x>=d.lo&&x<=d.hi).sort((a,b)=>a-b),out={breaks:0,tracked:0,entries:0,gap:0,gaps:[],segments:[]};
 if(d.lo==null)return out;
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i];if(b<=a)continue;
  const k=['breaks','tracked','entries'].find(k=>d[k].some(x=>x.start<b&&x.end>a))||'gap';out[k]+=b-a;out.segments.push({kind:k,start:a,end:b});
  if(k==='gap'){const last=out.gaps.at(-1);if(last?.end===a)last.end=b;else out.gaps.push({start:a,end:b});}
 }
 return out;
}
const categories={breaks:'Break',tracked:'Tracked work',entries:'Manual work',gap:'Untracked'};
export function missedCheckoutDay(value){
 const day=String(value||'');
 return /^\d{4}-\d{2}-\d{2}$/.test(day)&&day<today()?day:'';
}

export function MissedCheckoutNotice({day,onReview,buttonStyle}){
 const missed=missedCheckoutDay(day);
 return missed?<div className="studio-checkout-notice" role="status"><strong>Missed checkout · {dateLabel(missed)}</strong><button type="button" style={buttonStyle} onClick={()=>onReview(missed)}>Enter checkout time</button></div>:null;
}

const dateLabel=d=>{const date=new Date(String(d||'').slice(0,10)+'T12:00:00+05:30');return Number.isFinite(date.getTime())?date.toLocaleDateString('en-IN',{timeZone:tz,day:'numeric',month:'short',year:'numeric'}):'Date unavailable';};

function DayTimeline({day,data,time}){
 const duration=data.hi-data.lo;
 const ticks=duration>=30*60000?[0,.25,.5,.75,1]:[0,1];
 const metrics=[
  ['Check-in',stamp(data.checkIn)],
  ['Checkout',data.pending?'Pending':stamp(data.checkOut)],
  ['On duty',dur(time.tracked+time.entries+time.gap)],
  ...Object.entries(categories).map(([kind,label])=>[label,dur(time[kind])]),
 ];
 return <section className="attendance-panel attendance-day-timeline" aria-labelledby="attendance-day-heading">
  <header><h2 id="attendance-day-heading">Day timeline</h2><time dateTime={day}>{dateLabel(day)}</time></header>
  {time.segments.length>0?<figure className="attendance-timeline-figure">
   <div className="attendance-track" aria-hidden="true">
    {time.segments.map(segment=><span key={segment.start} data-kind={segment.kind}
     style={{flexGrow:segment.end-segment.start}}
     title={categories[segment.kind]+' · '+stamp(segment.start)+' – '+stamp(segment.end)}/>)}
   </div>
   <div className="attendance-axis" aria-hidden="true">
    {ticks.map(fraction=><span key={fraction} data-tick={fraction} style={{left:`${fraction*100}%`}}>
     {stamp(data.lo+duration*fraction)}
    </span>)}
   </div>
   <ol className="attendance-screen-reader" aria-label="Activity in time order">
    {time.segments.map(segment=><li key={segment.start}>
     {categories[segment.kind]} · {stamp(segment.start)} – {stamp(segment.end)}
    </li>)}
   </ol>
   <figcaption className="attendance-timeline-caption">
    <div className="attendance-legend">{Object.entries(categories).map(([kind,label])=><span key={kind}><i data-kind={kind}/>{label}</span>)}</div>
    {data.pending&&<small>Ends at the last recorded activity</small>}
   </figcaption>
  </figure>:<p className="attendance-timeline-empty">No elapsed time to show.</p>}
  <dl className="attendance-metrics">{metrics.map(([label,value])=><div key={label}>
   <dt>{label}</dt><dd>{data.lo==null?'—':value}</dd>
  </div>)}</dl>
 </section>;
}

export default function PerformanceAttendance({request,user,initialDay,calendarView}){
 const [tab,setTab]=useState('Day'),[day,setDay]=useState(initialDay||today),[uid,setUid]=useState(''),[data,setData]=useState(null),[people,setPeople]=useState([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[note,setNote]=useState(''),[checkout,setCheckout]=useState('');
 const [work,setWork]=useState(emptyWork);
 const [leave,setLeave]=useState([]),[from,setFrom]=useState(''),[to,setTo]=useState(''),[leaveReason,setLeaveReason]=useState('');
 const role=String(user?.appAccess).toLowerCase();
 const load=async(action='read',extra={})=>{
  setBusy(true);setError('');setNotice('');
  try{
   const result=await request('attendanceDay',{action,day,userId:uid,...extra},'POST');
   if(action.startsWith('leave')){setLeave(result);if(action==='leaveApply'){setFrom('');setTo('');setLeaveReason('');setNotice('Leave request submitted.');}if(action==='leaveReview')setNotice('Leave request updated.');}
   else{setData(result);setPeople(result.people);if(action==='confirmCheckout'){setCheckout('');setNotice('Checkout saved.');}if(action==='entry'){setStart('');setEnd('');setNote('');setWork(emptyWork);setNotice('Work time saved.');}if(action==='reopen'){setNotice('Attendance day reopened.');window.dispatchEvent(new Event('enlighten-attendance-change'));}if(action==='correctTimes')setNotice('Attendance times saved.');}
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 useEffect(()=>{if(tab==='Apply leave')load('leaveList');else if(tab==='Day'&&day){setData(null);setCheckout('');load();}},[tab,day,uid]);
 const missed=missedCheckoutDay(data?.missedDay);
 const t=data&&totals(data);
 const openDay=d=>{setDay(d);setTab('Day');};
 const submit=(action,fields)=>e=>{e.preventDefault();if(!busy)load(action,fields);};
 const lastDay=data?.recent.find(r=>r.day<today());
 const reopen=data?.checkOut&&(data.canReopenOwnDay||data.canCorrectTimes);
 const punchRows=rows=>rows.map(row=><li key={row.day}>
  <button type="button" disabled={busy} onClick={()=>openDay(row.day)} aria-current={row.day===day?'date':undefined}>
   <time dateTime={row.day}>{dateLabel(row.day)}</time>
   <span>In {stamp(row.checkIn)} · Out {stamp(row.checkOut)}</span>
   {row.pending&&<small>Checkout needs confirmation</small>}
  </button>
 </li>);
 return <main className="attendance attendance-compact">
 <nav aria-label="Timeline views" data-sheet-tabs>{['Day','Calendar','Apply leave'].map(view=><button key={view} disabled={busy} aria-pressed={tab===view} onClick={()=>setTab(view)}>{view}</button>)}</nav>
 <header className="attendance-compact-heading"><h1>Timeline</h1><span>India Standard Time</span></header>
 {error&&<p className="attendance-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{busy&&<p role="status">Updating attendance…</p>}
 {tab==='Calendar'&&(calendarView||<PersonalMeetingCalendar request={request} user={user}/>)}
 {tab==='Apply leave'&&<div className="attendance-columns"><section className="attendance-panel"><h2>Apply leave</h2>{role==='viewer'?<p>Leave requests are available to employee accounts.</p>:<form onSubmit={submit('leaveApply',{from,to,reason:leaveReason})}><div className="attendance-fields"><label>From<input required type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input required type="date" min={from} value={to} onChange={e=>setTo(e.target.value)}/></label></div><label>Reason<textarea required maxLength={250} value={leaveReason} onChange={e=>setLeaveReason(e.target.value)}/></label><button className="attendance-primary" disabled={busy}>Submit request</button></form>}</section><section className="attendance-panel"><h2>{role==='admin'?'Leave requests':'My requests'}</h2>{leave.length===0&&<p>No requests yet.</p>}{leave.map(r=><article className="attendance-row" key={r.id}><div><strong>{dateLabel(r.from)} – {dateLabel(r.to)}</strong><p>{role==='admin'&&r.employee+' · '}{r.reason}</p><small>{r.status}</small></div>{role==='admin'&&r.status==='Pending'&&<div className="attendance-fields">{['Approved','Declined'].map(status=><button key={status} disabled={busy} onClick={()=>load('leaveReview',{id:r.id,status})}>{status==='Approved'?'Approve':'Decline'}</button>)}</div>}</article>)}</section></div>}
 {tab==='Day'&&<>
 <section className="attendance-controls" aria-labelledby="attendance-controls-heading">
 <h2 id="attendance-controls-heading">Attendance</h2>
 <div className="attendance-filters">
  <label>Date<input required type="date" max={today()} value={day} disabled={busy} onChange={event=>event.target.value&&setDay(event.target.value)}/></label>
  <label>Employee<select value={uid} disabled={busy||role!=='admin'||!people.length} onChange={event=>setUid(event.target.value)}>
   <option value="">My attendance</option>{people.filter(person=>person.id!==String(user?.userId)).map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
  </select></label>
  {lastDay&&<button type="button" disabled={busy} onClick={()=>openDay(lastDay.day)}>Last attendance · {dateLabel(lastDay.day)}</button>}
 </div>
 {missed&&!data.pending&&<aside className="attendance-warning attendance-checkout-notice">
  <strong>Checkout needs confirmation · {dateLabel(missed)}</strong><button type="button" onClick={()=>openDay(missed)}>Review checkout</button>
 </aside>}
 {data&&(data.pending?<aside className="attendance-warning attendance-checkout-notice">
   <strong>Missed checkout · {dateLabel(day)}</strong>
   {data.canConfirmCheckout?<form className="attendance-fields" onSubmit={submit('confirmCheckout',{end:checkout})}>
    <label>Actual checkout<input type="time" required value={checkout} onChange={event=>setCheckout(event.target.value)}/></label>
    <button type="submit" className="attendance-primary" disabled={busy}>Confirm checkout</button>
   </form>:<p>The employee or system administrator can confirm checkout.</p>}
  </aside>:<div className="attendance-checkout-summary">
   {data.checkIn?<dl>
    <div><dt>Check-in</dt><dd>{stamp(data.checkIn)}</dd></div>
    <div><dt>Checkout</dt><dd>{data.checkOut?stamp(data.checkOut):'Still checked in'}</dd></div>
   </dl>:<span>No check-in recorded for this day.</span>}
   {reopen&&<AttendanceReopen key={[day,uid,data.checkOut].join('|')} busy={busy}
    onReopen={reason=>load('reopen',{reason,expectedCheckout:data.checkOut})}/>}
  </div>)}
 </section>
 {data&&<>
 <DayTimeline day={day} data={data} time={t}/>
 <div className="attendance-columns"><section className="attendance-panel"><h2>Work & breaks</h2>{[...data.tracked,...data.entries,...data.breaks.map(x=>({...x,title:'Break'}))].sort((a,b)=>a.start-b.start).map((x,i)=><article className="attendance-row attendance-log-row" key={i}><div><strong>{x.title||manualWorkLabel(x)}</strong><small>{stamp(x.start)} – {stamp(x.end)}</small></div><span>{dur(x.end-x.start)}</span></article>)}{!data.tracked.length&&!data.entries.length&&!data.breaks.length&&<p>No work or breaks recorded.</p>}</section>
 <section className="attendance-panel attendance-untracked">
 <header><h2>Untracked time</h2>{t.gaps.length>0&&<span className="attendance-gap-total">{dur(t.gap)} total</span>}</header>
 {t.gaps.length>0?<ul className="attendance-gaps">{t.gaps.map(gap=><li key={gap.start}>
  <span>{stamp(gap.start)} – {stamp(gap.end)}</span><strong>{dur(gap.end-gap.start)}</strong>
 </li>)}</ul>:<p>No untracked gaps.</p>}
 {role!=='viewer'&&<form className="attendance-log-form" onSubmit={submit('entry',{start,end,note,...work})}>
  <h3>Log work</h3>
  {data.lo==null?<p>Check in to record untracked work for this day.</p>:data.pending?
   <p>Confirm checkout to record untracked work for this day.</p>:<>
    <ManualWorkFields request={request} value={work} onChange={setWork}/>
    <div className="attendance-log-range">
     <label>From<input required type="time" value={start} onChange={e=>setStart(e.target.value)}/></label>
     <label>To<input required type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label>
    </div>
    <label>Activity<input required maxLength={250} value={note} onChange={e=>setNote(e.target.value)}/></label>
    <button className="attendance-primary" disabled={busy}>Save time</button>
   </>}
 </form>}</section></div>
 <section className="attendance-panel attendance-drawing">
  <h2>Site visits</h2>
  {!data.siteVisits?.length&&<p>No site visits recorded for this employee on this day.</p>}
  {data.siteVisits?.map(visit=><article className="attendance-row attendance-site-visit" key={visit.id}>
   <h3>{visit.projectName}{visit.title?' · '+visit.title:''}</h3>
   <dl>{[['Left for site',visit.departedAt],['Site check-in',visit.checkInAt,visit.checkInLocation],['Site checkout',visit.checkOutAt,visit.checkOutLocation]].map(([label,at,location],index)=><div key={label}>
    <dt>{label}</dt><dd>{at?stamp(at):'Not recorded'}</dd>
    {at&&index>0&&<dd>{location?<a target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}>View location{location.accuracy!=null?` (±${location.accuracy} m)`:''}</a>:<small>Location not recorded</small>}</dd>}
   </div>)}</dl>
  </article>)}
 </section>
 {data.canCorrectTimes&&data.checkIn&&<section className="attendance-panel">
  <h2>Edit attendance times</h2>
  <form key={[day,uid,data.checkIn,data.checkOut].join('|')} className="attendance-fields" onSubmit={event=>{
   event.preventDefault();
   if(!busy)load('correctTimes',Object.fromEntries(new FormData(event.currentTarget)));
  }}>
   <label>Check-in<input name="start" type="time" required defaultValue={clock(data.checkIn)}/></label>
   <label>Checkout<input name="end" type="time" required={!!data.checkOut} defaultValue={clock(data.checkOut)}/></label>
   <label>Reason<input name="reason" required maxLength={250}/></label>
   <button disabled={busy}>Save attendance times</button>
  </form>
 </section>}
 {data.history.length>0&&<section className="attendance-panel"><h2>Correction history</h2>
  {data.history.map((entry,index)=><p key={index}>{entry.by} · {entry.action==='times'?'Corrected attendance to '+stamp(entry.checkin)+' – '+stamp(entry.checkout):entry.action==='checkout'?'Confirmed checkout at '+stamp(entry.checkout):'Reopened day · Previous checkout '+stamp(entry.previous)} · {entry.reason}</p>)}
 </section>}
 <section className="attendance-panel attendance-recent"><h2>Recent punch records</h2>
  {data.recent.length?<ul>{punchRows(data.recent)}</ul>:<p>No punch records yet.</p>}
 </section>
 </>}
 </>}
 </main>;
}
