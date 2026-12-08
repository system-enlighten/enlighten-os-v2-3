import {specificationBadges} from './specification-badges.mjs';
import linearDimensions from './spec-sheet-guides/linear-dimensions.png?inline';
import linearImage from './spec-sheet-guides/linear-image.png?inline';
import optical from './spec-sheet-guides/optical.png?inline';
import recessedDimensions from './spec-sheet-guides/recessed-dimensions.png?inline';
import recessedImage from './spec-sheet-guides/recessed-image.png?inline';
import symbols from './spec-sheet-guides/symbols.png?inline';
import SpecSheetSampleLink,{sampleSheetPath} from './SpecSheetSampleLink.jsx';
import SpecSheetAttachments,{specSheetAttachments,specSheetDocumentTypes} from './SpecSheetAttachments.jsx';
import ProductAssetImage from './ProductAssetImage.jsx';
import LinearApplicationPicker from './LinearApplicationPicker.jsx';
import React,{useId,useRef,useState} from 'react';
import {specSheetRows,productDimensions,productPower,productLifeYears,productBrightness,productOptics,specificationNotes} from './spec-sheet.mjs';
import './CatalogueSpecEditor.css';

const editorFields={
 shape:[['shape','Shape']],trim:[['trimColor','Trim color','detail'],['reflectorColor','Reflector color','detail']],
 dimensions:[['dimensions','Dimensions and recessing depth','detail',productDimensions]],
 mounting:[['mounting','Mounting','detail'],['aiming','Aiming','detail']],
 weight:[['weight','Weight','detail']],ip:[['ip','IP rating']],ik:[['ik','IK rating','detail']],
 cct:[['colour','CCT'],['r9','R9','detail']],optics:[['optics','Optics','detail',productOptics],['ugr','UGR','detail']],
 cri:[['cri','Minimum CRI']],sdcm:[['sdcm','MacAdam ellipse','detail']],
 brightness:[['brightness','Brightness','detail',productBrightness]],driver:[['driverType','Driver type','detail']],
 dimming:[['control','Dimming type']],voltage:[['voltage','I/O voltage range','detail']],
 electricalClass:[['electricalClass','Electrical class','detail']],
 temperature:[['ambient','Ambient temperature','detail'],['maximum','Maximum temperature','detail']],
 thd:[['thd','Maximum THD','detail'],['powerFactor','System power factor','detail']],
 energy:[['energy','Energy used','detail',productPower]],
 life:[['lifeRating','Life rating','detail'],['life','Rated life in hours']],
 lifeYears:[['lifeYears','Life based on 6 hours per day','detail',productLifeYears]]
};
const listKeys=new Set(['colour','control']);
const assets=[['imageUrl','Product image'],['diagramUrl','Dimensions / cut-out drawing'],['photometricUrl','Optical diagram'],['symbolsUrl','Certifications / symbols']];
const attachmentLinks=[...specSheetAttachments.map(([key,,label])=>[key,label]),['certificate','Certificate']];
const imageTypes='image/png,image/jpeg,image/webp';

const supplied=values=>Object.fromEntries(Object.entries(values||{}).filter(([,v])=>Array.isArray(v)?v.length:typeof v==='string'&&v.trim()));
function applyCatalogueCandidate(draft,candidate){
 const {specSheet,...fields}=candidate.specs||{};
 return {...draft,...supplied({brand:candidate.brand,family:candidate.family,model:candidate.specs?.article||candidate.model,imageUrl:candidate.imageUrl,brandLogoUrl:candidate.brandLogoUrl,notes:candidate.notes}),
  specs:{...draft.specs,...supplied(fields),specSheet:{...draft.specs?.specSheet,...supplied(specSheet)}}};
}

export function CatalogueSpecEditor(props){
 const [sheets,setSheets]=useState([]);
 const {product,saved}=props;
 function prepareSheets(candidates){
  const productArticle=product.specs?.article||product.model;
  let existingAvailable=saved;
  setSheets(candidates.map(candidate=>{
   const isExisting=existingAvailable&&candidate.brand?.trim().toLowerCase()===product.brand?.trim().toLowerCase()&&
    (candidate.specs?.article||candidate.model)?.trim().toLowerCase()===productArticle?.trim().toLowerCase();
   if(isExisting)existingAvailable=false;
   return {draft:applyCatalogueCandidate(isExisting?product:{id:'product-'+crypto.randomUUID()},candidate),saved:isExisting};
  }));
 }
 if(!sheets.length)return <CatalogueSpecForm {...props} onVariants={prepareSheets}/>;
 return <div className="catalogue-spec-option-sheets">{sheets.map(({draft,saved:sheetSaved},index)=><section key={draft.id} aria-label={[draft.brand,draft.model].filter(Boolean).join(' ')||'Catalogue option '+(index+1)}>
  <CatalogueSpecForm {...props} product={draft} saved={sheetSaved} onAi={undefined} chooseOption/>
 </section>)}</div>;
}

function CatalogueSpecForm({product,onSave,onCancel,onUpload,onAi,busy,saveError,linearChoices,fitting,context={},vendorSpecification=false,saved=false,onVariants,chooseOption=false}){
 const [draft,setDraft]=useState(()=>({...product,model:product.specs?.article||product.model})),[loading,setLoading]=useState(''),[error,setError]=useState('');
 const [uploadFailed,setUploadFailed]=useState(false);
 const [sourceName,setSourceName]=useState('');
 const [sourceRead,setSourceRead]=useState(false);
 const extractRun=useRef(0);
 const sourceInput=useRef(null);
 const sourceInputId=useId();
 const specs=draft.specs||{},detail=specs.specSheet||{};
 const linear=sampleSheetPath(fitting,draft)==='linear.pdf';
 const guides=[linear?linearImage:recessedImage,linear?linearDimensions:recessedDimensions,optical,symbols];
 const update=(key,value,target='specs')=>setDraft(old=>target==='product'?{...old,[key]:value}:target==='detail'?{...old,specs:{...old.specs,specSheet:{...old.specs?.specSheet,[key]:value}}}:{...old,specs:{...old.specs,[key]:value}});
 async function extract(file,inputEl){
  if(!file||loading)return;
  setSourceName(file.name);setSourceRead(false);
  if(!file.size){if(inputEl)inputEl.value='';setError('The selected file is empty.');return;}
  if(file.size>3*1024*1024){if(inputEl)inputEl.value='';setError('Choose a file smaller than 3 MB.');return;}
  const runId=++extractRun.current;
  let timeout;
  setLoading('Reading catalogue…');setError('');
  try{
   const draftResult=await Promise.race([
    onAi({name:file.name,file,separateSpecSheets:true}),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Catalogue reading timed out. Try a smaller file/page excerpt or enter the fields manually.')),105000);}),
   ]);
   if(extractRun.current!==runId)return;
   if(!draftResult.products.length)setError('No matching products found. Choose another file or enter the specifications manually.');
   else if(draftResult.products.length===1){
    setDraft(old=>applyCatalogueCandidate(old,draftResult.products[0]));
    setSourceRead(true);
   }
   else onVariants(draftResult.products);
  }catch(e){
   if(extractRun.current===runId)setError(e.message||'Could not read catalogue.');
  }finally{
   clearTimeout(timeout);
   if(extractRun.current===runId){if(inputEl)inputEl.value='';setLoading('');}
  }
 }
 function cancelExtraction(){
  extractRun.current++;
  if(sourceInput.current)sourceInput.current.value='';
  setSourceName('');setSourceRead(false);setLoading('');setError('Catalogue reading cancelled.');
 }
 async function upload(file,key,target,inputEl){
  if(!file||loading)return;
  setLoading('Uploading file…');setError('');
  try{
   const asset=await onUpload(file);
   if(!asset?.url)throw Error('File URL is missing.');
   update(key,asset.url,target);setUploadFailed(false);
  }catch(e){setUploadFailed(true);setError(e.message||'Could not upload file.');}
  finally{if(inputEl)inputEl.value='';setLoading('');}
 }
 function row(key,label,target='specs',required=false){
  const raw=(target==='product'?draft:target==='detail'?detail:specs)[key];
  const value=Array.isArray(raw)?raw.join(', '):raw??'';
  return <label className={'catalogue-spec-row'+(String(value).trim()?' is-filled':'')} key={key}><span>{label}</span><input inputMode={key==='brandLogoUrl'?'url':undefined} required={required} value={value} onChange={e=>update(key,e.target.value,target)} onBlur={e=>{if(listKeys.has(key))update(key,e.target.value.split(',').map(s=>s.trim()).filter(Boolean));}}/></label>;
 }
 function specificationRow(item){
  if(item.section)return <h4 key={item.section}>{item.section}</h4>;
  const fields=editorFields[item.key];
  if(!fields)return null;
  return <div key={item.key} className="catalogue-spec-row reference-spec-row">
   <span>{item.label}</span><div className="reference-spec-values">
    {fields.map(([key,label,target='specs',fallback])=>{
     const raw=(target==='detail'?detail:specs)[key]??fallback?.(specs)??'';
     return <input key={key} aria-label={label} placeholder={fields.length>1?label:undefined}
      value={Array.isArray(raw)?raw.join(', '):raw} onChange={event=>update(key,event.target.value,target)}/>;
    })}
   </div>
  </div>;
 }
 const renderMediaSlot=([key,label],i)=>{
   const target=i===0?'product':i===1?'specs':'detail';
   const url=(target==='product'?draft:target==='detail'?detail:specs)[key];
   const content=url?<ProductAssetImage src={url} alt={label}/>:<>
    <img src={guides[i]} alt="" className="catalogue-spec-upload-guide"/>
    <span className="catalogue-spec-upload-label">{onUpload?'Upload ':''}{label}</span>
   </>;
   return <div className="catalogue-spec-media-slot" key={key} data-asset={key}>
    {onUpload?<label className="catalogue-spec-image-box" title={(url?'Replace ':'Upload ')+label}>
     <input className="catalogue-spec-file" type="file" accept={imageTypes}
      aria-label={(url?'Replace ':'Upload ')+label} disabled={busy} onChange={event=>{
       const el=event.target;
       const file=el.files?.[0];
       upload(file,key,target,el);
      }}/>{content}
    </label>:<div className="catalogue-spec-image-box">{content}</div>}
   </div>;
 };
 return <form className="catalogue-spec-editor technical-themed-toolbar" onSubmit={e=>{
  e.preventDefault();
  const normalized=Object.fromEntries([...listKeys].filter(key=>typeof specs[key]==='string').map(key=>[key,specs[key].split(',').map(s=>s.trim()).filter(Boolean)]));
  const article=draft.model?.trim();
  if(uploadFailed){setError('Retry the failed upload or choose Continue without failed upload.');return;}
  const nextSpecs={...specs,...normalized,article};
  if(vendorSpecification&&nextSpecs.specSheet){
   const {designIntent,accessories,equivalents,...vendorDetails}=nextSpecs.specSheet;
   nextSpecs.specSheet=vendorDetails;
  }
  if(!busy&&!loading&&article)onSave({...draft,model:article,specs:nextSpecs});
 }}>
 <div className="catalogue-spec-columns catalogue-spec-intro"><div className="catalogue-spec-fields">
 {onAi&&<div className="catalogue-spec-source-label">
  <span id={sourceInputId}>Read catalogue, datasheet or photo</span>
  <button type="button" className="catalogue-spec-choose-btn" aria-describedby={sourceInputId} disabled={busy} onClick={()=>sourceInput.current?.click()}>Choose file</button>
  <span className="catalogue-spec-source-name" title={sourceName||undefined}>{sourceName||'No file chosen'}</span>
  {sourceRead&&<span className="catalogue-spec-source-result" role="status">Catalogue read</span>}
  <input hidden ref={sourceInput} className="catalogue-spec-source-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.tsv" disabled={busy} onChange={e=>{const el=e.target;extract(el.files?.[0],el);}}/>
 </div>}
 {loading&&<div className="catalogue-spec-status-row"><span role="status">{loading}</span>{loading==='Reading catalogue…'&&<button type="button" className="catalogue-spec-cancel-btn" onClick={cancelExtraction}>Cancel</button>}</div>}{error&&<p role="alert">{error}</p>}{uploadFailed&&<button type="button" onClick={()=>{setUploadFailed(false);setError('')}}>Continue without failed upload</button>}
 {linearChoices&&<LinearApplicationPicker choices={linearChoices} selected={draft.linearApplicationIds||[]} onChange={ids=>update('linearApplicationIds',ids,'product')} disabled={busy}/>}
 {(context.designIntent||vendorSpecification)?<section className="catalogue-spec-project-context"><h4>Design Intent</h4><p>{context.designIntent||detail.designIntent||'—'}</p></section>:row('designIntent','Design Intent','detail')}
 <div className="catalogue-spec-heading-row">
  <h3 className="catalogue-spec-technical-heading">Technical Specs</h3>
  <div className="catalogue-spec-heading-tools">{vendorSpecification&&fitting?.fittingType&&<strong>{fitting.fittingType}</strong>}<SpecSheetSampleLink fitting={fitting} product={draft}/></div>
 </div>
 </div>
 <div className="catalogue-spec-intro-project">
 {Object.values(context).some(Boolean)&&<dl className="catalogue-spec-project-details">
  {['project','location','area'].map(key=><div key={key}><dt>{key.charAt(0).toUpperCase()+key.slice(1)}</dt><dd>{context[key]||'—'}</dd></div>)}
 </dl>}
 <h4 className="catalogue-spec-typified-heading">Project Typified On</h4>
 </div>
 </div>
 <div className="catalogue-spec-columns catalogue-spec-body"><div className="catalogue-spec-fields">
 <section>{specSheetRows(draft).map(specificationRow)}
  {!vendorSpecification&&context.customization&&<p className="catalogue-spec-customization">{context.customization}</p>}
  {vendorSpecification?<p className="catalogue-spec-vendor-notes"><strong>Notes:</strong>{' '}{[context.customization,specificationNotes(detail)].filter(Boolean).join('\n\n')}</p>:
  <label className="catalogue-spec-notes"><span>Notes:</span>
   <textarea rows={4} value={specificationNotes(detail)} onChange={event=>{
    const notes=event.target.value;
    setDraft(old=>({...old,specs:{...old.specs,specSheet:{...old.specs?.specSheet,notes,sampleApproval:''}}}));
   }}/>
  </label>}
 </section>
 </div><div className="catalogue-spec-assets">

 <div className="catalogue-spec-media">
  <section className="catalogue-spec-product-identity" aria-label="Project Typified On"><div className="catalogue-spec-identity-table">
   {row('brand','Manufacturer','product',true)}{row('model','Catalogue No.','product',true)}
   {!vendorSpecification&&<>{row('accessories','Accessories','detail')}{row('equivalents','Equivalent Make','detail')}</>}
   </div>
  </section>
  {assets.slice(0,3).map(renderMediaSlot)}
  <div className="catalogue-spec-badges" aria-label="Specification symbols">
   {specificationBadges(draft,fitting,true).map(badge=><div key={badge.label} data-slot={badge.slot}
    title={badge.guide?'Video compatibility sample':badge.label} data-guide={badge.guide||undefined}>
    {badge.image?<><ProductAssetImage src={badge.image} alt={badge.guide?'Video compatibility sample':badge.label}/>{badge.slot==='led'&&<small>LED</small>}</>:<span>{badge.slot!=='control'&&<>{badge.label}<br/></>}<strong>{badge.value}</strong></span>}
   </div>)}
   {renderMediaSlot(assets[3],3)}
  </div>
 </div>
 <details className="catalogue-spec-media-links"><summary>Image links</summary>
  {assets.map(([key,label],i)=>row(key,label+' URL',i===0?'product':i===1?'specs':'detail'))}
 </details>
 <section className="catalogue-spec-attachments">
  <p className="catalogue-spec-attachment-instruction">{onUpload?'Click a circle to upload an attachment or test report.':'Attachments and test reports'}</p>
  <SpecSheetAttachments specs={specs} saved={saved} savedSpecs={product.specs||{}} disabled={busy||!!loading} onUpload={onUpload?upload:undefined}/>
  <details className="catalogue-spec-attachment-links"><summary>Manage attachment links</summary>
   {attachmentLinks.map(([key,label])=>{
    const value=typeof specs[key]==='string'?specs[key]:'';
    return <div className="catalogue-spec-attachment" key={key}>
     <label>{label}<input type="url" placeholder="Paste link" disabled={busy||!!loading}
      value={value} onChange={event=>update(key,event.target.value)}/></label>
     {key==='certificate'&&onUpload&&<label>Upload certificate<input type="file" accept={specSheetDocumentTypes} disabled={busy||!!loading} onChange={event=>{
      const input=event.currentTarget;upload(input.files?.[0],key,undefined,input);
     }}/></label>}
     {value&&<div className="catalogue-spec-attachment-actions">
      {/^https?:\/\//i.test(value)&&<a href={value} target="_blank" rel="noreferrer">Open {label}</a>}
      <button type="button" disabled={busy||!!loading} onClick={()=>update(key,'')}>Remove</button>
     </div>}
    </div>;
   })}
  </details>
 </section>
 </div></div>
 <div className="catalogue-spec-columns catalogue-spec-below">
  <div className="catalogue-spec-fields">
 <details><summary>Pricing and additional information</summary>
  {row('mrp','MRP')}{row('price','Project price')}{row('notes','Delivery lead time / notes','product')}
 </details>
  </div>
  <SpecSheetSampleLink fitting={fitting} product={draft}/>
 </div>
 <footer>{(error||saveError)&&<p role="alert" style={{color:"#a33b23"}}>{error||saveError}</p>}<button className="technical-primary-action" disabled={busy||!!loading}>{chooseOption?'Choose this option':'Save product'}</button><button type="button" onClick={onCancel}>Cancel</button></footer>
 </form>;
}

