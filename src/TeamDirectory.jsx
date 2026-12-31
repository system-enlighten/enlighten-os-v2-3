import React,{useState,useEffect} from 'react';
import {agents,roster,fields,tabs,columns} from './team-directory.mjs';
import './TeamDirectory.css';
import StudioHeading from './StudioHeading.jsx';
import {ChevronDown,Plus,RefreshCw,Search} from 'lucide-react';

function Find({value,set,label}){
 return <label className="ed-find"><Search size={15}/><input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>set(e.target.value)}/></label>
}
function Bar({options,value,set,label,counts}){
 return <div role="group" aria-label={label} className="ed-bar">{options.map(o=><button type="button" key={o} aria-pressed={value===o} onClick={()=>set(o)}>{o}{counts&&<span>{counts(o)}</span>}</button>)}</div>
}
function Members({people=[],go,select,tasks=[]}){
 const [type,filter]=useState('All'),[q,find]=useState('');
 const list=roster(people).filter(p=>p.type!=="AI"||p.department===(go?"Marketing":"Studio")).filter(p=>(type==='All'||p.type===type)&&[p.name,p.role,p.department].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 return <><div className="ed-line"><Find label="Search name or speciality" value={q} set={find}/><Bar label="Team type" options={['All','Human','AI']} value={type} set={filter}/></div>
 <div className="ed-grid ed-members"><div className="ed-head"><span>Team member</span><span>Speciality</span><span>Department</span><span>Work</span></div>
 {list.map(p=><div key={p.type+(p.userId||p.id)} className="ed-row"><div><strong>{p.name}</strong> <small className={'ed-tag '+p.type}>{p.type}</small></div><div>{p.role}</div><div>{p.department||'Marketing'}</div><div>{p.type==='AI'?go?<button onClick={()=>go(p.page,p.id)}>Open {p.page}</button>:'Studio → Agents':select?<button onClick={()=>select(p.id)}>View tasks · {tasks.filter(t=>t.assigneeId===p.id&&!done(t)).length} pending</button>:p.appAccess}</div></div>)}
 {!list.length&&<p>No matching team members.</p>}</div></>
}
export function TeamRoster({people}){
 return <details className="ed"><summary>Team specialities</summary><Members people={people}/></details>
}
const done=t=>/complete|done|closed/i.test(t.status||'');
export function MarketingTeam({team,go,loading,error}){
 const [person,pick]=useState(''),[status,set]=useState('Pending');
 const people=team?.people||[],tasks=team?.tasks||[];
 const selected=tasks.filter(t=>(!person||String(t.assigneeId)===String(person))&&(status==='All'||(status==='Completed'?done(t):!done(t))));
 return <section className="ed"><StudioHeading title="Teams &amp; Tasks" department="Marketing"/>
 {error&&<p role="alert">{error}</p>}{loading&&<p role="status">Loading team…</p>}
 <Members people={people} go={go} tasks={tasks} select={id=>{pick(id);set('All');document.getElementById('ed-tasks')?.scrollIntoView({block:'nearest'})}}/>
 <h2 id="ed-tasks">Tasks</h2><div className="ed-line"><select aria-label="Assigned to" value={person} onChange={e=>pick(e.target.value)}><option value="">All employees</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><Bar label="Task status" value={status} set={set} options={['Pending','Completed','All']}/></div>
 <div className="ed-grid ed-tasks"><div className="ed-head"><span>Task</span><span>Assigned to</span><span>Status</span></div>
 {selected.map(t=><div className="ed-row" key={t.id}><strong>{t.title}</strong><div>{people.find(p=>p.id===t.assigneeId)?.name||'—'}</div><div>{t.status}</div></div>)}
 {!loading&&!selected.length&&<p>No tasks match these filters.</p>}</div></section>
}
const groups=[['Contact',['title','organisation','principal','role','mobile','phone','email','office']],['Background',['website','linkedin','instagram','interests','reference','size','approach']],['Projects',['projects','budget','photos','study','pain','requirements','extras']]];
function Profile({row,keys,render}){
 return <div className="ed-profile">{groups.map(([label,items])=><section key={label}><h3>{label}</h3>{items.filter(k=>keys.includes(k)).map(k=><div key={k}>{render(k,row[k])}</div>)}</section>)}</div>
}
export default function TeamDirectory({request,user}){
 const [tab,choose]=useState(tabs[0]),[query,search]=useState(''),[rows,set]=useState([]),[draft,edit]=useState(null),[busy,wait]=useState(true),[error,fail]=useState(''),[stamp,mark]=useState('');
 const readOnly=/viewer/i.test(user.appAccess);
 async function load(){
  wait(true);fail('');
  try{const data=await request('getMarketingWorkspace',{},'POST');set(agents.find(a=>a.id==='directory').run(data));mark(new Date().toLocaleTimeString());}
  catch(e){fail(e.message)}finally{wait(false)}
 }
 useEffect(()=>{load()},[request]);
 const visible=rows.filter(r=>r.tab===tab&&[...Object.keys(fields),'sources'].some(k=>String(r[k]||'').toLowerCase().includes(query.trim().toLowerCase())));
 const keys=columns(tab);
 const locked=k=>draft?.contactId&&['role','title','organisation','mobile','email'].includes(k);
 async function save(e){
  e.preventDefault();wait(true);fail('');
  const payload={kind:'Directory',tab,id:draft.id,version:draft.version,createId:draft.createId,contactId:draft.contactId,projectId:draft.projectId};
  for(const k of keys)if(!locked(k))payload[k]=draft[k]||'';
  if(draft.contactId)payload.title='Project contact';
  try{await request('saveMarketingRecord',payload,'POST');edit(null);await load()}catch(e){fail(e.message);wait(false)}
 }
 return <section className="ed"><StudioHeading title="Directory" department="Marketing">
 {!draft&&<div className="ed-bar"><button disabled={busy} onClick={load}><RefreshCw size={13}/> Refresh</button>{!readOnly&&<button className="ed-primary" disabled={busy} onClick={()=>edit({createId:crypto.randomUUID()})}><Plus size={14}/> Add profile</button>}</div>}</StudioHeading>
 {error&&<p role="alert">{error}</p>}
 {draft?<form onSubmit={save}><div className="ed-line"><h2>{draft.title||'New profile'} · {tab}</h2><div className="ed-bar"><button type="button" disabled={busy} onClick={()=>{edit(null);fail('')}}>Cancel</button><button className="ed-primary" disabled={busy}>Save profile</button></div></div>
 <p>{draft.sources||'Marketing-only profile'} · Keep private addresses and internal fees out of this view.</p>
 <Profile row={draft} keys={keys} render={(k,v)=><label>{fields[k]}<input maxLength={4000} required={k==='title'} disabled={locked(k)||busy} value={v||''} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>}/></form>:<>
 <div className="ed-line"><Find label="Search names, studios or projects" value={query} set={search}/><small role="status">{busy?'Refreshing…':visible.length+' profiles'}{stamp&&' · Updated '+stamp}</small></div>
 <Bar label="Directory category" options={tabs} value={tab} set={t=>{choose(t);search('')}} counts={t=>rows.filter(r=>r.tab===t).length}/>
 <div className="ed-grid ed-contacts"><div className="ed-head"><span>Name / Studio</span><span>Contact</span><span>Projects</span><span>Profile</span></div>
 {visible.map(r=><details key={r.id||r.contactId}><summary className="ed-row"><div><strong>{r.title}</strong>{r.organisation&&r.title!==r.organisation&&<span>{r.organisation}</span>}</div><div>{r.mobile||r.phone}<span>{r.email||(!r.mobile&&!r.phone?'No contact details':'')}</span></div><div>{r.sources||r.projects||'—'}</div><div className="ed-open">Details <ChevronDown size={14}/></div></summary>
 <div className="ed-detail">{!readOnly&&<button onClick={()=>{edit({...r,createId:crypto.randomUUID()});document.querySelector('.ed .studio-desk-heading')?.scrollIntoView({block:'start'})}}>Edit profile</button>}
 <Profile row={r} keys={keys} render={(k,v)=><><small>{fields[k]}</small>{v||'—'}</>}/></div></details>)}
 {!busy&&!visible.length&&<p>{query?'No matching profiles.':'No visible profiles in this category.'}</p>}</div></>}
 </section>
}
