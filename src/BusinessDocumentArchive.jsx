import React,{useEffect,useRef,useState} from 'react';
import './BusinessDocumentArchive.css';
import PagesInvoice,{downloadPagesInvoice} from './PagesInvoice.jsx';
import {importedEstimate} from './archived-invoice.mjs';
import contractStyles from './BusinessDocumentArchive.css?raw';

function ContractDocument({record,preview}){
 const layouts=record.layouts||[];
 const complete=layouts.length>0&&layouts.every(page=>page.complete_layout);
 return <article ref={preview} className="contract-document-html" aria-label={record.title}>
  {layouts.map(page=><figure key={page.page_number}>
   <img src={page.image} alt={'Contract page '+page.page_number}/>
  </figure>)}
  <details open={!complete}><summary>Contract text</summary>
   {record.pages.map((page,index)=><section className="archive-source-page" key={index}>
    <p className="archive-source-text">{page}</p>
   </section>)}
  </details>
 </article>;
}

function SourceDocument({record,preview}){
 return <article ref={preview} className="contract-document-html" aria-label={record.title}>
  <div className="company-document-body archive-document-body">
   {record.preview&&<img className="archive-invoice-preview" src={record.preview} alt="Original document"/>}
   <details open={!record.preview}><summary>Source document text</summary>
    {record.pages.map((page,index)=><p key={index} className="archive-source-text">{page}</p>)}
   </details>
  </div>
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

export default function BusinessDocumentArchive({kind,request,readOnly,onPrepareEstimate,estimates=[]}){
 const [data,setData]=useState(null),[query,setQuery]=useState(''),[record,setRecord]=useState(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(null),[revision,reload]=useState(0);
 const preview=useRef(null),active=useRef(0);
 const [layoutFile,setLayoutFile]=useState(null);
 useEffect(()=>{
  let live=true;
  request('businessDocumentArchive',{kind,action:'list'},'POST').then(result=>{if(live)setData(result);})
   .catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[kind,request,revision]);
 async function open(id){
  const token=++active.current;
  setError('');setRecord(null);
  try{
   const result=await request('businessDocumentArchive',{kind,action:'read',id},'POST');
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
   if(manifest.kind!==kind||!Array.isArray(manifest.documents)||!manifest.documents.length)throw Error('Choose the matching document import file.');
   setPending(manifest.documents);
  }catch(error){setError(error.message);}
 }
 async function upload(){
  if(busy||!pending)return;
  setBusy(true);setError('');setNotice('');
  let imported=0,duplicates=0;
  try{
   // Small batches bound request size and allow the same file to be safely retried.
   for(let index=0;index<pending.length;index+=3){
    const result=await request('businessDocumentArchive',{kind,action:'import',documents:pending.slice(index,index+3)},'POST',60000);
    imported+=result.imported;duplicates+=result.duplicates;
   }
   setPending(null);
   setNotice(imported+' documents imported. '+duplicates+' already in the archive.');
  }catch(error){setNotice(imported+' documents imported so far.');setError(error.message);}
  finally{setBusy(false);reload(value=>value+1);}
 }
 async function uploadLayouts(){
  if(!layoutFile||busy)return;
  setBusy(true);setError('');setNotice('');
  let saved=0;
  try{
   const layouts=JSON.parse(await layoutFile.text());
   if(!Array.isArray(layouts)||!layouts.length)throw Error('Choose a contract layout import file.');
   for(let index=0;index<layouts.length;index+=12){
    const result=await request('businessDocumentArchive',{kind,action:'attachLayouts',layouts:layouts.slice(index,index+12)},'POST',45000);
    saved+=result.saved;
    setNotice(saved+' contract pages saved.');
   }
   setLayoutFile(null);
   if(record)await open(record.id);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const estimate=kind==='invoice'&&record?importedEstimate(record):null;
 const savedEstimate=record&&estimates.some(row=>row.sourceArchiveId===record.id);
 const shown=(data?.documents||[]).filter(doc=>[doc.title,doc.reference,...doc.sources].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));
 return <section className="business-document-archive" aria-label={kind==='contract'?'Contract documents':'Imported estimates'}>
  <div className="business-document-tools">
   <label>Find document <input type="search" value={query} onChange={event=>setQuery(event.target.value)}/></label>
   {!readOnly&&data?.canUpload&&<label>Upload {kind} import <input type="file" accept=".json,application/json" disabled={busy} onChange={readFile}/></label>}
   {kind==='contract'&&!readOnly&&data?.canUpload&&<label>Upload contract page layouts <input type="file" accept=".json,application/json" disabled={busy} onChange={event=>{setLayoutFile(event.target.files[0]||null);event.target.value='';}}/></label>}
   {kind==='contract'&&layoutFile&&<button type="button" disabled={busy} onClick={uploadLayouts}>Save page layouts</button>}
   <button type="button" onClick={()=>reload(value=>value+1)} disabled={busy}>Refresh</button>
  </div>
  {pending&&<div className="business-document-tools">
   <p>{pending.length} {kind} documents ready to upload.</p>
   <button type="button" onClick={upload} disabled={busy}>{busy?'Uploading…':'Upload documents'}</button>
   <button type="button" onClick={()=>setPending(null)} disabled={busy}>Cancel</button>
  </div>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {data&&<div className="business-document-list">
   {shown.length?shown.map(doc=><button type="button" key={doc.id} onClick={()=>open(doc.id)} aria-pressed={record?.id===doc.id}>
    <strong>{doc.title}</strong><small>{[doc.reference,doc.date].filter(Boolean).join(' · ')}</small>
   </button>):<p>No documents found.</p>}
  </div>}
  {record&&<>
   <div className="business-document-tools">
    <button type="button" onClick={()=>{
      if(kind==='contract')downloadContract(preview.current,record.title);
      else if(estimate?.outgoing&&estimate.usable)downloadPagesInvoice(preview.current,record.title).catch(error=>setError(error.message));
      else downloadContract(preview.current,record.title);
    }}>Download HTML</button>
    {estimate?.outgoing&&onPrepareEstimate&&!readOnly&&<button type="button" onClick={()=>onPrepareEstimate(record,estimate)}>
      {savedEstimate?'Open estimate':'Prepare estimate'}
    </button>}
    <button type="button" onClick={()=>setRecord(null)}>Close</button>
   </div>
   <details><summary>Source files</summary><ul>{record.sources.map(path=><li key={path}>{path}</li>)}</ul></details>
   {kind==='contract'?<ContractDocument record={record} preview={preview}/>:
     estimate?.outgoing&&estimate.usable?<PagesInvoice invoice={{...estimate,hideSignature:true}} printRef={preview}/>:
     <SourceDocument record={record} preview={preview}/>}
   {estimate?.outgoing&&!estimate.usable&&<p>Review the source and enter the billing details to prepare the estimate.</p>}
  </>}
 </section>;
}
