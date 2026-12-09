import React,{useEffect,useState} from 'react';
import OfficePolicy from './OfficePolicy.jsx';
import './CompanyNotices.css';

const emptyDraft=()=>({id:crypto.randomUUID(),title:'',body:'',effectiveOn:'',actionDueOn:'',showOfficePolicy:false});
const formatDate=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const dateLabel=value=>formatDate.format(new Date(value+'T00:00:00Z'));

export default function CompanyNotices({request,manage=false}){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [draft,setDraft]=useState(emptyDraft),[openId,setOpenId]=useState(null),[published,setPublished]=useState(false);
  useEffect(()=>{
    let active=true;
    request('companyNotices',{action:'list'},'POST').then(next=>{if(active)setData(next);})
      .catch(failure=>{if(active)setError(failure.message);});
    return()=>{active=false;};
  },[request]);
  async function publish(event){
    event.preventDefault();
    if(busy)return;
    setBusy(true);setError('');setPublished(false);
    try{
      setData(await request('companyNotices',{...draft,action:'publish'},'POST'));
      setDraft(emptyDraft());setPublished(true);
    }catch(failure){setError(failure.message);}
    finally{setBusy(false);}
  }
  const change=(key,value)=>setDraft(current=>({...current,[key]:value}));
  if(!manage&&!data?.items.length)return null;
  return <section className="company-notices">
    <h2>{manage?'Publish company notices':'Company Notices'}</h2>
    {error&&<p role="alert">{error}</p>}
    {manage&&data?.setupRequired&&<p>Apply the Company Notices database update to publish.</p>}
    {manage&&data?.canPublish&&<form onSubmit={publish}>
      <label>Title<input required maxLength={140} disabled={busy} value={draft.title} onChange={event=>change('title',event.target.value)}/></label>
      <label>Notice<textarea required maxLength={4000} rows={4} disabled={busy} value={draft.body} onChange={event=>change('body',event.target.value)}/></label>
      <div className="company-notices-dates">
        <label>Effective date<input required type="date" disabled={busy} value={draft.effectiveOn} onChange={event=>change('effectiveOn',event.target.value)}/></label>
        <label>Action deadline (optional)<input type="date" min={draft.effectiveOn||undefined} disabled={busy}
          value={draft.actionDueOn} onChange={event=>change('actionDueOn',event.target.value)}/></label>
      </div>
      <label className="company-notices-policy"><input type="checkbox" disabled={busy} checked={draft.showOfficePolicy}
        onChange={event=>change('showOfficePolicy',event.target.checked)}/> Include the Office Policy</label>
      <div className="company-notices-actions">
        <button type="submit" disabled={busy}>Publish to all departments</button>
        <button type="button" disabled={busy} onClick={()=>setDraft({...emptyDraft(),title:'Updated office hours',
          body:'Office hours are 9:00 AM to 7:00 PM IST, Monday to Friday. Lunch is 1:00–1:30 PM, followed by a rest break until 2:00 PM. Saturday and Sunday are weekly days off from December 2026.',
          effectiveOn:'2026-12-02',showOfficePolicy:true})}>Use office-hours draft</button>
      </div>
      {published&&<p role="status">Published to all department home pages.</p>}
    </form>}
    {data?.items.map(item=><article key={item.id} className={item.pinned?'company-notice company-notice-pinned':'company-notice'}>
      <header>
        <h3>{item.title}</h3>
        <p>HR · Effective <time dateTime={item.effectiveOn}>{dateLabel(item.effectiveOn)}</time>
          {item.actionDueOn&&<> · Action due <time dateTime={item.actionDueOn}>{dateLabel(item.actionDueOn)}</time></>}</p>
      </header>
      <button type="button" aria-expanded={openId===item.id} onClick={()=>setOpenId(openId===item.id?null:item.id)}>
        {openId===item.id?'Close notice':'Read notice'}
      </button>
      {openId===item.id&&<div className="company-notice-body">
        <p>{item.body}</p>
        {item.showOfficePolicy&&<details><summary>Office Policy</summary><OfficePolicy idPrefix="notice-policy-"/></details>}
      </div>}
    </article>)}
  </section>;
}
