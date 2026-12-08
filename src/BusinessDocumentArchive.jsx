import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import contractStyles from './BusinessDocumentArchive.css?raw';
import './BusinessDocumentArchive.css';

function ContractDocument({record,preview}){
 const design=record.design;
 const fontCss=(design?.fonts||[]).map(font=>
  `@font-face{font-family:${font.id};src:url(${font.data}) format("opentype");font-display:block}`
 ).join('\n');
 return <article ref={preview} className="contract-document-html" aria-label={record.title}>
  {fontCss&&<style>{fontCss}</style>}
  {design?.pages.map(page=><figure key={page.number}>
   <svg xmlns="http://www.w3.org/2000/svg" role="group" viewBox={`0 0 ${page.width} ${page.height}`} aria-label={'Contract page '+page.number}>
    {page.art&&<image href={page.art} width={page.width} height={page.height}/>}
    {page.runs.map((run,index)=><text key={index} x={run.x} y={run.y}
      fontFamily={run.f} fontSize={run.size} fill={run.fill}
      transform={run.angle?`rotate(${run.angle} ${run.x} ${run.y})`:undefined}
      textLength={run.w>0?run.w:undefined} lengthAdjust="spacingAndGlyphs">{run.s}</text>)}
   </svg>
  </figure>)}
  {!design&&<div className="contract-source-text">
   {record.pages.map((page,index)=><section className="archive-source-page" key={index}>
    <p className="archive-source-text">{page}</p>
   </section>)}
  </div>}
 </article>;
}

function downloadContract(node,title){
 const anchor=document.createElement('a');
 const blob=new Blob(['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>'+contractStyles+'</style>',node.outerHTML,'</html>'],{type:'text/html;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 anchor.href=url;
 anchor.download=title.replace(/[^\p{L}\p{N}_. -]/gu,'-')+'.html';
 anchor.click();
 setTimeout(()=>URL.revokeObjectURL(url),5000);
}

export default function BusinessDocumentArchive({request,readOnly}){
 const [data,setData]=useState(null),[query,setQuery]=useState(''),[record,setRecord]=useState(null);
 const [selectedId,select]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(null),[revision,reload]=useState(0);
 const [layoutFile,setLayoutFile]=useState(null);
 const preview=useRef(null),pane=useRef(null),active=useRef(0);
 useEffect(()=>{
  let live=true;
  request('businessDocumentArchive',{kind:'contract',action:'list'},'POST').then(result=>{if(live)setData(result);})
   .catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[request,revision]);
 useLayoutEffect(()=>{if(pane.current)pane.current.scrollTop=0;},[record?.id]);
 async function open(id){
  const token=++active.current;
  select(id);setError('');setRecord(null);
  try{
   const result=await request('businessDocumentArchive',{kind:'contract',action:'read',id},'POST');
   if(token===active.current)setRecord(result);
  }catch(error){if(token===active.current)setError(error.message);}
 }
 async function readFile(event){
  const file=event.target.files[0];
  event.target.value='';
  if(!file)return;
  setError('');setNotice('');setPending(null);
  try{
   if(file.size>15*1024*1024)throw Error('Choose an import file under 15 MB.');
   const manifest=JSON.parse(await file.text());
   if(manifest.kind!=='contract'||!Array.isArray(manifest.documents)||!manifest.documents.length)throw Error('Choose a contract import file.');
   setPending(manifest.documents);
  }catch(error){setError(error.message);}
 }
 async function upload(){
  if(busy||!pending)return;
  setBusy(true);setError('');setNotice('');
  let imported=0,duplicates=0;
  try{
   for(let index=0;index<pending.length;index+=3){
    const result=await request('businessDocumentArchive',{kind:'contract',action:'import',documents:pending.slice(index,index+3)},'POST',60000);
    imported+=result.imported;duplicates+=result.duplicates;
   }
   setPending(null);
   setNotice(imported+' contracts imported. '+duplicates+' already in the register.');
  }catch(error){setNotice(imported+' contracts imported so far.');setError(error.message);}
  finally{setBusy(false);reload(value=>value+1);}
 }
 async function uploadLayouts(){
  if(!layoutFile||busy)return;
  setBusy(true);setError('');setNotice('');
  let saved=0;
  try{
   const input=JSON.parse(await layoutFile.text());
   const designs=Array.isArray(input)?input:[input];
   if(!designs[0]?.document_id)throw Error('Choose a contract HTML design file.');
   for(const design of designs){
    const result=await request('businessDocumentArchive',{kind:'contract',action:'attachDesign',design},'POST',45000);
    saved+=result.saved;
    setNotice(saved+' contract HTML designs saved.');
   }
   setLayoutFile(null);
   if(record)await open(record.id);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }

 const shown=(data?.documents||[]).filter(doc=>[doc.title,doc.reference,...doc.sources].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));
 return <section className="business-document-archive" aria-label="Contract documents">
  {!readOnly&&data?.canUpload&&<details className="contract-import-controls"><summary>Import contracts</summary>
   <div className="business-document-tools">
    <label>Upload contract import <input type="file" accept=".json,application/json" disabled={busy} onChange={readFile}/></label>
    <label>Upload contract HTML designs <input type="file" accept=".json,application/json" disabled={busy} onChange={event=>{setLayoutFile(event.target.files[0]||null);event.target.value='';}}/></label>
    {layoutFile&&<button type="button" disabled={busy} onClick={uploadLayouts}>Save HTML designs</button>}
   </div>
   {pending&&<div className="business-document-tools">
    <p>{pending.length} contracts ready to upload.</p>
    <button type="button" onClick={upload} disabled={busy}>{busy?'Uploading…':'Upload documents'}</button>
    <button type="button" onClick={()=>setPending(null)} disabled={busy}>Cancel</button>
   </div>}
  </details>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  <div className="invoice-workspace contract-workspace">
   <aside className="invoice-list" aria-label="Contract register">
    <header><h3>Contract register</h3><button type="button" onClick={()=>reload(value=>value+1)} disabled={busy}>Refresh</button></header>
    <input type="search" className="invoice-search" aria-label="Search contracts" value={query} onChange={event=>setQuery(event.target.value)}/>
    <div className="contract-register-list">
     {shown.map(doc=><button className="invoice-list-row" type="button" key={doc.id}
       onClick={()=>open(doc.id)} aria-current={selectedId===doc.id?'true':undefined}>
      <strong>{doc.title}</strong><span>{[doc.reference,doc.date].filter(Boolean).join(' · ')}</span>
     </button>)}
     {data&&!shown.length&&<p>No matching contracts.</p>}
    </div>
   </aside>
   <section className="invoice-detail contract-preview" aria-label="Live contract preview">
    {record&&<header className="invoice-detail-heading"><h3>{record.title}</h3>
     <button type="button" onClick={()=>downloadContract(preview.current,record.title)}>Download HTML</button>
    </header>}
    <div className="contract-preview-scroll" ref={pane}>
     {record?<ContractDocument record={record} preview={preview}/>:selectedId&&!error?<p role="status">Loading contract…</p>:<p>Select a contract to preview it.</p>}
    </div>
   </section>
  </div>
 </section>;
}
