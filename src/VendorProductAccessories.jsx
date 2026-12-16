import React,{useEffect,useState} from 'react';
import ProductAssetImage from './ProductAssetImage.jsx';
import {accessoryDrawingId,accessoryImageId,accessoryUnits,identifyVendorAccessories,maxAccessories,normalizeVendorAccessories} from './vendor-product-accessories.mjs';

const imageTypes='image/png,image/jpeg,image/webp';
const imageExtension=/\.(png|jpe?g|webp)$/i;
const maxFileBytes=3*1024*1024;
const attachmentFields={imageUrl:'Accessory photo',drawingUrl:'Dimensions / cut-out drawing'};

function AccessoryDrawing({url,label,loadAsset,showPreview=false}){
 const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[preview,setPreview]=useState(null);
 useEffect(()=>{
  if(!showPreview||!loadAsset)return;
  let active=true;
  loadAsset(accessoryDrawingId(url)).then(file=>{if(active)setPreview({url,file});}).catch(()=>{});
  return ()=>{active=false;};
 },[showPreview,loadAsset,url]);
 const file=preview?.url===url?preview.file:null;
 if(!loadAsset||failed)return <a href={url} target="_blank" rel="noopener noreferrer">{label}</a>;
 async function download(){
  setBusy(true);
  try{
   const {base64,mimeType,name}=file||await loadAsset(accessoryDrawingId(url));
   const bytes=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
   const source=URL.createObjectURL(new Blob([bytes],{type:mimeType}));
   const link=document.createElement('a');
   link.href=source;
   link.download=name||label;
   document.body.append(link);
   link.click();
   link.remove();
   setTimeout(()=>URL.revokeObjectURL(source),30000);
  }catch{
   setFailed(true);
  }finally{
   setBusy(false);
  }
 }
 return <>
  {file&&/^image\/(png|jpeg|webp)$/.test(file.mimeType)&&<img className="vendor-accessory-image"
   src={`data:${file.mimeType};base64,${file.base64}`} alt={label}/>}
  <button type="button" disabled={busy} onClick={download}>{busy?'Loading drawing…':'Download '+label.toLowerCase()}</button>
 </>;
}

function AccessoryImage({file,url,name,loadImage}){
 const [preview,setPreview]=useState(''),[saved,setSaved]=useState(null);
 useEffect(()=>{
  if(!file)return;
  const objectUrl=URL.createObjectURL(file);
  setPreview(objectUrl);
  return ()=>URL.revokeObjectURL(objectUrl);
 },[file]);
 useEffect(()=>{
  if(file||!url||!loadImage)return;
  let active=true;
  loadImage(accessoryImageId(url)).then(({mimeType,base64})=>{
   if(active)setSaved({url,src:`data:${mimeType};base64,${base64}`});
  }).catch(()=>{if(active)setSaved({url,src:''});});
  return ()=>{active=false;};
 },[file,url,loadImage]);
 const alt=name||'Accessory image';
 if(!file&&loadImage&&saved?.url!==url)return <span aria-label="Image loading"/>;
 if(!file&&saved?.url===url&&saved?.src)return <img className="vendor-accessory-image" src={saved.src} alt={alt}/>;
 return file?(preview&&<img className="vendor-accessory-image" src={preview} alt={alt}/>):
  url?<ProductAssetImage className="vendor-accessory-image" src={url} alt={alt} loading="lazy"/>:null;
}

export function ProductAccessoryList({items=[],loadImage,showDrawingPreview=false}){
 if(!items.length)return null;
 return <div className="vendor-accessory-list">
  <strong>Accessories</strong>
  <ul>{items.map((item,index)=><li key={index}>
   {item.imageUrl&&<AccessoryImage url={item.imageUrl} name={item.name} loadImage={loadImage}/>}
   {[item.name,item.article,`${item.quantity} ${item.unit}`].filter(Boolean).join(' · ')}
   {item.drawingUrl&&<div><AccessoryDrawing label={attachmentFields.drawingUrl} url={item.drawingUrl} loadAsset={loadImage} showPreview={showDrawingPreview}/></div>}
  </li>)}</ul>
 </div>;
}

export default function VendorProductAccessories({items=[],onSave,onUploadAttachment,loadImage}){
 const [editor,setEditor]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const newAccessory=()=>({id:crypto.randomUUID(),name:'',article:'',quantity:1,unit:'pcs'});
 function start(){
  setError('');
  setEditor({original:items,draft:items.length?identifyVendorAccessories(items):[newAccessory()]});
 }
 function update(id,patch){
  setEditor(current=>({...current,draft:current.draft.map(item=>item.id===id?{...item,...patch}:item)}));
 }
 function changeAttachment(id,field,file){
  setEditor(current=>({...current,draft:current.draft.map(item=>item.id!==id?item:{
   ...item,files:{...item.files,[field]:file},uploaded:{...item.uploaded,[field]:''},...(!file?{[field]:''}:{})
  })}));
 }
 function chooseAttachment(id,field,event){
  const file=event.target.files?.[0];
  event.target.value='';
  if(!file)return;
  const isImage=field==='imageUrl';
  const extension=isImage?imageExtension:/\.(pdf|png|jpe?g|webp)$/i;
  const acceptedTypes=isImage?imageTypes:imageTypes+',application/pdf';
  const mime=file.type.toLowerCase().replace(/^image\/(jpg|pjpeg)$/,'image/jpeg');
  const acceptedMime=!mime||mime==='application/octet-stream'||acceptedTypes.split(',').includes(mime);
  if(!extension.test(file.name)||!acceptedMime||!file.size||file.size>maxFileBytes){
   setError(isImage?'Choose a PNG, JPEG or WebP image up to 3 MB.':'Choose a PDF, PNG, JPEG or WebP drawing up to 3 MB.');
   return;
  }
  setError('');
  changeAttachment(id,field,file);
 }
 async function save(event){
  event.preventDefault();
  if(busy)return;
  setError('');
  setBusy(true);
  try{
   const accessories=normalizeVendorAccessories(editor.draft.map(item=>({...item,quantity:Number(item.quantity)})));
   for(const [index,item] of editor.draft.entries()){
    const uploaded={...item.uploaded};
    for(const [field,file] of Object.entries(item.files||{})){
     if(!file)continue;
     const url=uploaded[field]||(await onUploadAttachment(file,field==='imageUrl')).url;
     if(!url)throw Error('The attachment upload returned no file.');
     const [updated]=normalizeVendorAccessories([{...accessories[index],[field]:url}]);
     accessories[index]=updated;
     uploaded[field]=url;
     update(item.id,{uploaded:{...uploaded}});
    }
   }
   await onSave(accessories,editor.original);
   setEditor(null);
  }catch(error){
   setError(error.message||'Could not save accessories.');
  }finally{setBusy(false);}
 }
 return <>
  <button type="button" aria-expanded={Boolean(editor)} onClick={start} disabled={Boolean(editor)}>Add accessories</button>
  {editor?<form className="vendor-accessory-editor" aria-label="Product accessories" onSubmit={save}>
   {editor.draft.map((item,index)=><fieldset key={item.id} disabled={busy}>
    <legend>Accessory {index+1}</legend>
    <label>Accessory name<input required maxLength={150} value={item.name} onChange={event=>update(item.id,{name:event.target.value})}/></label>
    <label>Catalogue number (optional)<input maxLength={150} value={item.article} onChange={event=>update(item.id,{article:event.target.value})}/></label>
    <label>Quantity<input type="number" required min="0" max="1000000" step="any" value={item.quantity} onChange={event=>update(item.id,{quantity:event.target.value})}/></label>
    <label>Unit<select value={item.unit} onChange={event=>update(item.id,{unit:event.target.value})}>
     {Object.entries(accessoryUnits).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select></label>
    {onUploadAttachment&&<div className="vendor-accessory-attachments">{Object.entries(attachmentFields).map(([field,label])=>{
     const file=item.files?.[field],url=item[field],isImage=field==='imageUrl';
     return <div key={field}>
      <label className="vendor-accessory-upload">
       <span>{file||url?'Replace':'Upload'} {label}</span>
       <input type="file" accept={isImage?imageTypes:imageTypes+',application/pdf'}
        onChange={event=>chooseAttachment(item.id,field,event)}/>
      </label>
      {isImage&&(file||url)&&<AccessoryImage file={file} url={url} name={item.name} loadImage={loadImage}/>}
      {!isImage&&(file?<>
       {imageExtension.test(file.name)&&<AccessoryImage file={file} name={label}/>}
       <span>{file.name}</span>
      </>:url&&<AccessoryDrawing url={url} label={label} loadAsset={loadImage} showPreview/>)}
      {(file||url)&&<button type="button" onClick={()=>changeAttachment(item.id,field,undefined)}>Remove {isImage?'photo':'drawing'}</button>}
     </div>;
    })}</div>}
    <button type="button" onClick={()=>setEditor(current=>({...current,draft:current.draft.filter(row=>row.id!==item.id)}))}>Remove accessory</button>
   </fieldset>)}
   {error&&<p role="alert">{error}</p>}
   <button type="button" disabled={busy||editor.draft.length>=maxAccessories} onClick={()=>setEditor(current=>({...current,draft:[...current.draft,newAccessory()]}))}>Add another accessory</button>
   <button type="submit" disabled={busy}>{busy?'Saving…':'Save accessories'}</button>
   <button type="button" disabled={busy} onClick={()=>setEditor(null)}>Cancel</button>
  </form>:null}
 </>;
}
