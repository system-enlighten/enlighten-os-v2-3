import {useTechnicalAutosave,finishTechnicalEdits} from './technical-autosave.js';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import React,{useState,useEffect,useRef} from 'react';
import {loadApplications,applicationCategories,applicationMatches} from './application-library.js';
import './ApplicationDatabase.css';
export default function ApplicationDatabase({state,request,onOpenFitting}){
 const [rows,setRows]=useState([]),[fittings,setFittings]=useState([]),[draft,setDraft]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[query,setQuery]=useState(''),[filter,setFilter]=useState(''),[selected,setSelected]=useState(null),[limit,setLimit]=useState(36);
 const [loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;loadApplications(request).then(r=>{if(active){setRows(r.records);setError(r.warning)}}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});Promise.all([fetch('/technical-library/database.json').then(r=>r.json()),request('listTechnicalFittings',{},'GET',90000)]).then(([seed,overrides])=>{const map=new Map(seed.fittings.map(f=>[f.id,f]));overrides.forEach(f=>map.set(f.id,f));if(active)setFittings([...map.values()].filter(f=>!f.deleted))}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[]);
 useEffect(()=>{const refresh=()=>loadApplications(request).then(r=>setRows(r.records)).catch(e=>setError(e.message));window.addEventListener('application-reference-saved',refresh);return()=>window.removeEventListener('application-reference-saved',refresh)},[request]);
 const categories=[...new Set(fittings.map(f=>f.category).filter(Boolean))].sort();const admin=String(state.currentUser?.appAccess).toLowerCase()==='admin';
 const savedDraft=useRef(null);
 const creating=!!draft&&!rows.some(row=>row.id===draft.id);
 const dirty=!!draft&&!creating&&draft!==savedDraft.current;
 async function save(close=false){
  setBusy(true);setError('');
  try{
   const r=await request('saveApplicationImage',{record:draft},'POST',90000);
   setRows(previous=>previous.some(row=>row.id===r.id)?previous.map(row=>row.id===r.id?{...row,...r}:row):[...previous,r]);
   savedDraft.current=draft;
   if(close)setDraft(null);
   return true;
  }catch(e){setError(e.message);return false;}
  finally{setBusy(false);}
 }
 const autosave=useTechnicalAutosave({
  dirty,ready:admin&&!busy&&!!draft?.title?.trim()&&!!draft?.imageUrl?.trim(),change:draft,
  save:()=>formRef.current?.reportValidity()?save():false,
 });
 const shown=rows.filter(r=>(filter==='unassigned'?!r.category&&!r.fittingType:!filter||applicationCategories(r).includes(filter))&&[r.title,r.category,r.fittingType].join(' ').toLowerCase().includes(query.toLowerCase()));const current=rows.find(r=>r.id===selected);
 const linkedFittings=record=>fittings.filter(f=>String(f.applicationImageId||'')===String(record.id)||applicationMatches(record,f));
 const linked=current?linkedFittings(current):[];
 function productThumbnails(products){
  return <div className="application-product-thumbnails">{products.map(f=>{
   const image=f.thumbnailUrl||f.iconUrl;
   if(!image)return null;
   return <button key={f.id} type="button" aria-label={`Open product ${f.fittingType}`} onClick={()=>onOpenFitting(f.id)}>
    <img src={image} alt="" loading="lazy"/>
   </button>;
  })}</div>;
 }
 const [view,setView]=useState('gallery');
 const detailRef=useRef(null);
 const formRef=useRef(null);
 useEffect(()=>{
   if(selected!==null)detailRef.current?.focus();
 },[selected]);
 useEffect(()=>{
   if(draft)formRef.current?.querySelector('input')?.focus();
 },[Boolean(draft)]);
 const edit=record=>{setSelected(null);savedDraft.current={...record};setDraft(savedDraft.current);};
 if(loading)return <TechnicalDocumentLoading>Loading application database…</TechnicalDocumentLoading>;
 return <section className="application-library">
   <header className="wih-workspace wih-register-head application-library-header">
     <h1 className="studio-page-heading">Application Database</h1>
     <p className="wih-intro">Browse lighting effects and the fittings behind them.</p>
   </header>
   {error&&<p role="alert">{error}</p>}
   <div className="application-toolbar">
     <input type="search" aria-label="Search application images" placeholder="Search effects or categories" value={query} onChange={e=>{setQuery(e.target.value);setLimit(36);}}/>
     <select aria-label="Filter application category" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(36);}}>
       <option value="">All categories</option><option value="unassigned">Needs category link</option>
       {categories.map(category=><option key={category}>{category}</option>)}
     </select>
     <div className="application-view-switch" role="group" aria-label="Application layout">
       {['gallery','list'].map(layout=><button key={layout} type="button" aria-pressed={view===layout} onClick={()=>setView(layout)}>{layout==='gallery'?'Gallery':'List'}</button>)}
     </div>
     {admin&&<button type="button" disabled={!!draft} onClick={()=>edit({id:'application-'+Date.now(),title:'',category:'',fittingType:'',imageUrl:'',notes:''})}>Add application image</button>}
   </div>
   {draft&&<form className="product-form" ref={formRef} onSubmit={e=>{e.preventDefault();if(creating&&!busy)void save(true);}}><div className="product-fields">{[['title','Application / effect name'],['fittingType','Exact fitting code (optional)'],['imageUrl','Image URL'],['notes','Notes']].map(([k,l])=><label key={k}>{l}<input readOnly={busy} required={['title','imageUrl'].includes(k)} type={k==='imageUrl'&&!draft.imageUrl?.startsWith('/')?'url':'text'} value={draft[k]} onChange={e=>setDraft(d=>({...d,[k]:e.target.value}))}/></label>)}</div><fieldset><legend>Products that create this effect</legend><p>Select all applicable categories. An exact fitting code narrows the link to that fitting.</p><div className="product-choices">{categories.map(c=><label key={c}><input type="checkbox" disabled={busy} checked={applicationCategories(draft).includes(c)} onChange={e=>setDraft(d=>({...d,category:(e.target.checked?[...applicationCategories(d),c]:applicationCategories(d).filter(v=>v!==c)).join(' || ')}))}/>{c}</label>)}</div></fieldset><div className="product-actions">{creating?<button disabled={busy} type="submit">Add image</button>:<><span role="status">{busy?'Saving…':dirty?(autosave.failed?'Changes pending':'Editing…'):'Saved'}</span>{autosave.failed&&<button disabled={busy} type="button" onClick={autosave.retry}>Retry</button>}</>}<button disabled={busy} type="button" onClick={async()=>{if(creating||await finishTechnicalEdits())setDraft(null)}}>{creating?'Cancel':'Done'}</button></div></form>}
   {current&&<article className="application-detail" ref={detailRef} tabIndex={-1} aria-label={current.title}>
     <img src={current.imageUrl} alt={current.title}/>
     <div>
       <div className="application-actions">
         <button type="button" onClick={()=>setSelected(null)}>Close</button>
         {admin&&<button type="button" onClick={()=>edit(current)}>Edit links</button>}
       </div>
       <h2 className="application-detail-caption">{current.title}</h2>
       {current.notes&&<p>{current.notes}</p>}
       <h3>Products for this effect</h3>
       {!linked.length&&<p>No linked products found.</p>}
       {productThumbnails(linked)}
     </div>
   </article>}
   <p className="application-count" role="status">{shown.length} {shown.length===1?'reference':'references'}</p>
   <ul className="application-references" data-view={view}>
     {shown.slice(0,limit).map(record=>{
      const products=linkedFittings(record).filter(f=>f.thumbnailUrl||f.iconUrl);
      return <li key={record.id} className="application-reference">
       <button type="button" className="application-photo" aria-label={'View products for '+record.title} onClick={()=>setSelected(record.id)}>
         <img loading="lazy" src={record.imageUrl} alt=""/>
       </button>
       <div className="application-caption">
         <p className="application-caption-title">{record.title}</p>
         <p>{applicationCategories(record).join(' · ')||record.fittingType||'Needs category link'}</p>
       </div>
       <div className="application-actions">
         {productThumbnails(products.slice(0,4))}
         {admin&&<button type="button" onClick={()=>edit(record)}>Edit links</button>}
       </div>
     </li>;})}
   </ul>
   {shown.length>limit&&<button type="button" onClick={()=>setLimit(v=>v+36)}>Show more references</button>}
 </section>;
}
