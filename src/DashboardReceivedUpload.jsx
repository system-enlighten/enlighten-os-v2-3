import React,{useEffect,useState} from 'react';
import {appendDashboardReceivedFiles,dashboardReceivedPlan,completeDashboardReceivedUpload} from './dashboard-received-upload.js';
export default function DashboardReceivedUpload({projectId,selections,files,onFiles,zones,noCeilingZones,generation,getGeneration,onClear,onSaved,services,today,onNoCeiling}){
 const options=[...new Map(zones.map(z=>[JSON.stringify([z.floor,z.area||z.room]),{floor:z.floor,area:z.area||z.room,drawingType:selections[0].drawingType}])).values()];
 const ceilingOptions=options.filter(option=>noCeilingZones.some(zone=>zone.floor===option.floor&&(zone.area||zone.room)===option.area));
 const [tags,setTags]=useState(()=>files.map(()=>selections));
 const [noCeiling,setNoCeiling]=useState([]),[savingCeiling,setSavingCeiling]=useState(false);
 const isCeiling=selections[0].drawingType==='False Ceiling';
 const is3D=selections[0].drawingType==='3D';
 const [date,setDate]=useState(today),[error,setError]=useState('');
 const submit=async()=>{
  try{
   if(savingCeiling)return;setSavingCeiling(true);
   const jobs=files.map((file,i)=>({file,i})).filter(({i})=>tags[i].length).map(({file,i})=>({file,entry:{id:'DRW-UPL-'+crypto.randomUUID(),plan:dashboardReceivedPlan(projectId,tags[i],file,date)},generation,getGeneration,services:Object.fromEntries(Object.entries(services).map(([k,fn])=>[k,(...args)=>{if(getGeneration()!==generation)throw Error("Sign-in changed.");return fn(...args);} ])),onSaved}));
   if(noCeiling.length)await onNoCeiling(noCeiling);
   if(jobs.length)enqueue(jobs);else await onSaved();onClear();
  }catch(e){setError(e.message);}finally{setSavingCeiling(false)}
 };
 return <div className="task-discussion-overlay">
  <section className="dashboard-output-dialog dashboard-area-dialog" role="dialog" aria-modal="true" aria-label="Upload received drawings"
    onKeyDown={event=>{if(event.key==='Escape'&&!savingCeiling)onClear();}}>
    <header className="dashboard-output-header">
      <div><h2>Upload received drawings</h2><p>{selections[0].drawingType}</p></div>
      <button type="button" className="dashboard-output-close" aria-label="Close received drawings" disabled={savingCeiling} onClick={onClear}>×</button>
    </header>
    <form onSubmit={event=>{event.preventDefault();submit();}}>
      <fieldset className="dashboard-dialog-fields" disabled={savingCeiling}>
        <label>{is3D?'Add 3D files':'Drawing files'}
          <input autoFocus type="file" multiple onChange={event=>{
            const picked=Array.from(event.target.files||[]);
            if(!picked.length)return;
            const added=is3D?appendDashboardReceivedFiles(files,picked):picked;
            const defaultTags=selections.filter(zone=>!noCeiling.some(area=>area.floor===zone.floor&&area.area===zone.area));
            const newTags=added.map(()=>defaultTags);
            onFiles(is3D?[...files,...added]:added);
            setTags(is3D?[...tags,...newTags]:newTags);
            if(is3D)event.target.value='';
          }}/>
        </label>
        {is3D&&files.length>0&&<p role="status">{files.length} {files.length===1?'file':'files'} ready. Choose files again to add more.</p>}
        <label>Received date<input type="date" value={date} max={today} required onChange={event=>setDate(event.target.value)}/></label>
      </fieldset>
      {files.map((file,index)=><fieldset key={index} disabled={savingCeiling}>
        <legend>{file.name}</legend>
        {is3D&&<button type="button" className="dashboard-action-secondary" aria-label={'Remove '+file.name} onClick={()=>{
          onFiles(files.filter((_,i)=>i!==index));setTags(tags.filter((_,i)=>i!==index));
        }}>Remove file</button>}
        <div className="dashboard-output-list dashboard-received-area-list">{options.map(zone=>{
          const matches=area=>area.floor===zone.floor&&area.area===zone.area;
          return <label key={JSON.stringify(zone)} className="dashboard-output-row dashboard-output-zone">
            <input type="checkbox" disabled={noCeiling.some(matches)} checked={tags[index].some(matches)} onChange={event=>{
              const checked=event.target.checked;
              setTags(list=>list.map((row,i)=>i!==index?row:checked?[...row,zone]:row.filter(area=>!matches(area))));
            }}/><span>{zone.floor} · {zone.area}</span>
          </label>;
        })}</div>
      </fieldset>)}
      {isCeiling&&ceilingOptions.length>0&&<fieldset disabled={savingCeiling}>
        <legend>No ceiling</legend>
        <div className="dashboard-output-list dashboard-received-area-list">{ceilingOptions.map(zone=>{
          const matches=area=>area.floor===zone.floor&&area.area===zone.area;
          return <label key={JSON.stringify(zone)} className="dashboard-output-row dashboard-output-zone">
            <input type="checkbox" checked={noCeiling.some(matches)} onChange={event=>{
              const checked=event.target.checked;
              setNoCeiling(old=>checked?[...old,zone]:old.filter(area=>!matches(area)));
              if(checked)setTags(old=>old.map(row=>row.filter(area=>!matches(area))));
            }}/><span>{zone.floor} · {zone.area}</span>
          </label>;
        })}</div>
      </fieldset>}
      <footer className="dashboard-output-footer">
        {error&&<p role="alert">{error}</p>}
        <div className="dashboard-output-actions">
          <button type="button" className="dashboard-action-secondary" disabled={savingCeiling} onClick={onClear}>Cancel</button>
          <button type="submit" disabled={savingCeiling||!date||date>today||(!noCeiling.length&&(!files.length||tags.some(row=>!row.length)))}>
            {savingCeiling?'Saving…':noCeiling.length?'Save selection':files.length<=1?'Upload drawing':'Upload '+files.length+' drawings'}
          </button>
        </div>
      </footer>
    </form>
  </section>
 </div>;
}

const queue=[];
const listeners=new Set();
let active=0,writeChain=Promise.resolve();
const publish=()=>listeners.forEach(fn=>fn([...queue]));
function enqueue(jobs){queue.push(...jobs.map(j=>({...j,status:'Waiting'})));publish();pump();}
function commit(work){const next=writeChain.then(work);writeChain=next.catch(()=>{});return next;}
function pump(){
 while(active<2){
  const job=queue.find(j=>j.status==='Waiting');if(!job)return;
  active++;job.status='Preparing';publish();
  completeDashboardReceivedUpload(job.entry,job.file,job.services,msg=>{job.status=msg;publish();},commit).then(()=>{
   job.status='Uploaded';job.finished=true;
   window.dispatchEvent(new CustomEvent('enlighten-received-saved',{detail:{projectId:job.entry.plan.metadata.projectId}}));
  }).catch(e=>{
   if(!job.entry.saved&&/session.*expired|invalid or expired/i.test(e.message)){job.entry.session=null;job.entry.completion=null;job.entry.transferStarted=false;job.entry.directFailed=false;}
   job.status=e.message;job.failed=true;
  }).finally(()=>{
   active--;publish();
   if(!active&&!queue.some(j=>j.status==='Waiting')&&queue.some(j=>j.finished&&!j.refreshed)){
    const refresh=new Map();for(const j of queue)if(j.finished&&!j.refreshed&&j.getGeneration()===j.generation){j.refreshed=true;refresh.set(j.entry.plan.metadata.projectId,j.onSaved);}
    for(const fn of refresh.values())Promise.resolve().then(fn).catch(()=>{});
   }
   pump();
  });
 }
}
export function DashboardUploadProgress({generation,theme,font,mono,buttonStyle}){
 const [allJobs,setJobs]=useState(()=>[...queue]);
 useEffect(()=>{listeners.add(setJobs);return()=>listeners.delete(setJobs);},[]);
 const jobs=allJobs.filter(j=>j.generation===generation);
 if(!jobs.length)return null;
 const done=jobs.filter(j=>j.finished).length;
 return <details open style={{position:'fixed',right:12,bottom:12,zIndex:1200,width:'min(340px, calc(100vw - 24px))',boxSizing:'border-box',background:theme.paper,color:theme.ink,border:'1px solid '+theme.line,fontFamily:font,fontSize:12,lineHeight:1.45,boxShadow:'0 2px 10px #0002'}}>
 <summary style={{cursor:'pointer',background:theme.navy,color:'#fff',padding:'10px 12px',fontFamily:mono,fontWeight:700}}> Drawing uploads · {done}/{jobs.length} complete</summary>
 <div style={{padding:'8px 12px'}}>
 <p style={{margin:'0 0 6px',color:theme.inkDim}}>You can keep working. Leave this tab open.</p>
 <div style={{maxHeight:'24vh',overflow:'auto'}}>{jobs.map(j=><div key={j.entry.id} style={{padding:'6px 0',overflowWrap:'anywhere',borderTop:'1px solid '+theme.line}}>
 <strong style={{display:'block',fontWeight:600}}>{j.file.name}</strong><span style={{color:j.failed?theme.redline:j.finished?theme.green:theme.inkDim}}>{j.status}</span>
 {j.failed&&<button type="button" style={{...buttonStyle,marginLeft:8}} onClick={()=>{j.failed=false;j.status='Waiting';publish();pump();}}>Retry</button>}
 </div>)}</div>
 {done>0&&<button type="button" style={{...buttonStyle,marginTop:6}} onClick={()=>{for(let i=queue.length-1;i>=0;i--)if(queue[i].finished)queue.splice(i,1);publish();}}>Clear completed</button>}
 </div></details>;
}
