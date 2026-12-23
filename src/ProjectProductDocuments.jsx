import ProjectProductionSheet from './ProjectProductionSheet.jsx';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import ScheduleHeading from './ScheduleHeading.jsx';
import {buildColumnTable} from './technical-column-logic.mjs';
import {selectedProductTechnicalRows,circuitDrivers} from './product-technical.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {productQuantities,selectedProjectSpecSheets,outputValue,quantityCsv,finalScheduleRows,groupFinalScheduleProducts,finalScheduleHeaders,finalScheduleCsv,manufacturerDocuments} from './project-product-documents.mjs';
import ProductSpecSheet,{combinedSpecSheetDocument,embedSpecSheetEntries,SpecSheetBookPreview} from './ProductSpecSheet.jsx';
import {shortTechnicalFloor} from './technical-column-logic.mjs';
import icons from './technical-icon-map.json';
import './ProjectProductDocuments.css';
const number=n=>new Intl.NumberFormat('en-IN',{maximumFractionDigits:4}).format(n);
const download=(text,type,name)=>{const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
const designerFieldLabels={
 designIntent:'Design Intent',typifiedManufacturer:'Manufacturer',typifiedCatalogueNo:'Catalogue No.',
 typifiedAccessories:'Accessories',typifiedEquivalentMake:'Equivalent Make',
};
function FinalProductSpec({sheet,context,saved,onSave,onClose}){
 const [fields,setFields]=useState(saved||{});
 const [status,setStatus]=useState('');
 const product=sheet.product;
 const details=product.specs?.specSheet||{};
 const defaults={designIntent:sheet.intents?.join(' · ')||details.designIntent||'',
  typifiedManufacturer:product.brand||'',typifiedCatalogueNo:product.specs?.article||product.model||'',
  typifiedAccessories:details.accessories||'',typifiedEquivalentMake:details.equivalents||''};
 const values={...defaults,...fields};
 const field=key=><label key={key}>{designerFieldLabels[key]}<input value={values[key]} onChange={event=>{setFields({...fields,[key]:event.target.value});setStatus('')}}/></label>;
 return <>{onSave&&<form className="spec-sheet-card" onSubmit={event=>{
  event.preventDefault();
  try{onSave(values);setStatus('Saved in this browser.');}
  catch{setStatus('Could not save design data in this browser.');}
 }}>
  <div className="product-fields">{field('designIntent')}</div>
  <fieldset><legend>Project Typified On</legend><div className="product-fields">{Object.keys(designerFieldLabels).slice(1).map(field)}</div></fieldset>
  <button type="submit">Save design data</button>{status&&<p role="status">{status}</p>}
 </form>}
 <ProductSpecSheet product={product} fitting={{fittingType:sheet.codes.join(' / ')}} initialContext={context} designerFields={values} onClose={onClose}/></>;
}
const detailHeaders=['Zone','CN','Thumbnail','Luminaire Details','Fitting Type','Optics','Application','Effect','Height','Illuminance','Aim | Direction','Colour','Control','Qty','Unit'];
function CircuitDetails({group,headers}){const read=(r,names)=>[...new Set(r.rows.map(row=>outputValue(headers,row,names)).filter(Boolean))].join(' / ');return <table className="project-circuit-quantities"><thead><tr>{detailHeaders.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{group.circuitRows.map(r=><tr key={r.id}><td>{[shortTechnicalFloor(r.floor),r.zone?.area||r.zone?.room||r.zone?.areaName||r.zone?.name||r.zone?.zoneName||r.zoneCode].filter(Boolean).join(' | ')}</td><td>{r.cn}</td><td>{group.icon&&<img src={icons[group.icon]||group.icon} alt="Fixture"/>}</td><td>{r.type}</td><td>{r.code}</td><td>{read(r,['OPTICS','BEAMANGLE','BEAM'])}</td><td>{r.application}</td><td>{read(r,['EFFECT'])}</td><td>{r.height}</td><td>{r.illuminance}</td><td>{read(r,['AIM','AIM|DIRECTION','DIRECTION'])}</td><td>{read(r,['COLOUR','COLOR','CCT'])}</td><td>{read(r,['CONTROL','DIMMING'])}</td><td>{r.quantity}</td><td>{group.unit}</td></tr>)}</tbody></table>}
function DriverQuantities({circuits}) {
 const totals=new Map();
 let needsReview=0;
 for(const circuit of circuits){
  if(circuit.quantity===null){needsReview++;continue;}
  totals.set(circuit.driverWatts,(totals.get(circuit.driverWatts)||0)+circuit.quantity);
 }
 return <section>
  <h3>Driver quantities</h3>
  {totals.size>0&&<table className="project-quantities">
   <thead><tr><th>Driver wattage</th><th>Quantity</th></tr></thead>
   <tbody>{[...totals].sort(([a],[b])=>a-b).map(([watts,quantity])=><tr key={watts}><td>{number(watts)} W</td><td>{number(quantity)}</td></tr>)}</tbody>
   <tfoot><tr><th>Total drivers</th><td>{number([...totals.values()].reduce((a,b)=>a+b,0))}</td></tr></tfoot>
  </table>}
  {!circuits.length&&<p>Save product selections in Product Assessment to calculate driver quantities.</p>}
  {needsReview>0&&<p>{needsReview} selected circuit{needsReview===1?'':'s'} need a valid load and driver wattage before they can be counted.</p>}
 </section>;
}
export default function ProjectProductDocuments({projectId,project,request,view,canIssue=false}){
 const [data,setData]=useState(null),[products,setProducts]=useState([]),[zones,setZones]=useState([]),[assessment,setAssessment]=useState({groups:{}}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[query,setQuery]=useState(''),[expanded,setExpanded]=useState({}),[sheets,setSheets]=useState([]),[photoWarnings,setPhotoWarnings]=useState([]),[exporting,setExporting]=useState(false);
 const frame=useRef(null);
 const [preview,setPreview]=useState(null);
 const [showReview,setShowReview]=useState(false);
 const [designRevision,setDesignRevision]=useState(0);
 const productionView=view==='production-basic'||view==='production-linear';
 const designStorageKey='final-product-design:'+projectId;
 const designerData=useMemo(()=>{
  try{return JSON.parse(localStorage.getItem(designStorageKey))||{};}
  catch{return {};}
 },[designStorageKey,designRevision]);
 const saveDesign=(id,values)=>{
  localStorage.setItem(designStorageKey,JSON.stringify({...designerData,[id]:values}));
  setDesignRevision(n=>n+1);
 };
 useEffect(()=>{setPreview(null);setShowReview(false);},[projectId,view]);

 useEffect(()=>{let live=true;setData(null);setAssessment({groups:{}});setExpanded({});setSheets([]);setError('');setQuery('');if(!projectId){setBusy(false);return}setBusy(true);
 Promise.all([request('getTechnicalDocumentation',{projectId},'POST',90000),request('listFloorZones',{projectId},'POST',90000),fetch('/technical-library/database.json').then(r=>{if(!r.ok)throw Error('Product Database could not load.');return r.json()}),request('listTechnicalFittings',{},'GET',90000),request('getProductAssessment',{projectId},'POST',90000),request('listVendorProjectFittings',{projectId},'POST',90000)]).then(([d,z,seed,updates,a,vendorFittings])=>{if(!live)return;const all=new Map((seed.fittings||[]).map(f=>[f.id,f]));updates.forEach(f=>all.set(f.id,{...all.get(f.id),...f}));vendorFittings.forEach(f=>all.set(f.id,f));setData(d);setZones(z);setProducts([...all.values()].filter(f=>!f.deleted));setAssessment(a)}).catch(e=>live&&setError(e.message)).finally(()=>live&&setBusy(false));return()=>{live=false};
 },[projectId,refresh,view]);
 const model=useMemo(()=>{
  if(productionView)return {groups:[],warnings:[]};
  const base=productQuantities(data||{},products,zones,view==='quantities'?undefined:assessment);
  if(view!=='quantities')return base;
  const groups=base.groups.filter(g=>!!assessment.groups?.[g.id]?.selectedId);
  return {...base,groups,pieceTotal:groups.filter(g=>!g.linear).reduce((n,g)=>n+g.quantity,0),metreTotal:Number(groups.filter(g=>g.linear).reduce((n,g)=>n+g.quantity,0).toFixed(6))};
 },[data,products,zones,assessment,productionView,view]);
 const drivers=useMemo(()=>{
  if(view!=='quantities'||!data)return {circuits:[],warnings:[]};
  const selected=selectedProductTechnicalRows(buildColumnTable(data,zones,products).rows,assessment,products,data);
  return {circuits:selected.rows.map(row=>circuitDrivers(row,data.headers)),warnings:selected.warnings};
 },[view,data,zones,products,assessment]);
 const book=useMemo(()=>selectedProjectSpecSheets(model.groups,products,assessment,{includeSavedOnly:view==='spec'}),[model,products,assessment,view]);
 const context=useMemo(()=>({project:project?.name||'',location:[project?.address,project?.city].filter(Boolean).join(', ')}),[project]);
 useEffect(()=>{let live=true;setSheets([]);setPhotoWarnings([]);if(productionView||view==='quantities')return;
 Promise.all(book.sheets.map(async s=>{if(!s.photo?.driveFileId)return s;try{const result=await request('getTechnicalProjectImage',{projectId,fileId:s.photo.driveFileId},'POST',90000);return {...s,product:{...s.product,imageUrl:result.url}}}catch(e){return {...s,photoError:`${s.codes.join(', ')}: selected photograph could not load (${e.message}).`}}})).then(result=>{if(live){setSheets(result);setPhotoWarnings(result.flatMap(s=>s.photoError?[s.photoError]:[]))}});return()=>{live=false};},[book,projectId,request,view,productionView]);
 const schedule=useMemo(()=>groupFinalScheduleProducts(finalScheduleRows(model.groups,products,assessment)
  .map(row=>({...row,image:sheets.find(sheet=>sheet.sources.includes(row.id))?.product.imageUrl||row.image}))),[model,products,assessment,sheets]);
 const scheduleQuery=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const visibleSchedule=schedule.filter(row=>{
  const text=[row.make,row.article,row.selectionArticle,row.code].join(' ').toLowerCase();
  return scheduleQuery.every(term=>text.includes(term));
 });
 const finalSheets=useMemo(()=>sheets.map(sheet=>({...sheet,designerFields:designerData[sheet.id]})),[sheets,designerData]);
 const html=useMemo(()=>combinedSpecSheetDocument(finalSheets,context),[finalSheets,context]);
 const groups=model.groups.filter(g=>[g.code,g.type,...g.areas].join(' ').toLowerCase().includes(query.toLowerCase()));
 const warnings=view==='quantities'?[...new Set([...model.warnings,...drivers.warnings])]:[...book.warnings,...photoWarnings];
 const visibleReviewNotes=new Set(groups.flatMap(group=>group.reviewNotes));
 const otherReviewNotes=showReview?warnings.filter(note=>!visibleReviewNotes.has(note)):[];
 const exportBook=async()=>{setExporting(true);setError('');try{if(photoWarnings.length)throw Error('A selected product photograph is unavailable. Refresh or correct its image before downloading.');const embedded=await embedSpecSheetEntries(finalSheets);download(combinedSpecSheetDocument(embedded.entries,context,embedded.fonts),'text/html;charset=utf-8','Selected_Product_Spec_Sheets.html')}catch(e){setError(e.message)}finally{setExporting(false)}};
 if(productionView)return <ProjectProductionSheet key={projectId+'|'+view} projectId={projectId} project={project} data={data}
  zones={zones} products={products} assessment={assessment} linear={view==='production-linear'} busy={busy} error={error}
  onRefresh={()=>setRefresh(current=>current+1)}/>;
 return <section className="project-product-documents"><div className={'project-document-tools'+(view==='spec'?'':' technical-themed-toolbar technical-design-toolbar product-document-toolbar')}><button type="button" disabled={busy||exporting} onClick={()=>setRefresh(n=>n+1)}>Refresh {view==='spec'?'spec sheets':view==='schedule'?'schedule':'quantities'}</button>{view==='schedule'?<><button type="button" disabled={!schedule.length||busy} onClick={()=>download('\uFEFF'+finalScheduleCsv(schedule),'text/csv;charset=utf-8','Luminaire_Schedule_Product.csv')}>Download schedule CSV</button><input aria-label="Filter schedule by product" placeholder="Filter by product, manufacturer or SKU" value={query} onChange={event=>setQuery(event.target.value)}/></>:view==='quantities'?<><button type="button" disabled={!model.groups.length||busy} onClick={()=>download('\uFEFF'+quantityCsv(model),'text/csv;charset=utf-8','Product_Quantities.csv')}>Download quantities CSV</button><input aria-label="Search product quantities" placeholder="Search product code or area" value={query} onChange={e=>setQuery(e.target.value)}/></>:<><button type="button" disabled={!sheets.length||busy||exporting} onClick={exportBook}>{exporting?'Preparing spec sheets…':'Download all spec sheets HTML'}</button><button type="button" disabled={!sheets.length||exporting} onClick={async()=>{const w=frame.current?.contentWindow;if(!w)return;await w.document.fonts?.ready;await Promise.all([...w.document.images].map(im=>im.complete?Promise.resolve():new Promise(resolve=>{im.addEventListener('load',resolve,{once:true});im.addEventListener('error',resolve,{once:true})})));w.print()}}>Print all / Save PDF</button></>}</div>
 {busy&&<TechnicalDocumentLoading>Loading project {view==='spec'?'selections and specifications':view==='schedule'?'schedule':'quantities'}…</TechnicalDocumentLoading>}{error&&<p role="alert">{error}</p>}
 {!projectId&&<p>Select a project.</p>}
 {!busy&&data&&<>{view==='quantities'?<div className="project-quantity-summary" aria-label="Approved product quantities summary"><dl className="project-quantity-totals"><div className="project-quantity-metric"><dt>Product types</dt><dd><b>{model.groups.length}</b><span>{groups.length!==model.groups.length?`${groups.length} matching filter`:'approved types'}</span></dd></div><div className="project-quantity-metric"><dt>Fixture count</dt><dd><b>{number(model.pieceTotal)}</b><span>pcs · discrete fixtures</span></dd></div><div className="project-quantity-metric"><dt>Linear length</dt><dd><b>{number(model.metreTotal)}</b><span>m · linear runs</span></dd></div></dl><p className="project-quantity-note">{model.groups.length?'Approved quantities from saved Output. Select Show circuits on any row below for circuit breakdown and specifications.':'No approved quantities yet. Upload Output in Technical Table and save selections in Product Assessment.'}</p></div>:<p>{view==='schedule'?schedule.length+' products':book.selectedCount+' selected rows'} · {sheets.length} product spec sheets. Includes approved recommendations and saved Product Assessment selections.</p>}
 {view!=='quantities'&&!!warnings.length&&<details className="project-document-warnings"><summary>{warnings.length} items need review</summary><ul>{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
 <div className="project-document-paper">{view!=='spec'&&<ScheduleHeading project={project}/>}
 {view==='schedule'?<><FinalSchedule rows={visibleSchedule} filtered={scheduleQuery.length>0} onSpec={row=>{const sheet=sheets.find(s=>s.id===row.sheetId)||book.sheets.find(s=>s.id===row.sheetId);if(sheet)setPreview(sheet)}}/></>:view==='quantities'?<><div className="technical-pricing-layout product-quantity-review-layout"><div className="technical-pricing-scroll project-quantities-scroll"><table className="project-quantities"><thead><tr>{['Product','Housing / Product code','Luminaire Details','Quantity','Unit','Total Circuits','Areas','Circuit Details'].map(h=><th key={h}>{h}</th>)}{showReview&&<th className="product-quantity-review">Review</th>}</tr></thead><tbody>{groups.map(g=><React.Fragment key={g.id}><tr><td>{(g.fitting?.thumbnailUrl||g.icon)&&<img src={g.fitting?.thumbnailUrl||icons[g.icon]||g.icon} alt={g.code}/>}</td><td><strong>{g.code}</strong></td><td>{g.type}</td><td>{g.missingLengths?'≥ ':''}{number(g.quantity)}{g.missingLengths>0&&<small>{g.missingLengths} lengths missing</small>}</td><td>{g.unit}</td><td>{g.circuitRows.length}</td><td>{g.areas.join('\n')}</td><td><button type="button" aria-expanded={!!expanded[g.id]} onClick={()=>setExpanded(x=>({...x,[g.id]:!x[g.id]}))}>{expanded[g.id]?'Hide':'Show'} circuits</button></td>{showReview&&<td className="product-quantity-review">{g.reviewNotes.join('\n')}</td>}</tr>{expanded[g.id]&&<tr><td colSpan={showReview?9:8}><div className="project-quantities-scroll"><CircuitDetails group={g} headers={data.headers}/></div></td></tr>}</React.Fragment>)}{otherReviewNotes.length>0&&<tr><th scope="row" colSpan={8}>Other items to review</th><td className="product-quantity-review">{otherReviewNotes.join('\n')}</td></tr>}</tbody><tfoot><tr><th colSpan={3}>Total quantities</th><td colSpan={5}>{number(model.pieceTotal)} pcs · {number(model.metreTotal)} m{model.groups.some(g=>g.missingLengths)&&' · Partial: review missing lengths'}</td>{showReview&&<td className="product-quantity-review"/>}</tr></tfoot></table>{!groups.length&&<p>{model.groups.length?'No matching products.':'No product quantities found. Upload Output in Technical Table first.'}</p>}</div><aside className="technical-pricing-controls"><button type="button" className="technical-pricing-tab" aria-expanded={showReview} onClick={()=>setShowReview(open=>!open)}>Review</button></aside></div><DriverQuantities circuits={drivers.circuits}/></>:sheets.length?<><div className="project-quantities-scroll"><table className="project-quantities"><thead><tr><th>Fitting codes</th><th>Manufacturer / article</th><th>enLIGHTen specification</th><th>Manufacturer documentation</th></tr></thead><tbody>{sheets.map(sheet=><tr key={sheet.id}><td>{sheet.codes.join(' / ')}</td><td>{sheet.product.brand} · {sheet.product.specs?.article}</td><td><button onClick={()=>setPreview(sheet)}>View specification</button></td><td><ManufacturerLinks product={sheet.product}/></td></tr>)}</tbody></table></div><SpecSheetBookPreview html={html} pageCount={sheets.length} frameRef={frame}/></>:<p>{book.sheets.length?'Preparing selected product photographs…':'No approved recommendations or saved Product Assessment selections were found for this project.'}</p>}</div></>}
 {preview&&<div className="vendor-editor-overlay"><section className="vendor-editor"><FinalProductSpec key={preview.id} sheet={preview} context={{...context,area:preview.areas.join(', '),customization:preview.customizations?.join('\n')||undefined}} saved={designerData[preview.id]} onSave={view==='schedule'&&canIssue?values=>saveDesign(preview.id,values):undefined} onClose={()=>setPreview(null)}/></section></div>}
 </section>;
}

function ManufacturerLinks({product}){
 const documents=manufacturerDocuments(product);
 return documents.length?<div className="manufacturer-document-links">{documents.map(doc=><a key={doc.label} href={doc.url} target="_blank" rel="noopener noreferrer">{doc.label}</a>)}</div>:<span>Manufacturer documents not uploaded</span>;
}
function FinalSchedule({rows,filtered,onSpec}){
 const headers=finalScheduleHeaders.filter(header=>header!=='Unit');
 return <div className="project-quantities-scroll">
  <table className="project-quantities final-product-schedule" aria-label="Approved Luminaire Schedule">
   <thead><tr>{headers.map(header=><th key={header}>{header}</th>)}</tr></thead>
   <tbody>{rows.map(row=><tr key={row.id}>
    <td>{row.serial}</td>
    <td>{row.applications.map(application=><img key={application} src={icons[application]||application} alt="Application"/>)}</td>
    <td><strong>{row.code}</strong></td>
    <td>{row.image&&<img src={row.image} alt={row.article}/>}</td>
    <td>{row.make}</td><td>{row.article}</td><td>{row.power||'—'}</td>
    <td>{row.colour||'—'}</td><td>{row.beam||'—'}</td><td>{row.mount||'—'}</td><td>{row.control||'—'}</td>
    <td className="final-schedule-quantity">
     {row.quantityLabel||`${row.missingLengths?'≥ ':''}${number(row.quantity)} ${row.unit}`}
     {row.unit==='m'&&row.hasQuantityOverride&&row.quantityLabel&&<small>Saved total {number(row.quantity)} m</small>}
    </td>
    <td><button disabled={!row.sheetId} onClick={()=>onSpec(row)}>View specification</button>
     {row.documents.filter(doc=>doc.label==='Manufacturer datasheet').map(doc=><a key={doc.url} href={doc.url} target="_blank" rel="noopener noreferrer">Manufacturer datasheet</a>)}
    </td>
   </tr>)}</tbody>
  </table>
  {!rows.length&&<p>{filtered?'No matching products.':'No approved products yet.'}</p>}
 </div>;
}

