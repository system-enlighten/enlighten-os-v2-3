import React,{useEffect,useRef,useState} from 'react';
import {openArtwork} from './catalogue-graphics.mjs';

const destinations=[
 ['imageUrl','Product photo'],
 ['diagramUrl','Dimension diagram'],
 ['photometricUrl','Optical diagram'],
 ['symbolsUrl','Certifications / symbols'],
];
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

export default function VendorOriginalDatasheet({link,loadOriginal,onCrop,onSourceLoaded,onLocalSource,sourceLabel,disabled,initialFile,lockedTarget,autoOpen=false}){
 const [file,setFile]=useState(initialFile||null),[art,setArt]=useState(null),[page,setPage]=useState(1);
 const [rendered,setRendered]=useState(null),[error,setError]=useState(''),[opening,setOpening]=useState(false);
 const [target,setTarget]=useState(destinations[0][0]),[selection,setSelection]=useState(null),[busy,setBusy]=useState(false);
 const [cropStatus,setCropStatus]=useState('');
 const [retrySource,setRetrySource]=useState(null),[sourceStatus,setSourceStatus]=useState(''),[sourceError,setSourceError]=useState('');
 const start=useRef(null),canvasHost=useRef(null),sourceRun=useRef(0);
 useEffect(()=>()=>{sourceRun.current++;},[]);
 useEffect(()=>{
  if(!file)return;
  let live=true,opened;
  setArt(null);
  openArtwork(file).then(result=>{
   opened=result;
   if(live){setArt(result);setPage(1);}
   else void result.close().catch(()=>{});
  }).catch(()=>{if(live)setError('Could not render the datasheet. Choose an unlocked PDF or supported image.');});
  return ()=>{live=false;if(opened)void opened.close().catch(()=>{});};
 },[file]);
 useEffect(()=>{
  if(!art)return;
  let live=true;
  setSelection(null);
  setRendered(null);
  art.render(page,2000).then(async canvas=>{
   const text=await art.text?.(page).catch(()=> '')||'';
   if(live)setRendered({canvas,text,page,art});
  }).catch(()=>{if(live)setError('Could not load this page.');});
  return ()=>{live=false;};
 },[art,page]);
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
   if(run===sourceRun.current)setError('This original could not be loaded in the editor. Open the original link and choose a downloaded copy to crop.');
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
   const destination=lockedTarget||target;
   onCrop(destination,new File([blob],'datasheet-'+destination+'.jpg',{type:'image/jpeg'}));
   setSelection(null);
   if(!lockedTarget)setCropStatus(destinations.find(([key])=>key===target)[1]+' added to the draft. Save the product to apply it.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 return <section className="vendor-original-datasheet" aria-label={sourceLabel||'Original manufacturer datasheet'}>
  {!lockedTarget&&<h3>{sourceLabel||'Original manufacturer datasheet'}</h3>}
  <div className="vendor-original-actions">
   {link&&<button type="button" disabled={disabled||opening} onClick={openSource}>{opening?'Opening…':onCrop?'Load datasheet for cropping':'Load datasheet'}</button>}
   {link&&<a href={link} target="_blank" rel="noreferrer">Open file in new tab</a>}
   {onCrop&&<label className="vendor-original-file">Choose a local copy <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" disabled={disabled||opening} onChange={event=>{
    const element=event.currentTarget;
    const selected=element.files?.[0];
    element.value='';
    if(selected&&chooseFile(selected))void saveLocal(selected);
   }}/></label>}
  </div>
  {!link&&!file&&<p>No original datasheet was saved with this offer. Choose a copy if you have one.</p>}
  {error&&<p role="alert">{error}</p>}
  {sourceError&&<p role="alert">{sourceError} {retrySource&&<button type="button" disabled={disabled}
   onClick={()=>saveLocal(retrySource)}>Retry saving datasheet</button>}</p>}
  {sourceStatus&&<p role="status">{sourceStatus}</p>}
  {cropStatus&&<p role="status">{cropStatus}</p>}
  {file&&<p>{file.name}</p>}
  {art&&<div className="vendor-original-actions">
   {art.pages>1&&<>
    <button type="button" disabled={page<=1||busy} onClick={()=>setPage(page-1)}>Previous page</button>
    <span>Page {page} of {art.pages}</span>
    <button type="button" disabled={page>=art.pages||busy} onClick={()=>setPage(page+1)}>Next page</button>
   </>}
   {onCrop&&!lockedTarget&&<label>Add crop to <select value={target} onChange={event=>setTarget(event.target.value)}>
    {destinations.map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select></label>}
   {onCrop&&<button type="button" disabled={!selection||!current||disabled||busy} onClick={applyCrop}>Add crop</button>}
  </div>}
  {current&&<>
   {onCrop&&<p>Drag a box around the image or diagram you want to use.</p>}
   <div className="vendor-original-artwork">
    <div ref={canvasHost}/>
    {onCrop&&<div className="vendor-original-crop" aria-label="Crop area" onPointerDown={event=>{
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
