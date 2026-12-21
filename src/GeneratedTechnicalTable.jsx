import TechnicalImageCell from './TechnicalImageCell.jsx';
import {technicalZoneImages} from './technical-zone-images.mjs';
import FixtureSymbol from './FixtureSymbol.jsx';
import TechnicalTextCell,{FormattedCellText} from './TechnicalTextCell.jsx';
import {cellTextMarks} from './technical-cell-format.mjs';
import {useTechnicalAutosave} from './technical-autosave.js';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import RecommendationProduct from './RecommendationProduct.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import RecommendationPicker,{recommendationCatalogue,recommendationShortLabel,resolveRecommendation} from './RecommendationPicker.jsx';
import {assessmentGroups,catalogOptionsForCode} from './product-assessment.mjs';
import {recommendationCodes,recommendationDecision,recommendationValue} from './recommendations.mjs';
import {useTechnicalBackgroundRefresh} from './useTechnicalBackgroundRefresh.js';
import {fittingIconOptions} from './fitting-icon-options.js';
import TableColumnFilter from './TableColumnFilter.jsx';
import {technicalFilterValues,filterTechnicalRows} from './technical-filters.mjs';
import {applyCircuitMedia} from './technical-bulk-media.mjs';
import {Grid3X3,LayoutGrid,Image as ImageIcon,X} from 'lucide-react';
import {selectedProductTechnicalRows,productTechnicalHeaders,circuitDrivers,driverHeaders} from './product-technical.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import './TechnicalDocumentation.css';
import source from './technical-documentation.json';
import {buildColumnTable,groupedQuantity,technicalZoneSections,technicalPrintPages,lightingChoices,toggleLightingCategory} from './technical-column-logic.mjs';
import TechnicalSheetsExport from './TechnicalSheetsExport.jsx';
import {loadApplications} from './application-library.js';
import {editableOutputFields,sourceFieldValues,applyOutputEdits,serializeTechnicalOutput,materializeCmfOverrides} from './technical-editing.mjs';
const priceFormat=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const priceText=value=>value==null?'—':priceFormat.format(value);
const layers=[...lightingChoices,'Unclassified'];
const framing=m=>({width:'100%',height:'100%',objectFit:'cover',objectPosition:`${m.x??50}% ${m.y??50}%`,transform:`scale(${m.zoom||1})`,transformOrigin:`${m.x??50}% ${m.y??50}%`});
function TechnicalMedia({media,request,projectId,style,alt}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{let live=true;setFailed(false);setUrl(media.driveFileId?'':media.url);if(media.driveFileId)request('getTechnicalProjectImage',{projectId,fileId:media.driveFileId},'POST',90000).then(r=>live&&setUrl(r.url)).catch(()=>live&&setFailed(true));return()=>{live=false}},[media.url,media.driveFileId,projectId]);
 return failed?<span>Image unavailable. Choose another image.</span>:url?<img src={url} alt={alt||media.label||'Project image'} style={style} onError={()=>setFailed(true)}/>:<span>Loading image…</span>;
}
export function productTechnicalCells(row,request,projectId,driverValues=[]){return [row.cn,row.productPhoto?<div style={{height:'110pt',overflow:'hidden'}}><TechnicalMedia media={row.productPhoto} request={request} projectId={projectId} alt={`Selected product ${row.productName}`} style={{width:'100%',height:'100%',objectFit:'contain'}}/></div>:<span>Image not supplied</span>,row.productBrand,row.productName,row.productBrightness,row.productEnergy,row.productOptics,row.productHeight,row.productAim||(row.icon?<div className="technical-fixture-frame"><FixtureSymbol url={row.icon} alt={`Fixture for ${row.cn}`}/></div>:null),row.productColour,row.productControl,row.productCutout,groupedQuantity(row),...driverValues];}
export default function GeneratedTechnicalTable({projectId,projectName,projectCode,request,canEdit,canEditText=canEdit,canEditMedia=canEdit,productAssessment=null,onRefreshProducts}){
 const [selectedReferences,setSelectedReferences]=useState([]),[loadRevision,setLoadRevision]=useState(0);
 const activeTextEditor=useRef(null);
 const [textSelection,setTextSelection]=useState({active:0,selected:false});
 function registerTextEditor(editor,active,selected,closed){
  if(closed&&activeTextEditor.current!==closed)return;
  activeTextEditor.current=editor;
  setTextSelection(current=>current.active===active&&current.selected===selected?current:{active,selected});
 }
 const [data,setData]=useState(null),[zones,setZones]=useState([]),[products,setProducts]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false),[picker,setPicker]=useState(null),[options,setOptions]=useState([]),[query,setQuery]=useState(''),[lighting,setLighting]=useState('All'),[zoom,setZoom]=useState('fit'),[revision,setRevision]=useState(0),[width,setWidth]=useState(1200),[missingIcons,setMissingIcons]=useState({}),[sourceEditor,setSourceEditor]=useState(null);
 const [recommendationPreview,setRecommendationPreview]=useState(null),[saving,setSaving]=useState(false);
 const latestData=useRef(data);
 latestData.current=data;
 const [showObjectSpec,setShowObjectSpec]=useState(false);
 const [showRemarks,setShowRemarks]=useState(false);
 const [showRecommended,setShowRecommended]=useState(false);
 const [showPricing,setShowPricing]=useState(false),[showSelection,setShowSelection]=useState(false);
 const [clientAssessment,setClientAssessment]=useState(null);
 useEffect(()=>{
  setRecommendationPreview(null);
  setClientAssessment(null);
  if(!projectId||productAssessment)return;
  let active=true;
  request('getProductAssessment',{projectId},'POST',90000)
   .then(result=>{if(active)setClientAssessment(result)}).catch(()=>{});
  return()=>{active=false};
 },[projectId,productAssessment,request]);
 useTechnicalBackgroundRefresh({request,action:'getProductAssessment',projectId,
  enabled:!!projectId&&!productAssessment,onUpdate:setClientAssessment});
 const host=useRef(null),generation=useRef(0),imageCache=useRef(new Map()),pickerSequence=useRef(0);
 
 const [imageView,setImageView]=useState('large');const pickerDialog=useRef(null);const pickerOpen=!!picker;
 useEffect(()=>{if(!pickerOpen)return;const previous=document.activeElement;const onKey=e=>{if(e.key==='Escape'){if(pickerDialog.current?.dataset.uploading!=='true')closePicker();return}if(e.key!=='Tab')return;const list=[...(pickerDialog.current?.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')||[])].filter(el=>el.getClientRects().length);if(!list.length)return;const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}};window.addEventListener('keydown',onKey);pickerDialog.current?.querySelector('button')?.focus();return()=>{window.removeEventListener('keydown',onKey);previous?.focus?.()};},[pickerOpen]);
 const imageRequest=(action,p,...rest)=>{if(action!=='getTechnicalProjectImage')return request(action,p,...rest);const key=p.projectId+'|'+p.fileId;if(!imageCache.current.has(key))imageCache.current.set(key,request(action,p,...rest).catch(e=>{imageCache.current.delete(key);throw e}));return imageCache.current.get(key)};
 useEffect(()=>{const observer=new ResizeObserver(e=>setWidth(e[0].contentRect.width));if(host.current)observer.observe(host.current);return()=>observer.disconnect()},[]);
 useEffect(()=>{
  let live=true;++generation.current;imageCache.current.clear();setSelectedReferences([]);setData(null);setZones([]);setProducts([]);setDirty(false);setPicker(null);setSourceEditor(null);setLighting('All');setRevision(0);setZoom('fit');setMissingIcons({});setError('');setSaving(false);setBusy(false);if(!projectId)return;setBusy(true);
  Promise.all([(loadRevision&&request.fresh||request)('getTechnicalDocumentation',{projectId},'POST',90000),request('listFloorZones',{projectId},'POST',90000),fetch('/technical-library/database.json').then(r=>{if(!r.ok)throw Error('Product Database could not load');return r.json()}),request('listTechnicalFittings',{},'GET',90000),productAssessment?request('listVendorProjectFittings',{projectId},'POST',90000):Promise.resolve([])]).then(([d,z,seed,updates,vendorFittings])=>{
   if(!live)return;const map=new Map(seed.fittings.map(p=>[p.id,p]));updates.forEach(p=>map.set(p.id,{...map.get(p.id),...p}));vendorFittings.forEach(p=>map.set(p.id,p));const database=[...map.values()].filter(f=>!f.deleted),baseline=d.sourceText?d:{...d,sourceText:serializeTechnicalOutput(d)},normalized=materializeCmfOverrides(baseline,buildColumnTable(baseline,z,database).rows);setData(normalized);setDirty(!productAssessment&&normalized!==baseline);setZones(z);setProducts(database);
  }).catch(e=>live&&setError(e.message)).finally(()=>live&&setBusy(false));return()=>{live=false;++generation.current};
 },[projectId,loadRevision]);
 useTechnicalBackgroundRefresh({request,action:'getTechnicalDocumentation',projectId,enabled:!!data&&!dirty&&!busy&&!saving&&!picker&&!sourceEditor,onUpdate:next=>{
  if(next.version===data.version)return;
  const baseline=next.sourceText?next:{...next,sourceText:serializeTechnicalOutput(next)};
  const normalized=materializeCmfOverrides(baseline,buildColumnTable(baseline,zones,products).rows);
  setData(normalized);
  setDirty(!productAssessment&&normalized!==baseline);
 }});
 const recommendationOptions=useMemo(()=>recommendationCatalogue(products),[products]);
 const assessmentIds=useMemo(()=>{
  const ids=new Map();
  if(data&&!productAssessment)for(const group of assessmentGroups(data,[],{includeMedia:false}).groups){
   for(const index of group.sourceIndices)ids.set(index,group.id);
  }
  return ids;
 },[data,productAssessment]);
 const calculated=useMemo(()=>{const base=buildColumnTable(data||{},zones,products);if(!productAssessment)return {...base,rows:base.rows.map(row=>{
  const preferred=catalogOptionsForCode(row.code,products);
  const codes=data?recommendationCodes(data,row):[];
  const recommended=codes.map(value=>{
   const option=resolveRecommendation(value,recommendationOptions,preferred);
   const fitting=products.find(item=>item.id===option?.fittingId);
   const product=option?.exactProduct||fitting?.products?.find(item=>item.id===option?.productId);
   const sourceIndices=row.sourceIndices.filter(index=>recommendationValue(data,index)===value);
   const summary=assessmentGroups({...data,rows:sourceIndices.map(index=>data.rows[index])},[],{includeMedia:false}).groups[0];
   const price=option?.price===''||option?.price==null?null:option.price;
   const budget=price==null||!summary||summary.missingLengths?null:price*summary.quantity;
   return {value,option,fitting,product,price,budget,selected:sourceIndices.every(index=>
    recommendationDecision(clientAssessment,assessmentIds.get(index)||'',value)==='approved')};
  });
  return {...row,quantity:groupedQuantity(row),recommended,hasMixedRecommendations:codes.length>1,
   recommendation:codes.length?recommendationShortLabel(codes[0],recommendationOptions,preferred):''};

 })};const selected=selectedProductTechnicalRows(base.rows,productAssessment,products,data);return {rows:selected.rows,warnings:[...base.warnings,...selected.warnings],totalDesign:base.rows.length}},[data,zones,products,productAssessment,recommendationOptions,clientAssessment,assessmentIds]);
 const [showDrivers,setShowDrivers]=useState(false);
 const [filtersEnabled,setFiltersEnabled]=useState(false),[columnFilters,setColumnFilters]=useState({});
 useEffect(()=>{setColumnFilters({});setFiltersEnabled(false);setShowRecommended(false);setShowRemarks(false);setShowObjectSpec(false);setShowPricing(false);setShowSelection(false)},[projectId,!!productAssessment]);
 const visibleRows=filterTechnicalRows(calculated.rows.filter(row=>lighting==='All'||row.lighting===lighting),columnFilters,!!productAssessment,true);
 const sections=technicalZoneSections(visibleRows),printPages=technicalPrintPages(visibleRows,4);
 function editData(update){
  const next=update(latestData.current);
  latestData.current=next;
  setData(next);
  setDirty(true);
 }
 const edit=(id,patch)=>editData(current=>({...current,overrides:{
  ...current.overrides,[id]:{...current.overrides?.[id],...patch},
 }}));
 async function save(){
  const n=generation.current,snapshot=latestData.current;
  setSaving(true);setError('');
  try{
   const saved=await request('saveTechnicalDocumentation',{projectId,headers:snapshot.headers,rows:snapshot.rows,
    rules:snapshot.rules||{},overrides:snapshot.overrides||{},sourceText:snapshot.sourceText,
    sourceName:snapshot.sourceName,manualRows:snapshot.manualRows||[],expectedVersion:snapshot.version},'POST',150000);
   if(n!==generation.current)return false;
   const current=latestData.current;
   const clean=current===snapshot;
   latestData.current=clean?saved:{...current,version:saved.version,updatedAt:saved.updatedAt};
   setData(latestData.current);
   setDirty(!clean);
   return true;
  }catch(error){if(n===generation.current)setError(error.message);return false;}
  finally{if(n===generation.current)setSaving(false);}
 }
 const autosave=useTechnicalAutosave({dirty:dirty&&!productAssessment&&(canEdit||canEditText||canEditMedia),ready:!!data&&!busy&&!saving,change:data,save});
 function commitSource(row,field,value,ranges=[]){
  try{
   const next=applyOutputEdits(latestData.current,row.sourceIndices.map(rowIndex=>({rowIndex,field,value})),{groupId:row.id});
   const format={...next.overrides?.[row.id]?.textFormat};
   if(ranges.length)format[field]={text:value,ranges};
   else delete format[field];
   if(Object.keys(format).length||next.overrides?.[row.id]?.textFormat){
    next.overrides[row.id]={...next.overrides[row.id],textFormat:format};
   }
   editData(()=>next);setError('');
   if(field==='code')setMissingIcons(current=>{
    const next={...current};delete next[row.id];return next;
   });
  }catch(error){setError(error.message);}
 }
 function openSource(row,fields){
  const items=fields.flatMap(field=>sourceFieldValues(data,row.sourceIndices,field).map(item=>({...item,field,initial:item.value,value:item.value})));
  setSourceEditor({groupId:row.id,cn:row.cn,items,error:''});
 }
 function applySourceEditor(){try{const changes=sourceEditor.items.filter(item=>item.value!==item.initial).map(item=>({rowIndex:item.rowIndex,field:item.field,value:item.value,...(item.column>=0?{column:item.column}:{})}));if(changes.length){editData(current=>applyOutputEdits(current,changes,{groupId:sourceEditor.groupId}));setMissingIcons(m=>{const next={...m};delete next[sourceEditor.groupId];return next})}setSourceEditor(null)}catch(e){setSourceEditor(p=>({...p,error:e.message}))}}
 function downloadOutput(){try{const output=serializeTechnicalOutput(materializeCmfOverrides(data,calculated.rows)),blob=new Blob([output],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=fileHeading+' - OUTPUT.txt';document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);setError('')}catch(e){setError(e.message)}}
 const textCell=(row,field,value,print)=>{
  const format=row.override.textFormat?.[field];
  const ranges=format?.text===value?format.ranges:undefined;
  if(print||!canEditText)return <FormattedCellText value={value} ranges={ranges}/>;
  const mixed=new Set(sourceFieldValues(data,row.sourceIndices,field).map(item=>item.value)).size>1;
  return <TechnicalTextCell value={value||''} ranges={ranges} label={`${editableOutputFields[field].label} for ${row.cn}`}
   editable disabled={busy} onCommit={(value,ranges)=>commitSource(row,field,value,ranges)}
   registerEditor={registerTextEditor} onOpen={mixed?()=>openSource(row,[field]):undefined}/>;
 };
 async function choose(row,kind,ids=[row.id]){
  const n=generation.current,token=++pickerSequence.current;
  setError('');setOptions([]);setQuery('');
  setPicker({token,id:row.id,ids,cn:row.cn,kind,zoneName:[row.floor,row.zoneCode,row.zone?.area].filter(Boolean).join(' · '),
   media:row.override[kind]||null,loading:true,uploading:false,error:''});
  try{
   let list;
   if(kind==='reference'){
    const result=await loadApplications(request);
    if(result.warning)throw Error(result.warning);
    list=[...result.records].sort((a,b)=>Number(b.fittingType===row.code)-Number(a.fittingType===row.code))
      .map(record=>({id:record.id,label:[record.title,record.category,record.fittingType].filter(Boolean).join(' · '),url:record.imageUrl}));
   }else if(kind==='fixture')list=fittingIconOptions(products);
   else{
    const register=row.zone?await request('listDrawingRegister',{projectId},'GET',90000):{};
    list=technicalZoneImages(row.zone,zones,register,calculated.rows);
   }
   if(n===generation.current&&token===pickerSequence.current){
    setOptions(list.filter(media=>media.url));
    setPicker(current=>current?.token===token?{...current,loading:false}:current);
   }
  }catch(error){
   if(n===generation.current)setPicker(current=>current?.token===token?{...current,error:error.message,loading:false}:current);
  }
 }
 function closePicker(){pickerSequence.current++;setPicker(null);}
 async function uploadImage(file){
  if(!file)return;
  const n=generation.current,token=picker.token;
  setPicker(current=>({...current,uploading:true,error:''}));
  try{
   if(!/\.(png|jpe?g|webp)$/i.test(file.name)||!file.size||file.size>3*1024*1024)throw Error('Choose a PNG, JPEG or WebP image up to 3 MB.');
   const base64=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(Error('Image could not be read.'));
    reader.readAsDataURL(file);
   });
   if(n!==generation.current||token!==pickerSequence.current)return;
   const media=await request('uploadTechnicalFixtureImage',{projectId,name:file.name,base64},'POST',120000);
   if(n===generation.current)setPicker(current=>current?.token===token?
    {...current,media:{...media,zoom:1,x:50,y:50},uploading:false}:current);
  }catch(error){
   if(n===generation.current)setPicker(current=>current?.token===token?{...current,error:error.message,uploading:false}:current);
  }
 }
 const sheet=source.table;
 const designWidths=[...sheet.widths.slice(0,5),150,...sheet.widths.slice(5)];
 const remarksColumn=designWidths.length;
 const recommendationColumn=remarksColumn+1;
 const pricingVisible=!productAssessment&&showPricing;
 const selectionVisible=pricingVisible&&showSelection;
 const widths=productAssessment?[190,90,150,130,290,150,150,150,145,135,210,210,145,180,...(showDrivers?[140,140,140,140,140]:[])]:[...designWidths,designWidths[4],...(showRecommended?[200]:[]),...(pricingVisible?[105,105]:[]),...(selectionVisible?[80]:[])];
 const headers=productAssessment?[...productTechnicalHeaders,...(showDrivers?driverHeaders:[])]:[...sheet.cells[0].slice(0,5).map(c=>c.text),'CATEGORY',...sheet.cells[0].slice(5).map(c=>c.text),'Remarks',...(showRecommended?['Recommended']:[]),...(pricingVisible?['Price','Budget']:[]),...(selectionVisible?['Selection']:[])];
 const objectColumns=[8,9];
 const visibleColumns=widths.map((_,index)=>index).filter(index=>productAssessment||((index!==remarksColumn||showRemarks)&&(showObjectSpec||!objectColumns.includes(index))));
 const tableWidth=visibleColumns.reduce((sum,index)=>sum+widths[index],0);
 const total=tableWidth*4/3;
 const scale=zoom==='fit'?Math.max(.1,Math.min(1,(width-32-(productAssessment?0:27))/total)):Number(zoom)/100;
 const cell=(i,header=false)=>{
  const sheetIndex=productAssessment||i<5?i:i===5?3:i===remarksColumn?4:i-1;
  const c=sheet.cells[header?0:2][Math.min(sheetIndex,11)];
  const alignment=!productAssessment&&(header||i>=recommendationColumn+Number(showRecommended))?'center':!productAssessment&&i===designWidths.length-1?'left':c.align||'left';
  return {border:'0.5pt solid #777',...(!productAssessment&&(i===remarksColumn-1||(showRecommended&&i===recommendationColumn))?{boxShadow:'inset -1.5pt 0 #888'}:{}),padding:'4pt',fontFamily:c.font?.includes('Founders')?'TechnicalFounders':'TechnicalHelvetica',fontSize:c.size+'pt',fontWeight:c.bold?600:400,textAlign:alignment,verticalAlign:'middle',whiteSpace:'pre-wrap',overflowWrap:'anywhere',background:header?'#bff81c':i===0?'#e5e5e5':'white',color:'#000'};
 };
 const picture=(row,kind,print=false)=>{
  const selected=row.override[kind],fixture=kind==='fixture',icon=fixture&&row.icon&&!missingIcons[row.id];
  const content=selected?.url?<TechnicalMedia media={selected} request={imageRequest} projectId={projectId} style={fixture?{width:'100%',height:'100%',objectFit:'contain'}:framing(selected)}/>:icon?<FixtureSymbol url={row.icon} alt={`Fixture for ${row.cn}`} onMissing={()=>setMissingIcons(m=>({...m,[row.id]:true}))}/>:print||!canEditMedia?'':fixture?'Add image':'Select image';
  if(print)return <div className={fixture?'technical-fixture-frame':'technical-print-picture'} style={fixture?undefined:{overflow:'hidden'}}>{content}</div>;
  if(!fixture&&selected?.url&&canEditMedia&&!busy)return <TechnicalImageCell
   key={selected.driveFileId||selected.url} media={selected}
   label={`Choose ${kind==='image3d'?'3D':'reference'} image for ${row.cn}`}
   onPick={()=>choose(row,kind)} renderImage={media=><TechnicalMedia media={media} request={imageRequest} projectId={projectId} style={framing(media)}/>}
   onCommit={patch=>{
    const current=latestData.current?.overrides?.[row.id]?.[kind];
    if(current?.url===selected.url&&current.driveFileId===selected.driveFileId)edit(row.id,{[kind]:{...current,...patch}});
   }}/>;
  const showCheckbox=kind==='reference'&&canEditMedia&&!selected?.url;
  const checked=showCheckbox&&selectedReferences.includes(row.id);
  const imageButton=<button type="button" className={fixture?'technical-fixture-frame':undefined} aria-label={`${fixture?'Add or change fixture':kind==='image3d'?'Choose 3D':'Choose reference'} image for ${row.cn}`} disabled={!canEditMedia||busy} onClick={()=>choose(row,kind,checked?selectedReferences:[row.id])} style={{border:0,padding:0,width:'100%',height:fixture?'90pt':'110pt',overflow:'hidden',background:'transparent',color:'#555',font:'inherit',cursor:canEditMedia?'pointer':'default'}}>{content}</button>;
  if(!showCheckbox)return imageButton;
  return <div className="technical-reference-cell">
   {imageButton}
   <input type="checkbox" checked={checked} disabled={busy}
    aria-label={`Include circuit ${row.cn} in reference image selection`}
    title="Check circuits, then click Select image on a checked row"
    onChange={e=>{const checked=e.target.checked;setSelectedReferences(ids=>checked?[...ids,row.id]:ids.filter(id=>id!==row.id));}}/>
  </div>;
 };
 const rowCells=(row,print)=>productAssessment?productTechnicalCells(row,imageRequest,projectId,showDrivers?circuitDrivers(row,data.headers).values:[]):[
  row.cn,picture(row,'fixture',print),
  textCell(row,'code',row.code,print),
  textCell(row,'application',row.application,print),
  print?row.lighting:<div className="technical-category-options" role="group" aria-label={`Lighting category for ${row.cn}`}>
   {lightingChoices.map(value=><button type="button" key={value} aria-pressed={row.lighting===value}
    disabled={!canEditMedia||busy} onClick={()=>edit(row.id,{lighting:toggleLightingCategory(row.lighting,value)})}>{value}</button>)}
  </div>,
  picture(row,'image3d',print),picture(row,'reference',print),textCell(row,'object',row.object,print),textCell(row,'cmf',row.cmf,print),
  print||!canEditText||busy?row.height:<TechnicalTextCell value={row.height} label={`Height / distance for ${row.cn}`} editable onOpen={()=>openSource(row,['height','distance','surface','mount'])}/>,
  textCell(row,'illuminance',row.illuminance,print),print||!canEditText||busy||!row.linear?row.quantity:<TechnicalTextCell value={row.quantity} label={`Linear lengths for ${row.cn}`} editable onOpen={()=>openSource(row,['length'])}/>,
  row.remarks.join('\n'),
  ...(showRecommended?[recommendedCell(row,print)]:[]),
  ...(pricingVisible?['price','budget'].map(field=>row.recommended.length?row.recommended.map(item=>priceText(item[field])).join('\n'):'—'):[]),
  ...(selectionVisible?[row.recommended[0]&&(print?(row.recommended[0].selected?'☑':'☐'):<input type="checkbox" checked={row.recommended[0].selected} disabled aria-label={`Saved approval for circuit ${row.cn}`}/>)]:[])
 ];
 const recommendedCell=(row,print)=>{
  const item=row.recommended[0];
  return <>
   {item?.option?<RecommendationProduct {...item} imageAndNameOnly
    onOpen={!print&&item.product?()=>setRecommendationPreview(item):undefined}/>:row.recommendation}
   {!print&&canEditText&&!busy&&!row.hasMixedRecommendations&&<RecommendationPicker
    value={row.recommendation} hideDisplay={!!item} options={recommendationOptions}
    label={item?'Replace recommended product':'Recommended product for circuit '+row.cn}
    onSelect={value=>commitSource(row,'recommendation',value)}/>}
  </>;
 };
 const headerLabel=index=>!productAssessment&&headers[index]==='HEIGHT/DISTANCE'
  ? <span className="technical-height-heading">HEIGHT<br/>DISTANCE</span>
  : headers[index];
 const budgets=pricingVisible?visibleRows.flatMap(row=>row.recommended.map(item=>item.budget)).filter(Number.isFinite):[];
 const budgetTotal=budgets.length?budgets.reduce((sum,value)=>sum+value,0):null;
 const budgetColumn=recommendationColumn+Number(showRecommended)+1;
 const table=(groups,print=false,showTotal=true)=><table aria-label={print?'Printable Technical Table':'Calculated Technical Table'} style={{zoom:print?undefined:scale,tableLayout:'fixed',borderCollapse:'collapse',width:print?'100%':tableWidth+'pt'}}><colgroup>{visibleColumns.map(i=><col key={i} style={{width:print?(widths[i]/tableWidth*100)+'%':widths[i]+'pt'}}/>)}</colgroup><thead><tr style={{height:sheet.heights[0]+'pt'}}>{visibleColumns.map(i=><th key={i} style={cell(i,true)}>{print?headerLabel(i):<div style={{display:'flex',alignItems:'center',justifyContent:productAssessment?'space-between':'center',gap:'3pt'}}><span>{headerLabel(i)}</span>{filtersEnabled&&(productAssessment?i<productTechnicalHeaders.length:i<remarksColumn||i===recommendationColumn&&showRecommended)&&<TableColumnFilter label={headers[i]} values={calculated.rows.map(row=>technicalFilterValues(row,!!productAssessment,true)[i])} selected={columnFilters[i]} onApply={values=>setColumnFilters(all=>{const next={...all};if(values===null)delete next[i];else next[i]=values;return next})}/>}</div>}</th>)}</tr></thead>{groups.map((group,groupIndex)=><tbody key={group.id} data-zone={group.code}>
  {groupIndex>0&&<tr className="technical-zone-divider" aria-hidden="true"><td colSpan={visibleColumns.length} style={{height:'26pt',padding:0,background:'#000',border:'0.5pt solid #000'}}/></tr>}
  {group.sections.map((section,sectionIndex)=><React.Fragment key={section.label}>
   <tr className="technical-category-band">{sectionIndex===0&&<td rowSpan={group.rowSpan} style={productAssessment?cell(0):{...cell(0),background:'#d8d8d8'}}>{group.label}</td>}<th scope="rowgroup" colSpan={visibleColumns.length-1} style={{...cell(1),...(!productAssessment&&visibleColumns.at(-1)===remarksColumn-1?{boxShadow:'inset -1.5pt 0 #888'}:{}),height:'26pt',background:'#e5e5e5',color:'#142238',textAlign:'left',padding:'4pt 10pt',fontWeight:600}}>{section.label}</th></tr>
   {section.rows.map(row=>{const values=rowCells(row,print);return <tr key={row.id} data-circuit={row.cn} style={{height:sheet.heights[2]+'pt'}}>{visibleColumns.slice(1).map(index=><td key={index} style={cell(index)}>{values[index-1]||'\u00a0'}</td>)}</tr>})}
  </React.Fragment>)}
 </tbody>)}
 {pricingVisible&&showTotal&&visibleRows.length>0&&<tfoot><tr>
  <th scope="row" colSpan={visibleColumns.indexOf(budgetColumn)} style={{...cell(budgetColumn),textAlign:'right'}}>Total Budget</th>
  <td style={{...cell(budgetColumn),fontWeight:600}}>{priceText(budgetTotal)}</td>
  {selectionVisible&&<td style={cell(budgetColumn+1)}/>}
 </tr></tfoot>}
 </table>;
 const safeProjectCode=String(projectCode||projectId||'PROJECT').replace(/[^a-z0-9_-]/gi,'-');
 const fileHeading=`${safeProjectCode} - TECH TABLE 01${productAssessment?' - PRODUCT':''}${revision?` - REV ${revision}`:''}`;
 const documentHeading=<header className="technical-document-heading">
  <h1>Light Fittings Technical Table</h1>
  {projectName&&<h2>{projectName}</h2>}
  <p>Lights with a specific character are a part of the <strong>exhibit designers’ BOQ</strong> &amp; not this Technical Table.<br/>For detailed description, refer luminaire specification sheets.</p>
 </header>;
 return <div ref={host} className="generated-technical-document">
  {!projectId?<p>Select a project to generate its Technical Table.</p>:<>
   <div className="technical-controls">{error&&<p role="alert" style={{color:'#a23424'}}>{error}</p>}</div>
   {busy&&<TechnicalDocumentLoading compact={!!data}>{data?'Saving technical documentation…':'Loading technical documentation…'}</TechnicalDocumentLoading>}
   {data&&<>
    <div className={'technical-controls technical-themed-toolbar'+(productAssessment?'':' technical-design-toolbar technical-design-edit-toolbar')}>
     {!productAssessment&&canEditText&&<div className="technical-cell-format-toolbar" role="toolbar" aria-label="Cell text formatting" data-technical-format-toolbar
      onBlur={event=>{
       const editor=activeTextEditor.current;
       if(editor&&!event.currentTarget.contains(event.relatedTarget)&&!editor.element.contains(event.relatedTarget))editor.finish();
      }}>
      {cellTextMarks.map(([label,mark,key])=><button key={mark} type="button" aria-label={label} title={`${label} (⌘ or Ctrl + ${key.toUpperCase()})`}
       aria-pressed={Boolean(textSelection.active&mark)} disabled={!textSelection.selected}
       onMouseDown={event=>event.preventDefault()} onClick={()=>activeTextEditor.current?.toggle(mark)}><span className={`technical-format-${key}`}>{key.toUpperCase()}</span></button>)}
     </div>}
     {dirty&&autosave.failed&&<><button disabled={busy} onClick={autosave.retry}>Retry</button><button disabled={busy} onClick={()=>{
      if(window.confirm('Discard pending edits and reload the latest Technical Table?'))setLoadRevision(current=>current+1);
     }}>Reload latest</button></>}
     <label>Lighting<select aria-label="Filter lighting type" value={lighting} onChange={e=>setLighting(e.target.value)}>{['All',...layers].map(value=><option key={value} value={value}>{value} ({value==='All'?calculated.rows.length:calculated.rows.filter(r=>r.lighting===value).length})</option>)}</select></label>
     <button type="button" aria-pressed={filtersEnabled} onClick={()=>{setFiltersEnabled(v=>!v);if(filtersEnabled)setColumnFilters({})}}>Column filters</button>
     <label>View<select aria-label="Table zoom" value={zoom} onChange={e=>setZoom(e.target.value)}>
      <option value="fit">Fit to width</option>{[25,50,75,100].map(value=><option key={value} value={value}>{value}%</option>)}
     </select></label>
     {productAssessment&&<button type="button" aria-pressed={showDrivers} onClick={()=>setShowDrivers(v=>!v)}>{showDrivers?'Hide driver calculations':'Calculate drivers'}</button>}
     {onRefreshProducts&&<button type="button" disabled={busy} onClick={onRefreshProducts}>Refresh selected products</button>}
     <details className="technical-toolbar-menu"><summary>Export</summary><div>
      <label>Revision<input type="number" min="0" max="999" step="1" value={revision} onChange={e=>setRevision(Math.max(0,Math.min(999,Math.floor(Number(e.target.value)||0))))}/></label>
      <button type="button" disabled={!visibleRows.length} onClick={()=>{
       const title=document.title;
       document.title=fileHeading;
       try{window.print();}finally{document.title=title;}
      }}>Print / Save PDF</button>
      {!productAssessment&&<><button disabled={busy||!data.rows.length} onClick={downloadOutput}>Download Output (.txt)</button>
      <TechnicalSheetsExport exportTitle={fileHeading} data={data} projectId={projectId} request={imageRequest} canEdit={canEdit} zones={zones} products={products}/></>}
     </div></details>
     <span role="status" className="technical-toolbar-status">{visibleRows.length} of {calculated.rows.length} circuits · {Math.round(scale*100)}%{dirty?(autosave.failed?' · Changes pending':' · Saving…'):''}</span>
    </div>
    {productAssessment&&calculated.warnings.length>0&&<details className="technical-controls technical-review-strip"><summary>{calculated.warnings.length} items need review</summary><ul>{calculated.warnings.map(w=><li key={w}>{w}</li>)}</ul></details>}
    {Object.keys(columnFilters).length>0&&<div className="technical-controls output-filter-summary"><span>{visibleRows.length} circuits match the column filters</span><button onClick={()=>setColumnFilters({})}>Clear column filters</button></div>}
    <div className="technical-screen-table" style={{overflow:'auto',background:'#fff',padding:16,border:'1px solid #ded8ca',marginTop:10}}>{documentHeading}{productAssessment&&showDrivers&&<p>Total wattage shows the product rating. Driver estimates use the total circuit load plus 20%, divided by the rated driver wattage and rounded up. Enter the driver wattage in the product specification.</p>}<div className="technical-file-heading">{fileHeading}</div>{productAssessment?table(sections):<div className="technical-pricing-layout"><div className="technical-pricing-scroll">{table(sections)}</div>
    <aside className="technical-pricing-controls">
     <button type="button" className="technical-pricing-tab" aria-expanded={showRecommended} onClick={()=>{
      if(showRecommended)setColumnFilters(({[recommendationColumn]:removed,...remaining})=>remaining);
      setShowRecommended(open=>!open);
     }}>Recommended</button>
     <div className="technical-pricing-toggle">
     <button type="button" className="technical-pricing-tab" aria-expanded={showPricing} onClick={()=>setShowPricing(open=>!open)}>Price &amp; Budget</button>
     {showPricing&&<input type="checkbox" aria-label="Show selection column" title="Show selection column" checked={showSelection} onChange={event=>setShowSelection(event.target.checked)}/>}
     </div>
     <button type="button" className="technical-pricing-tab" aria-expanded={showRemarks} onClick={()=>setShowRemarks(open=>!open)}>Remarks</button>
     <button type="button" className="technical-pricing-tab" aria-expanded={showObjectSpec} onClick={()=>{
      if(showObjectSpec)setColumnFilters(filters=>Object.fromEntries(Object.entries(filters).filter(([index])=>!objectColumns.includes(Number(index)))));
      setShowObjectSpec(open=>!open);
     }}>Object / Spec</button>
    </aside></div>}{!visibleRows.length&&<p>{calculated.rows.length?'No circuits match the selected filters.':productAssessment?'Select and save products in Product Assessment to generate product circuit rows.':'Upload Output to generate circuit rows.'}</p>}</div>
    {printPages.length>0&&createPortal(<div className="technical-print-pages">{printPages.map((groups,index)=><section className="technical-print-page" key={index}>
     {index===0&&documentHeading}<div className="technical-file-heading">{fileHeading}</div>{table(groups,true,index===printPages.length-1)}
    </section>)}</div>,document.body)}
   </>}
  </>}
  {sourceEditor&&<div role="dialog" aria-modal="true" aria-label={`Edit original Output for ${sourceEditor.cn}`} className="technical-controls" style={{position:'fixed',inset:0,zIndex:2000,background:'#0008',display:'grid',placeItems:'center'}}><div className="technical-output-editor" style={{background:'#f5f1e8',padding:24,width:'min(900px,94vw)',maxHeight:'90vh',overflow:'auto'}}>
   <h2>Edit Output · {sourceEditor.cn}</h2><p>Each input corresponds to an original Output row. Only values you change will be replaced.</p>{sourceEditor.error&&<p role="alert">{sourceEditor.error}</p>}
   {sourceEditor.items.map((item,index)=><label key={item.rowIndex+'|'+item.field} style={{display:'grid',gap:8,margin:'12px 0'}}>{editableOutputFields[item.field].label} · Output row {item.rowIndex+1}{item.column>=0?' · '+data.headers[item.column]:' · New field'}<textarea aria-label={`${editableOutputFields[item.field].label} Output row ${item.rowIndex+1}`} maxLength={4000} value={item.value} onKeyDown={event=>{
    if(event.key!=='Enter'||!(event.metaKey||event.ctrlKey))return;
    event.preventDefault();
    const control=event.currentTarget,{selectionStart,selectionEnd}=control;
    if(control.value.length-(selectionEnd-selectionStart)>=4000)return;
    const value=control.value.slice(0,selectionStart)+'\n'+control.value.slice(selectionEnd);
    setSourceEditor(current=>({...current,items:current.items.map((old,i)=>i===index?{...old,value}:old)}));
    requestAnimationFrame(()=>control.setSelectionRange(selectionStart+1,selectionStart+1));
   }} onChange={e=>{const value=e.target.value;setSourceEditor(p=>({...p,items:p.items.map((old,i)=>i===index?{...old,value}:old)}))}}/></label>)}
   <div style={{display:'flex',gap:12}}><button onClick={()=>setSourceEditor(null)}>Cancel</button><button onClick={applySourceEditor}>Apply changes</button></div>
  </div></div>}
  {picker&&<div className="technical-controls technical-image-picker-overlay"><section ref={pickerDialog} data-uploading={!!picker.uploading} role="dialog" aria-modal="true" aria-labelledby="technical-image-picker-title" className="technical-image-picker">
   <header className="technical-image-picker-header"><div><h2 id="technical-image-picker-title">{picker.kind==='fixture'?'Fixture image':picker.kind==='reference'?'Application reference':'Project 3D image'}</h2><p>{picker.kind==='image3d'?(picker.zoneName?'3D images for '+picker.zoneName:'Upload a 3D image for this circuit.'):picker.kind==='reference'?'Choose the closest application reference.':'Choose or upload a fixture image.'}</p></div><button type="button" aria-label="Close image picker" disabled={picker.uploading} onClick={closePicker}><X size={20} aria-hidden="true"/></button></header>
   {picker.ids?.length>1&&<p style={{padding:'0 20px'}}>This image will apply to {picker.ids.length} selected circuits.</p>}<div className="technical-image-picker-toolbar"><input aria-label="Search images" placeholder="Search images" value={query} onChange={e=>setQuery(e.target.value)}/><div className="technical-image-view-options" role="group" aria-label="Image size">{[['compact','Compact',Grid3X3],['large','Large',LayoutGrid],['extra-large','Extra large',ImageIcon]].map(([id,label,Icon])=><button type="button" key={id} aria-pressed={imageView===id} onClick={()=>setImageView(id)}><Icon size={17} aria-hidden="true"/>{label}</button>)}</div><span>{options.filter(m=>m.label.toLowerCase().includes(query.toLowerCase())).length} images</span></div>
   <label className="technical-image-upload">Upload {picker.kind==='image3d'?'3D':picker.kind==='reference'?'reference':'fixture'} image <input type="file" accept="image/png,image/jpeg,image/webp" disabled={picker.uploading} onChange={e=>{uploadImage(e.target.files?.[0]);e.target.value=''}}/></label>
   {picker.error&&<p role="alert" className="technical-image-picker-error">{picker.error}</p>}{picker.uploading&&<p role="status">Uploading image…</p>}
   <div className={'technical-image-picker-body'+(picker.media?' has-selection':'')}><div className="technical-image-gallery-scroll">{picker.loading?<p role="status">Loading images…</p>:<div className={'technical-image-gallery is-'+imageView}>{options.filter(m=>m.label.toLowerCase().includes(query.toLowerCase())).map(m=><button type="button" className="technical-image-choice" key={m.id} aria-pressed={picker.media?.id===m.id} disabled={picker.uploading} onClick={()=>setPicker(p=>({...p,media:{...m,zoom:1,x:50,y:50}}))}>{picker.kind==='image3d'&&m.driveFileId
    ?<TechnicalMedia media={m} request={imageRequest} projectId={projectId} alt={m.label}/>
    :<img src={m.url} alt="" loading="lazy"/>}<span>{m.label}</span></button>)}</div>}{!picker.loading&&!options.filter(m=>m.label.toLowerCase().includes(query.toLowerCase())).length&&<p>{options.length?'No images match your search.':picker.kind==='fixture'?'Upload an image for this fixture.':picker.kind==='image3d'?'No 3D images are available for this zone. You can upload one here.':'No images available in this source.'}</p>}</div>
   {picker.media&&<aside className="technical-image-framing"><h3>Selected image</h3><div className="technical-image-framing-preview"><TechnicalMedia media={picker.media} request={imageRequest} projectId={projectId} alt="Selected image framing" style={picker.kind==='fixture'?{width:'100%',height:'100%',objectFit:'contain'}:framing(picker.media)}/></div><p>{picker.media.label}</p>{picker.kind!=='fixture'&&[['zoom','Zoom',1,5,.05],['x','Horizontal position',0,100,1],['y','Vertical position',0,100,1]].map(([k,label,min,max,step])=><label key={k}>{label}<input type="range" min={min} max={max} step={step} value={picker.media[k]??(k==='zoom'?1:50)} onChange={e=>{const value=Number(e.target.value);setPicker(p=>({...p,media:{...p.media,[k]:value}}))}}/></label>)}</aside>}</div>
   <footer className="technical-image-picker-footer"><button type="button" disabled={picker.uploading} onClick={closePicker}>Cancel</button><button type="button" className="technical-image-use" disabled={!picker.media||picker.uploading||picker.loading} onClick={()=>{editData(d=>applyCircuitMedia(d,picker.ids||[picker.id],picker.kind,picker.media));if(picker.kind==='reference')setSelectedReferences(ids=>ids.filter(id=>!(picker.ids||[picker.id]).includes(id)));closePicker()}}>Use image</button><button type="button" disabled={picker.uploading} onClick={()=>{editData(d=>applyCircuitMedia(d,picker.ids||[picker.id],picker.kind,null));closePicker()}}>Clear image</button></footer>
 </section></div>}

  {recommendationPreview&&<div className="vendor-editor-overlay"><section className="vendor-editor" role="dialog" aria-label="Recommended product specification">
  <ProductSpecSheet fitting={recommendationPreview.fitting} product={recommendationPreview.product} onClose={()=>setRecommendationPreview(null)}/>
 </section></div>}

 </div>;
}
