import {sourceFieldValues} from './technical-editing.mjs';
import {assessmentGroups,assessmentQuantityLabel,selectedAssessment,assessmentSelection,assessmentFittingCode,catalogOptionsForCode} from './product-assessment.mjs';
import {buildColumnTable,shortTechnicalFloor} from './technical-column-logic.mjs';
import {approvedRecommendationSelection,recommendationDecisionKey,recommendationValue} from './recommendations.mjs';
import {recommendationCatalogue} from './recommendation-catalogue.mjs';
import {productOptics,productPower} from './spec-sheet.mjs';
const norm=v=>String(v??'').trim().toUpperCase().replace(/\s+/g,'');
export function outputValue(headers,row,names){for(const n of names){const i=headers.findIndex(h=>norm(h)===norm(n));if(i>=0&&String(row[i]??'').trim()&&row[i]!=='<>')return String(row[i]).trim();}return '';}
function selectedDocumentGroups(data,groups,assessment){
 return groups.flatMap(group=>{
  const saved=assessment.groups?.[group.id]||assessment.groups?.[group.baseId];
  const assessed=saved?.recommendation?undefined:assessmentSelection(group,assessment,groups);
  const partitions=new Map();
  for(const index of group.sourceIndices){
   const code=recommendationValue(data,index);
   const recommended=approvedRecommendationSelection(assessment,group.baseId,code);
   const option=recommended||assessed;
   if(!option)continue;
   const id=recommended?recommendationDecisionKey(group.id,code):group.id;
   if(!partitions.has(id))partitions.set(id,{option,recommended:Boolean(recommended),sourceIndices:[]});
   partitions.get(id).sourceIndices.push(index);
  }
  return [...partitions].map(([id,{option,recommended,sourceIndices}])=>{
   const wholeGroup=sourceIndices.length===group.sourceIndices.length;
   const summary=wholeGroup?group:assessmentGroups({...data,rows:sourceIndices.map(index=>data.rows[index])},[],{includeMedia:false}).groups[0];
   return {...group,...summary,id,sourceIndices,documentSelection:recommended||!wholeGroup?{...option,quantity:''}:option,recommended};
  });
 });
}
const documentSelection=(group,assessment,groups)=>group.documentSelection||assessmentSelection(group,assessment,groups);
export function productQuantities(data,products=[],zones=[],assessment){
 const model=assessmentGroups(data,products,{splitVariants:true}),warnings=[...model.warnings];
 const groups=(assessment?selectedDocumentGroups(data,model.groups,assessment):model.groups).map(g=>{
  const rows=g.sourceIndices.map(i=>data.rows[i]);const circuits=buildColumnTable({...data,rows},zones,products);
  const reviewNotes=[...g.reviewNotes.map(note=>`${g.code} · ${note}`),...circuits.warnings];
  warnings.push(...circuits.warnings);
  const fits=products.filter(f=>norm(f.fittingType)===norm(g.code));const fitting=fits.length===1?fits[0]:null;
  if(fits.length>1){const note=`${g.code}: duplicate fitting codes in Product Database; review the product match.`;warnings.push(note);reviewNotes.push(note);}
  const areas=[...new Set(circuits.rows.map(r=>[shortTechnicalFloor(r.floor),r.zone?.area||r.zone?.room||r.zone?.areaName||r.zone?.name||r.zone?.zoneName||r.zoneCode].filter(Boolean).join(' | ')))];
  return {...g,fitting,rows,headers:data.headers||[],circuitRows:circuits.rows,areas,reviewNotes,customizations:sourceFieldValues(data,g.sourceIndices,'customization').map(field=>field.value.trim()).filter(value=>value&&value!=='<>')};
 }).sort((a,b)=>a.code.localeCompare(b.code,undefined,{numeric:true})||a.unit.localeCompare(b.unit));
 return {groups,warnings:[...new Set(warnings)],pieceTotal:groups.filter(g=>!g.linear).reduce((n,g)=>n+g.quantity,0),metreTotal:Number(groups.filter(g=>g.linear).reduce((n,g)=>n+g.quantity,0).toFixed(6))};
}
export function selectedProjectSpecSheets(quantities,products,assessment,{includeSavedOnly=false}={}){
 const selected=selectedAssessment(assessment),sheets=new Map(),productKeys=new Map(),warnings=[];
 const groups=[...quantities];
 if(includeSavedOnly){
  const currentIds=new Set(quantities.map(group=>group.id));
  for(const id of selected.keys()){
   if(assessment.groups?.[id]?.recommendation||currentIds.has(id)||quantities.some(group=>group.baseId===id)||!/^.+\|(m|pcs)$/.test(id))continue;
   const code=assessmentFittingCode(id);
   groups.push({id,code,areas:[]});
   warnings.push(`${code}: saved selection has no matching row in the current Output. Confirm the fitting code in Product Assessment.`);
  }
 }
 const catalogue=new Map(groups.some(group=>group.recommended)?recommendationCatalogue(products).map(option=>[option.id,option]):[]);
 for(const g of groups){const option=documentSelection(g,assessment,groups);if(!option)continue;
  const variant=g.recommended?catalogue.get(option.id):undefined;
  const matches=[];
  if(variant){
   const exact=variant.exactProduct||products.find(f=>f.id===variant.fittingId)?.products?.find(p=>p.id===variant.productId);
   if(exact)matches.push(exact);
  }
  for(const f of products.filter(f=>!g.recommended&&norm(f.fittingType)===norm(g.code))){
   for(const p of f.products||[]){const catalog=catalogOptionsForCode(g.code,[{...f,products:[p]}])[0];if(catalog?.id===option.id)matches.push(p);}
  }
  if(!g.recommended&&!matches.length){for(const f of products.filter(f=>norm(f.fittingType)===norm(g.code)))for(const p of f.products||[])if(norm(p.brand)===norm(option.brand)&&norm(p.specs?.article||p.model)===norm(option.article))matches.push(p);}
  const full=matches.length===1?matches[0]:null;
  if(!full)warnings.push(`${g.code} · ${option.brand} ${option.article}: ${matches.length>1?'multiple catalogue matches':'no matching Product Database specification'}. Missing fields are left blank.`);
  const article=(variant?.generatedSku&&variant.title)||option.article;
  const product={...(full||{}),brand:option.brand,model:full?.model||article,imageUrl:option.photo?.driveFileId?'':option.photo?.url||full?.imageUrl||'',specs:{...full?.specs,article,price:option.price},notes:option.remarks||full?.notes||''};
  const intent=[...new Set((g.circuitRows||[]).map(r=>r.application).filter(Boolean))];
  if(option.review)product.specs.specSheet={...product.specs.specSheet,customization:option.review.customization||'',equivalents:(option.review.equivalents||[]).join(' · ')};
  const id=(g.recommended?option.id:norm(option.brand)+'|'+norm(option.article))+(option.review?'|'+g.id:'');
  if(full&&!option.review){
   const s=full.specs||{},d=s.specSheet||{};
   const fields=[s.power,s.size,s.ip,s.colour,s.spectra,s.distribution,s.control,d.optics,d.bodyColor,d.trimColor,d.reflectorColor];
   const sku=s.article||option.article;
   if(variant?.exactProduct||sku&&option.brand)productKeys.set(g.id,variant?.exactProduct
    ?JSON.stringify(['recommendation',option.id])
    :JSON.stringify(['manufacturer',norm(option.brand),norm(sku),...fields.map(norm)]));
  }
  if(!sheets.has(id))sheets.set(id,{id,product,codes:[],areas:[],intents:[],customizations:[],sources:[],photo:option.photo,complete:!!full});
  const sheet=sheets.get(id);sheet.codes.push(g.code);sheet.areas.push(...(option.review?.area?[option.review.area]:g.areas));sheet.intents.push(...intent);sheet.customizations.push(...(g.customizations||[]));sheet.sources.push(g.id);
 }
 return {sheets:[...sheets.values()].map(s=>({...s,codes:[...new Set(s.codes)],areas:[...new Set(s.areas)],intents:[...new Set(s.intents)],customizations:[...new Set(s.customizations)]})),productKeys,warnings,selectedCount:groups.filter(g=>documentSelection(g,assessment,groups)).length};
}
export function quantityCsv(model){const cell=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"'};return [['Product code','Description','Quantity','Unit','Circuits','Areas','Missing lengths'],...model.groups.map(g=>[g.code,g.type,g.quantity,g.unit,g.circuitRows.map(c=>[shortTechnicalFloor(c.floor),c.cn].filter(Boolean).join(' | ')).join(', '),g.areas.join(', '),g.missingLengths])].map(r=>r.map(cell).join(',')).join('\r\n');}
export function boqScheduleRows(quantities,products,assessment){
 const book=selectedProjectSpecSheets(quantities,products,assessment);
 return quantities.map((g,i)=>{const option=assessmentSelection(g,assessment,quantities),sheet=book.sheets.find(s=>s.sources.includes(g.id)),p=sheet?.product,s=p?.specs||{};const controls=[...new Set(g.rows.map(r=>outputValue(g.headers||[],r,['CONTROL','DIMMING'])).filter(Boolean))];
  return {id:g.id,serial:i+1,control:(s.control||[]).join(' | ')||controls.join(' / '),image:p?.imageUrl||g.fitting?.thumbnailUrl||g.icon||'',photo:sheet?.photo,code:g.code,make:p?.brand||'',article:s.article||'',equivalents:option?.review?.equivalents?.join(' · ')||s.specSheet?.equivalents||'',quantity:option?.quantity!==''&&option?.quantity!=null?Number(option.quantity):g.quantity,unit:g.linear?'Mt':'Pc',missingLengths:g.missingLengths,selected:!!option};
 });
}
export function boqCsv(rows,headers){const quote=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"'};return [headers,...rows.map(r=>[r.serial,r.control,'',r.code,r.make,r.article,r.equivalents,r.quantity,r.unit])].map(row=>row.map(quote).join(',')).join('\r\n');}

export const finalScheduleHeaders=['S. No.','Application','Fitting type','Product','Manufacturer','Article / SKU','Wattage','Colour temperature','Beam angle','Surface / mount','Control','Quantity','Unit','Specification'];
const showValues=value=>Array.isArray(value)?value.filter(Boolean).join(' · '):String(value??'').trim();
export function manufacturerDocuments(product={}){
 const s=product.specs||{},d=s.specSheet||{};
 const fields=[['Manufacturer datasheet',s.datasheet],['Dimensional drawing',s.diagramUrl],['IES / LDT photometric file',s.ies],['Test certificate',s.certificate],['LM-80 report',s.lm80],['TM-30 report',s.tm30],['Optical diagram',d.photometricUrl],['Certifications / symbols',d.symbolsUrl],['Control diagram',d.controlDiagramUrl],['Installation instructions',s.installationInstructions],['Maintenance document',s.maintenanceAttachmentUrl],['LMF document',s.lmfAttachmentUrl]];
 return fields.filter(([,url])=>typeof url==='string'&&/^https:\/\/[^\s]+$/i.test(url)).map(([label,url])=>({label,url}));
}
export function finalScheduleRows(quantities,products,assessment){
 const book=selectedProjectSpecSheets(quantities,products,assessment);
 return quantities.filter(g=>documentSelection(g,assessment,quantities)).map((g,i)=>{
  const option=documentSelection(g,assessment,quantities),sheet=book.sheets.find(s=>s.sources.includes(g.id)),p=sheet?.product||{},s=p.specs||{},d=s.specSheet||{};
  const mounts=[...new Set((g.rows||[]).map(r=>[outputValue(g.headers||[],r,['SURFACE']),outputValue(g.headers||[],r,['MOUNT','MOUNTING'])].filter(Boolean).join(' ')).filter(Boolean))];
  return {id:g.id,serial:i+1,application:g.icon||g.fitting?.iconUrl||'',code:g.code,image:p.imageUrl||'',make:option.brand,article:s.article||option.article,power:(g.recommended?productPower(s):'')||showValues(s.power||d.energy),colour:showValues(s.colour),beam:(g.recommended?productOptics(s):'')||showValues(s.distribution)||showValues(d.optics),mount:mounts.join(' · ')||showValues(d.mounting),control:showValues(s.control),quantity:option.quantity!==''&&option.quantity!=null?Number(option.quantity):g.quantity,unit:g.unit,missingLengths:g.missingLengths,sheetId:sheet?.id,documents:manufacturerDocuments(p),
   selectionArticle:option.article,productKey:book.productKeys.get(g.id),pieceLengths:g.pieceLengths||[],measuredQuantity:g.quantity};
 });
}
export function groupFinalScheduleProducts(rows){
 const groups=new Map();
 for(const row of rows){
  const key=JSON.stringify([row.productKey||row.id,row.unit]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 return [...groups.values()].map((members,index)=>{
  const first=members[0];
  const distinct=values=>[...new Set(values.filter(Boolean))];
  const quantity=Number(members.reduce((sum,row)=>sum+row.quantity,0).toFixed(6));
  const pieceLengths=members.flatMap(row=>row.pieceLengths);
  const missingLengths=members.reduce((sum,row)=>sum+(row.missingLengths||0),0);
  const hasQuantityOverride=members.some(row=>row.quantity!==row.measuredQuantity);
  const quantityLabel=first.unit==='m'&&!pieceLengths.length&&!missingLengths?''
   :assessmentQuantityLabel({unit:first.unit,quantity,pieceLengths,missingLengths});
  return {...first,serial:index+1,code:distinct(members.map(row=>row.code)).join(' / '),
   image:members.find(row=>row.image)?.image||'',
   applications:distinct(members.map(row=>row.application)),
   mount:distinct(members.flatMap(row=>row.mount.split(' · '))).join(' · '),
   documents:[...new Map(members.flatMap(row=>row.documents).map(doc=>[doc.url,doc])).values()],
   quantity,quantityLabel,hasQuantityOverride,missingLengths};
 });
}
export function finalScheduleCsv(rows){
 const quote=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"'};
 return [[...finalScheduleHeaders,'Quantity breakdown'],...rows.map(r=>[r.serial,r.applications?.join(' | ')||r.application,r.code,r.image,r.make,r.article,r.power,r.colour,r.beam,r.mount,r.control,r.quantity,r.unit,r.documents.map(d=>d.label+' '+d.url).join(' | '),r.quantityLabel||''])].map(row=>row.map(quote).join(',')).join('\r\n');
}
