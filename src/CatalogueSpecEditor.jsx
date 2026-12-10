import {readCatalogueGraphics} from './catalogue-graphics.mjs';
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
import React,{useEffect,useId,useRef,useState} from 'react';
import {finishColours,defaultHighlights,requiredSpecLegend,specHighlightLegend,specSheetRows,productDimensions,productPower,productMinimumCri,productLifeYears,productBrightness,productOptics,specificationNotes} from './spec-sheet.mjs';
import {normalizeSpecMeasurements,specFormatExamples,specMeasurement,specNumericKeys,specTextError,specUrlError} from './spec-sheet-validation.mjs';
import VendorOriginalDatasheet,{isCroppableDatasheet} from './VendorOriginalDatasheet.jsx';
import './CatalogueSpecEditor.css';

const editorFields={
 shape:[['shape','Shape']],
 dimensions:[['dimensions','Dimensions and recessing depth','detail',productDimensions]],
 mounting:[['mounting','Mounting','detail'],['aiming','Aiming','detail']],
 weight:[['weight','Weight','detail']],ip:[['ip','IP rating']],ik:[['ik','IK rating','detail']],
 cct:[['colour','CCT'],['r9','R9','detail']],optics:[['optics','Optics','detail',productOptics],['ugr','UGR','detail']],
 cri:[['minimumCri','Minimum CRI','detail',productMinimumCri]],sdcm:[['sdcm','MacAdam ellipse','detail']],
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
const assetTarget=index=>index===0?'product':index===1?'specs':'detail';
const attachmentLinks=[...specSheetAttachments.map(([key,,label])=>[key,label]),['certificate','Certificate']];
const imageTypes='image/png,image/jpeg,image/webp';
const formattedFields=new Set(['energy','minimumCri',...specNumericKeys]);
const hiddenMeasurements={
 flux:'Luminaire output',size:'Diameter / size',recess:'Recessing depth',
 height:'Height',warranty:'Warranty in years',maintenance:'Maintenance factor',
};
const relatedMeasurements={
 dimensions:['size','recess','height'],
 brightness:['flux'],
};

function fieldIssue(key,label,value,target,required){
 const text=String(value??'').trim();
 if(!text)return required?'Enter '+label.toLowerCase()+'.':'';
 if(key.endsWith('Url')||attachmentLinks.some(([field])=>field===key))return specUrlError(text,key!=='imageUrl');
 if(formattedFields.has(key))return specTextError(text,200)||specMeasurement(key,text).error||'';
 if(listKeys.has(key)){
  const values=text.split(',').map(part=>part.trim()).filter(Boolean);
  if(required&&!values.length)return 'Enter '+label.toLowerCase()+'.';
  if(values.length>30)return 'Enter up to 30 options, separated by commas.';
  return values.map(part=>specTextError(part,100)).find(Boolean)||'';
 }
 return specTextError(text,target==='detail'||key==='notes'?1000:target==='product'?150:200);
}

const supplied=values=>Object.fromEntries(Object.entries(values||{}).filter(([,v])=>Array.isArray(v)?v.length:typeof v==='string'&&v.trim()));
function applyCatalogueCandidate(draft,candidate){
 const {specSheet,...fields}=candidate.specs||{};
 const {notes,sampleApproval,designIntent,customization,...manufacturerDetails}=specSheet||{};
 const details={...draft.specs?.specSheet,...supplied(manufacturerDetails)};
 if(fields.flux?.trim())delete details.brightness;
 if(!manufacturerDetails.energy&&fields.power?.trim())delete details.energy;
 if(fields.cri?.trim())delete details.minimumCri;
 return {...draft,...supplied({brand:candidate.brand,family:candidate.family,model:candidate.specs?.article||candidate.model,imageUrl:candidate.imageUrl,brandLogoUrl:candidate.brandLogoUrl}),
  specs:{...draft.specs,...supplied(fields),specSheet:details}};
}

function CatalogueGraphic({file,label}){
 const [url,setUrl]=useState('');
 useEffect(()=>{
  const next=URL.createObjectURL(file);
  setUrl(next);
  return ()=>URL.revokeObjectURL(next);
 },[file]);
 return url?<img src={url} alt={label}/>:null;
}

function CatalogueImageOptions({asset,source,disabled,onUpload,onCrop,onClose}){
 const dialog=useRef(null),closed=useRef(false);
 const heading=useId();
 const [cropping,setCropping]=useState(false);
 useEffect(()=>{
  dialog.current.showModal();
 },[]);
 function release(){
  if(closed.current)return;
  closed.current=true;
  onClose();
 }
 function close(){dialog.current.close();release();}
 return <dialog className={`catalogue-image-options${cropping?' is-cropping':''}`} aria-labelledby={heading} ref={dialog} onClose={release} onCancel={event=>{if(disabled)event.preventDefault();}}>
  {cropping?<VendorOriginalDatasheet {...source} lockedTarget={asset.key} autoOpen disabled={disabled}
   cropHeading={<h3 id={heading}>Crop {asset.label.toLowerCase()}</h3>}
   onClose={close} onCrop={(key,file)=>{onCrop(key,file);close();}}/>:<>
   <header><h3 id={heading}>{asset.label}</h3></header>
   <div className="catalogue-image-actions">
    <button type="button" className="technical-primary-action" autoFocus onClick={()=>setCropping(true)}>Crop from datasheet</button>
    <button type="button" disabled={disabled} onClick={()=>{close();onUpload();}}>Upload image</button>
    <button type="button" disabled={disabled} onClick={close}>Cancel</button>
   </div>
  </>}
 </dialog>;
}

export function CatalogueSpecEditor(props){
 const [sheets,setSheets]=useState([]);
 const [saving,setSaving]=useState(false);
 const saveLock=useRef(false);
 const savingProps={saveLock,setSaving,busy:props.busy||saving};
 const {product,saved}=props;
 function prepareSheets(candidates,graphics,canExtractGraphics,file){
  const productArticle=product.specs?.article||product.model;
  let existingAvailable=saved;
  setSheets(candidates.map((candidate,index)=>{
   const isExisting=existingAvailable&&candidate.brand?.trim().toLowerCase()===product.brand?.trim().toLowerCase()&&
    (candidate.specs?.article||candidate.model)?.trim().toLowerCase()===productArticle?.trim().toLowerCase();
   if(isExisting)existingAvailable=false;
   return {draft:applyCatalogueCandidate(isExisting?product:{id:'product-'+crypto.randomUUID()},candidate),saved:isExisting,graphics:graphics[index],canExtractGraphics,file};
  }));
 }
 if(!sheets.length)return <CatalogueSpecForm {...props} {...savingProps} onVariants={prepareSheets}/>;
 return <div className="catalogue-spec-option-sheets">{sheets.map(({draft,saved:sheetSaved,graphics,canExtractGraphics,file},index)=><section key={draft.id} aria-label={[draft.brand,draft.model].filter(Boolean).join(' ')||'Catalogue option '+(index+1)}>
  <CatalogueSpecForm {...props} {...savingProps} product={draft} saved={sheetSaved} onAi={undefined} initialGraphics={graphics} initialSourceFile={file} showMissingGraphics={canExtractGraphics&&!Object.keys(graphics||{}).length} chooseOption/>
 </section>)}</div>;
}

function CatalogueSpecForm({product,onSave,onCancel,onUpload,onAi,retainOriginal,originalDatasheet,loadOriginal,busy,saveError,linearChoices,fitting,context={},vendorSpecification=false,saved=false,onVariants,initialGraphics={},initialSourceFile=null,showMissingGraphics=false,chooseOption=false,saveLock,setSaving}){
 const [draft,setDraft]=useState(()=>({...product,model:product.specs?.article||product.model})),[loading,setLoading]=useState(''),[error,setError]=useState('');
 const [uploadFailed,setUploadFailed]=useState(false);
 const [checked,setChecked]=useState(chooseOption);
 const [touched,setTouched]=useState({});
 const [sourceFile,setSourceFile]=useState(null);
 const [loadedArtwork,setLoadedArtwork]=useState(initialSourceFile);
 const [imageOptions,setImageOptions]=useState(null);
 const imageInputs=useRef({});

 const [sourceName,setSourceName]=useState('');
 const [sourceRead,setSourceRead]=useState(false);
 const [graphics,setGraphics]=useState(initialGraphics);
 const [graphicStatus,setGraphicStatus]=useState(showMissingGraphics?'No catalogue graphics could be filled. You can upload them in the sheet.':'');
 const extractRun=useRef(0);
 useEffect(()=>()=>{extractRun.current++;},[]);
 const sourceInput=useRef(null);
 const sourceInputId=useId();
 const specs=draft.specs||{},detail=specs.specSheet||{};
 const sourceLink=originalDatasheet?.link||specs.originalDatasheet||specs.datasheet;
 const localArtwork=loadedArtwork||(!sourceLink&&sourceFile);
 const cropAvailable=isCroppableDatasheet(localArtwork)||Boolean(sourceLink&&!localArtwork);
 const localSaveLock=useRef(false);
 async function saveLocalSource(file){
  if(localSaveLock.current||loading||busy)throw Error('Wait for the current datasheet operation to finish.');
  localSaveLock.current=true;
  setLoading('Saving Studio datasheet with this offer…');
  try{await originalDatasheet.onLocalSource(file);}
  finally{localSaveLock.current=false;setLoading('');}
 }
 async function removeLocalSource(){
  if(localSaveLock.current||loading||busy)return;
  localSaveLock.current=true;setLoading('Removing Studio datasheet…');setError('');
  try{
   await originalDatasheet.onRemoveSource();
   setLoadedArtwork(null);
  }catch(error){setError(error.message||'Could not remove the Studio datasheet.');}
  finally{localSaveLock.current=false;setLoading('');}
 }
 const localSave=originalDatasheet?.onLocalSource?saveLocalSource:undefined;
 async function uploadAttachment(file,key){
  if(key!=='datasheet'||!localSave)return upload(file,key);
  setError('');
  try{
   await localSave(file);
   setLoadedArtwork(file);
  }catch(error){setError(error.message||'Could not save the Studio datasheet.');}
 }

 const cropSource={link:sourceLink,loadOriginal:originalDatasheet?.loadOriginal||loadOriginal,onLocalSource:localSave,
  initialFile:isCroppableDatasheet(localArtwork)?localArtwork:undefined,onSourceLoaded:setLoadedArtwork};
 const stageCrop=(key,file)=>setGraphics(previous=>({...previous,[key]:file}));

 const linear=sampleSheetPath(fitting,draft)==='linear.pdf';
 const guides=[linear?linearImage:recessedImage,linear?linearDimensions:recessedDimensions,optical,symbols];
 function withValue(old,key,value,target){
  if(key==='energy'||key==='minimumCri'){
   const rawKey=key==='energy'?'power':'cri';
   return {...old,specs:{...old.specs,[rawKey]:'',specSheet:{...old.specs?.specSheet,[key]:value}}};
  }
  return target==='product'?{...old,[key]:value}:target==='detail'
   ?{...old,specs:{...old.specs,specSheet:{...old.specs?.specSheet,[key]:value}}}
   :{...old,specs:{...old.specs,[key]:value}};
 }
 function update(key,value,target='specs'){
  setDraft(old=>withValue(old,key,value,target));
  if(assets.some(([asset])=>asset===key))removeGraphic(key);
 }
 function removeGraphic(key){
  setGraphics(old=>{
   const next={...old};
   delete next[key];
   return next;
  });
 }
 async function extract(file){
  if(!file||loading||saveLock.current)return;
  setSourceName(file.name);setSourceRead(false);setGraphicStatus('');
  if(!file.size){setError('The selected file is empty.');return;}
  if(file.size>3*1024*1024){setError('Choose a file smaller than 3 MB.');return;}
  const runId=++extractRun.current;
  let timeout;
  const canExtractGraphics=/\.(?:pdf|png|jpe?g|webp)$/i.test(file.name);
  const isCurrent=()=>extractRun.current===runId;
  setLoading('Reading catalogue…');setError('');
  try{
   const result=await Promise.race([
    onAi({name:file.name,file,separateSpecSheets:true,browserGraphics:canExtractGraphics}),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Catalogue reading timed out. Try a smaller file or an excerpt with the product pages.')),retainOriginal?155000:105000);}),
   ]);
   if(extractRun.current!==runId)return;
   if(!result.products.length){
    setError('No matching products found. Choose another file or enter the specifications manually.');
    return;
   }
   const images=result.products.map(({graphicFiles})=>Object.fromEntries(
    Object.entries(graphicFiles||{}).filter(([key])=>assets.some(([asset])=>asset===key)).map(([key,data])=>{
     const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0));
     return [key,new File([bytes],'catalogue-'+key+'.jpg',{type:'image/jpeg'})];
    })));
   let searchFailed=false;
   if(canExtractGraphics){
    setLoading('Looking for product images and drawings…');
    try{
     searchFailed=await readCatalogueGraphics(file,result.products,images,onAi,isCurrent);
    }catch{searchFailed=true;}
    if(!isCurrent())return;
    if(!images.some(graphics=>Object.keys(graphics).length)){
     setGraphicStatus(searchFailed?'The graphics search could not finish. Read the datasheet again to retry.':
      'The reader found no graphics it could match to this product. You can upload them in the sheet.');
    }else if(searchFailed){
     setGraphicStatus('Some pages could not be searched. Review the graphics that were found.');
    }
   }
   if(result.originalDatasheet){
    for(const candidate of result.products)candidate.specs={...candidate.specs,originalDatasheet:result.originalDatasheet};
   }
   if(result.products.length!==1){
    onVariants(result.products,images,canExtractGraphics,file);
    return;
   }
   setLoadedArtwork(file);
   setDraft(old=>applyCatalogueCandidate(old,result.products[0]));
   setGraphics(images[0]);
   setChecked(true);
   setSourceRead(true);
   const files=assets.flatMap(([key,label],index)=>images[0][key]?[[key,label,assetTarget(index),images[0][key]]]:[]);
   if(!onUpload||!files.length)return;
   setLoading('Uploading catalogue graphics…');
   const uploads=await Promise.allSettled(files.map(async([key,label,target,graphic])=>{
    const uploaded=await onUpload(graphic);
    if(!uploaded?.url)throw Error('Upload returned no file URL.');
    return {key,label,target,url:uploaded.url};
   }));
   if(extractRun.current!==runId)return;
   const uploaded=[],failed=[];
   uploads.forEach((result,index)=>{
    if(result.status==='fulfilled'){
     const {key,label,target,url}=result.value;
     update(key,url,target);
     uploaded.push(label);
    }else failed.push(files[index][1]);
   });
   setGraphicStatus([
    uploaded.length?'Uploaded '+uploaded.join(', ')+'.':'',
    failed.length?'Could not upload '+failed.join(', ')+'. The previews are ready to retry on Save.':'',
    searchFailed?'Some pages could not be searched.':''
   ].filter(Boolean).join(' '));
  }catch(e){
   if(extractRun.current===runId)setError(e.message||'Could not read catalogue.');
  }finally{
   clearTimeout(timeout);
   if(extractRun.current===runId)setLoading('');
  }
 }
 function cancelExtraction(){
  extractRun.current++;
  if(sourceInput.current)sourceInput.current.value='';
  setSourceFile(null);setSourceName('');setSourceRead(false);setGraphicStatus('');setLoading('');setError('Catalogue reading cancelled.');
 }
 async function upload(file,key,target,inputEl){
  if(!file||loading||saveLock.current)return;
  setLoading('Uploading file…');setError('');
  try{
   const asset=await (key==='datasheet'&&retainOriginal?retainOriginal:onUpload)(file);
   if(!asset?.url)throw Error('File URL is missing.');
   update(key,asset.url,target);setUploadFailed(false);
  }catch(e){setUploadFailed(true);setError(e.message||'Could not upload file.');}
  finally{if(inputEl)inputEl.value='';setLoading('');}
 }
 function validation(key,label,value,target,required){
  const issue=vendorSpecification&&!required?'':fieldIssue(key,label,value,target,required);
  const message=(checked||touched[key])?issue:'';
  const id=sourceInputId+'-'+key+'-error';
  return {
   attributes:{
    'data-field-invalid':issue?true:undefined,
    'aria-invalid':message?true:undefined,
    'aria-describedby':message?id:undefined,
    onBlur:()=>setTouched(previous=>({...previous,[key]:true})),
   },
   feedback:message&&<small className="catalogue-spec-field-error" id={id} role="alert">{message}</small>,
  };
 }
 function field(key,label,value,target,required,placeholder){
  const {attributes,feedback}=validation(key,label,value,target,required);
  const url=key.endsWith('Url')||attachmentLinks.some(([field])=>field===key);
  return <div className="catalogue-spec-field">
   <input {...attributes} aria-label={label} required={required} type={url?'url':undefined}
    placeholder={specFormatExamples[key]||(url?'https://…':placeholder)}
    title={value||undefined} value={value} onChange={event=>{
     update(key,event.target.value,target);
     if(hiddenMeasurements[key])setTouched(previous=>({...previous,[key]:true}));
    }}/>
   {feedback}
  </div>;
 }
 function row(key,label,target='specs',required=false){
  const raw=(target==='product'?draft:target==='detail'?detail:specs)[key];
  const value=Array.isArray(raw)?raw.join(', '):raw??'';
  return <div className={'catalogue-spec-row'+(!vendorSpecification&&String(value).trim()?' is-filled':'')} key={key}><span>{label}</span>{field(key,label,value,target,required)}</div>;
 }
 function measurementRows(keys){
  return keys.filter(key=>touched[key]||specMeasurement(key,specs[key]).error)
   .map(key=>row(key,hiddenMeasurements[key]));
 }
 const showOptionalLabels=!sourceRead&&!chooseOption;
 function specificationRow(item){
  if(item.section)return <h4 key={item.section}>{item.section}</h4>;
  const fields=item.colours?.map(([key,label])=>[key,label,'detail'])||editorFields[item.key];
  if(!fields)return null;
  const required=vendorSpecification&&!originalDatasheet&&defaultHighlights.includes(item.key);
  return <React.Fragment key={item.key}><div className={'catalogue-spec-row reference-spec-row'+(required?' is-filled':'')}>
   <span>{item.label}{showOptionalLabels&&item.optionalField?' (optional)':''}</span><div className="reference-spec-values">
    {fields.map(([key,label,target='specs',fallback])=>{
     const raw=key==='energy'||key==='minimumCri'
      ?fallback(specs)
      :(target==='detail'?detail:specs)[key]??fallback?.(specs)??'';
     const value=Array.isArray(raw)?raw.join(', '):raw;
     const optional=key===item.optionalField;
     return <React.Fragment key={key}>{field(key,optional&&showOptionalLabels?label+' (optional)':label,value,target,required&&!optional,fields.length>1?label:undefined)}</React.Fragment>;
    })}
   </div>
  </div>{measurementRows(relatedMeasurements[item.key]||[])}</React.Fragment>;
 }
 const renderMediaSlot=([key,label],i)=>{
   const target=assetTarget(i);
   const url=(target==='product'?draft:target==='detail'?detail:specs)[key];
   const graphic=graphics[key];
   const vendorProduct=originalDatasheet?.vendorProduct;
   const vendorValue=(target==='product'?vendorProduct:target==='detail'?vendorProduct?.specs?.specSheet:vendorProduct?.specs)?.[key]||'';
   const canReset=vendorProduct&&(graphic||(url||'')!==vendorValue);
   const content=graphic?<CatalogueGraphic file={graphic} label={label}/>:url?<ProductAssetImage src={originalDatasheet?.cropPreviews?.[url]||url} alt={label}/>:<>
    <img src={guides[i]} alt="" className="catalogue-spec-upload-guide"/>
    <span className="catalogue-spec-upload-label">{onUpload?'Upload ':''}{label}</span>
   </>;
   return <div className="catalogue-spec-media-slot" key={key} data-asset={key}>
    {onUpload?<><button type="button" className="catalogue-spec-image-box" title={(url||graphic?'Replace ':'Upload ')+label}
     aria-label={(url||graphic?'Replace ':'Upload ')+label} aria-haspopup={cropAvailable?'dialog':undefined}
     disabled={busy||!!loading} onClick={()=>{
      if(cropAvailable)setImageOptions({key,label});
      else imageInputs.current[key]?.click();
     }}>{content}</button>
     <input hidden ref={element=>{imageInputs.current[key]=element;}} type="file" accept={imageTypes} disabled={busy||!!loading}
      onChange={event=>{
       const element=event.currentTarget;
       upload(element.files?.[0],key,target,element);
      }}/>
    </>:<div className="catalogue-spec-image-box">{content}</div>}
    {canReset&&<button type="button" className="catalogue-spec-reset-image" disabled={busy||!!loading}
     aria-label={`Remove Studio image · ${label}`} onClick={()=>{
      setGraphics(previous=>{const next={...previous};delete next[key];return next;});
      update(key,vendorValue,target);
     }}>{vendorValue?'Restore vendor image':'Remove image'}</button>}
   </div>;
 };
 async function save(e){
  e.preventDefault();
  const normalized=Object.fromEntries([...listKeys].filter(key=>typeof specs[key]==='string').map(key=>[key,specs[key].split(',').map(s=>s.trim()).filter(Boolean)]));
  const article=draft.model?.trim();
  if(uploadFailed&&!vendorSpecification){setError('Retry the failed upload or choose Continue without failed upload.');return;}
  if(busy||loading||saveLock.current)return;
  setChecked(true);
  const firstInvalid=e.currentTarget.querySelector('[data-field-invalid]');
  if(firstInvalid){
   const details=firstInvalid.closest('details');
   if(details)details.open=true;
   firstInvalid.focus();
   firstInvalid.scrollIntoView({block:'nearest'});
   return;
  }
  const nextSpecs=normalizeSpecMeasurements({...specs,...normalized,article});
  if(vendorSpecification&&nextSpecs.specSheet){
   const {designIntent,accessories,equivalents,...vendorDetails}=nextSpecs.specSheet;
   nextSpecs.specSheet=vendorDetails;
  }
  let next={...draft,model:article,specs:nextSpecs,...(vendorSpecification?{vendorSpecification:true}:{})};
  saveLock.current=true;
  setSaving(true);
  setError('');
  try{
   if(onUpload&&Object.keys(graphics).length)setLoading('Saving catalogue graphics…');
   for(const [index,[key]] of assets.entries()){
    if(!onUpload||!graphics[key])continue;
    const asset=await onUpload(graphics[key]);
    if(!asset?.url)throw Error('The catalogue graphic could not be saved. Try again.');
    const target=assetTarget(index);
    next=withValue(next,key,asset.url,target);
    update(key,asset.url,target);
   }
   await onSave(next);
  }catch(error){
   setError(error?.message||'Could not save the product.');
  }finally{
   saveLock.current=false;
   setSaving(false);
   setLoading('');
  }
 }
 const sheetNotes=specificationNotes(detail);
 const notesValidation=validation('sheetNotes','Notes',sheetNotes,'detail');
 const footer=<footer className={vendorSpecification?'catalogue-spec-vendor-footer':undefined}>
  {(error||saveError)&&<p role="alert" style={{color:"#a33b23"}}>{error||saveError}</p>}
  <div className="catalogue-spec-footer-actions">
   <button className="technical-primary-action" disabled={busy||!!loading}>{chooseOption?'Choose this option':originalDatasheet?'Save datasheet updates':'Save product'}</button>
   <button type="button" disabled={saveLock.current||localSaveLock.current} onClick={onCancel}>Cancel</button>
  </div>
  {vendorSpecification&&<div className="catalogue-spec-required-legend">
   <span aria-hidden="true"/><span className="catalogue-spec-required-legend-text">{showOptionalLabels?requiredSpecLegend:specHighlightLegend}</span>
  </div>}
 </footer>;
 return <form className={'catalogue-spec-editor technical-themed-toolbar'+(originalDatasheet?' catalogue-spec-studio-correction':'')} data-vendor-specification={vendorSpecification||undefined} noValidate onSubmit={save}>
 {imageOptions&&<CatalogueImageOptions asset={imageOptions} source={cropSource} disabled={busy||!!loading}
  onUpload={()=>imageInputs.current[imageOptions.key]?.click()} onCrop={stageCrop} onClose={()=>setImageOptions(null)}/>}
 {originalDatasheet&&<VendorOriginalDatasheet {...originalDatasheet} disabled={busy||!!loading}
  onSourceLoaded={setLoadedArtwork} onLocalSource={localSave}
  onRemoveSource={originalDatasheet.onRemoveSource?removeLocalSource:undefined}/>}
 <div className={originalDatasheet?'catalogue-spec-correction-fields':undefined}>
 <div className="catalogue-spec-columns catalogue-spec-intro"><div className="catalogue-spec-fields">
 {onAi&&<div className="catalogue-spec-source-label">
  <span id={sourceInputId}>Read catalogue, datasheet or photo</span>
  <button type="button" className="catalogue-spec-choose-btn" aria-describedby={sourceInputId} disabled={busy||!!loading} onClick={()=>sourceInput.current?.click()}>Choose file</button>
  <span className="catalogue-spec-source-name" title={sourceName||undefined}>{sourceName||'No file chosen'}</span>
  <button type="button" className="catalogue-spec-choose-btn" disabled={busy||!!loading||!sourceFile} onClick={()=>extract(sourceFile)}>Read</button>
  {sourceRead&&<span className="catalogue-spec-source-result" role="status">{specs.originalDatasheet?'Catalogue read. Original ready to link on save.':'Catalogue read'}</span>}
  <input hidden ref={sourceInput} className="catalogue-spec-source-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.tsv" disabled={busy||!!loading} onChange={event=>{
   const file=event.currentTarget.files?.[0];
   event.currentTarget.value='';
   if(file){setSourceFile(file);setSourceName(file.name);setSourceRead(false);setGraphicStatus('');setError('');}
  }}/>
 </div>}
 {graphicStatus&&<p role="status">{graphicStatus}</p>}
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
 <section>{specSheetRows(draft,vendorSpecification?finishColours(context.finishColourSelection):context.finishColourSelection).map(specificationRow)}
  {!vendorSpecification&&context.customization&&<p className="catalogue-spec-customization">{context.customization}</p>}
  {vendorSpecification?(context.customization&&<p className="catalogue-spec-vendor-notes"><strong>Notes:</strong>{' '}{context.customization}</p>):
  <label className="catalogue-spec-notes"><span>Notes:</span>
   <div><textarea {...notesValidation.attributes} rows={4} value={sheetNotes} onChange={event=>{
    const notes=event.target.value;
    setDraft(old=>({...old,specs:{...old.specs,specSheet:{...old.specs?.specSheet,notes,sampleApproval:''}}}));
   }}/>{notesValidation.feedback}</div>
  </label>}
 </section>
 </div><div className="catalogue-spec-assets">

 <div className="catalogue-spec-media">
  <section className="catalogue-spec-product-identity" aria-label="Project Typified On"><div className="catalogue-spec-identity-table">
  {row('brand','Manufacturer','product',!vendorSpecification)}{row('model','Catalogue No.','product',!vendorSpecification)}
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
  {assets.map(([key,label],i)=><React.Fragment key={key}>
   {row(key,label+' URL',assetTarget(i))}
   {graphics[key]&&<button type="button" disabled={busy||!!loading} onClick={()=>removeGraphic(key)}>Remove catalogue {label.toLowerCase()}</button>}
  </React.Fragment>)}
 </details>
 <section className="catalogue-spec-attachments">
  <p className="catalogue-spec-attachment-instruction">{onUpload?'Click a circle to upload an attachment or test report.':'Attachments and test reports'}</p>
  <SpecSheetAttachments specs={originalDatasheet?.studioCopyUrl?{...specs,datasheet:originalDatasheet.studioCopyUrl}:specs}
   saved={saved} savedSpecs={product.specs||{}} disabled={busy||!!loading} onUpload={onUpload?uploadAttachment:undefined}/>
  <details className="catalogue-spec-attachment-links"><summary>Manage attachment links</summary>
   {attachmentLinks.filter(([key])=>!originalDatasheet||key!=='datasheet').map(([key,label])=>{
    const value=typeof specs[key]==='string'?specs[key]:'';
    return <div className="catalogue-spec-attachment" key={key}>
     <div>{label}{field(key,label,value,'specs')}</div>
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
  {measurementRows(['warranty','maintenance'])}
 </details>
 {vendorSpecification&&footer}
  </div>
  <SpecSheetSampleLink fitting={fitting} product={draft}/>
 </div>
 {!vendorSpecification&&footer}
 </div></form>;
}

