import React,{useEffect,useRef,useState} from 'react';

const clock=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
const time=value=>value?clock.format(new Date(value)):'';
const visitKey=item=>JSON.stringify([item.projectId,item.id]);

export default function SiteVisitMom({request,readOnly=false,projectId='',visitPlanId='',punchesOnly=false,onSaved,onOpen}){
  const [items,setItems]=useState([]),[draft,setDraft]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState('');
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
      await request('siteVisitMom',{projectId:item.projectId,id:item.id,action,notes:draft[key]||''},'POST');
      if(action==='saveMom'){
        setDraft(values=>Object.fromEntries(Object.entries(values).filter(([id])=>id!==key)));
        onSaved?.();
      }
      if(action==='checkIn'||action==='checkOut')window.dispatchEvent(new Event('enlighten-attendance-change'));
      window.dispatchEvent(new Event('enlighten-site-visit-change'));
    }catch(error){setError(error.message);}
    finally{setBusy('');}
  }

  const visible=items.filter(item=>(!projectId||item.projectId===String(projectId))&&
    (!visitPlanId||item.visitPlanId===String(visitPlanId))&&(!punchesOnly||item.canPunch));
  if(onOpen){
    const pending=visible.filter(item=>item.reminder).length;
    return pending>0&&<p className="site-visit-mom-reminder" role="status">
      <button type="button" onClick={onOpen}>{pending} site {pending===1?'visit needs':'visits need'} follow-up</button>
    </p>;
  }
  if(!visible.length&&!error)return null;
  return <section className="studio-home-agenda site-visit-mom" aria-label="Site visit MOM">
    {!punchesOnly&&<h3>Site visit MOM</h3>}
    {error&&<p role="alert">{error}</p>}
    {visible.map(item=>{
      const key=visitKey(item);
      return <article key={key}>
        <strong>{item.title}</strong>
        {!punchesOnly&&<p>{item.projectName} · {item.day}</p>}
        <div className="studio-home-agenda-actions">
          {item.canPunch&&!readOnly?<>
            <button type="button" disabled={!!busy||!!item.checkInAt||!!item.checkOutAt} onClick={()=>save(item,'checkIn')}>
              {item.checkInAt?'Checked in · '+time(item.checkInAt):'Check in for MOM'}
            </button>
            <button type="button" disabled={!!busy||!!item.checkOutAt} onClick={()=>save(item,'checkOut')}>
              {item.checkOutAt?'Checked out · '+time(item.checkOutAt):'Check out for MOM'}
            </button>
          </>:<span>{[item.checkInAt&&'In '+time(item.checkInAt),item.checkOutAt&&'Out '+time(item.checkOutAt)].filter(Boolean).join(' · ')}</span>}
        </div>
        {!punchesOnly&&item.reminder&&<>
          <p role="status">{item.happened?'MOM outstanding':'Did the site visit happen?'}</p>
          {!readOnly&&(item.happened?<form onSubmit={event=>{event.preventDefault();save(item,'saveMom');}}>
            <label>Meeting minutes<textarea required aria-label={'Meeting minutes for '+item.title} maxLength={12000}
              value={draft[key]||''} onChange={event=>setDraft(values=>({...values,[key]:event.target.value}))}/></label>
            <button type="submit" disabled={!!busy||!(draft[key]||'').trim()}>Save MOM</button>
           </form>:<div className="studio-home-agenda-actions">
             <button type="button" disabled={!!busy} onClick={()=>save(item,'happened')}>Yes, it happened</button>
             <button type="button" disabled={!!busy} onClick={()=>save(item,'notHeld')}>Did not happen</button>
           </div>)}
        </>}
        {!punchesOnly&&item.mom&&<small>MOM saved</small>}
      </article>;
    })}
  </section>;
}
