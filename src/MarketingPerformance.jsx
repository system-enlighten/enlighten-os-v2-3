import React,{useState,useEffect} from 'react';
import './MarketingPerformance.css';
const money=v=>'₹'+Number(v).toLocaleString('en-IN',{maximumFractionDigits:2});
const options=(items)=>items.map(x=><option key={x.id} value={x.id}>{x.title||x.name||x.id}{x.email?' · '+x.email:''}</option>);
const ratings=['Relationship quality · 20%','Proposal progress · 15%','Brand & content · 15%','Records & follow-up · 10%','Initiative · 5%'];
function input(name,label,type='text',props={}){
 return <label>{label}<input name={name} type={type} required maxLength={500} {...props}/></label>
}
export default function MarketingPerformance({request}){
 const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
 const [m,month]=useState(today.startsWith('2027')?today.slice(0,7):'2027-01');
 const [d,set]=useState(null),[busy,wait]=useState(false),[err,error]=useState(''),[tab,show]=useState('Activity');
 const [type,kind]=useState('Project'),[deal,choose]=useState(''),[source,origin]=useState('New');
 async function load(change){
  if(busy)return;
  wait(true);error('');
  try{
   const res=await request(change?'saveMarketingPerformance':'getMarketingPerformance',{...change,month:m,version:d?.version},'POST');
   set(res);
  }catch(e){error(e.message)}finally{wait(false)}
 }
 useEffect(()=>{load()},[m]);
 const save=(op,extra={})=>e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  if(op==='score')f.values=ratings.map((_,i)=>Number(f['v'+i]));
  if(op==='setup'&&!window.confirm('Assign the private compensation plan to this selected account?'))return;
  load({...f,op,...extra,managed:f.managed==='on',cleared:f.cleared==='on'});
 };
 const refs=d?.refs||[],title=id=>refs.find(r=>r.id===id)?.title||id;
 const relationship=<label>Prospect or relationship<select name="ref" required defaultValue=""><option value="">Select an existing prospect</option>{options(refs)}</select></label>;
 const date=input('date','Date','date',{max:today,defaultValue:today});
 const selected=d?.deals?.find(x=>x.id===deal);
 const history=d?.events?.filter(x=>x.date.startsWith(m)).reverse()||[];
 const pending=d?.events?.filter(x=>!x.done).sort((a,b)=>a.due.localeCompare(b.due))||[];
 return <div className="mkperf">
 <div className="mpbar"><h1>Meetings &amp; Incentives</h1>
 <select aria-label="Statement month" value={m} disabled={busy} onChange={e=>{set(null);month(e.target.value)}}>
 {Array.from({length:12},(_,i)=><option key={i} value={'2027-'+String(i+1).padStart(2,'0')}>{new Date(2027,i,1).toLocaleString('en-IN',{month:'long',year:'numeric'})}</option>)}</select>
 <button disabled={busy} onClick={()=>load()}>{busy?'Updating…':'Refresh'}</button></div>
 {err&&<p role="alert">{err}</p>}
 <fieldset disabled={busy} key={d?.version}>
 {d?.members&&<form onSubmit={save('setup')}><h2>Assign the private 2027 plan</h2>
 <p>Select Priyanka’s active Marketing account. This grants access to her activity and earnings. The first month includes the full ₹30,000 fee.</p>
 <label>Team member<select required name="owner" defaultValue=""><option value="">Select an account</option>{options(d.members)}</select></label>
 {input('start','First paid month','month',{min:'2027-01',max:'2027-12',defaultValue:m})}<button>Confirm assignment</button></form>}
 {d?.events&&<>
 <p>{d.name} · Monthly estimate from {d.start} · No payment is issued here.</p>
 {d.warning&&<p role="alert">{d.warning}</p>}
 <div className="mpstats">{[['Qualified meetings',d.count+' / '+d.target],['Fixed fee',money(d.base)],['Meeting incentives',money(d.bonus)],['Commission',money(d.commission)],['Estimated total',money(d.total)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
 <div className="mpbar">{['Activity','Follow-ups','Commissions','Quarterly review'].map(t=><button type="button" key={t} aria-pressed={t===tab} onClick={()=>show(t)}>{t}{t==='Follow-ups'?' · '+pending.length:''}</button>)}</div>
 {tab==='Activity'&&<>
 <details><summary>+ Log meeting or interaction</summary>
 <form onSubmit={save('log')}>{relationship}{date}
 <label>Activity<select name="type" value={type} onChange={e=>kind(e.target.value)}>{['Project','Introduction','Follow-up','Existing enquiry','Cancelled'].map(t=><option key={t}>{t}</option>)}</select></label>
 {type==='Project'&&<>{input('project','Unique project name / location')}{input('stage','Project stage')}{input('need','Lighting requirement')}{input('authority','Fee approver or introduction route')}</>}
 {input('note','Meeting outcome')}{input('next','Agreed next action and owner')}{input('due','Follow-up due','date')}<button>Save activity</button></form></details>
 {d.events.some(e=>e.status==='Pending'&&!e.date.startsWith(m))&&<p>Pending in other months · {[...new Set(d.events.filter(e=>e.status==='Pending'&&!e.date.startsWith(m)).map(e=>e.date.slice(0,7)))].map(v=><button key={v} onClick={()=>{set(null);month(v)}}>{v}</button>)}</p>}
 <p>{d.count} approved project meetings × ₹1,000 · {d.intro} introductions approved, up to 5 paid × ₹500. Repeat meetings and existing enquiries earn no meeting incentive.</p>
 {!history.length&&<p>No activity logged for this month.</p>}
 {history.map(e=><article key={e.id}><b>{e.date} · {e.type} · {title(e.ref)} · {e.status}</b>
 <p>{[e.project,e.stage,e.need,e.authority,e.note].filter(Boolean).join(' · ')}</p>
 <p>{e.due} · {e.next} {e.done&&' — Completed '+e.done.date+' · '+e.done.note}</p>
 {e.review?.reason}
 {d.admin&&e.status==='Pending'&&<button onClick={()=>load({op:'approve',id:e.id})}>Approve meeting</button>}
 {d.admin&&['Pending','Approved'].includes(e.status)&&<details><summary>Decline or reverse credit</summary><form onSubmit={save('decline',{id:e.id})}>{input('reason','Reason')}<button>Confirm decline</button></form></details>}</article>)}
 </>}
 {tab==='Follow-ups'&&<><p>All open follow-ups across months, earliest first.</p>
 {!pending.length&&'No open follow-ups.'}
 {pending.map(e=><article key={e.id}><b>{e.due<today?'Overdue · ':''}{e.due} · {title(e.ref)} · {e.next}</b><p>{e.note}</p>
 <details><summary>Complete and record outcome</summary><form onSubmit={save('done',{id:e.id})}>{date}{input('note','Outcome')}{input('next','Optional next action','text',{required:false})}{input('due','Next due date','date',{required:false})}<button>Complete follow-up</button></form></details></article>)}</>}
 {tab==='Commissions'&&<>
 <p>Confirm lead source before pitching. Record the signed appointment here. Only cleared consultancy fees qualify, excluding GST, expenses and product sales.</p>
 {d.admin&&<><details><summary>+ Record signed appointment</summary><form onSubmit={save('deal')}>{relationship}
 <label>Project<select name="projectId" required defaultValue=""><option value="">Select project</option>{options(d.projects)}</select></label>{date}
 <label>Agreed source<select name="source" value={source} onChange={e=>origin(e.target.value)}>{['New','Revived','Repeat','Existing'].map(s=><option key={s}>{s}</option>)}</select></label>
 {input('note','Attribution and contribution')}{source==='Repeat'&&<label><input name="managed" type="checkbox" required/>Actively managed</label>}
 <button>Record appointment</button></form></details>
 <details><summary>+ Verify Accounts receipt</summary><form onSubmit={save('fee')}>
 <label>Appointment<select required name="deal" value={deal} onChange={e=>choose(e.target.value)}><option value="">Choose an appointment</option>{d.deals.filter(x=>x.rate).map(x=><option key={x.id} value={x.id}>{title(x.ref)} · {x.projectId}</option>)}</select></label>
 <label>Receipt<select key={deal} name="receipt" required defaultValue=""><option value="">Choose receipt</option>{d.available.filter(r=>String(r.projectId)===selected?.projectId).map(r=><option key={r.id} value={r.id}>{r.date} · {r.projectName} · {money(r.amount)} · {r.id}</option>)}</select></label>
 {input('amount','Eligible consultancy fees (₹)','number',{min:.01,step:.01})}<label><input name="cleared" type="checkbox" required/>Cleared and exclusions verified</label><button>Confirm credit</button></form></details></>}
 <h2>Appointments · all months</h2>{d.deals.map(x=><article key={x.id}>{title(x.ref)} · {x.projectId} · {x.date} · {x.source} · {x.rate}%<p>{x.note}</p></article>)}
 <h2>Receipt credits · {m}</h2>{!d.credits.length&&'No credits for this month.'}
 {d.credits.map(f=><article key={f.id}>{f.date} · {f.projectId} · {money(f.amount)} → {f.valid?money(f.commission):'On hold — receipt changed'}
 {d.admin&&<details><summary>Reverse credit</summary><form onSubmit={save('void',{id:f.id})}>{input('reason','Reason')}<button>Reverse</button></form></details>}</article>)}</>}
 {tab==='Quarterly review'&&<><h2>Q{Math.ceil(+m.slice(5)/3)} · {d.score==null?'Review pending':d.score+' / 100'}</h2>
 <p>Qualified meetings · 35% · {d.held} of {d.goal} held this quarter. Score capped at target. Ratings do not affect earnings.</p>
 <form onSubmit={save('score')}>{ratings.map((r,i)=> <React.Fragment key={r}>{input('v'+i,r,'number',{min:0,max:100,disabled:!d.admin,defaultValue:d.ratings5?.[i]})}</React.Fragment>)}
 {d.admin&&<button>Save ratings out of 100</button>}</form></>}
 </>}
 </fieldset></div>
}
