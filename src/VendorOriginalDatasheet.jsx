import React,{useEffect,useRef,useState} from 'react';
import {openArtwork} from './catalogue-graphics.mjs';

const allowedTypes=['application/pdf','image/png','image/jpeg','image/webp'];
const maximumSize=3*1024*1024;
export const isCroppableDatasheet=file=>Boolean(file?.size&&file.size<=maximumSize&&
 (allowedTypes.includes(file.type)||/\.(pdf|png|jpe?g|webp)$/i.test(file.name)));

function position(event){
 const rect=event.currentTarget.getBoundingClientRect();
 const fraction=value=>Math.min(1,Math.max(0,value));
 return {x:fraction((event.clientX-rect.left)/rect.width),y:fraction((event.clientY-rect.top)/rect.height)};
}
function bounds(a,b){
 return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
}

export default function VendorOriginalDatasheet({link,loadOriginal,onCrop,onSourceLoaded,onLocalSource,onRemoveSource,sourceLabel,disabled,initialFile,lockedTarget,cropHeading,onClose,autoOpen=false}){
 const [file,setFile]=useState(initialFile||null),[art,setArt]=useState(null),[page,setPage]=useState(1);
 const [rendered,setRendered]=useState(null),[error,setError]=useState(''),[opening,setOpening]=useState(false);
 const [selection,setSelection]=useState(null),[busy,setBusy]=useState(false);
 const attachOnly=!lockedTarget&&!autoOpen;
 const [retrySource,setRetrySource]=useState(null),[sourceStatus,setSourceStatus]=useState(''),[sourceError,setSourceError]=useState('');
 const start=useRef(null),canvasHost=useRef(null),sourceRun=useRef(0);
 useEffect(()=>()=>{sourceRun.current++;},[]);
 useEffect(()=>{
  if(!file||attachOnly)return;
  let live=true,opened;
  setArt(null);
  openArtwork(file).then(result=>{
   opened=result;
   if(live){setArt(result);setPage(1);}
   else void result.close().catch(()=>{});
  }).catch(()=>{if(live)setError('Could not render the datasheet. Choose an unlocked PDF or supported image.');});
  return ()=>{live=false;if(opened)void opened.close().catch(()=>{});};
 },[file,attachOnly]);
 useEffect(()=>{
  if(!art)return;
  let live=true;
  setSelection(null);
  setRendered(null);
  art.render(page,2000).then(async canvas=>{
   const text=lockedTarget?'':await art.text?.(page).catch(()=> '')||'';
   if(live)setRendered({canvas,text,page,art});
  }).catch(()=>{if(live)setError('Could not load this page.');});
  return ()=>{live=false;};
 },[art,page,lockedTarget]);
 const current=rendered?.page===page&&rendered.art===art?rendered:null;
 useEffect(()=>{
  if(current)canvasHost.current?.replaceChildren(current.canvas);
 },[current]);
 function chooseFile(next){
  setError('');
  if(!isCroppableDatasheet(next)){
   setError('Choose a nonempty PDF, JPEG, PNG, or WebP up to 3 MB.');
   return false;
  }
  if(next!==file){setSelection(null);setArt(null);setRendered(null);setFile(next);}
  onSourceLoaded?.(next);
  return true;
 }
 async function saveLocal(next){
  if(!onLocalSource)return;
  setSourceError('');
  setSourceStatus('');
  setRetrySource(null);
  try{
   await onLocalSource(next);
   setSourceStatus('Studio datasheet saved with this offer.');
  }catch(error){
   setRetrySource(next);
   setSourceError(error.message||'Could not save the Studio datasheet.');
  }
 }
 async function openSource(){
  const run=++sourceRun.current;
  setOpening(true);setError('');
  try{
   let source;
   try{
    const {name,mimeType,base64}=await loadOriginal();
    source=new File([Uint8Array.from(atob(base64),character=>character.charCodeAt(0))],name,{type:mimeType});
   }catch(error){
    if(!link||new URL(link).hostname==='drive.google.com')throw error;
    const response=await fetch(link,{credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!response.ok||!allowedTypes.includes(response.headers.get('content-type')?.split(';')[0]))throw error;
    const blob=await response.blob();
    source=new File([blob],blob.type==='application/pdf'?'original.pdf':'original',{type:blob.type});
   }
   if(run!==sourceRun.current)return;
   if(!allowedTypes.includes(source.type)){
    setError('Open this spreadsheet in a new tab. The crop tool supports PDFs and images.');
    return;
   }
   chooseFile(source);
  }catch{
   if(run===sourceRun.current)setError('Could not load the source file.');
  }finally{if(run===sourceRun.current)setOpening(false);}
 }
 useEffect(()=>{
  if(autoOpen&&!initialFile&&link)void openSource();
 },[]);
 async function applyCrop(){
  if(!current||!selection||busy)return;
  const canvas=current.canvas;
  const {x,y,width,height}=selection;
  const left=Math.floor(x*canvas.width),top=Math.floor(y*canvas.height);
  const w=Math.ceil((x+width)*canvas.width)-left,h=Math.ceil((y+height)*canvas.height)-top;
  if(w<5||h<5)return;
  setBusy(true);setError('');
  try{
   const crop=document.createElement('canvas');
   const scale=Math.min(1,1600/Math.max(w,h));
   crop.width=Math.ceil(w*scale);crop.height=Math.ceil(h*scale);
   crop.getContext('2d').drawImage(canvas,left,top,w,h,0,0,crop.width,crop.height);
   const blob=await new Promise(resolve=>crop.toBlob(resolve,'image/jpeg',.94));
   if(!blob)throw Error('Could not create this crop.');
   onCrop(lockedTarget,new File([blob],'datasheet-'+lockedTarget+'.jpg',{type:'image/jpeg'}));
   setSelection(null);
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const localLabel=lockedTarget?'Choose local copy':link?'Replace source file':'Attach source file';
 const localPicker=(onLocalSource||lockedTarget)&&<label className="vendor-original-file">{localLabel}
  <input type="file" aria-label={localLabel} accept=".pdf,.png,.jpg,.jpeg,.webp"
   disabled={disabled||opening} onChange={event=>{
    const element=event.currentTarget;
    const selected=element.files?.[0];
    element.value='';
    if(selected&&chooseFile(selected))void saveLocal(selected);
   }}/></label>;
 const sourceMessages=<>
  {sourceError&&<p role="alert">{sourceError} {retrySource&&<button type="button" disabled={disabled}
   onClick={()=>saveLocal(retrySource)}>Retry saving source</button>}</p>}
  {sourceStatus&&attachOnly&&<p role="status">{sourceStatus}</p>}
 </>;
 if(attachOnly)return <section className="vendor-original-datasheet vendor-source-settings" aria-label="Datasheet source">
  <strong>Source file</strong>
  {link&&<a href={link} target="_blank" rel="noreferrer">{sourceLabel||'Vendor source file'}</a>}
  {localPicker}
  {onRemoveSource&&<button type="button" disabled={disabled} onClick={()=>{
   setSourceStatus('');setSourceError('');setRetrySource(null);onRemoveSource();
  }}>Remove Studio file</button>}
  {error&&<p role="alert">{error}</p>}
  {sourceMessages}
 </section>;
 return <section className={`vendor-original-datasheet${lockedTarget?' vendor-crop-workspace':''}`}
   aria-label={sourceLabel||'Datasheet source'}>
  <div className="vendor-original-actions vendor-datasheet-toolbar">
   {lockedTarget?cropHeading:<strong>{sourceLabel||'Vendor source file'}</strong>}
   {opening&&<span role="status">Loading source…</span>}
   {art?.pages>1&&<div className="vendor-crop-pagination">
    <button type="button" aria-label="Previous page" disabled={page<=1||busy} onClick={()=>setPage(page-1)}>‹</button>
    <span>Page {page} of {art.pages}</span>
    <button type="button" aria-label="Next page" disabled={page>=art.pages||busy} onClick={()=>setPage(page+1)}>›</button>
   </div>}
   {!lockedTarget&&link&&<a href={link} target="_blank" rel="noreferrer">Open in new tab</a>}
   {lockedTarget&&<div className="vendor-crop-controls">
    <button type="button" disabled={disabled||busy} onClick={onClose}>Cancel</button>
    <button type="button" className="technical-primary-action" disabled={!selection||!current||disabled||busy} onClick={applyCrop}>Use crop</button>
   </div>}
  </div>
  {error&&<div className="vendor-crop-message">
   <p role="alert">{error}</p>
   {!art&&lockedTarget&&<div className="vendor-original-actions">
    {link&&<a href={link} target="_blank" rel="noreferrer">Open source file</a>}
    {localPicker}
   </div>}
  </div>}
  {sourceMessages}
  {current&&<>
   {lockedTarget&&<p className="vendor-crop-hint">Drag to select an area.</p>}
   <div className="vendor-original-artwork">
    <div ref={canvasHost}/>
    {lockedTarget&&<div className="vendor-original-crop" aria-label="Crop area" onPointerDown={event=>{
     if(event.button!==0||disabled||busy)return;
     start.current={id:event.pointerId,point:position(event)};
     event.currentTarget.setPointerCapture(event.pointerId);
     setSelection(null);
    }} onPointerMove={event=>{
     if(start.current?.id===event.pointerId)setSelection(bounds(start.current.point,position(event)));
    }} onPointerUp={event=>{
     if(start.current?.id!==event.pointerId)return;
     const box=bounds(start.current.point,position(event));
     start.current=null;
     setSelection(box.width*current.canvas.width>=5&&box.height*current.canvas.height>=5?box:null);
    }} onPointerCancel={()=>{start.current=null;setSelection(null);}} onLostPointerCapture={()=>{
     if(start.current){start.current=null;setSelection(null);}
    }}>
     {selection&&<span style={{left:selection.x*100+'%',top:selection.y*100+'%',width:selection.width*100+'%',height:selection.height*100+'%'}}/>}
    </div>}
   </div>
   {current.text&&<details><summary>Copy text from this page</summary><textarea aria-label="Original datasheet page text" rows={7} readOnly value={current.text}/></details>}
  </>}
 </section>;
}
