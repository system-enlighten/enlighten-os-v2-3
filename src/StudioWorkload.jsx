import React from 'react';
import {ChevronRight} from 'lucide-react';

const bands=[
 {id:'light',label:'Under 10 tasks'},
 {id:'moderate',label:'10–20 tasks'},
 {id:'overload',label:'Over 20 tasks'}
];
const number=new Intl.NumberFormat('en-IN');

export default function StudioWorkload({members,scope,onScope,onSelect,loading,unavailable,refreshControls}){
 const visible=members.filter(member=>scope==='People'||/^studio\b/i.test(String(member.department||'').trim()));
 const scale=Math.max(24,...members.map(member=>member.pending));
 const ready=!loading&&!unavailable;
 return <section className="wih-workload" aria-labelledby="wih-workload-title">
  <header className="wih-workload-head">
   <h2 id="wih-workload-title">Pending tasks</h2>
   <div className="wih-workload-controls">
    <div className="wih-people-filter" role="group" aria-label="Filter people">
     {['People','Studio'].map(filter=><button type="button" key={filter} aria-pressed={scope===filter} onClick={()=>onScope(filter)}>{filter}</button>)}
    </div>
    {refreshControls}
   </div>
  </header>
  {loading&&<p className="wih-workload-message" role="status">Loading work…</p>}
  {!visible.length&&!loading&&<p className="wih-workload-message">No {scope==='Studio'?'Studio team members':'team members'} to show.</p>}
  {!!visible.length&&<ul className="wih-workload-list" aria-label="Individual tasks">
   {visible.map(member=>{
    const band=member.pending<10?bands[0]:member.pending<=20?bands[1]:bands[2];
    const quantity=ready?number.format(member.pending):'—';
    return <li key={member.userId}>
     <button type="button" className="wih-workload-row"
      aria-label={'Open tasks for '+member.name+(ready?' · '+quantity+' pending '+(member.pending===1?'task':'tasks'):'')}
      onClick={()=>onSelect(String(member.userId))}>
      <span className="wih-workload-person">
       <strong>{member.name}</strong>
       {member.department&&<small>{member.department}</small>}
      </span>
      <span className="wih-workload-meter" aria-hidden="true">
       {ready&&<i data-workload={band.id} style={{inlineSize:100*member.pending/scale+'%'}}/>}
      </span>
      <span className="wih-workload-count"><strong>{quantity}</strong><small>pending</small></span>
      <ChevronRight size={16} aria-hidden="true"/>
     </button>
    </li>;
   })}
  </ul>}
  {!!visible.length&&<footer className="wih-workload-legend" aria-label="Workload legend">
   <strong>Workload</strong>{bands.map(band=><span key={band.id}><i data-workload={band.id} aria-hidden="true"/>{band.label}</span>)}
  </footer>}
 </section>;
}
