import {useTechnicalAutosave,finishTechnicalEdits} from './technical-autosave.js';
import {identifyVendorAccessories} from './vendor-product-accessories.mjs';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import {recommendationDecision,recommendationValue} from './recommendations.mjs';
import {useTechnicalBackgroundRefresh} from './useTechnicalBackgroundRefresh.js';
import {outputValue} from './project-product-documents.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
import ProductTypeEditor from './ProductTypeEditor.jsx';
import ProductBrandPanel from './ProductBrandPanel.jsx';
import AssessmentProductPreview from './AssessmentProductPreview.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import layout from './product-assessment-layout.json';
import icons from './technical-icon-map.json';
import fittedIcons from './catalogue-fitted-icons.json';
import {assessmentGroups,assessmentKey,optionTotal,ratingLabels,linkedAssessmentGroup,savedAssessmentGroup} from './product-assessment.mjs';
import './ProductAssessment.css';
import './TechnicalDocumentation.css';
const fittingLabel=g=>g.ipRating===undefined?g.code:`${g.code} · ${g.ipRating?'IP'+g.ipRating:'IP rating unspecified'}`;
const quantityLabel=g=>`${g.quantity} ${g.unit==='m'?(g.quantity===1?'meter':'meters'):(g.quantity===1?'piece':'pieces')}`;
const money=n=>n===null?'':new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(n);
function AssessmentAccessories({accessories,selectedIds=[],disabled,onSelect}){
 if(!accessories.length)return null;
 return <details className="assessment-accessories">
  <summary>Show Accessories</summary>
  {accessories.map(item=><label key={item.id}>
   <input type="checkbox" disabled={disabled} checked={selectedIds.includes(item.id)}
    onChange={event=>onSelect(item.id,event.target.checked)}/>
   <span>{[item.name,item.article,`${item.quantity} ${item.unit}`].filter(Boolean).join(' · ')}</span>
  </label>)}
 </details>;
}
function Photo({media,projectId,request,effect=false}){
 const [url,setUrl]=useState(''),[error,setError]=useState(false);
 useEffect(()=>{let live=true;setError(false);setUrl(media.driveFileId?'':media.url);if(media.driveFileId)request('getTechnicalProjectImage',{projectId,fileId:media.driveFileId},'POST',90000).then(r=>live&&setUrl(r.url)).catch(()=>live&&setError(true));return()=>{live=false}},[media.url,media.driveFileId,projectId]);
 return error?<span>Image unavailable</span>:url?<img src={url} alt={media.label||(effect?'Design reference':'Product photograph')} style={effect?{width:'100%',height:'100%',objectFit:'cover',objectPosition:`${media.x??50}% ${media.y??50}%`,transform:`scale(${media.zoom||1})`,transformOrigin:`${media.x??50}% ${media.y??50}%`}:undefined} onError={()=>setError(true)}/>:<span>Loading photo…</span>;
}
export default function ProductAssessment({project,projectId,request,canEdit,onOpenProductTable,initialData=null,initialAssessment={groups:{},version:''},initialProducts=[],snapshot=false,includeRecommendations=false,clientMode=false,canRequest=false}){
 const [data,setData]=useState(initialData),[products,setProducts]=useState(initialProducts),[assessment,setAssessment]=useState(initialAssessment),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState(''),[fit,setFit]=useState(true),[width,setWidth]=useState(1200),[filter,setFilter]=useState(''),[review,setReview]=useState('all'),[revision,setRevision]=useState(0),[message,setMessage]=useState(''),[productEditor,setProductEditor]=useState(null),[specPreview,setSpecPreview]=useState(null),[missingType,setMissingType]=useState(null);
 const generation=useRef(0),host=useRef(null),editRevision=useRef(0);
 const [saving,setSaving]=useState(false);
 function markEdited(){editRevision.current++;setDirty(true);}

 useEffect(()=>{
  if(!snapshot)return;
  setData(initialData);setAssessment(initialAssessment);setProducts(initialProducts);
 },[snapshot,initialData,initialAssessment,initialProducts]);
 useEffect(()=>{const observer=new ResizeObserver(e=>setWidth(e[0].contentRect.width));if(host.current)observer.observe(host.current);return()=>observer.disconnect()},[]);
 useEffect(()=>{if(snapshot)return;const n=++generation.current;setData(null);setAssessment({groups:{},version:''});setDirty(false);setProductEditor(null);setSpecPreview(null);setMissingType(null);setError('');setMessage('');setSaving(false);setBusy(false);if(!projectId)return;setBusy(true);
  Promise.all([request('getTechnicalDocumentation',{projectId},'POST',90000),request('getProductAssessment',{projectId},'POST',90000),fetch('/technical-library/database.json').then(r=>{if(!r.ok)throw Error('Product Database could not load.');return r.json()}),request('listTechnicalFittings',{},'GET',90000),request('listFloorZones',{projectId},'POST',90000),request('listVendorProjectFittings',{projectId},'POST',90000)]).then(([d,a,seed,updates,zones,vendorFittings])=>{if(n!==generation.current)return;const all=new Map((seed.fittings||[]).map(p=>[p.id,p]));updates.forEach(p=>all.set(p.id,{...all.get(p.id),...p}));vendorFittings.forEach(f=>all.set(f.id,f));setData({...d,assessmentZones:zones});setProducts([...all.values()].filter(f=>!f.deleted));setAssessment(a)}).catch(e=>n===generation.current&&setError(e.message)).finally(()=>n===generation.current&&setBusy(false));return()=>{generation.current++};
 },[projectId,revision,snapshot]);
 useTechnicalBackgroundRefresh({request,action:'getProductAssessment',projectId,enabled:!snapshot&&!!data&&!busy&&!saving&&!dirty&&!specPreview&&!productEditor&&!missingType,onUpdate:next=>setAssessment(current=>current.version===next.version?current:next)});
 const model=useMemo(()=>assessmentGroups(data||{},products,{
  splitVariants:true,
  includeRow:(index,baseId)=>{
   const code=recommendationValue(data,index);
   return includeRecommendations||!code||recommendationDecision(assessment,baseId,code)!=='approved';
  }
 }),[data,products,includeRecommendations,assessment]);
 const savedGroup=g=>{
  const saved=savedAssessmentGroup(g,assessment.groups,model.groups),linked=linkedAssessmentGroup(g,saved);
  if(!clientMode||!saved||linked===saved)return linked;
  const key=option=>[option.brand,option.article].map(value=>String(value||'').trim().toLowerCase()).join('|');
  const current=new Set(linked.options.map(key));
  const supplemental=(saved.options||[]).filter(option=>option.brand&&option.article&&!current.has(key(option)));
  return {...linked,options:[...linked.options,...supplemental],selectedId:linked.selectedId||supplemental.find(option=>option.id===saved.selectedId)?.id||''};
 };
 const groups=model.groups.filter(g=>{
  const matchesSearch=!filter||[g.code,g.type,...g.catalogOptions.map(o=>o.brand+' '+o.article)].join(' ').toLowerCase().includes(filter.toLowerCase());
  const matchesReview=review==='all'||(review==='missing'?!g.registered:review==='selected'?!!savedGroup(g).selectedId:!savedGroup(g).selectedId);
  const visible=includeRecommendations||g.sourceIndices.some(index=>{
   const code=recommendationValue(data,index);
   return !code||recommendationDecision(assessment,g.baseId,code)==='declined';
  });
  return visible&&matchesSearch&&matchesReview;
 });
 const mutate=(g,fn)=>{setAssessment(a=>({...a,groups:{...a.groups,[g.id]:fn(linkedAssessmentGroup(g,savedAssessmentGroup(g,a.groups,model.groups)))}}));markEdited();setMessage('')};
 const change=(g,id,patch)=>mutate(g,old=>({...old,options:old.options.map(o=>o.id===id?{...o,...patch}:o)}));
 const choose=(g,o)=>{if(!o.brand.trim()||!o.article.trim()){setError('Enter the brand and article number before selecting a product.');return}setError('');mutate(g,old=>({...old,selectedId:old.selectedId===o.id?'':o.id}))};
 async function save(){
  const n=generation.current,revision=editRevision.current;
  setSaving(true);setError('');
  try{
   const groups={...assessment.groups,...Object.fromEntries(model.groups.map(group=>[group.id,savedGroup(group)]))};
   const saved=await request('saveProductAssessment',{projectId,groups,expectedVersion:assessment.version},'POST',150000);
   if(n!==generation.current)return false;
   const clean=editRevision.current===revision;
   setAssessment(current=>clean?saved:{...current,version:saved.version,updatedAt:saved.updatedAt});
   setDirty(!clean);
   if(clean)setMessage('Product Assessment saved. Technical Table | Product is updated.');
   return true;
  }catch(error){if(n===generation.current)setError(error.message);return false;}
  finally{if(n===generation.current)setSaving(false);}
 }
 const assessmentChange=useMemo(()=>({assessment,products}),[assessment,products]);
 const autosave=useTechnicalAutosave({dirty:dirty&&canEdit&&!snapshot,ready:!!data&&!busy&&!saving,change:assessmentChange,save});
 function openProducts(g){
  const fitting=products.find(p=>!String(p.id).startsWith('vendor-')&&assessmentKey(p.fittingType,g.linear)===g.baseId);
  if(fitting)setProductEditor(fitting);
  else setMissingType({id:'fitting-'+crypto.randomUUID(),fittingType:g.code,category:g.type,products:[]});
 }
 async function saveCatalogue(fitting){
  const saved=await request('saveTechnicalFitting',{projectId,fitting,expectedCatalogVersion:fitting.catalogVersion||''},'POST',90000);
  setProducts(all=>[...all.filter(f=>f.id!==saved.id),saved]);
  return saved;
 }
 async function registerType(fitting){
  if(assessmentKey(fitting.fittingType,false)!==assessmentKey(missingType.fittingType,false))throw Error('Use the exact fitting code from the assessment row.');
  await saveCatalogue(fitting);
  setMissingType(null);
  setMessage('Fitting type added to Product Database. You can now add a manufacturer product.');
 }
 const renderImage=(url,label)=>url?<img src={icons[url]||url} alt={label} style={{maxWidth:150,maxHeight:120,objectFit:'contain'}}/>:null;
 const fittingAction=g=><div className="assessment-controls assessment-type-actions">
  {!clientMode&&!g.registered&&<strong className="assessment-missing-code">Fitting code missing from Product Database</strong>}
  {canEdit&&<button type="button" className="assessment-fitting-action" disabled={busy} onClick={()=>openProducts(g)}>{g.registered?'+ Add manufacturer product':'Add fitting code to Product Database'}</button>}
 </div>;
 const uploadAsset=async file=>{if(file.size>3*1024*1024)throw Error('Use a file under 3 MB.');const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read file.'));reader.readAsDataURL(file)});return request('uploadTechnicalProductAsset',{projectId,name:file.name,mimeType:file.type,base64},'POST',120000)};
 const productFor=o=>{const fitting=products.find(f=>f.id===o.fittingId),product=fitting?.products?.find(p=>p.id===o.productId);return {fitting,product}};
 const technicalRows=useMemo(()=>buildColumnTable(data||{},data?.assessmentZones||[],products).rows,[data,products]);
 function openPreview(g,o,initialView='sheet'){
 let {product,fitting}=productFor(o);
 if(clientMode&&!product&&o.brand&&o.article){
  fitting=fitting||{id:o.fittingId||g.code,fittingType:g.code,category:g.type};
  product={id:o.productId||o.id,brand:o.brand,model:o.article,specs:{article:o.article,...o.specs}};
 }
 if(product){
 const indices=new Set(g.sourceIndices);
 const related=technicalRows.filter(row=>row.sourceIndices.some(i=>indices.has(i)));
 const unique=values=>[...new Set(values.filter(Boolean))].join(' · ');
 const rowIntent=unique(g.sourceIndices.map(index=>outputValue(data.headers,data.rows[index]||[],['DESIGNINTENT','DESIGN_INTENT','DESIGN-INTENT'])));
 setSpecPreview({product,fitting,group:g,optionId:o.id,initialView,context:{
  project:project?.name||'',location:project?.city||project?.location||'',
  area:project?.locality||project?.area||'',
  designIntent:rowIntent||product.specs?.specSheet?.designIntent||unique(related.map(r=>r.application))
 }});
 }}
 function articleLink(g,o){
  const accessories=identifyVendorAccessories(productFor(o).product?.accessories);
  return <><button className="assessment-article" onClick={()=>openPreview(g,o)}>{o.article||'View product'}</button>
   <AssessmentAccessories accessories={accessories} selectedIds={o.selectedAccessoryIds} disabled={!canEdit||busy}
    onSelect={(id,checked)=>mutate(g,old=>({...old,options:old.options.map(option=>{
     if(option.id!==o.id)return option;
     const selected=new Set(option.selectedAccessoryIds||[]);
     if(checked)selected.add(id);else selected.delete(id);
     return {...option,selectedAccessoryIds:[...selected]};
    })}))}/>
  </>;
 }

 const [showReview,setShowReview]=useState(false);
 useEffect(()=>setShowReview(false),[projectId]);
 const widths=layout.widths.map((w,i)=>i===0?Math.ceil(w*1.45):w);
 if(showReview)widths.push(215);
 const totalWidth=widths.reduce((a,b)=>a+b,0),scale=fit?Math.max(.1,Math.min(1,(width-59)/(totalWidth*4/3))):1;
 const cell=(c,header=false)=>{const s=layout.cells[header?0:1][c];return {fontFamily:s.font.includes('Founders')?'TechnicalFounders':'TechnicalHelvetica',fontSize:s.size+'pt',fontWeight:s.bold?(s.font.includes('Founders')?600:700):400,color:s.color||'#000',background:header?'#bff81c':c>=10?s.background||'#909090':'#fff',textAlign:s.align||'center'}};
 const input=(g,o,field,label,numeric=false)=>numeric?<input type="number" min="0" max="100000000" step="any" aria-label={`${label} ${g.code} ${o.id}`} readOnly={!canEdit||busy} value={o[field]} onChange={e=>{const v=e.target.value;if(v===''||Number(v)>=0&&Number(v)<=100000000)change(g,o.id,{[field]:v===''?'':Number(v)})}}/>:<textarea rows={1} aria-label={`${label} ${g.code} ${o.id}`} readOnly={!canEdit||busy} value={o[field]} onChange={e=>change(g,o.id,{[field]:e.target.value})}/>;
 const selected=model.groups.filter(g=>savedGroup(g).selectedId).length;
 const reviewCell=(group,rowSpan)=>showReview&&<td rowSpan={rowSpan} style={cell(9)}>
  {!clientMode&&!group.registered&&<div>Fitting code missing from Product Database.</div>}
  {(group.reviewNotes||[]).map(note=><div key={note}>{note}</div>)}
 </td>;
 const grandTotal=model.groups.reduce((sum,g)=>{const s=savedGroup(g),o=s.options.find(o=>o.id===s.selectedId);return sum+(o?optionTotal(g,o)||0:0)},0);
 return <div className="product-assessment" ref={host}>
  {!projectId?<p>Select a project to compare products.</p>:<>{busy&&!data&&<TechnicalDocumentLoading>Loading Product Assessment…</TechnicalDocumentLoading>}{error&&<p role="alert" className="assessment-error">{error}</p>}{message&&<p role="status">{message}</p>}{data&&<>
   <div className="assessment-controls technical-themed-toolbar">
    <input type="search" aria-label="Search fitting types or brands" placeholder="Search fittings or brands" value={filter} onChange={e=>setFilter(e.target.value)}/>
    <label>Show<select value={review} onChange={e=>setReview(e.target.value)} aria-label="Review status">
     <option value="all">All fittings</option><option value="pending">Awaiting selection</option><option value="selected">Selected</option><option value="missing">Missing fitting codes</option>
    </select></label>
    {canEdit&&dirty&&autosave.failed&&<button disabled={busy} onClick={autosave.retry}>Retry</button>}
    {onOpenProductTable&&<button disabled={busy||!selected} onClick={async()=>{if(await finishTechnicalEdits())onOpenProductTable()}}>Open product table</button>}
     <button onClick={()=>setFit(x=>!x)}>{fit?'View at 100%':'Fit to width'}</button>
     {!snapshot&&<button disabled={busy||saving||dirty&&!autosave.failed} onClick={()=>{if(dirty&&!window.confirm('Discard pending edits and reload Product Assessment?'))return;for(const action of ['getTechnicalDocumentation','getProductAssessment','listFloorZones'])request.invalidate?.(action,{projectId});request.invalidate?.('listTechnicalFittings');setRevision(n=>n+1);}}>Refresh assessment</button>}
     <button onClick={()=>window.print()}>Print / Save PDF</button>
    <span className="technical-toolbar-status" role="status">{selected} of {model.groups.length} selected{dirty?(autosave.failed&&!saving?' · Changes pending':' · Saving…'):''}</span>
   </div>
   <div className="assessment-scroll">
    <header className="assessment-sheet-heading">
     <h1>Product Assessment Sheet</h1>
     {project?.name&&<h2>{project.name}</h2>}
     <p>Lights with a specific character are a part of the <strong>exhibit designers’ BOQ</strong> &amp; not this Assessment Sheet.<br/>For detailed description, refer luminaire specification sheets.</p>
    </header>
    <div className="technical-pricing-layout"><div className="technical-pricing-scroll"><table aria-label="Product Assessment Sheet" style={{zoom:scale,width:totalWidth+'pt'}}><colgroup>{widths.map((w,i)=><col key={i} style={{width:w+'pt'}}/>)}</colgroup><thead><tr style={{height:layout.heights[0]+'pt'}}><th colSpan={3} style={cell(0,true)}>Fitting Type</th>{[3,4,5,6,7,8,9].map(c=><th key={c} style={cell(c,true)}>{layout.cells[0][c].text}</th>)}<th colSpan={2} style={cell(10,true)}>Product Rating</th>{showReview&&<th style={cell(9,true)}>Review</th>}</tr></thead>
   {groups.map((g,index)=>{const options=savedGroup(g).options;return <tbody key={g.id} data-fitting={g.code}>{index>0&&<tr className="assessment-divider"><td colSpan={widths.length}/></tr>}{!options.length&&ratingLabels.map((label,ri)=><tr key={'empty-'+ri} style={{height:layout.heights[ri+1]+'pt'}}>{ri===0&&<><td rowSpan={4} style={cell(0)}>{g.reference&&<div className="assessment-design-reference"><Photo media={g.reference} projectId={projectId} request={request} effect/></div>}{g.fixture?<div className="assessment-design-fixture"><Photo media={g.fixture} projectId={projectId} request={request}/></div>:g.icon&&<img className="assessment-fixture" src={fittedIcons[g.icon]||icons[g.icon]||g.icon} alt={g.code}/>}</td><td rowSpan={4} style={cell(1)}><div><span className="assessment-fitting-code">{fittingLabel(g)}</span>{'\n'}{g.type}{'\n'}{quantityLabel(g)}{g.missingLengths>0?'\nPartial quantity':''}</div>{fittingAction(g)}</td><td rowSpan={4} style={cell(2)}/><td rowSpan={4} style={cell(3)}><span className="assessment-empty-product">No linked product</span></td>{[4,5,6].map(c=><td key={c} rowSpan={4} style={cell(c)}/>)}<td rowSpan={4} style={cell(7)}>{quantityLabel(g)}</td>{[8,9].map(c=><td key={c} rowSpan={4} style={cell(c)}/>)}</>}<th scope="row" style={cell(10)}>{label}</th><td style={cell(11)}><span className="assessment-stars" aria-label={`${label}: no product to rate`}>{[1,2,3,4,5].map(n=><button type="button" key={n} disabled aria-label={`${label}: add a product to rate`}>★</button>)}</span></td>{ri===0&&reviewCell(g,4)}</tr>)}{options.flatMap((o,oi)=>ratingLabels.map((label,ri)=><tr key={o.id+'-'+ri} style={{height:layout.heights[ri+1]+'pt'}} className={savedGroup(g).selectedId===o.id?'assessment-selected':''}>
    {oi===0&&ri===0&&<><td rowSpan={Math.max(1,options.length*4)} style={cell(0)}>{g.reference&&<div className="assessment-design-reference"><Photo media={g.reference} projectId={projectId} request={request} effect/></div>}{g.fixture?<div className="assessment-design-fixture"><Photo media={g.fixture} projectId={projectId} request={request}/></div>:g.icon&&<img className="assessment-fixture" src={fittedIcons[g.icon]||icons[g.icon]||g.icon} alt={g.code}/>}</td><td rowSpan={Math.max(1,options.length*4)} style={cell(1)}><div><span className="assessment-fitting-code">{fittingLabel(g)}</span>{'\n'}{g.type}{'\n'}{quantityLabel(g)}{g.missingLengths>0?'\nPartial quantity':''}</div>{fittingAction(g)}</td></>}
    {ri===0&&<><td rowSpan={4} style={cell(2)}><input type="checkbox" aria-label={`Select ${g.code} ${o.brand||o.id}`} disabled={!canEdit||busy} checked={savedGroup(g).selectedId===o.id} onChange={()=>choose(g,o)}/></td><td rowSpan={4} style={cell(3)}>{o.photo?<Photo media={o.photo} projectId={projectId} request={request}/>:<span>Image not supplied</span>}</td><td rowSpan={4} style={cell(4)}><button className="assessment-article" onClick={()=>openPreview(g,o)}>{o.brand||'Brand not supplied'}</button></td><td rowSpan={4} style={cell(5)}>{articleLink(g,o)}</td><td rowSpan={4} style={cell(6)}>{o.price===''?'Price on request':money(o.price)}</td><td rowSpan={4} style={cell(7)}>{quantityLabel(g)}</td><td rowSpan={4} style={cell(8)}>{money(optionTotal(g,o))}</td><td rowSpan={4} style={cell(9)}>{input(g,o,'remarks','Remarks')}</td></>}
    <th scope="row" style={cell(10)}>{label}</th><td style={cell(11)}><span className="assessment-stars" role="group" aria-label={`${label} rating ${g.code} ${o.id}`}>{[1,2,3,4,5].map(n=><button type="button" key={n} aria-label={`${label}: ${n} stars for ${g.code} ${o.id}`} aria-pressed={n<=o.ratings[ri]} title={`${n} of 5 stars`} disabled={!canEdit||busy} onClick={()=>change(g,o.id,{ratings:o.ratings.map((v,i)=>i===ri?(v===n?0:n):v)})} className={n<=o.ratings[ri]?'is-filled':''}>★</button>)}</span></td>
    {oi===0&&ri===0&&reviewCell(g,options.length*4)}
   </tr>))}</tbody>})}
   {showReview&&model.unassignedWarnings?.length>0&&<tbody><tr><th scope="row" colSpan={12} style={cell(9)}>Unassigned Output rows</th>
    <td style={cell(9)}>{model.unassignedWarnings.map(note=><div key={note}>{note}</div>)}</td></tr></tbody>}
   </table></div><aside className="technical-pricing-controls assessment-review-tab">
    <button type="button" className="technical-pricing-tab" aria-expanded={showReview} onClick={()=>setShowReview(open=>!open)}>Review</button>
   </aside></div>{!groups.length&&<p>{model.groups.length?'No fitting types match this search.':'Upload Output with product codes to create the Product Assessment Sheet.'}</p>}</div>
   <div className="assessment-total"><strong>Total</strong><span>{money(grandTotal)}{model.groups.some(g=>{const state=savedGroup(g);return state.options.some(o=>o.id===state.selectedId&&o.price==='')})?' · Excludes products priced on request':''}</span></div>
  </>}</>}
  {missingType&&<ProductTypeEditor iconFittings={products} fitting={missingType} onSave={registerType} onUpload={uploadAsset} onClose={()=>setMissingType(null)} renderImage={renderImage}/>}
  {productEditor&&<ProductBrandPanel key={productEditor.id} startAdding fitting={productEditor} admin={canEdit} onClose={()=>setProductEditor(null)} onUpload={uploadAsset} onAi={payload=>request('draftProductFromSpreadsheet',{...payload,fittingCode:productEditor.fittingType},'POST',100000)} renderImage={renderImage} onSave={async fitting=>{
   const saved=await saveCatalogue(fitting);
   setProductEditor(saved);markEdited();setMessage('Product Database updated.');
  }}/>}
  {specPreview&&<AssessmentProductPreview {...specPreview} clientMode={clientMode} canRequest={canEdit||canRequest} catalogue={products.flatMap(f=>f.products||[])} review={savedGroup(specPreview.group).options.find(o=>o.id===specPreview.optionId)?.review} onReview={review=>change(specPreview.group,specPreview.optionId,{review})} projectId={projectId} request={request} canEdit={canEdit} onClose={()=>setSpecPreview(null)} onUpload={uploadAsset} onAi={payload=>request('draftProductFromSpreadsheet',{...payload,fittingCode:specPreview.fitting.fittingType},'POST',100000)} onEdit={async product=>{
   const fitting=await saveCatalogue({...specPreview.fitting,products:specPreview.fitting.products.map(p=>p.id===product.id?product:p)});
   setSpecPreview({...specPreview,fitting,product:fitting.products.find(p=>p.id===product.id)});
  }} onDelete={async()=>{
   const {fitting,product}=specPreview;
   await saveCatalogue({...fitting,products:fitting.products.filter(p=>p.id!==product.id),preferredProductId:fitting.preferredProductId===product.id?'':fitting.preferredProductId});
   setSpecPreview(null);markEdited();setMessage('Product deleted from Product Database.');
  }}/>}


 </div>;
}
