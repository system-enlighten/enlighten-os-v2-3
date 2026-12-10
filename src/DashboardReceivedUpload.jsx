import React,{useEffect,useRef,useState} from 'react';
import {appendDashboardReceivedFiles,dashboardReceivedPlan,completeDashboardReceivedUpload,dashboardReceivedZone,dashboardReceivedZoneKey,dashboardReceivedZoneLabel} from './dashboard-received-upload.js';
function DrawingZoneOptions({newZones,receivedZones,selected,onChange}){
 const ids=new Set(selected.map(dashboardReceivedZoneKey));
 const receivedSelected=receivedZones.filter(zone=>ids.has(dashboardReceivedZoneKey(zone))).length;
 const zoneList=zones=><div className="dashboard-output-list dashboard-received-area-list">
  {zones.map(zone=>{
   const key=dashboardReceivedZoneKey(zone);
   return <label key={key} className="dashboard-output-row dashboard-output-zone">
    <input type="checkbox" checked={ids.has(key)} onChange={event=>{
      onChange(event.target.checked?[...selected,zone]:selected.filter(area=>dashboardReceivedZoneKey(area)!==key));
    }}/><span>{dashboardReceivedZoneLabel(zone)}</span>
   </label>;
  })}
 </div>;
 return <div className="dashboard-received-zone-groups">
  {newZones.length>0&&<div>
   <p className="dashboard-received-zone-heading">Zones without drawings</p>
   {zoneList(newZones)}
  </div>}
  {receivedZones.length>0&&<details className="dashboard-received-zone-details">
   <summary>Zones with drawings ({receivedZones.length}){receivedSelected>0&&<span> · {receivedSelected} selected</span>}</summary>
   {zoneList(receivedZones)}
  </details>}
 </div>;
}

export default function DashboardReceivedUpload({projectId,selections,files,onFiles,zones,zonesWithDrawings,generation,getGeneration,onClear,onSaved,services,today,revision}){
 const drawingType=selections[0].drawingType;
 const options=zones.map(zone=>dashboardReceivedZone(zone,drawingType));
 const newZones=[],receivedZones=[];
 for(const zone of options){
  (zonesWithDrawings.has(dashboardReceivedZoneKey(zone))?receivedZones:newZones).push(zone);
 }
 const zoneGroups={newZones,receivedZones};
 const [defaultTags,setDefaultTags]=useState(selections);
 const [tags,setTags]=useState(()=>files.map(()=>selections));
 const submitting=useRef(false);
 const [date,setDate]=useState(today),[error,setError]=useState('');
 const is3D=drawingType==='3D';
 const validRows=tags.map(row=>row.filter(zone=>options.some(option=>dashboardReceivedZoneKey(option)===dashboardReceivedZoneKey(zone))));
 const canSubmit=date&&date<=today&&files.length>0&&validRows.every(row=>row.length>0);
 const title=revision?'Upload received drawing revision':'Upload received drawings';
 const submit=()=>{
  if(!canSubmit||submitting.current)return;
  submitting.current=true;
  try{
   const jobs=files.map((file,index)=>({file,
    entry:{id:'DRW-UPL-'+crypto.randomUUID(),plan:dashboardReceivedPlan(projectId,validRows[index],file,date)},
    generation,getGeneration,services:Object.fromEntries(Object.entries(services).map(([key,fn])=>[key,(...args)=>{
     if(getGeneration()!==generation)throw Error('Sign-in changed.');
     return fn(...args);
    }])),onSaved}));
   enqueue(jobs);
   onClear();
  }catch(e){submitting.current=false;setError(e.message);}
 };
 return <div className="task-discussion-overlay">
  <section className="dashboard-output-dialog dashboard-area-dialog" role="dialog" aria-modal="true" aria-label={title}
    onKeyDown={event=>{if(event.key==='Escape')onClear();}}>
    <header className="dashboard-output-header">
      <div><h2>{title}</h2><p>{drawingType}</p></div>
      <button type="button" className="dashboard-output-close" aria-label="Close received drawings" onClick={onClear}>×</button>
    </header>
    <form onSubmit={event=>{event.preventDefault();submit();}}>
      <fieldset className="dashboard-dialog-fields">
        <label>{is3D?'Add 3D files':'Drawing files'}
          <input autoFocus type="file" multiple onChange={event=>{
            const picked=Array.from(event.target.files||[]);
            if(!picked.length)return;
            const added=is3D?appendDashboardReceivedFiles(files,picked):picked;
            const newTags=added.map(()=>defaultTags);
            onFiles(is3D?[...files,...added]:added);
            setTags(is3D?[...tags,...newTags]:newTags);
            setError('');
            if(is3D)event.target.value='';
          }}/>
        </label>
        {is3D&&files.length>0&&<p role="status">{files.length} {files.length===1?'file':'files'} ready. Choose files again to add more.</p>}
        <label>Received date<input type="date" value={date} max={today} required onChange={event=>setDate(event.target.value)}/></label>
      </fieldset>
      {!files.length&&<fieldset>
        <legend>Drawing coverage</legend>
        <DrawingZoneOptions {...zoneGroups} selected={defaultTags} onChange={setDefaultTags}/>
      </fieldset>}
      {files.map((file,index)=><fieldset key={index}>
        <legend>Drawing coverage · {file.name}</legend>
        {is3D&&<button type="button" className="dashboard-action-secondary" aria-label={'Remove '+file.name} onClick={()=>{
          onFiles(files.filter((_,i)=>i!==index));setTags(tags.filter((_,i)=>i!==index));
        }}>Remove file</button>}
        <DrawingZoneOptions {...zoneGroups} selected={tags[index]} onChange={selected=>setTags(list=>list.map((row,i)=>i===index?selected:row))}/>
      </fieldset>)}
      <footer className="dashboard-output-footer">
        {error&&<p role="alert">{error}</p>}
        <div className="dashboard-output-actions">
          <button type="button" className="dashboard-action-secondary" onClick={onClear}>Cancel</button>
          <button type="submit" disabled={!canSubmit}>
            {files.length>1?'Upload '+files.length+' drawings':revision?'Upload revision':'Upload drawing'}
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
   if(job.getGeneration()===job.generation)window.dispatchEvent(new CustomEvent('enlighten-received-saved',{detail:{projectId:job.entry.plan.metadata.projectId}}));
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
