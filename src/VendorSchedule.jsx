import {finishVariantDescription,scheduleFinishImageKey} from './finish-variants.mjs';
import FixtureSymbol from './FixtureSymbol.jsx';
import {useTechnicalAutosave,finishTechnicalEdits} from './technical-autosave.js';
import {assessmentGroups,assessmentSelection,catalogOptionsForCode} from './product-assessment.mjs';
import {printVendorSchedule} from './vendor-schedule-pdf.mjs';
import {downloadVendorScheduleExcel} from './vendor-schedule-excel.mjs';
import {applyOutputEdits,scheduleFinishColourSelection,sourceFieldValues} from './technical-editing.mjs';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import fittingIcons from './technical-icon-map.json';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Loader2,Pencil,Trash2,X} from 'lucide-react';
import {applicationCategory,categoryOrder} from './linear-lineup.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
import {designRequirements,orderScheduleFinishRows,requirementDescription,revisionSourceMatches,scheduleDesignIntent,scheduleItemsForLinkedOffer,submissionReviewItems,vendorScheduleGroups} from './vendor-schedule-requirements.mjs';
import ManufacturerFamilyEditor from './ManufacturerFamilyEditor.jsx';
import VendorProductAccessories,{ProductAccessoryList} from './VendorProductAccessories.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import VendorOriginalDatasheet from './VendorOriginalDatasheet.jsx';
import {CatalogueSpecEditor} from './CatalogueSpecEditor.jsx';
import {finishColours,finishColourFields} from './spec-sheet.mjs';
import ScheduleHeading from './ScheduleHeading.jsx';
import './VendorSchedule.css';

const invitationLink=id=>location.origin+'/'+'#vendor-schedule='+encodeURIComponent(id);
const vendorDatasheetUrl=product=>{
 const specs=product?.specs;
 return [specs?.originalDatasheet,specs?.datasheet].find(url=>/^https:\/\//i.test(url||''));
};
const freshProduct=()=>({id:'product-'+crypto.randomUUID(),brand:'',model:'',family:'',specs:{}});
function DesignRequirements({text,finishes}){
 const description=[...requirementDescription(text),finishVariantDescription(finishes)].filter(Boolean).join(' ');
 return <div className="vendor-requirements">{description}</div>;
}
function OfferedFinishDifferences({item,product}){
 const differences=finishColourFields.flatMap(([key,label])=>{
  const required=item.finishes?.[key]?.trim();
  const offered=product.specs?.specSheet?.[key]?.trim();
  return required&&offered&&required.toLowerCase()!==offered.toLowerCase()
   ?[label+' offered as '+offered+' (required '+required+')']:[];
 });
 return differences.length>0&&<small className="vendor-change-label">{differences.join(' · ')}</small>;
}
function ScheduleFinishImage({projectId,item,request}){
 const [source,setSource]=useState(''),[loadError,setLoadError]=useState(false);
 useEffect(()=>{
  let live=true;
  request('getVendorSpecAsset',{projectId,finishItemId:item.id},'POST',90000)
   .then(({mimeType,base64})=>{if(live)setSource('data:'+mimeType+';base64,'+base64);})
   .catch(()=>{if(live)setLoadError(true);});
  return()=>{live=false;};
 },[projectId,item.id,request]);
 if(loadError)return <small>Finish image unavailable</small>;
 return source?<img src={source} alt={item.code+' · '+finishVariantDescription(item.finishes)}/>:<small>Loading finish image…</small>;
}
const customizationLabel='Spl. Considerations / Customization';
const colourOptionsLabel='Color options';
export function ScheduleTable({canShowCustomization,renderCustomization,renderColourSelection,...props}){
 const [openColumn,setOpenColumn]=useState('');
 const showCustomization=props.clientMode||canShowCustomization&&openColumn==='customization';
 const showColours=!props.clientMode&&canShowCustomization&&Boolean(renderColourSelection)&&openColumn==='colours';
 return <div className="technical-pricing-layout vendor-table-layout">
  <ScheduleRows {...props} renderCustomization={showCustomization?renderCustomization:undefined}
   renderColourSelection={showColours?renderColourSelection:undefined}/>
  {canShowCustomization&&!props.clientMode&&<aside className="technical-pricing-controls">
   <button type="button" className="technical-pricing-tab vendor-customization-tab" aria-expanded={showCustomization}
    onClick={()=>setOpenColumn(showCustomization?'':'customization')}>{customizationLabel}</button>
   {renderColourSelection&&<button type="button" className="technical-pricing-tab vendor-customization-tab" aria-expanded={showColours}
    onClick={()=>setOpenColumn(showColours?'':'colours')}>{colourOptionsLabel}</button>}
  </aside>}
 </div>;
}
function ScheduleRows({
 items,products=[],onAdd,onEdit,unavailable=[],onAvailability,canAmendItem,excludedItems,onIncludeChange,selectionDisabled,
 renderCustomization,renderColourSelection,renderDatasheet,renderProductActions,renderFinishImage,renderRevision,clientMode,
}){
 const invitableItems=onIncludeChange?items.filter(item=>item.invitable!==false):items;
 const widths=renderDatasheet?[9,14,28,7,17,13,12]:
  (renderCustomization||renderColourSelection)&&!clientMode?[9,14,33,7,18,19]:[10,16,42,8,24];
 const productsByItem=new Map();
 for(const offer of products){
  if(!productsByItem.has(offer.itemId))productsByItem.set(offer.itemId,[]);
  productsByItem.get(offer.itemId).push(offer);
 }
 return <div className="project-quantities-scroll"><table className="project-quantities vendor-design-table">
  <colgroup>{onIncludeChange&&<col style={{width:'3%'}}/>}
   {widths.map((width,index)=><col key={index} style={{width:(onIncludeChange?width*.97:width)+'%'}}/>)}
  </colgroup>
  <thead><tr>
   {onIncludeChange&&<th scope="col">{clientMode&&<input type="checkbox" aria-label="Include all fittings in vendor invitation" disabled={selectionDisabled||!invitableItems.length} checked={invitableItems.length>0&&invitableItems.every(item=>!excludedItems.has(item.id))} onChange={event=>invitableItems.forEach(item=>onIncludeChange(item.id,event.target.checked))}/>}</th>}
   <th>Application</th><th>Fitting type</th><th>Design requirements</th><th>Quantity</th>
   {!clientMode&&<th className="vendor-manufacturer-products">Manufacturer products</th>}
   {renderDatasheet&&<th>Vendor product datasheet</th>}
   {renderCustomization&&<th>{customizationLabel}</th>}
   {renderColourSelection&&<th>{colourOptionsLabel}</th>}
  </tr></thead>
  <tbody>{orderScheduleFinishRows(items).flatMap(item=>{
   const offers=productsByItem.get(item.id)||[];
   const amendable=canAmendItem?.(item)??true;
   const rows=renderDatasheet&&offers.length?offers.map(offer=>[offer]):[offers];
   return rows.map((rowOffers,index)=><tr key={JSON.stringify([item.id,rowOffers[0]?.id])}>
    {index===0&&<>
     {onIncludeChange&&<td rowSpan={rows.length} style={{textAlign:'center',padding:'4px'}}><input type="checkbox" aria-label={`Include ${item.code} in vendor invitation`}
      checked={item.invitable!==false&&!excludedItems.has(item.id)} disabled={selectionDisabled||item.invitable===false} onChange={event=>onIncludeChange(item.id,event.target.checked)}/></td>}
     <td rowSpan={rows.length} className="vendor-application-cell">{item.icon&&
      <FixtureSymbol url={item.icon} alt={item.category||`Fixture for ${item.code}`}/>}</td>
     <td rowSpan={rows.length}><strong>{item.code}</strong><div>{item.type}</div>
      {renderFinishImage?.(item)}{item.designChanges?.length>0&&<small className="vendor-change-label">Updated: {item.designChanges.join(', ')}</small>}</td>
     <td rowSpan={rows.length}>
      {item.earlierFinishRequirement&&<small className="vendor-change-label">Earlier issued requirement · offer awaiting finish confirmation</small>}
      <DesignRequirements text={item.requirements} finishes={item.finishes}/>
     </td>
     <td rowSpan={rows.length}>{item.quantity==null?'—':`${item.quantity} ${item.unit}`}{item.issuedQuantity!=null&&
      <small className="vendor-change-label">Originally {item.issuedQuantity} {item.unit}</small>}</td>
    </>}
    {!clientMode&&<td><div className="vendor-product-actions">
     {rowOffers.map(offer=>{
      const label=[offer.product.brand,offer.product.model].filter(Boolean).join(' · ')||'Spec Sheet';
      return <div key={offer.id}>
       {onEdit?<button type="button" className={offer.isAssessmentSelection?'vendor-assessed-product':undefined}
        aria-label={offer.isAssessmentSelection?label+' (selected in Product Assessment)':undefined}
        onClick={()=>onEdit(item,offer)}>{label}</button>:<span>{label}</span>}
       {offer.fittingLevelLink&&<small>Earlier fitting link</small>}
       {renderProductActions?.(item,offer)}
      </div>;
     })}
     {index===0&&item.assessedProduct&&!offers.some(offer=>offer.isAssessmentSelection)&&
      <span className="vendor-assessed-product" aria-label="Selected in Product Assessment">{item.assessedProduct}</span>}
     {index===0&&(unavailable.includes(item.id)?<span className="vendor-unavailable-label">Not available</span>:amendable&&onAdd&&
      <button type="button" onClick={()=>onAdd(item)}>{offers.length?'+ Add Equivalent':'+ Add Spec Sheet'}</button>)}
     {amendable&&onAvailability&&!offers.length&&<button className={unavailable.includes(item.id)?'':'vendor-unavailable-action'} type="button" onClick={()=>onAvailability(item,!unavailable.includes(item.id))}>{unavailable.includes(item.id)?'Mark available':'Not available'}</button>}
    </div>{index===0&&renderRevision?.(item,offers)}</td>}
    {renderDatasheet&&<td>{rowOffers.length?renderDatasheet(item,rowOffers[0]):'—'}</td>}
    {index===0&&renderCustomization&&<td rowSpan={rows.length} className="vendor-customization-cell">{renderCustomization(item)}</td>}
    {index===0&&renderColourSelection&&<td rowSpan={rows.length}>{renderColourSelection(item)}</td>}
   </tr>);
  })}</tbody>
 </table></div>;
}
function vendorSpecContext(project,item){
 return {project:project?.name||project?.projectName||'',location:project?.city||project?.location||'',area:project?.locality||project?.area||'',
  designIntent:scheduleDesignIntent(item.requirements),customization:item.customization,finishColourSelection:item.finishColourSelection};
}
function EntryEditor({entry,request,onClose,onSave,onDelete,invitationId,projectId,project}){
 const context=vendorSpecContext(project,entry.item);
 const level=entry.existing&&entry.product.specs?.manufacturerFamily?.level||'variant';
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const upload=async (file,originalDatasheet=false)=>{
  if(!file?.size||file.size>3*1024*1024)throw Error('Choose a nonempty file up to 3 MB.');
  return request(invitationId?'uploadVendorScheduleAsset':'uploadTechnicalProductAsset',{
   ...(invitationId?{invitationId}:{projectId}),name:file.name,file,originalDatasheet
  },'POST',120000);
 };
 const loadOriginal=invitationId&&entry.existing?()=>request('getVendorOfferDatasheet',{
  invitationId,offerId:invitationId+'-'+entry.product.id
 },'POST',90000):undefined;
 const ai=payload=>request('draftProductFromSpreadsheet',{...payload,...(invitationId?{invitationId}:{}),fittingCode:entry.item.code},'POST',invitationId?150000:100000);
 const save=async product=>{setBusy(true);setError('');try{await onSave({...product,...(level==='variant'?{recordKind:'variant'}:{})});onClose();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const remove=onDelete&&(async()=>{
  if(!window.confirm('Delete this manufacturer product from the vendor submission?'))return;
  setBusy(true);setError('');
  try{await onDelete();onClose();}catch(error){setError(error.message);}finally{setBusy(false);}
 });
 return <div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label="Manufacturer product"><header><h2>{entry.item.code} · Manufacturer product</h2><VendorProductActions onClose={onClose} onDelete={remove} busy={busy}/></header>{level!=='variant'?<ManufacturerFamilyEditor createAction="Add catalogue" context={{...context,vendorSpecification:true}} entryLevel={level} fitting={{fittingType:entry.item.code,type:entry.item.type,category:entry.item.category,iconUrl:fittingIcons[entry.item.icon]||entry.item.icon}} product={entry.product} onSave={save} onCancel={onClose} onUpload={upload} onUploadOriginal={invitationId?file=>upload(file,true):undefined} onAi={ai} busy={busy} saveError={error}/>:<CatalogueSpecEditor vendorSpecification createAction={invitationId?undefined:"Add product"} saved={!!entry.existing} context={context} fitting={{fittingType:entry.item.code,type:entry.item.type,category:entry.item.category,iconUrl:fittingIcons[entry.item.icon]||entry.item.icon}} product={entry.product} onSave={save} onCancel={onClose} onUpload={upload} onAi={ai} retainOriginal={invitationId?file=>upload(file,true):undefined} loadOriginal={loadOriginal} busy={busy} saveError={error}/>}</section></div>;
}
function VendorProductActions({onEdit,onDelete,onClose,busy}){
 return <div className="assessment-corner-actions vendor-spec-corner-actions" aria-label="Product actions">
  {onEdit&&<button type="button" disabled={busy} onClick={onEdit}><Pencil size={14}/>Edit</button>}
  {onDelete&&<button type="button" className="assessment-delete-product" disabled={busy} onClick={onDelete}><Trash2 size={14}/>Delete</button>}
  <button type="button" aria-label="Close product" title="Close" disabled={busy} onClick={onClose}><X size={18}/></button>
 </div>;
}

function SharedRevisionPreview({preview,project,invitationId,request,onClose}){
 const {round,sheet,view}=preview;
 const corrected=view==='corrected';
 const annotated=view==='annotations';
 const annotationAsset=annotated&&Boolean(sheet.annotationProduct);
 const product=corrected?sheet.corrected:annotationAsset?sheet.annotationProduct:sheet.product;
 const [images,setImages]=useState({});
 const load=slot=>request('getVendorOfferDatasheet',{invitationId,revisionId:round.id,offerId:sheet.id,slot,annotationAsset},'POST',90000);
 useEffect(()=>{
  if(!corrected&&!annotationAsset)return;
  let live=true;
  const slots={imageUrl:product.imageUrl,diagramUrl:product.specs?.diagramUrl,
   photometricUrl:product.specs?.specSheet?.photometricUrl,symbolsUrl:product.specs?.specSheet?.symbolsUrl,
   controlDiagramUrl:product.specs?.specSheet?.controlDiagramUrl};
  for(const [slot,url] of Object.entries(slots)){
   if(!url?.startsWith('https://drive.google.com/thumbnail?'))continue;
   load(slot).then(({mimeType,base64})=>{
    if(live)setImages(current=>({...current,[url]:`data:${mimeType};base64,${base64}`}));
   }).catch(()=>{});
  }
  return()=>{live=false;};
 },[preview,invitationId,request]);
 const source=view==='datasheet'?sheet.datasheet?.url:view==='original-file'?vendorDatasheetUrl(sheet.product):'';
 const title=view==='original-file'?'Original vendor datasheet':view==='datasheet'?'Studio datasheet':
  corrected?'Corrected specification':annotated?'Studio annotations':'Original submission';
 return <div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label={title}>
  <header><h2>{title}</h2><VendorProductActions onClose={onClose}/></header>
  {source?<VendorOriginalDatasheet link={source} sourceLabel={title} loadOriginal={()=>load(view==='original-file'?'original':'datasheet')} autoOpen/>:
   <ProductSpecSheet vendorSpecification showAttachmentResults product={product} imagePreviews={images}
    fitting={{fittingType:sheet.item.code,iconUrl:sheet.item.icon}} initialContext={vendorSpecContext(project,sheet.item)}
    accessories={sheet.accessories} markup={annotated?{marks:sheet.marks}:undefined}/>}
 </section></div>;
}
export function VendorSchedulePortal({request,invitationId}){
 const [data,setData]=useState(null),[entry,setEntry]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
 const [markedSheet,setMarkedSheet]=useState(null);
 const [sharedPreview,setSharedPreview]=useState(null);
 const [annotationDirty,setAnnotationDirty]=useState(false);
 const [downloading,setDownloading]=useState(false);
 const schedulePaper=useRef(null);
 const exportMenu=useRef(null);
 async function exportSchedule(format){
  if(!data||downloading)return;
  exportMenu.current?.removeAttribute('open');
  setDownloading(true);
  setError('');
  try{await (format==='pdf'?printVendorSchedule(schedulePaper.current):downloadVendorScheduleExcel(data));}
  catch(error){setError(error.message||'Export failed. Try again.');}
  finally{setDownloading(false);}
 }
 const load=()=>request('getVendorSchedule',{invitationId},'POST',90000).then(setData).catch(e=>setError(e.message));
 useEffect(()=>{load();},[invitationId]);
 const editable=['draft','revision','in progress','submitted'].includes(data?.status);
 const resubmitting=['revision','submitted'].includes(data?.status);
 const responded=data?.items.filter(item=>data.products.some(p=>p.itemId===item.id)||data.unavailable?.includes(item.id)).length||0;
 const rounds=data?.revisionRounds||[];
 const latest=rounds.at(-1);
 const revision=data?.status==='revision'&&!latest?.submittedAt?latest:undefined;
 const revisionReady=revision?.itemIds.every(id=>revision.responded.includes(id));
 const canAmendItem=item=>editable&&(!revision||revision.itemIds.includes(item.id));
 const canAmendPreview=preview&&canAmendItem(preview.item);
 const statusLabel=({'draft':'Not started','in progress':'In progress',revision:data?.feedback?'Revision requested':'Revision in progress',submitted:'Submitted for review',approved:'Approved',rejected:'Rejected'})[data?.status]||data?.status;
 const previewOffer=preview&&data?.products.find(offer=>offer.id===preview.offerId);
 const loadVendorAccessoryImage=(offer,accessoryFileId)=>request('getVendorOfferDatasheet',{
  invitationId,offerId:offer.id,accessoryFileId
 },'POST',90000);
 const canAnnotate=Boolean(previewOffer?.reviewSource&&['submitted','revision'].includes(data?.status));
 const openProduct=(item,offer)=>{
  setAnnotationDirty(false);
  setPreview({item,product:offer.product,offerId:offer.id});
 };
 const closeProduct=()=>{
  if(annotationDirty&&!window.confirm('Discard unsaved annotations?'))return false;
  setAnnotationDirty(false);setPreview(null);
  return true;
 };
 const saveAnnotations=async marks=>{
  const {version,marks:saved}=await request('saveVendorSpecAnnotations',{invitationId,offerId:previewOffer.id,
   source:previewOffer.reviewSource,expectedVersion:previewOffer.annotationVersion||'',marks},'POST',90000);
  setData(current=>{
   const currentOffer=current.products.find(offer=>offer.id===previewOffer.id);
   if(!currentOffer)return current;
   const product={...currentOffer,annotationVersion:version,annotations:saved};
   const summary={id:product.id,source:product.reviewSource,item:preview.item,product:product.product,marks:saved,current:true};
   return {...current,products:current.products.map(offer=>offer.id===product.id?product:offer),
    markedSheets:[...(current.markedSheets||[]).filter(sheet=>sheet.id!==product.id||!sheet.current),...(saved.length?[summary]:[])]};
  });
 };
 async function saveAccessories(accessories,expectedAccessories){
  const saved=await request('saveVendorScheduleProduct',{invitationId,itemId:preview.item.id,
   offerId:previewOffer.id,accessories,expectedAccessories},'POST',90000);
  setData(current=>({...current,status:saved.status,
   products:current.products.map(offer=>offer.id===previewOffer.id?{...offer,accessories:saved.accessories}:offer)}));
 }
 async function deleteOffer(item,product){
  await request('saveVendorScheduleProduct',{invitationId,itemId:item.id,deleteProductId:product.id},'POST',90000);
  await load();
 }
 async function deletePreview(){
  if(!window.confirm('Delete this manufacturer product from the vendor submission?'))return;
  setBusy(true);setError('');
  try{await deleteOffer(preview.item,preview.product);setPreview(null);}catch(error){setError(error.message);}finally{setBusy(false);}
 }
 const submit=async()=>{const missing=data.items.filter(item=>!data.products.some(p=>p.itemId===item.id)&&!data.unavailable?.includes(item.id)).length;if(!revision&&missing&&!window.confirm('Submit with '+missing+' fitting(s) without an offer?'))return;setBusy(true);setError('');try{await request('submitVendorSchedule',{invitationId});await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const respondToRevision=async(item,earlierOfferId)=>{
  if(earlierOfferId&&!window.confirm(`Confirm the earlier sheet applies to ${item.code} · ${finishVariantDescription(item.finishes)}?`))return;
  setBusy(true);setError('');
  try{
   await request('saveVendorScheduleProduct',{invitationId,itemId:item.id,revisionId:revision.id,...(earlierOfferId
    ?{earlierOfferId}:{confirmRevision:true})},'POST',90000);
   await load();
  }catch(error){setError(error.message);}finally{setBusy(false);}
 };
 const revisionCell=(item,offers)=>{
  if(!revision?.itemIds.includes(item.id))return null;
  if(revision.responded.includes(item.id))return <small>Revision response saved</small>;
  const earlier=revision.sheets.filter(sheet=>sheet.item.id!==item.id&&sheet.targetIds.includes(item.id));
  return <div className="vendor-finish-revision-actions"><strong>Revision requested</strong>
   {offers.length>0||data.unavailable?.includes(item.id)?<button type="button" disabled={busy}
    onClick={()=>respondToRevision(item)}>Confirm current response</button>:
    earlier.map(sheet=><button key={sheet.id} type="button" disabled={busy}
     onClick={()=>respondToRevision(item,sheet.id)}>Use earlier sheet · {sheet.product.model||sheet.product.brand||sheet.item.code}</button>)}
  </div>;
 };
 if(!data&&!error)return <div className="vendor-invitation-loading" role="status"><Loader2 size={16} aria-hidden="true"/> Loading invitation…</div>;
 return <main className="vendor-schedule vendor-portal">{error&&!data&&<p role="alert">{error}</p>}{data&&<><header className="vendor-response-toolbar"><div className="vendor-response-identity"><span>Partner</span><strong>{data.vendor}</strong></div><div className="vendor-response-status"><span>Status</span><strong>{statusLabel}</strong></div><div className="vendor-response-progress"><span>{responded} of {data.items.length} fittings responded</span><progress value={responded} max={data.items.length||1} aria-label="Fittings responded"/></div><div className="vendor-response-submit">
 <div className="vendor-response-buttons">
  <details ref={exportMenu} className="vendor-export-menu" onKeyDown={event=>{
   if(event.key==='Escape'){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}
  }}>
   <summary>{downloading?'Preparing export…':'Export'}</summary>
   <div className="vendor-export-options">
    <button type="button" disabled={downloading} onClick={()=>exportSchedule('excel')}>Download Excel</button>
    <button type="button" disabled={downloading} onClick={()=>exportSchedule('pdf')}>Save as PDF</button>
   </div>
  </details>
  {editable&&<button type="button" disabled={busy||!responded||Boolean(revision&&!revisionReady)} onClick={submit}>{busy?'Submitting…':resubmitting?'Resubmit for review':'Submit for review'}</button>}
 </div>
 {editable&&!responded&&<small>Add a product or mark a fitting unavailable.</small>}
 {revision&&!revisionReady&&<small>Respond to each requested revision before resubmitting.</small>}
 {editable&&responded>0&&data.status!=='submitted'&&(!revision||revisionReady)&&<small>Click {resubmitting?'Resubmit for review':'Submit for review'} to send your responses.</small>}
</div>{error&&<p className="vendor-response-error" role="alert">{error}</p>}</header>{data.feedback&&<p role="status">{data.feedback}</p>}
 {rounds.length>0&&<section className="vendor-revision-history" aria-label="Shared revisions">
  <h2>Shared revisions</h2>
  {[...rounds].reverse().map((round,index)=><details key={round.id} open={index===0||undefined}>
   <summary>{round.submittedAt?'Resubmitted':'Revision requested'} · {round.itemIds.length} fitting rows · {round.sharedAt.slice(0,10)}</summary>
   {round.feedback&&round.feedback!==data.feedback&&<p>{round.feedback}</p>}
   {round.sheets.map(sheet=><div className="vendor-row-actions" key={sheet.id}>
    <strong>{[sheet.item.code,sheet.product.model||sheet.product.brand,finishVariantDescription(sheet.item.finishes)].filter(Boolean).join(' · ')}</strong>
    <button type="button" onClick={()=>setSharedPreview({round,sheet,view:'original'})}>Original sheet</button>
    {sheet.marks.length>0&&<button type="button" onClick={()=>setSharedPreview({round,sheet,view:'annotations'})}>View annotations</button>}
    {vendorDatasheetUrl(sheet.product)&&<button type="button" onClick={()=>setSharedPreview({round,sheet,view:'original-file'})}>Original vendor datasheet</button>}
    {sheet.corrected&&<button type="button" onClick={()=>setSharedPreview({round,sheet,view:'corrected'})}>Corrected specification</button>}
    {sheet.datasheet&&<button type="button" onClick={()=>setSharedPreview({round,sheet,view:'datasheet'})}>Studio datasheet</button>}
   </div>)}
  </details>)}
 </section>}
 {data.markedSheets?.length>0&&<section className="vendor-marked-sheets" aria-label="Marked-up submission">
  <h2>Marked-up submission</h2>
  {data.markedSheets.map(sheet=><button type="button" key={sheet.id+'-'+sheet.source} onClick={()=>{
   const offer=sheet.current&&data.products.find(offer=>offer.id===sheet.id);
   if(offer)openProduct(sheet.item,offer);else setMarkedSheet(sheet);
  }}>
   {sheet.item.code} · {sheet.product.model||sheet.product.brand||'Spec sheet'}
  </button>)}
 </section>}
 {data.items.some(item=>item.designChanges?.length)&&
   <p className="vendor-schedule-change-notice" role="status">
    This schedule has changed since it was issued. Review the marked fittings before submitting or revising your offer.
   </p>}<div className="project-document-paper" ref={schedulePaper}><ScheduleHeading project={data.project}/><ScheduleRows canAmendItem={canAmendItem} renderRevision={revisionCell} renderCustomization={item=>item.customization||'—'} items={data.items} products={data.products} unavailable={data.unavailable||[]} onAvailability={editable?async(item,unavailable)=>{try{await request('saveVendorScheduleProduct',{invitationId,itemId:item.id,unavailable},'POST',90000);await load()}catch(e){setError(e.message)}}:undefined} onAdd={editable?item=>setEntry({item,product:freshProduct()}):undefined} onEdit={openProduct}/></div>{preview&&<div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label="Manufacturer product">
 {error&&<p role="alert">{error}</p>}
 <VendorProductActions busy={busy} onClose={closeProduct} onDelete={canAmendPreview&&!annotationDirty?deletePreview:undefined}
  onEdit={canAmendPreview?()=>{if(closeProduct())setEntry({...preview,existing:true});}:undefined}/>
 <ProductSpecSheet vendorSpecification showAttachmentResults initialContext={vendorSpecContext(data.project,preview.item)} fitting={{fittingType:preview.item.code,iconUrl:fittingIcons[preview.item.icon]||preview.item.icon}} product={preview.product}
  sheetToolsInSidebar accessories={previewOffer?.accessories} loadAccessoryImage={previewOffer?id=>loadVendorAccessoryImage(previewOffer,id):undefined}
  accessoryTools={canAmendPreview&&previewOffer?<VendorProductAccessories key={previewOffer.id} items={previewOffer.accessories} onSave={saveAccessories}
   loadImage={id=>loadVendorAccessoryImage(previewOffer,id)}
   onUploadAttachment={(file,isImage)=>request('uploadVendorScheduleAsset',{invitationId,name:file.name,file,accessoryImage:isImage,accessoryDrawing:!isImage},'POST',120000)}/>:undefined}
  markup={{marks:previewOffer?.annotations,onDirtyChange:setAnnotationDirty,onSave:canAnnotate?saveAnnotations:undefined,
   onRemoveMark:canAnnotate?id=>saveAnnotations(previewOffer.annotations.filter(mark=>mark.id!==id)):undefined,
   onRemoveComment:canAnnotate?id=>saveAnnotations(previewOffer.annotations.map(mark=>mark.id===id?{...mark,comment:''}:mark)):undefined}}/></section></div>}{entry&&<EntryEditor entry={entry} project={data.project} request={request} invitationId={invitationId} onClose={()=>setEntry(null)} onDelete={entry.existing?()=>deleteOffer(entry.item,entry.product):undefined} onSave={async product=>{await request('saveVendorScheduleProduct',{invitationId,itemId:entry.item.id,product},'POST',90000);await load();}}/>}
 {markedSheet&&<div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label="Marked-up submission">
  <VendorProductActions onClose={()=>setMarkedSheet(null)}/>
  <ProductSpecSheet vendorSpecification showAttachmentResults product={markedSheet.product} accessories={markedSheet.accessories}
   fitting={{fittingType:markedSheet.item.code,iconUrl:fittingIcons[markedSheet.item.icon]||markedSheet.item.icon}}
   initialContext={vendorSpecContext(data.project,markedSheet.item)} markup={{marks:markedSheet.marks}}/>
 </section></div>}{sharedPreview&&<SharedRevisionPreview key={sharedPreview.round.id+sharedPreview.sheet.id+sharedPreview.view} preview={sharedPreview}
  project={data.project} invitationId={invitationId} request={request} onClose={()=>setSharedPreview(null)}/>}</>}</main>;
}
export default function VendorSchedule({projectId,project,request,canEdit,onAssessment,snapshot,clientMode=false,manualMail=false}){
 const [data,setData]=useState(snapshot?.data||null),[invitations,setInvitations]=useState(snapshot?.vendors||{invitations:[],products:[]}),[vendor,setVendor]=useState(''),[email,setEmail]=useState(''),[entry,setEntry]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reviewProduct,setReviewProduct]=useState(null);
 const [mail,setMail]=useState(null),[mailError,setMailError]=useState(''),[reviewId,setReviewId]=useState(''),[showArchived,setShowArchived]=useState(false);
 const [revisionDraft,setRevisionDraft]=useState(null);
 const [annotationDirty,setAnnotationDirty]=useState(false);
 const [customizationDraft,setCustomizationDraft]=useState({});
 const [colourDraft,setColourDraft]=useState({});
 const customizationDirty=Object.keys(customizationDraft).length>0||Object.keys(colourDraft).length>0;
 const [excludedItems,setExcludedItems]=useState(()=>new Set());
 useEffect(()=>setExcludedItems(new Set()),[projectId]);
 const [loadRevision,setLoadRevision]=useState(0),[detailsLoading,setDetailsLoading]=useState(true),[detailsError,setDetailsError]=useState(''),[vendorError,setVendorError]=useState('');
 useEffect(()=>{
  if(snapshot){
   let live=true;
   setData(snapshot.data);
   setInvitations(snapshot.vendors);
   setDetailsLoading(false);
   if(clientMode&&canEdit){
    setVendorError('');
    request('listVendorSchedules',{projectId},'POST',90000)
     .then(result=>{if(live)setInvitations(result);})
     .catch(error=>{if(live)setVendorError(error.message);});
   }
   return()=>{live=false;};
  }
  let live=true;
  setData(null);setCustomizationDraft({});setColourDraft({});setError('');setDetailsError('');setVendorError('');setDetailsLoading(true);
  setInvitations({invitations:[],products:[]});setNotice('');setEntry(null);setReviewProduct(null);setMail(null);setReviewId('');setRevisionDraft(null);setShowArchived(false);
  if(!projectId)return;
  const design=request('getTechnicalDocumentation',{projectId},'POST',90000);
  const assessment=(request.fresh||request)('getProductAssessment',{projectId},'POST',90000);
  const zones=request('listFloorZones',{projectId},'POST',90000);
  const updates=request('listTechnicalFittings',{},'GET',90000);
  const seed=fetch('/technical-library/database.json').then(response=>{
   if(!response.ok)throw Error('Product Database could not load.');
   return response.json();
  });
  design.then(d=>{
   if(live)setData({d,z:[],fittings:[]});
  }).catch(error=>live&&setError(error.message));
  Promise.allSettled([zones,updates,seed,assessment]).then(async results=>{
   await design;
   if(!live)return;
   const [zoneResult,updatesResult,seedResult,assessmentResult]=results;
   const fittings=new Map((seedResult.value?.fittings||[]).map(fitting=>[fitting.id,fitting]));
   (updatesResult.value||[]).forEach(fitting=>fittings.set(fitting.id,{...fittings.get(fitting.id),...fitting}));
   setData(current=>({...current,z:zoneResult.value||[],assessment:assessmentResult.value,
    fittings:[...fittings.values()].filter(fitting=>!fitting.deleted)}));
   const failures=results.filter(result=>result.status==='rejected');
   if(failures.length)setDetailsError(failures.map(result=>result.reason?.message||'Schedule details could not load.').join(' · '));
  }).catch(()=>{}).finally(()=>live&&setDetailsLoading(false));
  request('listVendorSchedules',{projectId},'POST',90000).then(result=>{
   if(live)setInvitations(result);
  }).catch(error=>live&&setVendorError(error.message));
  return()=>{live=false;};
 },[projectId,loadRevision,request,snapshot,clientMode,canEdit]);
 const {items,quoteItems}=useMemo(()=>{
  if(!data?.assessment)return {items:[],quoteItems:[]};
  const fittings=data.fittings.map(({id,fittingType,category,iconUrl})=>({id,fittingType,category,iconUrl}));
  const rows=buildColumnTable(data.d,data.z,fittings).rows;
  const bySource=new Map(rows.flatMap(r=>r.sourceIndices.map(i=>[i,r])));
  const byCode=new Map(fittings.map(f=>[String(f.fittingType).trim().toUpperCase().replace(/\s/g,''),f]));
  const toItem=g=>{
   const fitting=byCode.get(String(g.code).trim().toUpperCase().replace(/\s/g,''));
   const related=[...new Set(g.sourceIndices.map(i=>bySource.get(i)).filter(Boolean))];
   let icon=g.icon;
   if(!icon){
    const iconCounts=new Map();
    const selectedRows=related.filter(row=>row.override?.fixture?.url);
    for(const row of selectedRows.length?selectedRows:related){
     const rowIcon=row.override?.fixture?.url||row.icon;
     if(rowIcon)iconCounts.set(rowIcon,(iconCounts.get(rowIcon)||0)+1);
    }
    icon=[...iconCounts].sort((a,b)=>b[1]-a[1])[0]?.[0];
   }
   return {id:g.id,code:g.code,type:g.type,quantity:g.quantity,unit:g.unit,category:applicationCategory(fitting,g.type),icon:fittingIcons[icon]||icon,requirements:designRequirements(data.d,g,related),sourceIndices:g.sourceIndices,finishes:g.finishes,finishColourSelection:scheduleFinishColourSelection(data.d,g.sourceIndices),customization:[...new Set(sourceFieldValues(data.d,g.sourceIndices,'customization').map(field=>field.value.trim()).filter(value=>value&&value!=='<>'))].join('\n')};
  };
  const quoteItems=vendorScheduleGroups(data.d,data.assessment,fittings).map(toItem)
   .sort((a,b)=>categoryOrder(a.category)-categoryOrder(b.category));
  const available=new Set(quoteItems.map(item=>item.id));
  const items=vendorScheduleGroups(data.d,data.assessment,fittings,false,{includeAssessed:!clientMode}).map(group=>({
   ...toItem(group),invitable:available.has(group.id)
  })).sort((a,b)=>categoryOrder(a.category)-categoryOrder(b.category));
  return {items,quoteItems};
 },[data,clientMode]);
 const assessedItems=useMemo(()=>{
  if(!data?.assessment||clientMode)return new Map();
  const vendorFittings=invitations.products.filter(offer=>{
   const invitation=invitations.invitations.find(item=>item.id===offer.invitationId);
   return ['submitted','approved'].includes(invitation?.status);
  }).map(offer=>({id:'vendor-'+offer.id,fittingType:offer.code,scheduleItemId:offer.itemId,products:[offer.product]}));
  const groups=assessmentGroups(data.d,[...data.fittings,...vendorFittings],{splitVariants:true,includeMedia:false}).groups;
  const bySource=new Map(groups.flatMap(group=>group.sourceIndices.map(index=>[index,group])));
  const selected=new Map(groups.filter(group=>!data.assessment.groups?.[group.id]?.recommendation)
   .map(group=>[group,assessmentSelection(group,data.assessment,groups)]));
  return new Map(items.flatMap(item=>{
   const option=selected.get(bySource.get(item.sourceIndices[0]));
   return option?[[item.id,option]]:[];
  }));
 },[data,items,invitations,clientMode]);
 const scheduleProducts=invitations.products.flatMap(offer=>scheduleItemsForLinkedOffer(items,offer).map(item=>{
  const fittingLevelLink=item.id.includes('|FINISH:')&&item.id!==offer.itemId;
  const assessed=assessedItems.get(item.id);
  const catalogOption=assessed&&catalogOptionsForCode(item.code,[{id:'vendor-'+offer.id,fittingType:item.code,products:[offer.product]}])[0];
  const isAssessmentSelection=!fittingLevelLink&&!!catalogOption&&(catalogOption.id===assessed.id||
   !assessed.id.startsWith('catalog-')&&catalogOption.article===assessed.article&&catalogOption.brand===assessed.brand);
  return {...offer,itemId:item.id,isAssessmentSelection,fittingLevelLink};
 }));
 const presentedItems=items.map(item=>{
  const assessed=assessedItems.get(item.id);
  return assessed?{...item,assessedProduct:[assessed.brand,assessed.article].filter(Boolean).join(' · ')}:item;
 });
 const selectedItems=quoteItems.filter(item=>!excludedItems.has(item.id));
 function includeItem(id,included){
  setExcludedItems(previous=>{
   const next=new Set(previous);
   if(included)next.delete(id);
   else next.add(id);
   return next;
  });
 }
 const reload=async()=>setInvitations(await request('listVendorSchedules',{projectId},'POST',90000));
 const perform=async action=>{setBusy(true);setError('');setNotice('');try{await action();}catch(e){setError(e.message);}finally{setBusy(false);}};
 async function saveCustomization(){
  setBusy(true);setError('');
  try{
   const edits=items.flatMap(item=>item.sourceIndices.flatMap(rowIndex=>[
    ...(Object.hasOwn(customizationDraft,item.id)?[{rowIndex,field:'customization',value:customizationDraft[item.id]}]:[]),
    ...(Object.hasOwn(colourDraft,item.id)?[{rowIndex,field:'finishColours',value:colourDraft[item.id].join(',')||'none'}]:[]),
   ]));
   if(!edits.length)return true;
   const next=applyOutputEdits(data.d,edits);
   const saved=await request('saveTechnicalDocumentation',{projectId,headers:next.headers,rows:next.rows,rules:next.rules||{},overrides:next.overrides||{},sourceText:next.sourceText,sourceName:next.sourceName,manualRows:next.manualRows||[],expectedVersion:data.d.version},'POST',150000);
   setData(previous=>({...previous,d:saved}));
   setCustomizationDraft({});
   setColourDraft({});
   setNotice('Schedule details saved.');
   return true;
  }catch(error){setError(error.message);return false;}
  finally{setBusy(false);}
 }
 const customizationChange=useMemo(()=>({customizationDraft,colourDraft}),[customizationDraft,colourDraft]);
 const detailsAutosave=useTechnicalAutosave({dirty:customizationDirty,ready:canEdit&&!clientMode&&!!data&&!busy,change:customizationChange,save:saveCustomization});
 function finishImageCell(item){
  if(clientMode||!finishVariantDescription(item.finishes))return null;
  const image=data.d.overrides?.[scheduleFinishImageKey(item.id)]?.reference;
  return image?<div className="vendor-finish-image">
   <ScheduleFinishImage key={image.url} projectId={projectId} item={item} request={request}/>
  </div>:null;
 }
 function customizationCell(item){
  if(!canEdit||clientMode)return item.customization;
  return <textarea rows={3} maxLength={1000} value={customizationDraft[item.id]??item.customization} readOnly={busy}
   aria-label={`Special considerations for ${item.code}`} onChange={event=>{
    const value=event.target.value;
    setCustomizationDraft(previous=>{
     const next={...previous};
     if(value===item.customization)delete next[item.id];
     else next[item.id]=value;
     return next;
    });
   }}/>;
 }
 function specSheetItem(item){
  return {...item,finishColourSelection:colourDraft[item.id]??item.finishColourSelection};
 }
 function colourSelection(item){
  const saved=finishColours(item.finishColourSelection);
  const selected=colourDraft[item.id]??saved;
  return <div className="vendor-colour-selection">
   {finishColourFields.map(([key,label])=><label key={key}><input type="checkbox" disabled={busy}
    aria-label={label+' for '+item.code} checked={selected.includes(key)} onChange={event=>{
     const next=finishColours(event.target.checked?[...selected,key]:selected.filter(value=>value!==key));
     setColourDraft(previous=>{
      const drafts={...previous};
      if(next.join()===saved.join())delete drafts[item.id];
      else drafts[item.id]=next;
      return drafts;
     });
    }}/>{label}</label>)}
  </div>;
 }
 const review=invitations.invitations.find(invitation=>invitation.id===reviewId);
 const offersFor=id=>invitations.products.filter(offer=>offer.invitationId===id);
 const reviewOffers=review?offersFor(review.id):[];
 const reviewItems=submissionReviewItems(review?.items||[],clientMode?[]:items);
 for(const offer of reviewOffers){
  if(reviewItems.has(offer.itemId))continue;
  const matches=scheduleItemsForLinkedOffer(items,offer);
  const item=offer.reviewItem||(matches.length===1?matches[0]:undefined);
  reviewItems.set(offer.itemId,{code:offer.code,category:offer.category,...item,id:offer.itemId});
 }
 for(const id of review?.unavailable||[]){
  if(!reviewItems.has(id))reviewItems.set(id,items.find(item=>item.id===id)||{id,code:id});
 }
 const inactive=invitation=>invitation.archivedAt||invitation.accessRevokedAt||invitation.status==='revoked'||Date.parse(invitation.expires)<=Date.now();
 const [editStudioSpec,setEditStudioSpec]=useState(false);
 const [sourceView,setSourceView]=useState(false),[showPreviousSheet,setShowPreviousSheet]=useState(false);
 const openReviewSheet=(item,offer,previous=false)=>{
  setSourceView(false);setShowPreviousSheet(previous);
  setEditStudioSpec(false);
  setAnnotationDirty(false);
  const requirement=review?item:offer.reviewItem||item;
  setReviewProduct({id:offer.id,invitationId:offer.invitationId,item:specSheetItem(requirement),product:offer.product});
 };
 const closeReviewSheet=async()=>{
  if(!await finishTechnicalEdits())return;
  if(annotationDirty&&!window.confirm('Discard unsaved annotations?'))return;
  setAnnotationDirty(false);setEditStudioSpec(false);setReviewProduct(null);
 };
 const previewOffer=reviewProduct&&invitations.products.find(offer=>offer.id===reviewProduct.id);
 const previewInvitation=reviewProduct&&invitations.invitations.find(invite=>invite.id===reviewProduct.invitationId);
 const saveAnnotations=async marks=>{
  const result=await request('reviewVendorSchedule',{action:'saveAnnotations',projectId,
   invitationId:previewInvitation.id,offerId:previewOffer.id,source:previewOffer.reviewSource,
   expectedVersion:previewOffer.annotationVersion||'',marks,shareWithRevision:true},'POST',90000);
  setInvitations(current=>({...current,products:current.products.map(offer=>offer.id===previewOffer.id?
   {...offer,annotations:result.marks,annotationVersion:result.version,staleAnnotations:false}:offer)}));
 };
 const previousSheet=showPreviousSheet?previewOffer?.previousMarkedSheet:undefined;
 const removeAnnotation=async (markId,action)=>{
  const result=await request('reviewVendorSchedule',{action,projectId,
   invitationId:previewInvitation.id,offerId:previewOffer.id,source:previousSheet?.source||previewOffer.reviewSource,
   expectedVersion:previewOffer.annotationVersion||'',markId},'POST',90000);
  setInvitations(current=>({...current,products:current.products.map(offer=>{
   if(offer.id!==previewOffer.id)return offer;
   if(previousSheet)return {...offer,previousMarkedSheet:{...offer.previousMarkedSheet,marks:result.marks}};
   return {...offer,annotations:result.marks,annotationVersion:result.version??offer.annotationVersion};
  })}));
 };
 const correctedProduct=previewOffer?.studioProduct;
 const [cropPreviews,setCropPreviews]=useState({});
 useEffect(()=>{
  setCropPreviews({});
  if(!correctedProduct||clientMode)return;
  const specs=correctedProduct.specs||{};
  const assetUrls={imageUrl:correctedProduct.imageUrl,diagramUrl:specs.diagramUrl,
   photometricUrl:specs.specSheet?.photometricUrl,symbolsUrl:specs.specSheet?.symbolsUrl,
   controlDiagramUrl:specs.specSheet?.controlDiagramUrl};
  let live=true;
  for(const [slot,url] of Object.entries(assetUrls)){
   if(!url?.startsWith('https://drive.google.com/thumbnail?'))continue;
   request('getVendorSpecAsset',{projectId,invitationId:previewOffer.invitationId,offerId:previewOffer.id,slot},'POST',90000)
    .then(({mimeType,base64})=>{if(live)setCropPreviews(previous=>({...previous,[url]:`data:${mimeType};base64,${base64}`}));})
    .catch(()=>{});
  }
  return ()=>{live=false;};
 },[correctedProduct,previewOffer?.id,projectId,request,clientMode]);
 const studioDatasheet=previewOffer?.studioDatasheet;
 const loadOriginal=(slot='')=>request('getVendorSpecAsset',{projectId,
  invitationId:previewInvitation.id,offerId:previewOffer.id,slot},'POST',90000);
 const loadStudioDatasheet=()=>loadOriginal('studioDatasheet');
 const loadStudioAccessoryImage=(offer,accessoryFileId)=>request('getVendorSpecAsset',{
  projectId,invitationId:offer.invitationId,offerId:offer.id,accessoryFileId
 },'POST',90000);
 const saveStudioDatasheet=async file=>{
  const saved=await request('saveStudioOfferDatasheet',{projectId,invitationId:previewInvitation.id,
   offerId:previewOffer.id,expectedVersion:studioDatasheet?.version||'',name:file.name,file},'POST',120000);
  setInvitations(current=>({...current,products:current.products.map(offer=>offer.id===previewOffer.id?
   {...offer,studioDatasheet:saved}:offer)}));
 };


 const saveStudioSpec=async product=>{
  const result=await request('reviewVendorSchedule',{action:'saveStudioSpec',projectId,
   invitationId:previewInvitation.id,offerId:previewOffer.id,source:previewOffer.reviewSource,
   expectedVersion:previewOffer.correctionVersion||'',product},'POST',90000);
  setInvitations(current=>({...current,products:current.products.map(offer=>offer.id===previewOffer.id?
   {...offer,studioProduct:result.product,correctionVersion:result.version}:offer)}));
 };
 const uploadStudioSpec=file=>request('uploadTechnicalProductAsset',{projectId,name:file.name,file,studioSpecImage:true},'POST',120000);
 const canUpdateSpec=canEdit&&!clientMode&&previewOffer?.reviewSource&&previewInvitation&&!previewInvitation.archivedAt&&
  ['submitted','revision','approved'].includes(previewInvitation.status);
 const vendorSource=vendorDatasheetUrl(reviewProduct?.product);
 const datasheetLink=studioDatasheet?.url||vendorSource;
 const loadDatasheet=studioDatasheet?loadStudioDatasheet:loadOriginal;

 const canInvite=canEdit&&!busy&&!customizationDirty&&!detailsLoading&&!detailsError&&selectedItems.length>0&&vendor.trim()&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
 function compose(invitation){
  const recipient=invitation||{vendor:vendor.trim(),email:email.trim()};
  const name=project?.projectName||project?.name||'the project';
  const scope=invitation?'the selected fittings':selectedItems.length+' selected fittings';
  setMailError('');
  setMail({...recipient,items:selectedItems.map(({sourceIndices,...item})=>item),cc:'',bcc:'',
   subject:'Luminaire submission request — '+name,
   body:`Dear ${recipient.vendor},

Please review the luminaire schedule for ${name} and submit your proposed products for ${scope}. Include the manufacturer specification sheets and any available test reports.

[Open luminaire schedule]

Please sign in using ${recipient.email}. If a fitting is unavailable, mark it as Not available in the schedule.

Regards,
Enlighten Design Co.`});
 }
 async function createInvitation(details){
  return request('createVendorSchedule',{projectId,vendor:details.vendor,email:details.email,items:details.items},'POST',90000);
 }
 const copyNewLink=()=>perform(async()=>{
  const created=await createInvitation({vendor,email,items:selectedItems.map(({sourceIndices,...item})=>item)});
  setNotice(invitationLink(created.id));setVendor('');setEmail('');
  await reload();
 });
 async function sendMail(event){
  event.preventDefault();
  if(busy)return;
  setBusy(true);
  setMailError('');
  try{
   const {id}=mail.id?mail:await createInvitation(mail);
   setMail(previous=>({...previous,id}));
   if(manualMail){
    const link=invitationLink(id);
    const params=new URLSearchParams({subject:mail.subject,body:mail.body.replaceAll('[Open luminaire schedule]',link)});
    if(mail.cc)params.set('cc',mail.cc);
    if(mail.bcc)params.set('bcc',mail.bcc);
    window.location.href='mailto:'+encodeURIComponent(mail.email)+'?'+params.toString().replaceAll('+','%20');
    setMail(null);setNotice('Invitation ready to send from your email app.');
    if(!mail.id){setVendor('');setEmail('');}
    await reload();return;
   }
   const result=await request('reviewVendorSchedule',{projectId,invitationId:id,action:'sendMail',cc:mail.cc,bcc:mail.bcc,subject:mail.subject,body:mail.body},'POST',90000);
   if(!result?.mailSentAt)throw Error('The server did not confirm sending the invitation.');
   setMail(null);
   setNotice('Invitation email sent.');
   if(!mail.id){setVendor('');setEmail('');}
   await reload();
  }catch(error){
   setMailError(/script\.send_mail|permissions are not sufficient.*MailApp/i.test(error.message)
    ?'The Apps Script deployment needs permission to send mail. Copy the invitation link to share it manually.'
    :error.message);
  }
  finally{setBusy(false);}
 }
 const manage=(invitation,action)=>perform(async()=>{
  if(action==='delete'&&!window.confirm('Delete this unused invitation and disable its link?'))return;
  await request('reviewVendorSchedule',{projectId,invitationId:invitation.id,action});
  await reload();
 });
 const decide=(invitation,status)=>perform(async()=>{
  await request('reviewVendorSchedule',{projectId,invitationId:invitation.id,status});
  await reload();
 });
 const openRevision=invitation=>{
  const issued=invitation.items||[];
  const current=items.filter(item=>issued.some(original=>revisionSourceMatches(original,item)));
  const earlier=issued.filter(item=>!current.some(candidate=>revisionSourceMatches(item,candidate)));
  setError('');setRevisionDraft({items:orderScheduleFinishRows([...current,...earlier]),itemIds:[],feedback:''});
 };
 const shareRevision=event=>{
  event.preventDefault();
  if(busy||!revisionDraft.itemIds.length)return;
  void perform(async()=>{
   await request('reviewVendorSchedule',{action:'shareRevision',projectId,invitationId:review.id,
    itemIds:revisionDraft.itemIds,feedback:revisionDraft.feedback},'POST',90000);
   setRevisionDraft(null);
   setNotice('Revision shared through the existing vendor invitation.');
   await reload();
  });
 };
 const publish=async(item,product)=>{
  const all=new Map(data.fittings.map(f=>[f.id,f]));
  const updates=await (request.fresh?request.fresh('listTechnicalFittings',{},'GET',90000):request('listTechnicalFittings',{},'GET',90000));
  updates.forEach(f=>all.set(f.id,{...all.get(f.id),...f}));
  const fitting=[...all.values()].find(f=>!f.deleted&&String(f.fittingType).trim().toUpperCase()===String(item.code).trim().toUpperCase())||{id:'fitting-'+crypto.randomUUID(),fittingType:item.code,category:item.category,products:[]};
  const saved=await request('saveTechnicalFitting',{projectId,fitting:{...fitting,products:[...(fitting.products||[]).filter(p=>p.id!==product.id),product]},expectedCatalogVersion:fitting.catalogVersion||''},'POST',90000);
  setData(old=>({...old,fittings:[...old.fittings.filter(f=>f.id!==saved.id),saved]}));request.invalidate?.('listTechnicalFittings');
 };

 return <section className="vendor-schedule">{error&&<p role="alert">{error} {!customizationDirty&&<button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button>}</p>}{projectId&&!data&&!error&&<TechnicalDocumentLoading>Loading luminaire schedule…</TechnicalDocumentLoading>}{data&&<><header className="vendor-toolbar vendor-schedule-summary"><span>{items.length} fitting types</span>{detailsError&&<span role="alert">{detailsError} <button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button></span>}<button onClick={async()=>{if(await finishTechnicalEdits())onAssessment?.()}}>Open Product Assessment</button>{canEdit&&customizationDirty&&<span role="status">{detailsAutosave.failed?<>Changes pending <button disabled={busy} onClick={detailsAutosave.retry}>Retry</button> <button disabled={busy} onClick={()=>{
   if(window.confirm('Discard pending edits and reload the latest schedule?')){
    request.invalidate?.('getTechnicalDocumentation',{projectId});
    setLoadRevision(current=>current+1);
   }
  }}>Reload latest</button></>:'Saving schedule details…'}</span>}</header><div className="project-document-paper"><ScheduleHeading project={project}/><ScheduleTable key={projectId} clientMode={clientMode} canShowCustomization={canEdit} renderCustomization={customizationCell} renderFinishImage={finishImageCell} renderColourSelection={canEdit&&!clientMode?colourSelection:undefined} items={presentedItems} excludedItems={excludedItems} onIncludeChange={canEdit?includeItem:undefined} selectionDisabled={busy||detailsLoading} products={scheduleProducts} onEdit={openReviewSheet} onAdd={canEdit&&!clientMode&&!detailsLoading&&!detailsError?item=>setEntry({item:specSheetItem(item),product:freshProduct()}):undefined}/></div>{canEdit&&<section className="vendor-invite" aria-labelledby="vendor-invite-heading">
 <header className="vendor-invite-heading">
  <h3 id="vendor-invite-heading">Invite a vendor</h3>
  <p>{selectedItems.length} of {quoteItems.length} fittings selected</p>
 </header>

 <div className="vendor-invite-fields">
  <label>Vendor name<input value={vendor} onChange={e=>setVendor(e.target.value)}/></label>
  <label>Vendor’s Google account email<input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
  <div className="vendor-row-actions">
   <button className="vendor-primary" disabled={!canInvite} onClick={()=>compose()}>{manualMail?'Draft email':'Send mail'}</button>
   <button disabled={!canInvite} onClick={copyNewLink}>Create link</button>
  </div>
 </div>
 {notice&&(notice.startsWith("http")?<div className="vendor-invite-link"><input aria-label="Vendor invitation link" readOnly value={notice}/><button onClick={()=>navigator.clipboard.writeText(notice).catch(error=>setError(error.message))}>Copy link</button></div>:<span role="status">{notice}</span>)}
</section>}
<header className="vendor-invite-heading vendor-submissions-heading">
 <h3>Vendor Invitations &amp; Submissions</h3>
 <label><input type="checkbox" checked={showArchived} onChange={event=>setShowArchived(event.target.checked)}/> Show archived</label>
</header>
{vendorError&&<p role="alert">{vendorError} <button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button></p>}
<div className="vendor-schedule-scroll"><table>
 <thead><tr><th>Vendor</th><th>Invitation</th><th>Submission</th><th>Next action</th></tr></thead>
 <tbody>{invitations.invitations.filter(i=>showArchived||!i.archivedAt).map(i=>{
  const offers=offersFor(i.id);
  const status={draft:'Awaiting submission','in progress':'In progress',submitted:'Submitted',revision:'Revision requested',approved:'Approved',rejected:'Rejected',revoked:'Awaiting submission'}[i.status]||i.status;
  const reviewable=offers.length>0||['submitted','revision','approved','rejected'].includes(i.status);
  return <tr key={i.id}>
   <td><strong>{i.vendor}</strong><div>{i.email}</div></td>
   <td>{i.archivedAt?'Archived':i.accessRevokedAt||i.status==='revoked'?'Access revoked':inactive(i)?'Expired':i.mailSentAt?'Email sent':'Link created'}</td>
   <td>{status}{reviewable&&<div>{offers.length} product {offers.length===1?'sheet':'sheets'}{i.unavailable?.length>0&&` · ${i.unavailable.length} unavailable`}</div>}</td>
   <td><div className="vendor-row-actions">
    {reviewable&&<button onClick={()=>setReviewId(i.id)}>{i.status==='submitted'&&!i.archivedAt?'Review submission':'View submission'}</button>}
    {canEdit&&!reviewable&&!inactive(i)&&<button disabled={busy} onClick={()=>compose(i)}>{i.mailSentAt?'Resend mail':'Send mail'}</button>}
    {canEdit&&!i.archivedAt&&<details className="vendor-row-menu"><summary>Manage</summary><div className="vendor-row-actions">
     {!inactive(i)&&<><button disabled={busy} onClick={()=>perform(async()=>{await navigator.clipboard.writeText(invitationLink(i.id));setNotice('Invitation link copied.');})}>Copy link</button>
     {reviewable&&<button disabled={busy} onClick={()=>compose(i)}>{i.mailSentAt?'Resend mail':'Send mail'}</button>}
     <button disabled={busy} onClick={()=>manage(i,'revoke')}>Revoke access</button></>}
     <button disabled={busy} onClick={()=>manage(i,'archive')}>Archive</button>
     {['draft','revoked'].includes(i.status)&&!i.mailSentAt&&!offers.length&&!i.unavailable?.length&&<button disabled={busy} onClick={()=>manage(i,'delete')}>Delete invitation</button>}
    </div></details>}
   </div></td></tr>;
 })}</tbody></table></div>
{mail&&<div className="vendor-editor-overlay"><section className="vendor-editor vendor-communication" role="dialog" aria-modal="true" aria-label="Invitation email">
 <header><h2>Invitation email</h2><button disabled={busy} onClick={()=>setMail(null)}>Close</button></header>
 <form onSubmit={sendMail}>
  <label>To<input readOnly value={mail.email}/></label>
  {['cc','bcc','subject','body'].map(key=><label key={key}>{{cc:'CC',bcc:'BCC',subject:'Subject',body:'Cover letter'}[key]}
   {key==='body'?<textarea required rows={11} maxLength={16000} value={mail.body} disabled={busy} onChange={event=>setMail({...mail,body:event.target.value})}/>:
    <input required={key==='subject'} maxLength={key==='subject'?250:4000} value={mail[key]} disabled={busy} onChange={event=>setMail({...mail,[key]:event.target.value})}/>}
  </label>)}
  {mailError&&<p role="alert">{mailError}</p>}
  {mail.id&&mailError&&<button type="button" disabled={busy} onClick={async()=>{
   try{await navigator.clipboard.writeText(invitationLink(mail.id));setNotice('Invitation link copied.');setMail(null);await reload();}
   catch(error){setMailError(error.message);}
  }}>Copy invitation link</button>}
  <button className="vendor-primary" disabled={busy}>{busy?'Saving…':manualMail?'Open email draft':'Send invitation'}</button>
 </form>
</section></div>}
{review&&!reviewProduct&&<div className="vendor-editor-overlay"><section className="vendor-editor vendor-submission-review" role="dialog" aria-modal="true" aria-label="Vendor submission">
 <header><h2>{review.vendor}</h2><button onClick={()=>{setReviewId('');setRevisionDraft(null);}}>Close</button></header>
 {review.feedback&&<p>{review.feedback}</p>}
 <ScheduleRows items={[...reviewItems.values()]} products={reviewOffers} unavailable={review.unavailable}
  onEdit={openReviewSheet} renderCustomization={item=>item.customization||'—'}
  renderDatasheet={(item,offer)=>{
   const link=vendorDatasheetUrl(offer.product);
   if(!link)return '—';
   const name=offer.product.model||offer.product.brand||item.code;
   return clientMode?<a href={link} target="_blank" rel="noopener noreferrer">View datasheet</a>:
    <button type="button" aria-label={`View vendor datasheet for ${name}`} onClick={()=>{
     openReviewSheet(item,offer);setSourceView(true);
    }}>View datasheet</button>;
  }}
  renderProductActions={(item,offer)=><>
   <OfferedFinishDifferences item={item} product={offer.studioProduct||offer.product}/>
   {offer.previousMarkedSheet&&<button type="button" onClick={()=>openReviewSheet(item,offer,true)}>Previous marked sheet</button>}
   {canEdit&&!clientMode&&review.status==='approved'&&<button type="button" disabled={busy} onClick={()=>perform(async()=>{
    await publish({code:offer.code,category:offer.category},offer.product);setNotice('Added to Application Database');
   })}>Add to database</button>}
  </>}/>
 {canEdit&&!inactive(review)&&['submitted','approved'].includes(review.status)&&!revisionDraft&&<div className="vendor-row-actions">
  <button disabled={busy||detailsLoading} onClick={()=>openRevision(review)}>Request revision with specs and annotations</button>
  {review.status==='submitted'&&<><button disabled={busy} onClick={()=>decide(review,'approved')}>Approve for project</button>
   <button disabled={busy} onClick={()=>decide(review,'rejected')}>Reject</button></>}
 </div>}
 {revisionDraft&&<form className="vendor-revision-form" onSubmit={shareRevision}>
  <h3>Choose fittings to revise</h3>
  <p>Saved corrected specs and annotations for the selected rows will be shared on the existing link.</p>
  <fieldset disabled={busy}><legend>Fittings</legend>
   {revisionDraft.items.map(item=>{const ip=item.id.match(/\|IP:([^|]+)/)?.[1];return <label key={item.id}>
    <input type="checkbox" checked={revisionDraft.itemIds.includes(item.id)} onChange={event=>{
     const checked=event.target.checked;
     setRevisionDraft(current=>({...current,itemIds:checked?[...current.itemIds,item.id]:current.itemIds.filter(id=>id!==item.id)}));
    }}/>
    {[item.code,ip&&`IP${ip}`,finishVariantDescription(item.finishes),`${item.quantity} ${item.unit}`].filter(Boolean).join(' · ')}
   </label>;})}
  </fieldset>
  <label>Revision note<textarea value={revisionDraft.feedback} rows={3} maxLength={1000} disabled={busy}
   onChange={event=>{const feedback=event.target.value;setRevisionDraft(current=>({...current,feedback}));}}/></label>
  {error&&<p role="alert">{error}</p>}
  <div className="vendor-row-actions">
   <button type="button" disabled={busy} onClick={()=>setRevisionDraft(null)}>Cancel</button>
   <button type="submit" disabled={busy||!revisionDraft.itemIds.length}>{busy?'Sharing…':'Share revision'}</button>
  </div>
 </form>}
</section></div>}
{reviewProduct&&<div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true"
 aria-label={editStudioSpec?'Update vendor datasheet':sourceView?'Vendor datasheet':'Review manufacturer product'}>
 {!editStudioSpec&&!sourceView&&<VendorProductActions onClose={closeReviewSheet}/>}
 {review&&!previousSheet&&<section className="vendor-review-requirements" aria-label="Design requirements">
  <strong>{reviewProduct.item.earlierFinishRequirement?'Earlier issued requirement':'Design requirements'}</strong>
  <DesignRequirements text={reviewProduct.item.requirements} finishes={reviewProduct.item.finishes}/>
  <OfferedFinishDifferences item={reviewProduct.item} product={correctedProduct||reviewProduct.product}/>
 </section>}
 {editStudioSpec?<CatalogueSpecEditor vendorSpecification saved autoEdit product={correctedProduct||reviewProduct.product}
  context={vendorSpecContext(project,reviewProduct.item)}
  fitting={{fittingType:reviewProduct.item.code,iconUrl:fittingIcons[reviewProduct.item.icon]||reviewProduct.item.icon}}
  originalDatasheet={{link:datasheetLink,loadOriginal:loadDatasheet,
   sourceLabel:'Vendor datasheet',studioCopyUrl:studioDatasheet?.url,
   onLocalSource:saveStudioDatasheet,
   vendorProduct:reviewProduct.product,cropPreviews}} onSave={saveStudioSpec} onUpload={uploadStudioSpec} onCancel={()=>setEditStudioSpec(false)}/>:
 sourceView?<div className="vendor-source-view">
  <button type="button" className="vendor-back-to-sheet" onClick={closeReviewSheet}>{review?'Back to submission':'Close'}</button>
  <button type="button" onClick={()=>setSourceView(false)}>View manufacturer product</button>
  {vendorSource?<VendorOriginalDatasheet sourceLabel="Vendor datasheet" link={vendorSource} loadOriginal={loadOriginal} autoOpen/>:
   <p>No vendor datasheet is attached.</p>}
  {!!previewOffer?.accessories?.length&&<section className="vendor-spec-sheet-accessories" aria-label="Product accessories">
   <ProductAccessoryList items={previewOffer.accessories} loadImage={id=>loadStudioAccessoryImage(previewOffer,id)} showDrawingPreview/>
  </section>}
 </div>:<>
 {previousSheet&&<h3>Previous marked sheet</h3>}
 {!previousSheet&&previewOffer?.staleAnnotations&&<div className="vendor-stale-annotations"><p role="status">The vendor changed this sheet. The older annotation draft belongs to a different version.</p>
  {canEdit&&previewOffer?.canClearStale&&['submitted','revision','approved'].includes(previewInvitation?.status)&&<button type="button" disabled={busy||annotationDirty}
   onClick={()=>perform(()=>saveAnnotations([]))}>Clear old draft</button>}
 </div>}
 <ProductSpecSheet key={previousSheet?'previous-marked-sheet':'current-sheet'} vendorSpecification showAttachmentResults sheetToolsInSidebar
  product={previousSheet?.product||correctedProduct||reviewProduct.product}
  imagePreviews={previousSheet?undefined:cropPreviews}
  accessories={previousSheet?previousSheet.accessories:previewOffer?.accessories}
  loadAccessoryImage={!clientMode&&!previousSheet&&previewOffer?id=>loadStudioAccessoryImage(previewOffer,id):undefined}
  initialContext={vendorSpecContext(project,previousSheet?.item||reviewProduct.item)}
  fitting={{fittingType:reviewProduct.item.code,iconUrl:fittingIcons[reviewProduct.item.icon]||reviewProduct.item.icon}}
  extraActions={!previousSheet&&<>
   {canUpdateSpec&&<button type="button" disabled={annotationDirty} onClick={()=>setEditStudioSpec(true)}>Update datasheet</button>}
   {!clientMode&&<button type="button" disabled={annotationDirty} onClick={()=>setSourceView(true)}>Vendor datasheet</button>}
  </>}
  markup={{marks:previousSheet?.marks||previewOffer?.annotations,onDirtyChange:setAnnotationDirty,
   onRemoveComment:canEdit&&!clientMode&&previewInvitation&&!previewInvitation.archivedAt?id=>removeAnnotation(id,'removeAnnotationComment'):undefined,
   onRemoveMark:canEdit&&!clientMode&&previewInvitation&&!previewInvitation.archivedAt?id=>removeAnnotation(id,'removeAnnotationMark'):undefined,
   autoEdit:true,onSave:!previousSheet&&canEdit&&!clientMode&&previewOffer?.reviewSource&&['submitted','revision','approved'].includes(previewInvitation?.status)&&!inactive(previewInvitation)?saveAnnotations:undefined}}/>
 </>}
</section></div>}{entry&&<EntryEditor entry={entry} project={project} request={request} projectId={projectId} onClose={()=>setEntry(null)} onSave={product=>publish(entry.item,product)}/>}</>}</section>;
}

