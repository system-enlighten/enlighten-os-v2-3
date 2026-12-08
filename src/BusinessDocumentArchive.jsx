import React,{useEffect,useRef,useState} from 'react';
import {CompanyDocument,downloadCompanyDocument} from './CompanyDocuments.jsx';
import './BusinessDocumentArchive.css';
import {archivedInvoice} from './archived-invoice.mjs';

function InvoiceContents({invoice}){
 return <>
  <div className="archive-invoice-party"><div><strong>To</strong><p className="archive-source-text">{invoice.recipient.join('\n')}</p></div>
   <p className="archive-source-text">{invoice.issuer.join('\n')}</p></div>
  <table className="archive-invoice-lines"><thead><tr>{['Description of Services','SAC Code','Unit','Qty','Unit Rate','Total Amount'].map(label=>
   <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>
   {invoice.items.map((item,index)=><tr key={index}><td className="archive-source-text">{item.description}</td>
    <td>{item.sac}</td><td>{item.unit}</td><td>{item.qty}</td><td>₹{item.rate}</td><td>₹{item.amount}</td></tr>)}
  </tbody></table>
  <p className="archive-document-totals">{invoice.totals.join('\n')}</p>
  <p className="archive-source-text">{invoice.notes.join('\n')}</p>
 </>;
}

function ArchivedDocument({record,kind,preview}){
 const invoice=kind==='invoice'&&record.pages.length===1&&!record.preview?archivedInvoice(record.pages[0]):null;
 const title=kind==='contract'?'PROJECT CONTRACT DOCUMENT':invoice?.invoiceTitle.toUpperCase()||
   (/pro.?forma|performa/i.test(record.pages[0]?.split('\n')[0])?'PRO FORMA INVOICE':'INVOICE');
 return <CompanyDocument ref={preview} kind="archive" title={title} date={record.date}>
  <div className="company-document-body archive-document-body">
   <h3>{record.title}</h3>
   {record.reference&&<p>{record.reference}</p>}
   {record.preview?<><img className="archive-invoice-preview" src={record.preview} alt={'Original invoice layout for '+record.title}/>
    <details><summary>Invoice text</summary><p className="archive-source-text">{record.pages[0]}</p></details></>:invoice?<InvoiceContents invoice={invoice}/>:
    record.pages.map((page,index)=><section className="archive-source-page" key={index} aria-label={'Source page '+(index+1)}>
    {record.pages.length>1&&<p>Source page {index+1}</p>}
    <p className="archive-source-text">{page||'No text on this source page.'}</p>
   </section>)}
  </div>
 </CompanyDocument>;
}

export default function BusinessDocumentArchive({kind,request,readOnly}){
 const [data,setData]=useState(null),[query,setQuery]=useState(''),[record,setRecord]=useState(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(null),[revision,reload]=useState(0);
 const preview=useRef(null),active=useRef(0);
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
 const shown=(data?.documents||[]).filter(doc=>[doc.title,doc.reference,...doc.sources].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));
 return <section className="business-document-archive" aria-label={kind==='contract'?'Contract documents':'Imported HTML invoices'}>
  <div className="business-document-tools">
   <label>Find document <input type="search" value={query} onChange={event=>setQuery(event.target.value)}/></label>
   {!readOnly&&data?.canUpload&&<label>Upload {kind} import <input type="file" accept=".json,application/json" disabled={busy} onChange={readFile}/></label>}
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
    <button type="button" onClick={()=>downloadCompanyDocument(preview.current,record.title)}>Download HTML</button>
    <button type="button" onClick={()=>setRecord(null)}>Close</button>
   </div>
   <details><summary>Source files</summary><ul>{record.sources.map(path=><li key={path}>{path}</li>)}</ul></details>
   <ArchivedDocument record={record} kind={kind} preview={preview}/>
  </>}
 </section>;
}
