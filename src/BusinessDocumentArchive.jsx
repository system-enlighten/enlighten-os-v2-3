import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import leafMark from './ContractLeafMark.svg?raw';
import contractStyles from './BusinessDocumentArchive.css?raw';
import './BusinessDocumentArchive.css';

const labels={final:'Final contract',proceeded:'Project proceeded · final revision pending',proposal:'Proposal',unmatched:'Project link pending',
 'not-proceeded':'Did not proceed',conflict:'Outcome needs review',agreement:'Agreement',superseded:'Earlier revision'};
const revisionLabel=doc=>[doc.revision===null?'':'Rev '+doc.revision,doc.date,doc.reference].filter(Boolean).join(' · ');

const leafLogo='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(leafMark);

function ContractDocument({record,preview,images,fetchPage}){
 const design=record.design;
 useEffect(()=>{
  if(!record.artwork?.length||!preview.current)return;
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting)continue;
    observer.unobserve(entry.target);
    fetchPage(record.id,Number(entry.target.dataset.artworkPage)).catch(()=>{});
   }
  },{rootMargin:'450px'});
  preview.current.querySelectorAll('[data-artwork-page]').forEach(page=>observer.observe(page));
  return ()=>observer.disconnect();
 },[record,preview,fetchPage]);
 const artwork=new Map((record.artwork||[]).map(layer=>[layer.page,layer]));
 const fontCss=(design?.fonts||[]).map(font=>
  `@font-face{font-family:${font.id};src:url(${font.data}) format("opentype");font-display:block}`
 ).join('\n');
 return <article ref={preview} className="contract-document-html" aria-label={record.title}>
  {fontCss&&<style>{fontCss}</style>}
  {design?.pages.map(page=><figure key={page.number} data-artwork-page={artwork.has(page.number)?page.number:undefined}>
   <svg xmlns="http://www.w3.org/2000/svg" role="group" viewBox={`0 0 ${page.width} ${page.height}`} aria-label={'Contract page '+page.number}>
    {(images[page.number]||page.art)&&<image href={images[page.number]||page.art} width={page.width} height={page.height}/>}
    {images[page.number]&&artwork.get(page.number)?.logos.map(({x,y,width,height},index)=>
     <image key={'leaf-'+index} href={leafLogo} x={x} y={y} width={width} height={height} aria-label="House and leaf logo"/>)}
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

function printContractDocument(node,title){
 const frame=document.createElement('iframe');
 frame.title='Print contract';
 frame.style.cssText='position:fixed;width:1px;height:1px;right:0;bottom:0;border:0';
 return new Promise((resolve,reject)=>{
  frame.onload=async()=>{
   try{
    const page=frame.contentWindow;
    page.document.title=title;
    await page.document.fonts.ready;
    page.addEventListener('afterprint',()=>frame.remove(),{once:true});
    page.focus();
    page.print();
    resolve();
   }catch(error){frame.remove();reject(error);}
  };
  frame.srcdoc='<!doctype html><html lang="en"><head><meta charset="utf-8"><style>'+contractStyles+
   '</style></head><body class="contract-print">'+node.outerHTML+'</body></html>';
  document.body.append(frame);
 });
}

export default function BusinessDocumentArchive({request,readOnly}){
 const [data,setData]=useState(null),[query,setQuery]=useState(''),[record,setRecord]=useState(null);
 const [selectedId,select]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState(null),[revision,reload]=useState(0);
 const [layoutFile,setLayoutFile]=useState(null),[artworkFiles,setArtworkFiles]=useState([]);
 const [artImages,setArtImages]=useState({});
 const inFlight=useRef(new Map());
 const fetchPage=useCallback((id,page)=>{
  const key=id+':'+page;
  const cached=inFlight.current.get(key);
  if(cached)return cached;
  const load=request('businessDocumentArchive',{kind:'contract',action:'readArtwork',id,page},'POST')
   .then(({image})=>{setArtImages(current=>({...current,[key]:image}));return image;})
   .catch(error=>{inFlight.current.delete(key);throw error;});
  inFlight.current.set(key,load);
  return load;
 },[request]);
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
  inFlight.current.clear();setArtImages({});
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

 async function uploadArtwork(){
  if(!artworkFiles.length||busy)return;
  setBusy(true);setError('');setNotice('');
  let saved=0;
  try{
   for(const file of artworkFiles){
    const items=JSON.parse(await file.text());
    if(!Array.isArray(items)||!items.length)throw Error('Choose a contract artwork import file.');
    for(let i=0;i<items.length;i+=3){
     const results=await Promise.allSettled(items.slice(i,i+3).map(item=>
      request('businessDocumentArchive',{...item,kind:'contract',action:'attachArtwork'},'POST',45000)));
     const failed=results.find(result=>result.status==='rejected');
     saved+=results.filter(result=>result.status==='fulfilled').length;
     setNotice(saved+' contract pages updated.');
     if(failed)throw failed.reason;
    }
   }
   setArtworkFiles([]);
   if(record)await open(record.id);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function printContract(){
  if(!record||!preview.current)return;
  setBusy(true);setError('');
  try{
   const copy=preview.current.cloneNode(true);
   const layers=record.artwork||[];
   for(let i=0;i<layers.length;i+=3){
    await Promise.all(layers.slice(i,i+3).map(async({page,logos})=>{
     const image=await fetchPage(record.id,page);
     const svg=copy.querySelector('[data-artwork-page="'+page+'"] svg');
     if(!svg)return;
     const background=svg.querySelector('image');
     if(background)background.setAttribute('href',image);
     else{
      const node=document.createElementNS('http://www.w3.org/2000/svg','image');
      const design=record.design.pages.find(item=>item.number===page);
      for(const [key,value] of Object.entries({href:image,width:design.width,height:design.height}))node.setAttribute(key,value);
      svg.prepend(node);
     }
     svg.querySelectorAll('[aria-label="House and leaf logo"]').forEach(node=>node.remove());
     for(const bounds of logos){
      const node=document.createElementNS('http://www.w3.org/2000/svg','image');
      for(const [key,value] of Object.entries({...bounds,href:leafLogo,'aria-label':'House and leaf logo'}))node.setAttribute(key,value);
      svg.append(node);
     }
    }));
   }
   await printContractDocument(copy,record.title);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const images=record?Object.fromEntries((record.artwork||[]).map(({page})=>[page,artImages[record.id+':'+page]])):{};
 const group=data?.groups?.find(item=>item.id===groupId);
 const picked=group?.revisions.find(doc=>doc.id===selectedId);
 const search=query.trim().toLowerCase();
 const shown=(data?.groups||[]).filter(item=>(filter==='all'||item.outcome===filter)&&
  [item.title,item.projectCode,...item.revisions.flatMap(doc=>[doc.title,doc.reference,...doc.sources])].some(value=>value.toLowerCase().includes(search)));
 function startReview(linkOnly){
  setError('');setNotice('');
  setReview({
   linkOnly,projectId:picked.review?.project_id||group.projectId,
   outcome:picked.review?.outcome||'proposal',note:picked.review?.note||''
  });
 }
 function sendMail(){
  const subject=[picked?.reference,group?.title].filter(Boolean).join(' · ')||record.title;
  const query=new URLSearchParams({subject:'Contract · '+subject,body:'Hello,\n\nPlease find the contract attached.\n\nThank you,\nEnlighten Designs'});
  window.location.href='mailto:?'+query.toString().replaceAll('+','%20');
  setNotice('Attach the PDF saved using Print / Save as PDF before sending.');
 }
 function openGroup(item){
  setGroupId(item.id);
  open(item.activeId);
 }
 async function saveReview(event){
  event.preventDefault();
  if(busy||!picked)return;
  setBusy(true);setError('');setNotice('');
  try{
   const {linkOnly,projectId,outcome,note}=review;
   await request('businessDocumentArchive',{kind:'contract',action:'review',id:picked.id,version:picked.review?.version||'',projectId,outcome,note},'POST');
   const result=await request('businessDocumentArchive',{kind:'contract',action:'list'},'POST');
   setData(result);
   setGroupId(result.groups.find(item=>item.revisions.some(doc=>doc.id===picked.id))?.id||'');
   setReview(null);
   setNotice(linkOnly?'Project linked.':'Contract review saved.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 return <section className="business-document-archive" aria-label="Contract documents">
  {!readOnly&&data?.canUpload&&<details className="contract-import-controls"><summary>Import contracts</summary>
   <div className="business-document-tools">
    <label>Upload contract import <input type="file" accept=".json,application/json" disabled={busy} onChange={readFile}/></label>
    <label>Upload contract HTML designs <input type="file" accept=".json,application/json" disabled={busy} onChange={event=>{setLayoutFile(event.target.files[0]||null);event.target.value='';}}/></label>
    {layoutFile&&<button type="button" disabled={busy} onClick={uploadLayouts}>Save HTML designs</button>}
    <label>Upload high-resolution artwork <input type="file" accept=".json,application/json" multiple disabled={busy}
     onChange={event=>{setArtworkFiles(Array.from(event.target.files));event.target.value='';}}/></label>
    {artworkFiles.length>0&&<button type="button" disabled={busy} onClick={uploadArtwork}>Save artwork ({artworkFiles.length} files)</button>}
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
       disabled={busy} onClick={()=>openGroup(item)} aria-current={groupId===item.id?'true':undefined}>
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
      <div><dt>Project</dt><dd>{group.title}</dd><small>{group.projectCode}</small>
       {!readOnly&&picked&&<button type="button" className="contract-link-action" disabled={busy||!data?.canReview}
        title={!data?.canReview?'Project linking is unavailable in this environment.':undefined}
        onClick={()=>startReview(true)}>{group.projectId?'Change project':'Link project'}</button>}</div>
      <div><dt>Document</dt><dd>{picked?.reference}</dd><small>{picked?.date}</small></div>
      <div><dt>Status</dt><dd>{labels[group.outcome]}</dd><small>{group.evidence.join(' · ')}</small>
       {!readOnly&&data?.canReview&&!group.isAgreement&&picked&&<button type="button" className="contract-link-action"
        disabled={busy} onClick={()=>startReview(false)}>Review revision</button>}</div>
     </dl></header>
     <nav className="invoice-toolbar" aria-label="Contract actions">
      {group.revisions.length>1&&<label>Revision <select aria-label="Contract revision" disabled={busy} value={selectedId} onChange={event=>open(event.target.value)}>
       {group.revisions.map(doc=><option value={doc.id} key={doc.id}>{[revisionLabel(doc),labels[doc.status]].filter(Boolean).join(' · ')}</option>)}
      </select></label>}
      <button type="button" disabled={!record||busy} onClick={printContract}>Print / Save as PDF</button>
      <button type="button" disabled={!record||busy} onClick={sendMail}>Send mail</button>
     </nav>
     {!!picked?.review?.note&&!review&&<p className="invoice-action-message">{picked.review.note}</p>}
     {review&&<form className="accounts-form contract-review-form" onSubmit={saveReview}>
      <label>Project<select required={review.linkOnly||review.outcome==='final'} value={review.projectId} onChange={event=>setReview({...review,projectId:event.target.value})}>
       <option value="">{review.linkOnly?'Choose a project':'Project link pending'}</option>
       {data.projects.map(project=><option value={project.id} key={project.id}>{[project.code,project.name].filter(Boolean).join(' · ')}</option>)}
      </select></label>
      {!review.linkOnly&&<><label>Outcome<select value={review.outcome} onChange={event=>setReview({...review,outcome:event.target.value})}>
       <option value="proposal">Proposal</option><option value="final">Final contract</option><option value="not-proceeded">Did not proceed</option>
      </select></label>
      <label>Evidence or decision note<textarea required={review.outcome!=='proposal'} maxLength={1000} value={review.note}
       onChange={event=>setReview({...review,note:event.target.value})}/></label></>}
      <div className="business-document-tools"><button disabled={busy}>{review.linkOnly?'Save link':'Save review'}</button><button type="button" onClick={()=>setReview(null)}>Cancel</button></div>
     </form>}
    </>}
    <div className="contract-preview-scroll invoice-live" ref={pane}>
     {record?<div className="invoice-paper-pane"><ContractDocument record={record} preview={preview} images={images} fetchPage={fetchPage}/></div>:
      selectedId&&!error?<p role="status">Loading contract…</p>:<p>Select a project or proposal to preview its contract documents.</p>}
    </div>
   </section>
  </div>
 </section>;
}
