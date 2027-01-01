import Prospects from './Prospects.jsx';
import React,{useEffect,useState} from 'react';
import {catalogue,candidates} from './agent-list.mjs';
import './TeamDirectory.css';
import './AgentDesk.css';

function Interaction({row,save}){
 return <details><summary>Interaction history · {row.entries.length}</summary>
 {row.entries.map((e,i)=><p key={i}>{e.day} · {e.note}</p>)}
 <form className="ed-bar" onSubmit={e=>{e.preventDefault();save({command:'log',ref:row.ref,...Object.fromEntries(new FormData(e.currentTarget))})}}>
 <label>Contact date <input required type="date" name="day"/></label>
 <input required name="note" maxLength={1600} placeholder="Shared Marketing note"/>
 <label>Next contact <input type="date" name="next"/></label><button>Log interaction</button></form></details>
}
function Archive({rows,user,renderImport}){
 const [files,set]=useState([]),[pick,choose]=useState(null),[done,saved]=useState('');
 const load=e=>{const batch=Array.from(e.target.files).filter(f=>/\.(key|pdf|pptx)$/i.test(f.name)&&!f.webkitRelativePath?.includes('.key/'));set(batch);saved(batch.length+' files selected for review')};
 if(pick)return <>{done&&<p role="status">{done}</p>}{renderImport(pick.projectId,pick.file,()=>choose(null),()=>saved('Imported. Close the panel and run the report again to check the record.'))}</>;
 return <section><strong>Compare with iCloud or Google Drive</strong>
 <p>Select downloaded presentations or PDFs. Only filenames are compared on this device. Check for duplicates, shared names and later revisions before importing. Use PDF for Keynote packages.</p>
 <div className="ed-bar"><label>Files <input type="file" multiple accept=".key,.pdf,.pptx" onChange={load}/></label><label>Folder <input type="file" webkitdirectory="" multiple onChange={load}/></label></div><p>{done}</p>
 {files.map((file,i)=>{
 const matches=rows.filter(r=>candidates(r,[file.name]).length);
 const options=rs=>rs.map(r=><option key={r.projectId} value={r.projectId}>{r.num} · {r.name} · {r.found} on file</option>);
 return <form key={file.name+i} className="ed-line" onSubmit={e=>{e.preventDefault();saved('');choose({file,projectId:e.target.elements.project.value})}}>
 <b>{file.webkitRelativePath||file.name}</b><span>{matches.length} possible matches</span>
 <select required name="project" defaultValue=""><option value="">Check project</option><optgroup label="Possible matches">{options(matches)}</optgroup><optgroup label="All projects">{options(rows.filter(r=>!matches.includes(r)))}</optgroup></select>
 {renderImport&&/^admin$/i.test(user.appAccess)&&<button>Review import</button>}</form>})}</section>
}
export default function AgentDesk({request,department='Studio',user,initial,renderImport}){
 const [data,set]=useState({ids:[],history:[],studies:[]}),[id,pick]=useState(''),[job,show]=useState(null),[busy,wait]=useState(false),[error,warn]=useState(''),[filter,search]=useState(''),[brief,write]=useState(''),[ref,select]=useState(''),[note,review]=useState('');
 // Department agents, plus any agent the system admin granted this person in Studio → Team & Tasks.
 const choices=d=>catalogue.filter(a=>d.ids.includes(a.id)&&(department===a.department||d.granted?.includes(a.id)));
 const call=p=>request('agentDesk',{...p,department},'POST',120000);
 function display(r){show(r);review(r?.review||'');search('')}
 async function act(p){
 wait(true);warn('');
 try{
 let result=p.command==='list'?null:await call({...p,agent:id});
 if(p.command==='log')result=await call({command:'run',agent:id});
 if(p.command==='open'){display(result);return}
 const d=await call({command:'list'});set(d);
 const a=choices(d),key=a.find(x=>x.id===(p.choice||id||initial||'management'))?.id||a[0]?.id;
 if(!key)throw Error('No agents assigned to this department.');
 display(null);pick(key);write('');select('');
 const latest=d.history.find(h=>h.agent===key&&!['Failed','Running'].includes(h.status));
 display(result?.report?result:latest?await call({command:'open',id:p.id||latest.id}):null)
 }catch(e){warn(e.message)}finally{wait(false)}
 }
 useEffect(()=>{act({command:'list'})},[]);
 const agent=choices(data).find(a=>a.id===id),history=data.history.filter(h=>h.agent===id);
 const report=job?.report,ai=['research','content'].includes(id);
 return <div className="ed desk"><h2>Agents</h2>
 {error&&<p role="alert">{error}</p>}
 {busy&&<p role="status">Working…</p>}
 <fieldset disabled={busy}><nav className="ed-bar">{choices(data).map(a=>{const fresh=data.history.some(h=>h.agent===a.id&&h.daily&&h.status==='In review');return <button key={a.id} aria-pressed={a.id===id} onClick={()=>act({command:'list',choice:a.id})}>{a.name}{fresh?' · New':''}</button>})}</nav>
 {agent&&<><div className="ed-line"><h3>{agent.role}</h3>
 <select aria-label="Report history" value={job?.id||''} onChange={e=>act({command:'open',id:e.target.value})}><option disabled value="">Report history</option>{history.map(h=><option key={h.id} disabled={['Failed','Running'].includes(h.status)} value={h.id}>{h.daily&&h.status==='In review'?'New · ':''}{new Date(h.started).toLocaleString('en-IN')} · {h.daily?'Scheduled · ':''}{h.status}{h.parent_id?' · Reply':''}</option>)}</select></div>
 {id==='content'&&<select value={ref} onChange={e=>select(e.target.value)}><option value="">Use pasted documentation</option>{data.studies.map(s=><option value={s.id} key={s.id}>{s.title}</option>)}</select>}
 {ai&&<><p>{id==='research'?'Use public information only. OpenAI will search the web.':'The selected case study and brief go to OpenAI. Use approved material only.'}</p><textarea placeholder={id==='research'?'Find museum architects with active projects in Bengaluru':'Paste project notes or describe the draft'} value={brief} maxLength={4000} onChange={e=>write(e.target.value)}/></>}
 <button className="ed-primary" onClick={()=>act({command:'run',brief,ref})}>{ai?'Generate draft':'Run report'}</button>
 {report&&<><div className="ed-line"><strong>{job.status} · {job.brief||agent.name}</strong><input type="search" placeholder="Filter report" value={filter} onChange={e=>search(e.target.value)}/></div>
 <section className="metrics">{report.summary.map((s,i)=><span key={i}>{s}</span>)}</section>
 {id==='archive'&&!job.parent_id&&<Archive key={job.id} rows={report.rows} user={user} renderImport={renderImport}/>}
 <details><summary>Review or ask a question</summary>
 <textarea maxLength={1600} value={note} placeholder="Private review note or question" onChange={e=>review(e.target.value)}/>
 <div className="ed-bar">{['Reviewed','Revise'].map(status=><button key={status} onClick={()=>act({command:'review',id:job.id,status,review:note})}>{status}</button>)}
 <button disabled={!note.trim()} onClick={()=>act({command:'ask',id:job.id,brief:note})}>Ask OpenAI</button></div>
 <p>Asking sends your question, summary and up to 18,000 characters of report data to OpenAI. Filtering does not limit this. Review notes stay in OS.</p></details>
 {report.rows.filter(r=>JSON.stringify(r).toLowerCase().includes(filter.toLowerCase())).map((r,i)=><article key={job.id+i}>
 <small>{[r.date,r.source].filter(Boolean).join(' · ')}</small><h3>{r.title}</h3><div>{r.detail}</div>
 {id==='research'&&r.draft&&<Prospects key={job.id} row={r} request={request}/>}{r.draft&&<blockquote>{r.draft}</blockquote>}{r.sources?.map(s=><p key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></p>)}
 {r.entries&&<Interaction key={r.ref} row={r} save={act}/>}</article>)}
 {!report.rows.length&&<p>No items returned.</p>}</>}</>}</fieldset></div>
}
