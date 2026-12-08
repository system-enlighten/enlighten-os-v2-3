import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import contractStyles from './BusinessDocumentArchive.css?raw';
import './BusinessDocumentArchive.css';

const labels={final:'Final contract',proceeded:'Project proceeded · final revision pending',proposal:'Proposal',unmatched:'Project link pending',
 'not-proceeded':'Did not proceed',conflict:'Outcome needs review',agreement:'Agreement',superseded:'Earlier revision'};
const revisionLabel=doc=>[doc.revision===null?'':'Rev '+doc.revision,doc.date,doc.reference].filter(Boolean).join(' · ');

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
 const [filter,setFilter]=useState('all'),[groupId,setGroupId]=useState(''),[review,setReview]=useState(null);
 const preview=useRef(null),pane=useRef(null),active=useRef(0);
 useEffect(()=>{
  let live=true;
  request('businessDocumentArchive',{kind:'contract',action:'list'},'POST').then(result=>{if(live)setData(result);})
   .catch(error=>{if(live)setError(error.message);});
  return()=>{live=false;};
 },[request,revision]);
 useLayoutEffect(()=>{if(pane.current)pane.current.scrollTop=0;},[record?.id]);
 async function open(id){
  setReview(null);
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

 const group=data?.groups?.find(item=>item.id===groupId);
 const picked=group?.revisions.find(doc=>doc.id===selectedId);
 const search=query.trim().toLowerCase();
 const shown=(data?.groups||[]).filter(item=>(filter==='all'||item.outcome===filter)&&
  [item.title,item.projectCode,...item.revisions.flatMap(doc=>[doc.title,doc.reference,...doc.sources])].some(value=>value.toLowerCase().includes(search)));
 function openGroup(item){
  setGroupId(item.id);
  open(item.activeId);
 }
 async function saveReview(event){
  event.preventDefault();
  if(busy||!picked)return;
  setBusy(true);setError('');setNotice('');
  try{
   await request('businessDocumentArchive',{kind:'contract',action:'review',id:picked.id,version:picked.review?.version||'',...review},'POST');
   const result=await request('businessDocumentArchive',{kind:'contract',action:'list'},'POST');
   setData(result);
   setGroupId(result.groups.find(item=>item.revisions.some(doc=>doc.id===picked.id))?.id||'');
   setReview(null);
   setNotice('Contract review saved.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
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
    <header><h2>Contract register</h2><button type="button" onClick={()=>reload(value=>value+1)} disabled={busy}>Refresh</button></header>
    <input type="search" className="invoice-search" placeholder="Search by project or reference…" aria-label="Search contracts" value={query} onChange={event=>setQuery(event.target.value)}/>
    <select className="invoice-search contract-status-filter" aria-label="Filter contract status" value={filter} onChange={event=>setFilter(event.target.value)}>
     <option value="all">All statuses</option>
     {Object.entries(labels).filter(([key])=>key!=='superseded').map(([key,label])=><option value={key} key={key}>{label}</option>)}
    </select>
    <div className="contract-register-list">
     {shown.map(item=><button className="invoice-list-row" type="button" key={item.id}
       onClick={()=>openGroup(item)} aria-current={groupId===item.id?'true':undefined}>
      <strong>{item.title}</strong>
      <span>{[item.projectCode,item.date,item.revisions.length>1?item.revisions.length+' revisions':''].filter(Boolean).join(' · ')}</span>
      <small>{labels[item.outcome]}</small>
     </button>)}
     {data&&!shown.length&&<p>No matching contracts.</p>}
    </div>
   </aside>
   <section className="invoice-detail contract-preview" aria-label="Live contract preview">
    {group&&<>
     <header className="invoice-detail-heading"><dl className="invoice-header-summary">
      <div><dt>Project</dt><dd>{group.title}</dd><small>{group.projectCode}</small></div>
      <div><dt>Document</dt><dd>{picked?.reference}</dd><small>{picked?.date}</small></div>
      <div><dt>Status</dt><dd>{labels[group.outcome]}</dd><small>{group.evidence.join(' · ')}</small></div>
     </dl></header>
     <nav className="invoice-toolbar" aria-label="Contract actions">
      {group.revisions.length>1&&<label>Revision <select aria-label="Contract revision" value={selectedId} onChange={event=>open(event.target.value)}>
       {group.revisions.map(doc=><option value={doc.id} key={doc.id}>{[revisionLabel(doc),labels[doc.status]].filter(Boolean).join(' · ')}</option>)}
      </select></label>}
      <button type="button" disabled={!record} onClick={()=>downloadContract(preview.current,record.title)}>Download HTML</button>
      {!readOnly&&data?.canReview&&!group.isAgreement&&picked&&<button type="button" disabled={busy} onClick={()=>setReview({
       projectId:picked.review?.project_id||group.projectId,outcome:picked.review?.outcome||'proposal',note:picked.review?.note||''
      })}>Review revision</button>}
     </nav>
     {!!picked?.review?.note&&!review&&<p className="invoice-action-message">{picked.review.note}</p>}
     {review&&<form className="accounts-form contract-review-form" onSubmit={saveReview}>
      <label>Project<select required={review.outcome==='final'} value={review.projectId} onChange={event=>setReview({...review,projectId:event.target.value})}>
       <option value="">Project link pending</option>
       {data.projects.map(project=><option value={project.id} key={project.id}>{[project.code,project.name].filter(Boolean).join(' · ')}</option>)}
      </select></label>
      <label>Outcome<select value={review.outcome} onChange={event=>setReview({...review,outcome:event.target.value})}>
       <option value="proposal">Proposal</option><option value="final">Final contract</option><option value="not-proceeded">Did not proceed</option>
      </select></label>
      <label>Evidence or decision note<textarea required={review.outcome!=='proposal'} maxLength={1000} value={review.note}
       onChange={event=>setReview({...review,note:event.target.value})}/></label>
      <div className="business-document-tools"><button disabled={busy}>Save review</button><button type="button" onClick={()=>setReview(null)}>Cancel</button></div>
     </form>}
    </>}
    <div className="contract-preview-scroll invoice-live" ref={pane}>
     {record?<div className="invoice-paper-pane"><ContractDocument record={record} preview={preview}/></div>:
      selectedId&&!error?<p role="status">Loading contract…</p>:<p>Select a project or proposal to preview its contract documents.</p>}
    </div>
   </section>
  </div>
 </section>;
}
