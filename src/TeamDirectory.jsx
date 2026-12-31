import React,{useState,useEffect} from 'react';
import {agents,roster,fields,tabs,columns} from './team-directory.mjs';
import './TeamDirectory.css';
export function TeamRoster({people=[],go}){
 const [filter,set]=useState('All'),[search,find]=useState('');
 const list=roster(people).filter(p=>(filter==='All'||p.type===filter)&&[p.name,p.role,p.department].join(' ').toLowerCase().includes(search.toLowerCase()));
 return <details className="ed" open={!!go}><summary>Team specialities</summary><div className="edbar"><input aria-label="Find a speciality" placeholder="Find a name or speciality" value={search} onChange={e=>find(e.target.value)}/>{['All','Human','AI'].map(t=><button key={t} aria-pressed={filter===t} onClick={()=>set(t)}>{t}</button>)}</div>
 <div className="edpeople">{list.map(p=><article key={p.type+(p.userId||p.id)}><small>{p.type} · {p.department||'Team'}</small><strong>{p.name}</strong>{p.role}{p.type==='AI'&&(go?<button onClick={()=>go(p.page)}>Open directory task</button>:<small>Marketing → Directory</small>)}</article>)}</div></details>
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
 return <section className="ed"><h2>Marketing directory</h2><p>Database Agent · {busy?'Working…':stamp?'Last refreshed '+stamp:'Waiting'} · Project contacts and marketing profiles</p>
 {error&&<p role="alert">{error}</p>}
 {draft?<form onSubmit={save}><h3>{tab}</h3><p>{draft.sources||'Marketing-only profile'} · Use approved information only. Keep private addresses and internal fees out of this view.</p><div className="edpeople">{keys.map(k=><label key={k}>{fields[k]}<input maxLength={4000} required={k==='title'} disabled={locked(k)||busy} value={draft[k]||''} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>)}</div><div className="edbar"><button disabled={busy}>Save profile</button><button type="button" disabled={busy} onClick={()=>{edit(null);fail('')}}>Cancel</button></div></form>:<>
 <div className="edbar">{tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{choose(t);search('')}}>{t} · {rows.filter(r=>r.tab===t).length}</button>)}</div>
 <div className="edbar"><input placeholder="Search this category" aria-label="Search this category" value={query} onChange={e=>search(e.target.value)}/><button disabled={busy} onClick={load}>Refresh contacts</button>{!readOnly&&<button disabled={busy} onClick={()=>edit({createId:crypto.randomUUID()})}>Add profile</button>}</div>
 <p>{visible.length} profiles · Scroll across for all fields. A dash means information is missing.</p>
 <div className="edscroll"><table><thead><tr><th>No.</th>{keys.map(k=><th key={k}>{fields[k]}</th>)}<th>Linked projects</th></tr></thead><tbody>{visible.map((r,i)=><tr key={r.id||r.contactId}><td>{i+1}</td>{keys.map(k=><td key={k}>{k==='title'&&!readOnly?<button onClick={()=>edit({...r,createId:crypto.randomUUID()})}>{r.title}</button>:r[k]||'—'}</td>)}<td>{r.sources||'—'}</td></tr>)}</tbody></table></div>
 {!busy&&!visible.length&&<p>{query?'No matches.':'No visible profiles in this category.'}</p>}</>}
 </section>
}
