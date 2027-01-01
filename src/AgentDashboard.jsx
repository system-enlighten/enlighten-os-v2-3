import React,{useEffect,useState} from 'react';
import './TeamDirectory.css';
import './AgentDesk.css';
import './AgentDashboard.css';

const zone={timeZone:'Asia/Kolkata'};
const when=v=>v?new Date(v).toLocaleString('en-IN',{...zone,day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
const date=v=>v?new Date(v+'T00:00:00+05:30').toLocaleDateString('en-IN',{...zone,weekday:'short',day:'numeric',month:'short'}):'';
function ago(v,now){
 if(!v)return '';
 const m=Math.round((now-new Date(v).getTime())/60000);
 if(m<1)return 'just now';if(m<60)return m+' min ago';
 const h=Math.round(m/60);if(h<24)return h+' h ago';
 const d=Math.round(h/24);return d===1?'yesterday':d+' days ago';
}
const stateLabel={failed:'Needs attention',review:'Report to review',ok:'Up to date',idle:'No runs yet'};
const departments=['Management','Studio','Sales','Accounts','Marketing'];

function Report({id,request,close}){
 const [run,set]=useState(null),[error,warn]=useState(''),[filter,search]=useState('');
 useEffect(()=>{let live=true;request('agentDashboard',{command:'report',id},'POST',60000).then(r=>live&&set(r)).catch(e=>live&&warn(e.message));return()=>{live=false}},[id]);
 const report=run?.report;
 return <section className="agd-report" aria-label="Report">
  <div className="ed-line"><strong>{run?[run.status,when(run.started),run.daily?'Morning run':'Asked by hand'].join(' · '):'Opening report…'}</strong>
   <div className="ed-bar">{report&&<input type="search" placeholder="Filter report" value={filter} onChange={e=>search(e.target.value)}/>}<button onClick={close}>Close</button></div></div>
  {error&&<p role="alert">{error}</p>}
  {run&&!report&&<p>This run has no report{run.status==='Failed'?' because it failed':''}.</p>}
  {report&&<><section className="metrics">{(report.summary||[]).map((s,i)=><span key={i}>{s}</span>)}</section>
   {(report.rows||[]).filter(r=>JSON.stringify(r).toLowerCase().includes(filter.toLowerCase())).slice(0,200).map((r,i)=><article key={i}>
    <small>{[r.date,r.source].filter(Boolean).join(' · ')}</small><h3>{r.title}</h3><div>{r.detail}</div>
    {r.draft&&<blockquote>{r.draft}</blockquote>}
    {r.sources?.map(s=><p key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></p>)}</article>)}
   {!report.rows?.length&&<p>No items returned.</p>}
   {run.review&&<p><strong>Review note:</strong> {run.review}</p>}</>}
 </section>
}

function AgentCard({a,now,open,opened}){
 const last=a.last,s=a.schedule;
 return <article className={'agd-card agd-'+a.state}>
  <header><div><h3>{a.name}</h3><small>{a.department}{a.ai?' · Uses AI':''}</small></div>
   <span className={'agd-switch'+(s.on?' on':'')} title={s.reason||('Runs '+s.days+' at '+s.time)}>{s.on?'On':s.available?'Off':'Manual'}</span></header>
  <p className="agd-role">{a.role}</p>
  <dl>
   <div><dt>Last run</dt><dd>{last?<>{ago(last.started,now)} <span>· {when(last.started)} · {last.scheduled?'morning run':last.reply?'question':'by hand'}{last.by&&!last.scheduled?' · '+last.by:''}</span></>:'Never'}</dd></div>
   <div><dt>Status</dt><dd className="agd-state">{stateLabel[a.state]}{a.waiting?` · ${a.waiting} waiting`:''}</dd></div>
   <div><dt>Schedule</dt><dd>{s.on?`${s.days} at ${s.time}`:s.reason}{s.next?<span> · next {date(s.next)}</span>:''}</dd></div>
   {a.morning&&a.morning.status!=='ran'&&<div><dt>Last morning run</dt><dd className={a.morning.status==='failed'?'agd-bad':''}>{a.morning.status==='failed'?'Failed':'Skipped'} on {date(a.morning.day)}{a.morning.reason?' · '+a.morning.reason:''}</dd></div>}
   <div><dt>Last 30 days</dt><dd>{a.runs30} runs{a.failed30?` · ${a.failed30} failed`:''}</dd></div>
  </dl>
  {last?.summary?.length>0&&<ul className="agd-found">{last.summary.slice(0,4).map((x,i)=><li key={i}>{x}</li>)}</ul>}
  {last&&last.status!=='Failed'&&<button aria-pressed={opened===last.id} onClick={()=>open(opened===last.id?null:last.id)}>{opened===last.id?'Hide report':'View latest report'}</button>}
  {a.recent.length>1&&<details><summary>Recent runs · {a.recent.length}</summary>
   <ul className="agd-history">{a.recent.map(r=><li key={r.id}><button className="agd-link" disabled={r.status==='Failed'} onClick={()=>open(r.id)}>{when(r.started)}</button> {r.status}{r.scheduled?' · morning run':''}{r.reply?' · question':''}{r.by&&!r.scheduled?' · '+r.by:''}</li>)}</ul></details>}
 </article>
}

export default function AgentDashboard({request}){
 const [data,set]=useState(null),[busy,wait]=useState(false),[error,warn]=useState(''),[opened,open]=useState(null),[now,tick]=useState(Date.now());
 async function load(){
  wait(true);warn('');
  try{set(await request('agentDashboard',{command:'overview'},'POST',60000));tick(Date.now())}catch(e){warn(e.message)}finally{wait(false)}
 }
 useEffect(()=>{load()},[]);
 const m=data?.lastMorning,sch=data?.schedule,openedAgent=data?.agents.find(a=>a.recent.some(r=>r.id===opened));
 return <div className="ed desk agd">
  <div className="ed-line"><h2>Agent dashboard</h2><div className="ed-bar">
   <button disabled={busy} onClick={load}>{busy?'Refreshing…':'Refresh'}</button></div></div>
  {error&&<p role="alert">{error}</p>}
  {!data&&busy&&<p role="status">Loading agents…</p>}
  {data&&<>
   <section className="agd-strip">
    <div><small>Morning runs</small><strong>{sch.enabled?'On':'Off'}</strong><span>{sch.enabled?`${data.totals.on} agents at ${sch.time}`:'No agent runs on its own'}</span></div>
    <div><small>Last morning run</small><strong>{m?date(m.day):'Not yet'}</strong><span>{m?(m.identity?'Could not sign in as founder':`${m.ran} ran${m.failed?` · ${m.failed} failed`:''}${m.skipped?` · ${m.skipped} skipped`:''}`):'First one is due on the next run day'}</span></div>
    <div><small>Reports to review</small><strong>{data.totals.waiting}</strong><span>{data.totals.runs30} runs in 30 days{data.totals.failed30?` · ${data.totals.failed30} failed`:''}</span></div>
    <div><small>AI runs this month</small><strong>{data.ai.scheduled} of {data.ai.cap}</strong><span>Scheduled cap · {data.ai.manual} asked by hand</span></div>
   </section>
   {opened&&<><h3 className="agd-title">{openedAgent?.name||'Report'}</h3><Report key={opened} id={opened} request={request} close={()=>open(null)}/></>}
   {departments.map(d=>{const list=data.agents.filter(a=>a.department===d);return list.length?<section key={d} className="agd-group"><h3 className="agd-title">{d}</h3>
    <div className="agd-grid">{list.map(a=><AgentCard key={a.id} a={a} now={now} open={id=>{open(id);if(id)window.scrollTo?.({top:0,behavior:'smooth'})}} opened={opened}/>)}</div></section>:null})}
   <p className="agd-note">Agents only read and draft. Nothing is sent to clients, staff or suppliers. Switches for morning runs are set in Vercel project settings. Updated {when(data.generated)}.</p>
  </>}
 </div>
}
