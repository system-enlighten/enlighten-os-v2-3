import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import fittingIcons from './technical-icon-map.json';
import React,{useEffect,useMemo,useState} from 'react';
import {Loader2,Pencil,Trash2,X} from 'lucide-react';
import {assessmentGroups} from './product-assessment.mjs';
import {applicationCategory,categoryOrder} from './linear-lineup.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
import {designRequirements,requirementDescription,requirementSections} from './vendor-schedule-requirements.mjs';
import ManufacturerFamilyEditor from './ManufacturerFamilyEditor.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import {CatalogueSpecEditor} from './CatalogueSpecEditor.jsx';
import ScheduleHeading from './ScheduleHeading.jsx';
import './VendorSchedule.css';

const invitationLink=id=>location.origin+location.pathname+'#vendor-schedule='+encodeURIComponent(id);
const freshProduct=()=>({id:'product-'+crypto.randomUUID(),brand:'',model:'',family:'',specs:{}});
const readFile=file=>new Promise((resolve,reject)=>{
 if(!file||file.size>3*1024*1024){reject(Error('Choose a file under 3 MB.'));return;}
 const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read file.'));reader.readAsDataURL(file);
});
function DesignRequirements({text}){
 return <div className="vendor-requirements">{requirementDescription(text).join(' ')}</div>;
}
function ScheduleRows({items,products=[],onAdd,onEdit,unavailable=[],onAvailability,excludedItems,onIncludeChange,selectionDisabled}){
 return <div className="project-quantities-scroll"><table className="project-quantities vendor-design-table"><colgroup>{onIncludeChange&&<col style={{width:36}}/>}<col style={{width:"10%"}}/><col style={{width:"16%"}}/><col style={{width:"42%"}}/><col style={{width:"8%"}}/><col style={{width:"24%"}}/></colgroup><thead><tr>{onIncludeChange&&<th scope="col" aria-label="Vendor invitation selection"/>}<th>Application</th><th>Fitting type</th><th>Design requirements</th><th>Quantity</th><th>Manufacturer products</th></tr></thead><tbody>{items.map(item=><tr key={item.id}>{onIncludeChange&&<td style={{textAlign:"center",padding:"4px"}}><input type="checkbox" aria-label={`Include ${item.code} in vendor invitation`}
  checked={!excludedItems.has(item.id)} disabled={selectionDisabled}
  onChange={event=>onIncludeChange(item.id,event.target.checked)}/></td>}<td className="vendor-application-cell">{item.icon&&<img src={fittingIcons[item.icon]||item.icon} alt=""/>}<div>{item.category}</div></td><td><strong>{item.code}</strong><div>{item.type}</div>{item.designChanges?.length>0&&<small className="vendor-change-label">
   Updated: {item.designChanges.join(', ')}
  </small>}</td><td><DesignRequirements text={item.requirements}/></td><td>{item.quantity} {item.unit}{item.issuedQuantity!=null&&
   <small className="vendor-change-label">Originally {item.issuedQuantity} {item.unit}</small>}</td><td><div className="vendor-product-actions">{products.filter(p=>p.itemId===item.id).map(p=><div key={p.id}>{onEdit?<button type="button" onClick={()=>onEdit(item,p)}>{p.product.brand} · {p.product.model}</button>:<span>{p.product.brand} · {p.product.model}</span>}</div>)}{unavailable.includes(item.id)?<span className="vendor-unavailable-label">Not available</span>:onAdd&&<button type="button" onClick={()=>onAdd(item)}>{products.some(p=>p.itemId===item.id)?'+ Add Equivalent':'+ Add Spec Sheet'}</button>}{onAvailability&&!products.some(p=>p.itemId===item.id)&&<button className={unavailable.includes(item.id)?"":"vendor-unavailable-action"} type="button" onClick={()=>onAvailability(item,!unavailable.includes(item.id))}>{unavailable.includes(item.id)?"Mark available":"Not available"}</button>}</div></td></tr>)}</tbody></table></div>;
}
function vendorSpecContext(project,item){
 const requirements=requirementSections(item.requirements);
 const intent=requirements.find(section=>section.label==='Design Intent')||requirements.find(section=>section.label==='Applications');
 return {project:project?.name||'',location:project?.city||project?.location||'',area:project?.locality||project?.area||'',
  designIntent:intent?.values.join(' · ')||''};
}
function EntryEditor({entry,request,onClose,onSave,onDelete,invitationId,projectId,project}){
 const context=vendorSpecContext(project,entry.item);
 const level=entry.existing&&entry.product.specs?.manufacturerFamily?.level||'variant';
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const upload=async file=>request(invitationId?'uploadVendorScheduleAsset':'uploadTechnicalProductAsset',{...(invitationId?{invitationId}:{projectId}),name:file.name,mimeType:file.type,base64:await readFile(file)},'POST',120000);
 const ai=payload=>request('draftProductFromSpreadsheet',{...payload,...(invitationId?{invitationId}:{}),fittingCode:entry.item.code},'POST',180000);
 const save=async product=>{setBusy(true);setError('');try{await onSave({...product,...(level==='variant'?{recordKind:'variant'}:{})});onClose();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const remove=onDelete&&(async()=>{
  if(!window.confirm('Delete this manufacturer product from the vendor submission?'))return;
  setBusy(true);setError('');
  try{await onDelete();onClose();}catch(error){setError(error.message);}finally{setBusy(false);}
 });
 return <div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label="Manufacturer product"><header><h2>{entry.item.code} · Manufacturer product</h2><VendorProductActions onClose={onClose} onDelete={remove} busy={busy}/></header>{level!=='variant'?<ManufacturerFamilyEditor entryLevel={level} fitting={{fittingType:entry.item.code,type:entry.item.type,category:entry.item.category,iconUrl:fittingIcons[entry.item.icon]||entry.item.icon}} product={entry.product} onSave={save} onCancel={onClose} onUpload={upload} onAi={ai} busy={busy} saveError={error}/>:<CatalogueSpecEditor vendorSpecification saved={!!entry.existing} context={context} fitting={{fittingType:entry.item.code,type:entry.item.type,category:entry.item.category,iconUrl:fittingIcons[entry.item.icon]||entry.item.icon}} product={entry.product} onSave={save} onCancel={onClose} onUpload={upload} onAi={ai} busy={busy} saveError={error}/>}</section></div>;
}
function VendorProductActions({onEdit,onDelete,onClose,busy}){
 return <div className="assessment-corner-actions vendor-spec-corner-actions" aria-label="Product actions">
  {onEdit&&<button type="button" disabled={busy} onClick={onEdit}><Pencil size={14}/>Edit</button>}
  {onDelete&&<button type="button" className="assessment-delete-product" disabled={busy} onClick={onDelete}><Trash2 size={14}/>Delete</button>}
  <button type="button" aria-label="Close product" title="Close" disabled={busy} onClick={onClose}><X size={18}/></button>
 </div>;
}
export function VendorSchedulePortal({request,invitationId}){
 const [data,setData]=useState(null),[entry,setEntry]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
 const load=()=>request('getVendorSchedule',{invitationId},'POST',90000).then(setData).catch(e=>setError(e.message));
 useEffect(()=>{load();},[invitationId]);
 const editable=['draft','revision','in progress','submitted'].includes(data?.status);
 const resubmitting=['revision','submitted'].includes(data?.status);
 const responded=data?.items.filter(item=>data.products.some(p=>p.itemId===item.id)||data.unavailable?.includes(item.id)).length||0;
 const statusLabel=({'draft':'Not started','in progress':'In progress',revision:data?.feedback?'Revision requested':'Revision in progress',submitted:'Submitted for review',approved:'Approved',rejected:'Rejected'})[data?.status]||data?.status;
 async function deleteOffer(item,product){
  await request('saveVendorScheduleProduct',{invitationId,itemId:item.id,deleteProductId:product.id},'POST',90000);
  await load();
 }
 async function deletePreview(){
  if(!window.confirm('Delete this manufacturer product from the vendor submission?'))return;
  setBusy(true);setError('');
  try{await deleteOffer(preview.item,preview.product);setPreview(null);}catch(error){setError(error.message);}finally{setBusy(false);}
 }
 const submit=async()=>{const missing=data.items.filter(item=>!data.products.some(p=>p.itemId===item.id)&&!data.unavailable?.includes(item.id)).length;if(missing&&!window.confirm('Submit with '+missing+' fitting(s) without an offer?'))return;setBusy(true);setError('');try{await request('submitVendorSchedule',{invitationId});await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 if(!data&&!error)return <div className="vendor-invitation-loading" role="status"><Loader2 size={16} aria-hidden="true"/> Loading invitation…</div>;
 return <main className="vendor-schedule vendor-portal"><h1 className="vendor-portal-heading">Luminaire Schedule | Design</h1>{error&&<p role="alert">{error}</p>}{data&&<><header className="vendor-response-toolbar"><div className="vendor-response-identity"><span>Vendor</span><strong>{data.vendor}</strong></div><div className="vendor-response-status"><span>Status</span><strong>{statusLabel}</strong></div><div className="vendor-response-progress"><span>{responded} of {data.items.length} fittings responded</span><progress value={responded} max={data.items.length||1} aria-label="Fittings responded"/></div>{editable&&<div className="vendor-response-submit"><button type="button" disabled={busy||!responded} onClick={submit}>{busy?'Submitting…':resubmitting?'Resubmit for review':'Submit for review'}</button>{!responded&&<small>Add a product or mark a fitting unavailable.</small>}</div>}</header>{data.feedback&&<p role="status">{data.feedback}</p>}{data.items.some(item=>item.designChanges?.length)&&
   <p className="vendor-schedule-change-notice" role="status">
    This schedule has changed since it was issued. Review the marked fittings before submitting or revising your offer.
   </p>}<div className="project-document-paper"><ScheduleHeading project={data.project}/><ScheduleRows items={data.items} products={data.products} unavailable={data.unavailable||[]} onAvailability={editable?async(item,unavailable)=>{try{await request('saveVendorScheduleProduct',{invitationId,itemId:item.id,unavailable},'POST',90000);await load()}catch(e){setError(e.message)}}:undefined} onAdd={editable?item=>setEntry({item,product:freshProduct()}):undefined} onEdit={(item,p)=>setPreview({item,product:p.product})}/></div>{preview&&<div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-modal="true" aria-label="Manufacturer product">
 {error&&<p role="alert">{error}</p>}
 <VendorProductActions busy={busy} onClose={()=>setPreview(null)} onDelete={editable?deletePreview:undefined}
  onEdit={editable?()=>{setEntry({...preview,existing:true});setPreview(null)}:undefined}/>
 <ProductSpecSheet vendorSpecification showAttachmentResults initialContext={vendorSpecContext(data.project,preview.item)} fitting={{fittingType:preview.item.code,iconUrl:fittingIcons[preview.item.icon]||preview.item.icon}} product={preview.product}/></section></div>}{entry&&<EntryEditor entry={entry} project={data.project} request={request} invitationId={invitationId} onClose={()=>setEntry(null)} onDelete={entry.existing?()=>deleteOffer(entry.item,entry.product):undefined} onSave={async product=>{await request('saveVendorScheduleProduct',{invitationId,itemId:entry.item.id,product},'POST',90000);await load();}}/>}</>}</main>;
}
export default function VendorSchedule({projectId,project,request,canEdit,onAssessment}){
 const [data,setData]=useState(null),[invitations,setInvitations]=useState({invitations:[],products:[]}),[vendor,setVendor]=useState(''),[email,setEmail]=useState(''),[entry,setEntry]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reviewProduct,setReviewProduct]=useState(null);
 const [excludedItems,setExcludedItems]=useState(()=>new Set());
 useEffect(()=>setExcludedItems(new Set()),[projectId]);
 const [loadRevision,setLoadRevision]=useState(0),[detailsLoading,setDetailsLoading]=useState(true),[detailsError,setDetailsError]=useState(''),[vendorError,setVendorError]=useState('');
 useEffect(()=>{
  let live=true;
  setData(null);setError('');setDetailsError('');setVendorError('');setDetailsLoading(true);
  setInvitations({invitations:[],products:[]});setNotice('');setEntry(null);setReviewProduct(null);
  if(!projectId)return;
  const design=request('getTechnicalDocumentation',{projectId},'POST',90000);
  const zones=request('listFloorZones',{projectId},'POST',90000);
  const updates=request('listTechnicalFittings',{},'GET',90000);
  const seed=fetch('/technical-library/database.json').then(response=>{
   if(!response.ok)throw Error('Product Database could not load.');
   return response.json();
  });
  design.then(d=>{
   if(live)setData({d,z:[],fittings:[]});
  }).catch(error=>live&&setError(error.message));
  Promise.allSettled([zones,updates,seed]).then(async results=>{
   await design;
   if(!live)return;
   const [zoneResult,updatesResult,seedResult]=results;
   const fittings=new Map((seedResult.value?.fittings||[]).map(fitting=>[fitting.id,fitting]));
   (updatesResult.value||[]).forEach(fitting=>fittings.set(fitting.id,{...fittings.get(fitting.id),...fitting}));
   setData(current=>({...current,z:zoneResult.value||[],
    fittings:[...fittings.values()].filter(fitting=>!fitting.deleted)}));
   const failures=results.filter(result=>result.status==='rejected');
   if(failures.length)setDetailsError(failures.map(result=>result.reason?.message||'Schedule details could not load.').join(' · '));
  }).catch(()=>{}).finally(()=>live&&setDetailsLoading(false));
  request('listVendorSchedules',{projectId},'POST',90000).then(result=>{
   if(live)setInvitations(result);
  }).catch(error=>live&&setVendorError(error.message));
  return()=>{live=false;};
 },[projectId,loadRevision,request]);
 const items=useMemo(()=>{
  if(!data)return [];
  const fittings=data.fittings.map(({id,fittingType,category,iconUrl})=>({id,fittingType,category,iconUrl}));
  const rows=buildColumnTable(data.d,data.z,fittings).rows;
  const bySource=new Map(rows.flatMap(r=>r.sourceIndices.map(i=>[i,r])));
  const byCode=new Map(fittings.map(f=>[String(f.fittingType).trim().toUpperCase().replace(/\s/g,''),f]));
  return assessmentGroups(data.d,fittings,{includeMedia:false}).groups.map(g=>{
   const fitting=byCode.get(String(g.code).trim().toUpperCase().replace(/\s/g,''));
   const related=[...new Set(g.sourceIndices.map(i=>bySource.get(i)).filter(Boolean))];
   const iconCounts=new Map();
   const selectedRows=related.filter(row=>row.override?.fixture?.url);
   (selectedRows.length?selectedRows:related).forEach(row=>{
    const icon=row.override?.fixture?.url||row.icon;
    if(icon)iconCounts.set(icon,(iconCounts.get(icon)||0)+1);
   });
   const icon=[...iconCounts].sort((a,b)=>b[1]-a[1])[0]?.[0]||g.icon;
   return {id:g.id,code:g.code,type:g.type,quantity:g.quantity,unit:g.unit,category:applicationCategory(fitting,g.type),icon:fittingIcons[icon]||icon,requirements:designRequirements(data.d,g,related)};
  }).sort((a,b)=>categoryOrder(a.category)-categoryOrder(b.category));
 },[data]);
 const selectedItems=items.filter(item=>!excludedItems.has(item.id));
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
 const invite=()=>{
  if(busy||detailsLoading||detailsError||!selectedItems.length)return;
  return perform(async()=>{
   const result=await request('createVendorSchedule',{projectId,vendor,email,items:selectedItems});
   setNotice(invitationLink(result.id));setVendor('');setEmail('');
   setExcludedItems(new Set());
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

 return <section className="vendor-schedule">{error&&<p role="alert">{error} <button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button></p>}{projectId&&!data&&!error&&<TechnicalDocumentLoading>Loading luminaire schedule…</TechnicalDocumentLoading>}{data&&<><header className="vendor-toolbar vendor-schedule-summary"><span>{items.length} fitting types</span>{detailsError&&<span role="alert">{detailsError} <button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button></span>}<button onClick={onAssessment}>Open Product Assessment</button></header><div className="project-document-paper"><ScheduleHeading project={project}/><ScheduleRows items={items} excludedItems={excludedItems} onIncludeChange={canEdit?includeItem:undefined} selectionDisabled={busy||detailsLoading} products={invitations.products} onEdit={(item,p)=>setReviewProduct({item,product:p.product})} onAdd={canEdit&&!detailsLoading&&!detailsError?item=>setEntry({item,product:freshProduct()}):undefined}/></div>{canEdit&&<section className="vendor-invite" aria-labelledby="vendor-invite-heading">
 <header className="vendor-invite-heading">
  <h3 id="vendor-invite-heading">Invite a vendor</h3>
  <p>{selectedItems.length} of {items.length} fittings selected</p>
 </header>

 <div className="vendor-invite-fields">
  <label>Vendor name<input value={vendor} onChange={e=>setVendor(e.target.value)}/></label>
  <label>Vendor’s Google account email<input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
  <button className="vendor-primary" disabled={busy||detailsLoading||!!detailsError||!selectedItems.length||!vendor||!email} onClick={invite}>Create invitation link</button>
 </div>
 {notice&&(notice.startsWith("http")?<div className="vendor-invite-link"><input aria-label="Vendor invitation link" readOnly value={notice}/><button onClick={()=>navigator.clipboard.writeText(notice)}>Copy link</button></div>:<span role="status">{notice}</span>)}
</section>}<h3>Vendor submissions</h3>{vendorError&&<p role="alert">{vendorError} <button onClick={()=>setLoadRevision(n=>n+1)}>Retry</button></p>}<div className="vendor-schedule-scroll"><table><thead><tr><th>Vendor</th><th>Status</th><th>Link</th><th>Review</th></tr></thead><tbody>{invitations.invitations.map(i=><tr key={i.id}><td>{i.vendor}<div>{i.email}</div>
 <details className="vendor-submission-products"><summary>View submission</summary>
  {invitations.products.some(product=>product.invitationId===i.id)?<ul>
   {invitations.products.filter(product=>product.invitationId===i.id).map(offer=>{
    const item=items.find(candidate=>candidate.id===offer.itemId)||{code:offer.code,requirements:''};
    return <li key={offer.id}><button type="button" onClick={()=>setReviewProduct({item,product:offer.product})}>
     {[item.code,offer.product.brand,offer.product.specs?.article||offer.product.model].filter(Boolean).join(' · ')}
    </button></li>;
   })}
  </ul>:<p>No product sheets available for review.</p>}
 </details></td><td>{i.status}{i.unavailable?.length>0&&<div>{i.unavailable.length} unavailable: {i.unavailable.join(", ")}</div>}{i.feedback&&<div>{i.feedback}</div>}</td><td><button onClick={()=>navigator.clipboard.writeText(invitationLink(i.id))}>Copy link</button></td><td>{canEdit&&i.status==='submitted'&&['revision','approved','rejected'].map(status=><button key={status} disabled={busy} onClick={()=>perform(async()=>{const feedback=status==='revision'?window.prompt('What should the vendor revise?'):'';if(status==='revision'&&!feedback)return;await request('reviewVendorSchedule',{projectId,invitationId:i.id,status,feedback});await reload();})}>{status==='revision'?'Request revision':status==='approved'?'Approve for project':'Reject'}</button>)}{canEdit&&i.status==='approved'&&invitations.products.filter(p=>p.invitationId===i.id).map(p=><button key={p.id} disabled={busy} onClick={()=>perform(async()=>{await publish({code:p.code,category:p.category},p.product);setNotice('Added to Application Database');})}>Add {p.product.model} to database</button>)}{canEdit&&i.status!=='revoked'&&<button disabled={busy} onClick={()=>perform(async()=>{await request('reviewVendorSchedule',{projectId,invitationId:i.id,status:'revoked'});await reload();})}>Revoke link</button>}</td></tr>)}</tbody></table></div>{reviewProduct&&<div className="vendor-editor-overlay"><section className="vendor-editor"><VendorProductActions onClose={()=>setReviewProduct(null)}/><ProductSpecSheet vendorSpecification showAttachmentResults initialContext={vendorSpecContext(project,reviewProduct.item)} fitting={{fittingType:reviewProduct.item.code,iconUrl:fittingIcons[reviewProduct.item.icon]||reviewProduct.item.icon}} product={reviewProduct.product}/></section></div>}{entry&&<EntryEditor entry={entry} project={project} request={request} projectId={projectId} onClose={()=>setEntry(null)} onSave={product=>publish(entry.item,product)}/>}</>}</section>;
}

