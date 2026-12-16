import {ProductAccessoryList} from './VendorProductAccessories.jsx';
import {specificationBadges} from './specification-badges.mjs';
import SpecSheetAttachments,{ManufacturerDocuments} from './SpecSheetAttachments.jsx';
import {resolveProductAsset} from './product-assets.mjs';
import {useProductAsset} from './ProductAssetImage.jsx';
import React,{useMemo,useState,useEffect,useRef} from 'react';
import {familyModelProduct} from './manufacturer-family.mjs';
import regular from './invoice-assets/HelveticaNeue-Light.woff2?url';
import bold from './invoice-assets/HelveticaNeue-Bold.woff2?url';
import {escapeSpecHtml as esc,finishColours,defaultHighlights,specHighlightLegend,specSheetRows,specificationNotes} from './spec-sheet.mjs';
import './ProductSpecSheet.css';
import {useSpecSheetMarkup} from './SpecSheetMarkup.jsx';
import {sheetHeight,sheetWidth} from './spec-annotations.mjs';
export const sheetCss=`
@font-face{font-family:SpecHelvetica;src:url("FONT_REGULAR")}@font-face{font-family:SpecHelvetica;src:url("FONT_BOLD");font-weight:700}
@page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;background:#eee;color:#111}.sheet{position:relative;width:841.89pt;min-height:595.28pt;background:#fff;font:8pt/1.2 SpecHelvetica,'Helvetica Neue',Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact}.left{position:absolute;left:28pt;top:47pt;width:365pt}.right{position:absolute;left:448pt;top:47pt;width:365pt}.intent{height:35pt;border-top:.5pt solid #555;border-bottom:.5pt solid #555}.intent b{display:block;color:#d52f24;font-size:9pt;padding:3pt 2pt 2pt;border-bottom:.5pt solid #555}.intent div{padding:4pt 2pt;font-size:7.5pt;white-space:pre-wrap;overflow-wrap:anywhere}.title,.typified h3{color:#d52f24;font:400 11pt/1.2 SpecHelvetica,'Helvetica Neue',Arial,sans-serif}.title{display:flex;justify-content:space-between;margin:20pt 0 7pt}.title strong{font-size:10pt}table{border-collapse:collapse;width:100%;table-layout:fixed}td{padding:1.5pt 2pt;border-top:.45pt solid #555;border-bottom:.45pt solid #555;vertical-align:middle;overflow-wrap:anywhere;white-space:pre-wrap}.specs tr{height:14.2pt;background:#f3f3f3}.specs td:first-child{width:49%}.specs tr.section{font-weight:700;background:#f3f3f3}.specs tr.highlight{background:#fff34c}.notes{background:#f3f3f3;border-bottom:.5pt solid #555;min-height:65pt;padding:10pt 2pt 5pt;font-size:7.5pt;white-space:pre-wrap;overflow-wrap:anywhere}.notes p{margin:0 0 10pt}.legend{display:flex;justify-content:flex-end;align-items:center;gap:3pt;font-size:5pt;margin-top:5pt}.swatch{width:45pt;height:13pt;background:#fff34c}.project td{height:17pt;padding:2pt;font-size:7.5pt}.project td:first-child{width:49pt}.typified{position:relative;height:176pt;margin-top:32pt}.typified h3{margin:0 0 8pt}.product-info{width:174pt;font-size:7.5pt}.product-info td{border:0;padding:4pt 2pt;vertical-align:top}.product-info td:first-child{width:70pt;border-right:.5pt solid #555}.hero{position:absolute;top:0;right:0;width:185pt;height:176pt;object-fit:contain}.media{display:grid;grid-template-columns:211pt 107pt;gap:27pt;margin-top:22pt}.diagram{width:211pt;height:96pt;object-fit:contain;border:.5pt solid #bbb}.photometric{width:107pt;height:96pt;object-fit:contain}.extra{display:grid;grid-template-columns:211pt 107pt;gap:27pt;margin-top:7pt}.symbols{width:211pt;height:96pt;object-fit:contain}.photo-data{font-size:6pt;white-space:pre-wrap;overflow-wrap:anywhere}.photo-data table td{border:0;padding:1pt;font-size:6pt}.control{width:211pt;height:48pt;object-fit:contain}.empty{border:.5pt solid #ddd;background:#fafafa;display:grid;place-items:center;text-align:center;color:#666}.intent{height:auto;min-height:35pt}.intent div{max-height:65pt;overflow:auto}.spec-badges{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6pt}.spec-badges>span{position:relative;display:grid;place-items:center;aspect-ratio:49/45;border:.5pt solid #aaa;text-align:center;font-size:6pt}.spec-badges>span img{width:100%;height:100%;object-fit:contain}.spec-badges small{position:absolute;left:2pt;bottom:2pt}.spec-badges [data-slot=led]{grid-area:1/1}.spec-badges [data-slot=fitting]{grid-area:1/2}.spec-badges [data-slot=cutoff]{grid-area:1/3}.spec-badges [data-slot=control]{grid-area:1/4}.spec-badges:not(:has([data-slot=cutoff])) [data-slot=control]{grid-area:1/3}.spec-badges [data-slot=certifications]{grid-area:2/1/3/3;align-self:stretch;aspect-ratio:auto}.spec-badges [data-slot=video]{grid-area:2/3}.spec-badges [data-slot=ip]{grid-area:2/4}.symbols{margin-top:4pt;max-height:45pt}.footer{position:absolute;bottom:20pt;right:28pt;font-size:9pt}.overflow-warning{font:12px Arial;padding:10px;color:#a33}@media print{body{background:#fff}.sheet{break-after:page}.overflow-warning{display:none}}
`;
const image=(url,cls,alt)=>url?`<img class="${cls}" src="${esc(url)}" alt="${esc(alt)}">`:`<div class="${cls} empty" aria-label="${esc(alt)} not supplied">${esc(alt)}</div>`;
export function specSheetDocument(product,fitting={},context={},fonts={regular,bold}){
 const s=product.specs||{},d=s.specSheet||{};
 const highlighted=r=>context.vendorSpecification?defaultHighlights.includes(r.key):String(r.value??'').trim();
 const rows=specSheetRows(product,context.vendorSpecification?finishColours(context.finishColourSelection):context.finishColourSelection).map(r=>r.section?`<tr class="section"><td colspan="2">${esc(r.section)}</td></tr>`:`<tr class="${highlighted(r)?'highlight':''}"><td>${esc(r.label)}</td><td>${esc(r.value)}</td></tr>`).join('');
 const photometry=(s.photometry||'').split('\n').filter(Boolean).map(row=>`<tr>${row.split('|').slice(0,4).map(c=>`<td>${esc(c.trim())}</td>`).join('')}</tr>`).join('');
 const notes=context.vendorSpecification?context.customization:[context.customization??d.customization,specificationNotes(d)].filter(Boolean).join('\n\n');
 const css=sheetCss.replace('FONT_REGULAR',esc(new URL(fonts.regular,globalThis.location?.href||'http://localhost').href)).replace('FONT_BOLD',esc(new URL(fonts.bold,globalThis.location?.href||'http://localhost').href));
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(fitting.fittingType||product.model)} — Spec Sheet</title><style>${css}</style></head><body><main class="sheet"><section class="left">${context.vendorSpecification&&!context.designIntent?'':`<div class="intent"><b>Design Intent</b><div>${esc(context.designIntent??d.designIntent??'')}</div></div>`}<div class="title"><span>Technical Specs</span><strong>${esc(fitting.fittingType||'')}</strong></div><table class="specs"><tbody>${rows}</tbody></table><div class="notes">${notes?`<p><b>Notes: </b>${esc(notes)}</p>`:''}</div><div class="legend"><span class="swatch"></span><span>${context.vendorSpecification?specHighlightLegend:'Yellow: information supplied · Grey: information missing'}</span></div></section><section class="right"><table class="project"><tbody>${['Project','Location','Area'].map(k=>`<tr><td>${k}</td><td>${esc(context[k.toLowerCase()]||'')}</td></tr>`).join('')}</tbody></table><div class="typified"><div class="product-info"><h3>Project Typified On</h3><table><tbody>${(context.vendorSpecification?[['Manufacturer',product.brand],['Catalogue No.',s.article||product.model]]:[['Manufacturer',context.typifiedManufacturer??product.brand],['Catalogue No.',context.typifiedCatalogueNo??(s.article||product.model)],['Accessories',context.typifiedAccessories??d.accessories],['Equivalent Make',context.typifiedEquivalentMake??d.equivalents]]).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>${image(product.imageUrl,'hero','Product')}</div><div class="media">${image(s.diagramUrl,'diagram','Dimension diagram')}${image(d.photometricUrl,'photometric','Photometric distribution')}</div><div class="extra"><div><div class="spec-badges">${specificationBadges(product,fitting).map(badge=>`<span data-slot="${esc(badge.slot)}">${badge.image?`<img src="${esc(badge.image)}" alt="${esc(badge.label)}">${badge.slot==='led'?'<small>LED</small>':''}`:`<span>${badge.slot!=='control'?esc(badge.label)+'<br>':''}<strong>${esc(badge.value)}</strong></span>`}</span>`).join('')}${d.symbolsUrl?`<span data-slot="certifications"><img src="${esc(d.symbolsUrl)}" alt="Manufacturer compliance symbols"></span>`:''}</div>${d.controlDiagramUrl?image(d.controlDiagramUrl,'control','Control compatibility'):''}</div><div class="photo-data">${photometry?`<table><thead><tr><td>Beam</td><td>h(m)</td><td>Ø(m)</td><td>E(lx)</td></tr></thead><tbody>${photometry}</tbody></table>`:''}</div></div></section><footer class="footer">1 of 1</footer></main></body></html>`;
}
async function inlineUrl(url){url=await resolveProductAsset(url);if(!url||url.startsWith('data:'))return url;const r=await fetch(url);if(!r.ok)throw Error('An image or font could not be embedded. Check the asset URL, then retry.');const blob=await r.blob();return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
export default function ProductSpecSheet({product,fitting,onClose,closeLabel='Back to product',onEditProduct,extraActions,compact=false,cornerActions,renderSheetActions,initialContext={},review,onReview,catalogue=[],vendorSpecification=false,designerFields,showAttachmentResults=false,markup,imagePreviews={},sheetToolsInSidebar=false,accessoryTools,loadAccessoryImage,accessories=product?.accessories}){
 const annotations=useSpecSheetMarkup(markup);
 const [context,setContext]=useState(()=>({project:'',location:'',area:'',...initialContext})),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [familyModel,setFamilyModel]=useState(''),[familySelection,setFamilySelection]=useState({}),[familyVariant,setFamilyVariant]=useState('');
 const models=product.specs?.manufacturerFamily?.models||[];
 const model=markup?null:models.find(m=>m.id===familyModel)||models[0];
 const variant=model?.variants?.find(v=>v.id===familyVariant);
 const configured=model?familyModelProduct(product,model,variant?.configuration||familySelection,variant):product;
 const sheetContext={...context,...designerFields,area:review?.area??context.area,vendorSpecification};
 const sheetProduct=review?{...configured,specs:{...configured.specs,specSheet:{...configured.specs?.specSheet,customization:review.customization||'',equivalents:(review.equivalents||[]).join(' · ')}}}:configured;
 const detail=sheetProduct.specs?.specSheet;
 const photo=useProductAsset(imagePreviews[sheetProduct.imageUrl]||sheetProduct.imageUrl);
 const diagram=useProductAsset(imagePreviews[sheetProduct.specs?.diagramUrl]||sheetProduct.specs?.diagramUrl);
 const optical=useProductAsset(imagePreviews[detail?.photometricUrl]||detail?.photometricUrl);
 const symbols=useProductAsset(imagePreviews[detail?.symbolsUrl]||detail?.symbolsUrl);
 const control=useProductAsset(imagePreviews[detail?.controlDiagramUrl]||detail?.controlDiagramUrl);
 const html=specSheetDocument({...sheetProduct,imageUrl:photo,specs:{...sheetProduct.specs,diagramUrl:diagram,
  specSheet:{...detail,photometricUrl:optical,symbolsUrl:symbols,controlDiagramUrl:control}}},fitting,sheetContext);
 const download=async()=>{setBusy(true);setError('');try{const p=structuredClone(sheetProduct),s=p.specs||={},d=s.specSheet||{};const urls=[p.imageUrl,s.diagramUrl,d.photometricUrl,d.symbolsUrl,d.controlDiagramUrl,regular,bold];const embedded=await Promise.all(urls.map(u=>u?inlineUrl(u):''));p.imageUrl=embedded[0];p.specs={...s,diagramUrl:embedded[1],specSheet:{...d,photometricUrl:embedded[2],symbolsUrl:embedded[3],controlDiagramUrl:embedded[4]}};const content=specSheetDocument(p,fitting,sheetContext,{regular:embedded[5],bold:embedded[6]});const url=URL.createObjectURL(new Blob([content],{type:'text/html;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=(fitting.fittingType||product.model||'Product').replace(/[^a-z0-9_.-]/gi,'_')+'_Spec_Sheet.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e.message||'Could not embed an image. Use a directly accessible image URL.');}finally{setBusy(false);}};
 const previewFrame=useRef(null);
 const printPdf=()=>previewFrame.current?.contentWindow?.print();
 const optionLabels={led:'LED type',cct:'Colour temperature',beam:'Beam angle',reflector:'Reflector finish',trim:'Trim finish',control:'Control'};
 const optionFields=model&&<div className="product-fields"><label>Family model<select value={model.id} onChange={e=>{setFamilyModel(e.target.value);setFamilySelection({});setFamilyVariant('')}}>{models.map(m=><option key={m.id} value={m.id}>{m.article||m.power+'W'}</option>)}</select></label>{model.variants?.length>0&&<label>Product variant<select value={familyVariant} onChange={e=>setFamilyVariant(e.target.value)}><option value="">Choose SKU</option>{model.variants.map(v=><option key={v.id} value={v.id}>{v.sku}</option>)}</select></label>}{!variant&&Object.entries(model.options||{}).filter(([,values])=>values.length).map(([key,values])=>{const isFinish=key==='reflector'||key==='trim';const isNA=familySelection[key]==='Not Applicable';const selectList=isFinish&&!values.includes('Not Applicable')?[...values,'Not Applicable']:values;if(!isFinish)return <label key={key}>{optionLabels[key]}<select value={familySelection[key]||''} onChange={e=>setFamilySelection(old=>({...old,[key]:e.target.value}))}><option value="">Select</option>{selectList.map(v=><option key={v}>{v}</option>)}</select></label>;return <div className="spec-sheet-field" key={key}><label htmlFor={`spec-option-${key}`}>{optionLabels[key]}</label><div className="spec-sheet-finish-row"><select id={`spec-option-${key}`} value={familySelection[key]||''} onChange={e=>setFamilySelection(old=>({...old,[key]:e.target.value}))}><option value="">Select</option>{selectList.map(v=><option key={v}>{v}</option>)}</select><button type="button" className="spec-sheet-na-btn" aria-pressed={isNA} onClick={()=>setFamilySelection(old=>({...old,[key]:isNA?'':'Not Applicable'}))}>Not Applicable</button></div></div>;})}</div>;
 const projectFields=<div className="product-fields">{['project','location','area'].map(k=><label key={k}>{k[0].toUpperCase()+k.slice(1)}<input value={context[k]} onChange={e=>setContext(c=>({...c,[k]:e.target.value}))}/></label>)}</div>;
 return <section className={compact?'spec-sheet-view spec-sheet-compact':'spec-sheet-view spec-sheet-themed'}>{compact?<>{optionFields}<div className="product-actions assessment-sheet-actions">{onClose&&<button type="button" onClick={onClose}>{closeLabel}</button>}{onEditProduct&&<button type="button" onClick={onEditProduct}>Edit product</button>}{extraActions}{!sheetToolsInSidebar&&annotations.actions}{!vendorSpecification&&<button type="button" disabled={busy} onClick={download}>{busy?'Preparing HTML…':'Download spec sheet HTML'}</button>}{!renderSheetActions&&!sheetToolsInSidebar&&<button type="button" onClick={printPdf}>Print / Save PDF</button>}</div>{!vendorSpecification&&<details className="assessment-sheet-context"><summary>Project details</summary><p>Project details apply to this export. Missing manufacturer data stays blank. Print on A4 landscape at 100%, with browser headers and footers off.</p>{projectFields}</details>}</>:<><header className="spec-sheet-header"><div><span className="spec-sheet-eyebrow">{fitting?.fittingType||'Specification sheet'}</span><h2>{product?.specs?.article||product?.model||product?.family||'Product specification'}</h2>{product?.brand&&<p>{product.brand}</p>}</div><div className="spec-sheet-header-actions">{onClose&&<button type="button" onClick={onClose}>{closeLabel}</button>}{onEditProduct&&<button type="button" className="spec-sheet-primary-btn" onClick={onEditProduct}>Edit product</button>}{extraActions}{!sheetToolsInSidebar&&annotations.actions}{!vendorSpecification&&<button type="button" disabled={busy} onClick={download}>{busy?'Preparing HTML…':'Download spec sheet HTML'}</button>}{!renderSheetActions&&!sheetToolsInSidebar&&<button type="button" className="spec-sheet-primary-btn" onClick={printPdf}>Print / Save PDF</button>}</div></header>{optionFields&&<div className="spec-sheet-card">{optionFields}</div>}{!vendorSpecification&&<div className="spec-sheet-card">{projectFields}<p className="spec-sheet-note">Project details apply to this export. Missing manufacturer data stays blank. Print on A4 landscape at 100%, with browser headers and footers off.</p></div>}</>}{error&&<p role="alert">{error}</p>}{annotations.toolbar}<div className={renderSheetActions?'assessment-sheet-surface':undefined}>
 {cornerActions}
 {onReview&&<details className="assessment-sheet-context"><summary>Assessment details &amp; equivalents</summary>
  <div className="catalogue-review-fields technical-themed-toolbar">
   <label>Area<input maxLength={500} value={review?.area??context.area} onChange={e=>onReview({...review,area:e.target.value})}/></label>
   <label>Add equivalent<select value="" onChange={e=>{if(e.target.value&&(review?.equivalents||[]).length<30)onReview({...review,equivalents:[...new Set([...(review?.equivalents||[]),e.target.value])]})}}><option value="">Select catalogue product</option>{[...new Set(catalogue.filter(p=>p.id!==product.id).map(p=>[p.brand,p.specs?.article||p.model].filter(Boolean).join(' · ')))].sort().map(name=><option key={name}>{name}</option>)}</select></label>
   {(review?.equivalents||[]).map(name=><button key={name} type="button" aria-label={`Remove ${name}`} onClick={()=>onReview({...review,equivalents:review.equivalents.filter(n=>n!==name)})}>{name} ×</button>)}
  </div>
 </details>}
 <div className={renderSheetActions?'assessment-sheet-layout':vendorSpecification?'vendor-spec-sheet-layout':compact?undefined:'spec-sheet-frame-wrap'}>
  {vendorSpecification?<div className="vendor-spec-sheet-content">
   <SpecSheetBookPreview html={html} pageCount={1} frameRef={previewFrame} title="Product specification sheet" overlay={annotations.overlay}/>
   {!!accessories?.length&&<section className="vendor-spec-sheet-accessories" aria-label="Product accessories">
    <ProductAccessoryList items={accessories} loadImage={loadAccessoryImage} showDrawingPreview/>
   </section>}
  </div>:
   <iframe ref={previewFrame} title="Product specification sheet" srcDoc={html} style={{width:'100%',height:830,border:renderSheetActions||!compact?'0':'1px solid #ddd',background:'#fff',marginTop:renderSheetActions||!compact?0:16,display:'block'}}/>}
  {renderSheetActions?.(printPdf)}
  {vendorSpecification&&showAttachmentResults&&(sheetToolsInSidebar?<div className="vendor-spec-sheet-sidebar">
   <ManufacturerDocuments specs={sheetProduct.specs}/>
   <div className="vendor-spec-sheet-tools" aria-label="Sheet tools">
    {accessoryTools}
    {annotations.actions}
    <button type="button" onClick={printPdf}>Print / Save PDF</button>
   </div>
  </div>:<ManufacturerDocuments specs={sheetProduct.specs}/>)}
 </div>
 {!vendorSpecification&&<ProductAccessoryList items={accessories} loadImage={loadAccessoryImage}/>}
 {showAttachmentResults&&!vendorSpecification&&<section className="spec-sheet-attachment-results" aria-label="Attachments and test reports">
  <h3>Attachments and test reports</h3>
  <SpecSheetAttachments specs={sheetProduct.specs} saved/>
 </section>}
 </div></section>;
}

export function SpecSheetLivePreview({product,fitting={},context={}}){
 const host=useRef(null),[width,setWidth]=useState(560);
 useEffect(()=>{const element=host.current;if(!element)return;const observer=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));observer.observe(element);return()=>observer.disconnect();},[]);
 const photo=useProductAsset(product.imageUrl),diagram=useProductAsset(product.specs?.diagramUrl);
 const html=useMemo(()=>specSheetDocument({...product,imageUrl:photo,specs:{...product.specs,diagramUrl:diagram}},fitting,context),[product,fitting,context,photo,diagram]);
 const scale=Math.min(1,Math.max(1,width)/1123);
 return <div ref={host} className="spec-live-preview"><div style={{height:794*scale,position:'relative',overflow:'hidden'}}><iframe title="Live product spec sheet" srcDoc={html} style={{width:1123,height:794,border:0,display:'block',transform:`scale(${scale})`,transformOrigin:'top left'}}/></div></div>;
}

export function combinedSpecSheetDocument(entries,context={},fonts){
 if(!entries.length)return '';
 const documents=entries.map((e,i)=>specSheetDocument(e.product,{fittingType:e.codes.join(' / ')},{...context,area:e.areas.join(', '),designIntent:e.intents?.join(' · '),customization:e.customizations?.join('\n')||undefined,...e.designerFields},fonts).replace('<footer class="footer">1 of 1</footer>',`<footer class="footer">${i+1} of ${entries.length}</footer>`));
 return documents[0].slice(0,documents[0].indexOf('<body>'))+'<body>'+documents.map(d=>d.slice(d.indexOf('<body>')+6,d.lastIndexOf('</body>'))).join('')+'<style>.sheet:last-of-type{break-after:auto}</style></body></html>';
}
export async function embedSpecSheetEntries(entries){
 const cache=new Map();const load=u=>{if(!u)return Promise.resolve('');if(!cache.has(u))cache.set(u,inlineUrl(u));return cache.get(u)};
 const fonts={regular:await load(regular),bold:await load(bold)};const result=[];
 for(const entry of entries){const p=structuredClone(entry.product),s=p.specs||{},d=s.specSheet||{};p.imageUrl=await load(p.imageUrl);p.specs={...s,diagramUrl:await load(s.diagramUrl),specSheet:{...d,photometricUrl:await load(d.photometricUrl),symbolsUrl:await load(d.symbolsUrl),controlDiagramUrl:await load(d.controlDiagramUrl)}};result.push({...entry,product:p});}
 return {entries:result,fonts};
}
export function SpecSheetBookPreview({html,pageCount,frameRef,overlay,title='Selected project product specification sheets'}){
 const host=useRef(null),[width,setWidth]=useState(900);
 useEffect(()=>{if(!host.current)return;const observer=new ResizeObserver(e=>setWidth(e[0].contentRect.width));observer.observe(host.current);return()=>observer.disconnect()},[]);
 const scale=Math.min(1,Math.max(1,width)/sheetWidth),height=sheetHeight*pageCount;
 return <div ref={host} style={{maxHeight:'75vh',overflow:'auto',background:'#fff',border:'1px solid #ddd7ca'}}><div style={{height:height*scale,position:'relative'}}><iframe ref={frameRef} title={title} srcDoc={html} style={{display:'block',width:sheetWidth,height,border:0,transform:`scale(${scale})`,transformOrigin:'top left'}}/>{overlay&&<div className="spec-markup-surface" style={{width:sheetWidth*scale,height:height*scale}}>{overlay}</div>}</div></div>;
}

