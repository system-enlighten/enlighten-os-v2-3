import React,{useEffect,useState,useRef} from 'react';
import {BookOpen,Download} from 'lucide-react';
import './MarketingLibrary.css';

const info={
 '6':'Private compensation terms for Priyanka',
 '7':'January–March 2027',
 '8':'Includes all five foundations and internal financial targets.',
 '9':'Includes the entire masterplan, Q1 plan and private compensation terms.'
};
function download({filename,content}){
 const bytes=Uint8Array.from(atob(content),c=>c.charCodeAt(0));
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
 const a=document.createElement('a');
 a.href=url;a.download=filename;
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export default function MarketingLibrary({request}){
 const dialog=useRef(null);
 const [preview,select]=useState(null);
 const [data,set]=useState(null),[busy,wait]=useState(false),[error,warn]=useState('');
 async function load(row,edit=false){
  if(busy)return;
  if(edit){
   const action=row.shared?'Remove access for':'Give access to';
   const warning=row.shared?'Downloaded copies will remain available.':info[row.id]||'';
   if(!window.confirm(action+' '+row.member_name+' ('+row.member_email+')?\n\n'+row.title+'\n'+warning))return;
  }
  wait(true);warn('');
  try{
   if(edit)set(await request('setMarketingLibraryAccess',{id:row.id,version:row.version,shared:!row.shared},'POST'));
   else if(row)download(await request('getMarketingLibrary',{id:row.id},'POST'));
   else set(await request('getMarketingLibrary',{},'POST'));
  }catch(e){warn(e.message)}finally{wait(false)}
 }
 useEffect(()=>{load()},[request]);
 const rows=data?.documents||[];
 return <section className="marketing-library">
  <header><div><small>MARKETING   /   2027</small><h1>Documents</h1></div>
   <button disabled={busy} onClick={()=>load()}>Refresh</button></header>
  {error&&<p role="alert">{error}</p>}
  {busy&&<p role="status">Working…</p>}
  {data?.admin&&rows.length>0&&<p>{rows.filter(r=>r.shared).length} of {rows.length} available to {rows[0].member_name} · {rows[0].member_email}<br/>Release each PDF separately. Removing access cannot recall downloads or copies in other PDFs.</p>}
  {data&&!rows.length&&<p>No documents have been shared with you yet.</p>}
  <div className="ml-grid">{rows.map(r=><article key={r.id}>
   <button type="button" className="ml-cover" disabled={!r.cover||busy}
    aria-label={'Preview first page of '+r.title}
    onClick={()=>{select(r);dialog.current.showModal()}}>
    {r.cover?<img alt="" src={'data:image/png;base64,'+r.cover}/>:<BookOpen size={32}/>}
   </button>
   <div><small>{+r.id<=5?'FOUNDATION 0'+r.id:'PDF'}{data.admin&&(r.shared?' · SHARED':' · PRIVATE')}</small>
   <h2>{r.title}</h2>{info[r.id]&&<span>{info[r.id]}</span>}</div>
   <footer><button disabled={busy} onClick={()=>load(r)}><Download size={14}/> PDF</button>
   {data.admin&&<button className="ml-share" disabled={busy} onClick={()=>load(r,true)}>{r.shared?'Remove access':'Give access'}</button>}
   </footer>
  </article>)}</div>
  <dialog ref={dialog} aria-label="First page preview" onClose={()=>select(null)}
    onClick={e=>{if(e.target===e.currentTarget)dialog.current.close()}}>
   {preview&&<><header><b>{preview.title}</b><button onClick={()=>dialog.current.close()}>Close</button></header>
    <img alt={'First page of '+preview.title} src={'data:image/png;base64,'+preview.cover}/></>}
  </dialog>
 </section>
}
