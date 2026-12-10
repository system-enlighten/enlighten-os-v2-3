import React,{useEffect,useRef,useState} from 'react';
import {Asterisk} from 'lucide-react';
import SiteVisitTimeFields from './SiteVisitTimeFields.jsx';

const clock=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const time=value=>value?clock.format(new Date(value)):'';
const dateLabel=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
const visitKey=item=>JSON.stringify([item.projectId,item.id]);

export default function SiteVisitMom({request,readOnly=false,projectId='',onSaved,onOpen,pendingOnly=false,compact=false}){
  const [items,setItems]=useState([]),[draft,setDraft]=useState({}),[timeDraft,setTimeDraft]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState('');
  const [expanded,setExpanded]=useState('');
  const generation=useRef(0);
  useEffect(()=>{
    let live=true;
    async function refresh(){
      const ticket=++generation.current;
      try{
        const result=await request('siteVisitMom',{action:'list'},'POST');
        if(live&&ticket===generation.current){setItems(result);setError('');}
      }catch(error){
        if(live&&ticket===generation.current)setError(error.message);
      }
    }
    refresh();
    const timer=window.setInterval(()=>{if(!document.hidden)refresh();},60000);
    window.addEventListener('focus',refresh);
    window.addEventListener('enlighten-site-visit-change',refresh);
    window.addEventListener('enlighten-site-punch-change',refresh);
    return ()=>{
      live=false;
      window.clearInterval(timer);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('enlighten-site-visit-change',refresh);
      window.removeEventListener('enlighten-site-punch-change',refresh);
    };
  },[request]);

  async function save(item,action){
    if(busy||readOnly)return;
    const key=visitKey(item);
    setBusy(key);setError('');
    try{
      await request('siteVisitMom',{projectId:item.projectId,id:item.id,action,notes:draft[key]||'',siteTimes:timeDraft[key]||(action==='saveMom'&&item.checkInAt&&item.checkOutAt?{in:time(item.checkInAt),out:time(item.checkOutAt)}:undefined)},'POST');
      if(action==='saveMom'){
        setDraft(values=>Object.fromEntries(Object.entries(values).filter(([id])=>id!==key)));
        onSaved?.();
      }
      if(action==='saveTimes'||action==='saveMom'){
        setTimeDraft(values=>Object.fromEntries(Object.entries(values).filter(([id])=>id!==key)));
        window.dispatchEvent(new Event('enlighten-attendance-change'));
      }
      window.dispatchEvent(new Event('enlighten-site-visit-change'));
    }catch(error){setError(error.message);}
    finally{setBusy('');}
  }

  const pending=item=>item.reminder||item.awaitingTimes;
  const visible=items.filter(item=>(!projectId||item.projectId===String(projectId))&&(!pendingOnly||pending(item)));
  if(onOpen){
    const count=visible.filter(pending).length;
    const label=`${count} site ${count===1?'visit needs':'visits need'} follow-up. Open Tasks.`;
    return count>0&&<p className="site-visit-mom-reminder" role="status">
      <button type="button" aria-label={label} title={label} onClick={onOpen}>
        <Asterisk size={24} strokeWidth={2.75} aria-hidden="true"/>
      </button>
    </p>;
  }
  if(!visible.length&&!error)return null;
  return <section id={pendingOnly?'wih-site-visit-mom':undefined} className={`studio-home-agenda site-visit-mom${compact?' site-visit-mom--compact':''}`} aria-label="Site visit MOM">
    <h3>Site visit follow-ups</h3>
    {error&&<p role="alert">{error}</p>}
    {visible.map(item=>{
      const key=visitKey(item),open=expanded===key,editingNotes=item.reminder&&item.happened&&item.canRecordMom;
      const times=timeDraft[key]||{in:time(item.checkInAt),out:time(item.checkOutAt)};
      const completeTimes=Boolean(times.in&&times.out),partialTimes=Boolean(times.in)!==Boolean(times.out);
      const timeFields=<SiteVisitTimeFields date={item.day} value={times} disabled={!!busy}
        onChange={value=>setTimeDraft(old=>({...old,[key]:value}))}/>;
      const status=item.reminder?(item.happened?'MOM pending':'Confirm visit'):
        item.awaitingTimes?'Site times pending':item.mom?'MOM saved':'Scheduled';
      const context=`${item.projectName} · ${dateLabel.format(new Date(item.day+'T12:00:00+05:30'))}`;
      return <article key={key}>
        <button type="button" className="site-visit-mom-row" aria-expanded={open} disabled={!!busy}
          onClick={()=>{setExpanded(open?'':key);setError('');}}>
          <span>{compact?`${item.title} · ${context}`:<><strong>{item.title}</strong><small>{context}</small></>}</span>
          <span className="site-visit-mom-status">{status}<span aria-hidden="true">{open?' ▾':' ▸'}</span></span>
        </button>
        {open&&<div className="site-visit-mom-detail">
        {item.departedAt&&<small>Left for site at {time(item.departedAt)} IST</small>}
        {item.checkInAt&&item.checkOutAt&&<p>Site times · {time(item.checkInAt)}–{time(item.checkOutAt)} IST</p>}
        {item.reminder&&!item.happened&&<p>Did the site visit happen?</p>}
        {!readOnly&&item.reminder&&!item.happened&&<div className="studio-home-agenda-actions">
          <button type="button" className="site-visit-mom-primary" disabled={!!busy} onClick={()=>save(item,'happened')}>Yes, it happened</button>
          <button type="button" disabled={!!busy} onClick={()=>save(item,'notHeld')}>Did not happen</button>
        </div>}
        {!readOnly&&editingNotes&&<form onSubmit={event=>{event.preventDefault();save(item,'saveMom');}}>
          {timeFields}
          <label>Meeting minutes<textarea required aria-label={'Meeting minutes for '+item.title} maxLength={12000}
            value={draft[key]||''} onChange={event=>setDraft(values=>({...values,[key]:event.target.value}))}/></label>
          <button type="submit" className="site-visit-mom-primary" disabled={!!busy||partialTimes||completeTimes&&times.out<=times.in||!(draft[key]||'').trim()}>Save MOM</button>
        </form>}
        {!readOnly&&!editingNotes&&item.canEnterTimes&&<form onSubmit={event=>{event.preventDefault();save(item,'saveTimes');}}>
          {timeFields}
          <button type="submit" className="site-visit-mom-primary" disabled={!!busy||!completeTimes||times.out<=times.in||!timeDraft[key]}>Save site times</button>
        </form>}
        </div>}
      </article>;
    })}
  </section>;
}
