import {buildColumnTable,groupedLinearQuantity} from './technical-column-logic.mjs';
const clean=v=>String(v??'').trim(),norm=v=>clean(v).toUpperCase().replace(/\s+/g,'');
export const ratingLabels=['Cutoff','LED Quality','Driver Quality','Build Quality'];
export const assessmentKey=(code,linear)=>norm(code)+'|'+(linear?'m':'pcs');
export function normalizedVendorIp(value){
 const rating=norm(value).replace(/^IP/,'');
 return rating==='<>'?'':rating;
}
export function vendorScheduleIpSuffix(headers){
 const column=headers.findIndex(header=>/^IP(?:RATING)?$/i.test(String(header).replace(/[^a-z]/gi,'')));
 return row=>'|IP:'+normalizedVendorIp(row[column]);
}
export const assessmentVariantKey=(baseId,ipSuffix)=>baseId.replace(/\|(m|pcs)$/,(_,unit)=>ipSuffix+'|'+unit);
export const assessmentFittingCode=id=>id.replace(/(?:\|IP:[^|]*)?\|(m|pcs)$/,'');
const stableId=s=>{let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return 'catalog-'+(n>>>0).toString(36)};
export function catalogOptionsForCode(code,products){
 const all=new Map();const scoped=products.filter(p=>norm(p.fittingType)===norm(code));const vendorProductIds=new Set(scoped.filter(f=>String(f.id).startsWith('vendor-')).flatMap(f=>(f.products||[]).map(p=>p.id)));scoped.forEach(f=>(f.products||[]).forEach((p,i)=>{
  if(!String(f.id).startsWith('vendor-')&&vendorProductIds.has(p.id))return;
  const id=stableId(String(f.id||norm(code))+'|'+String(p.id||p.brand+'|'+p.specs?.article+'|'+p.model||i));
  if(all.has(id))return;all.set(id,{...newAssessmentOption(id),fittingId:f.id,productId:p.id,brand:p.brand||'',article:p.specs?.article||p.model||'',price:Number.isFinite(Number(p.specs?.price))&&p.specs?.price!==null&&p.specs?.price!==undefined&&String(p.specs.price).trim()!==''?Number(p.specs.price):'',remarks:p.notes||'',photo:p.imageUrl?{url:p.imageUrl,id:'',driveFileId:'',label:[p.brand,p.model].filter(Boolean).join(' ')}:null,ratings:['cutoff','led','driver','build'].map(k=>Math.max(0,Math.min(5,Math.round(Number(p.ratings?.[k])||0))))});
 }));return [...all.values()];
}
export function curatedAssessmentGroup(group,saved){
 const empty=o=>!o.brand&&!o.article&&o.price===''&&o.quantity===''&&!o.remarks&&!o.photo&&o.ratings.every(n=>n===0);
 if(saved&&!(group.catalogOptions.length&&!saved.selectedId&&saved.options.length>0&&saved.options.every(empty)))return saved;
 return {selectedId:'',options:group.catalogOptions.length?group.catalogOptions.slice(0,3):[newAssessmentOption('option-1'),newAssessmentOption('option-2')]};
}
export function removeAssessmentOption(group,id){return {...group,selectedId:group.selectedId===id?'':group.selectedId,options:group.options.filter(o=>o.id!==id)}}
export function availableCatalogOptions(group,curated){return group.catalogOptions.filter(o=>!curated.options.some(c=>c.id===o.id||norm(c.brand)===norm(o.brand)&&norm(c.article)===norm(o.article)));}
export function assessmentGroups(data,products=[],{includeMedia=true,includeRow=()=>true,groupSuffix=()=>'',splitVariants=false}={}){
 const h=(data.headers||[]).map(norm),groups=new Map(),warnings=[],unassignedWarnings=[];
 const value=(r,names)=>{for(const n of names){const i=h.indexOf(norm(n));if(i>=0&&clean(r[i])&&clean(r[i])!=='<>')return clean(r[i])}return ''};
 const suffix=vendorScheduleIpSuffix(data.headers||[]),variants=new Map();
 const source=(data.rows||[]).flatMap((r,index)=>{
  const code=value(r,['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE']);if(!code){const warning=`Output row ${index+1}: no product code; add it in Technical Table | Design.`;warnings.push(warning);unassignedWarnings.push(warning);return []}
  const type=value(r,['TYPE','NAME']),raw=value(r,['LENGTHINMETRE','LENGTHINMETERS','LENGTHINMETRES'])||value(r,['LENGTH']);
  const linear=/^(L\d|ALP)/i.test(code)||/linear|strip|profile|tape/i.test(type)||/^\d+(?:\.\d+)?\s*(mm|m)?$/i.test(raw);
  const baseId=assessmentKey(code,linear),ipSuffix=suffix(r);
  if(!variants.has(baseId))variants.set(baseId,new Set());
  variants.get(baseId).add(ipSuffix);
  return [{r,index,code,type,raw,linear,baseId,ipSuffix}];
 });
 source.forEach(({r,index,code,type,raw,linear,baseId,ipSuffix})=>{
  const hasVariants=variants.get(baseId).size>1,variantId=assessmentVariantKey(baseId,ipSuffix);
  if(!includeRow(index,baseId,hasVariants?variantId:baseId,variantId))return;
  const split=splitVariants&&hasVariants;
  const id=split?variantId:baseId+groupSuffix(r);
  if(!groups.has(id)){
   const p=products.find(p=>norm(p.fittingType)===norm(code));
   const ipRating=ipSuffix.slice(4),qualifiedProducts=split?products.flatMap(fitting=>{
    const matches=(fitting.products||[]).filter(product=>{
     if(fitting.scheduleItemId?.startsWith(baseId+'|IP:')){
      return fitting.scheduleItemId.split('|FINISH:',1)[0]===baseId+ipSuffix;
     }
     const ip=normalizedVendorIp(product.specs?.ip);
     return fitting.id?.startsWith('vendor-')?ip===ipRating:!ip||ip===ipRating;
    });
    return matches.length?[{...fitting,products:matches}]:[];
   }):products;
   groups.set(id,{id,baseId,variantId,ipRating:split?ipRating:undefined,code,type,unit:linear?'m':'pcs',linear,quantity:0,pieceLengths:[],missingLengths:0,reviewNotes:[],sourceIndices:[],circuits:new Set(),icon:p?.iconUrl||'',registered:!!p,catalogOptions:catalogOptionsForCode(code,qualifiedProducts)});
  }
  const g=groups.get(id);g.sourceIndices.push(index);g.circuits.add(value(r,['CN','CIRCUITNUMBER']));
  if(!linear){g.quantity++;return}
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)\s*(?:mm|m)?$/i.test(raw)||Number(raw.replace(/\s*(mm|m)$/i,''))<=0){g.missingLengths++;const note=`Output row ${index+1}: linear length needs review.`;g.reviewNotes.push(note);warnings.push(`${code} · ${note}`);return}
  const metres=value(r,['LENGTHINMETRE','LENGTHINMETERS','LENGTHINMETRES'])||(/m$/i.test(raw)&&!/mm$/i.test(raw));
  const length=Number(raw.replace(/\s*(mm|m)$/i,''))/(metres?1:1000);
  g.pieceLengths.push(length);
  g.quantity+=length;
 });
 const media=includeMedia?assessmentDesignMedia(data,products):new Map();
 return {groups:[...groups.values()].map(g=>({...g,reference:media.get(norm(g.code))?.reference||null,fixture:media.get(norm(g.code))?.fixture||null,quantity:Number(g.quantity.toFixed(6)),circuits:[...g.circuits].filter(Boolean)})),warnings,unassignedWarnings};
}
export function assessmentQuantityLabel(group){
 if(group.unit!=='m')return `${group.quantity} ${group.quantity===1?'piece':'pieces'}`;
 const lengths=group.pieceLengths.map(length=>`${Number(length.toFixed(6))} m`);
 if(group.missingLengths)lengths.push('[length missing]');
 return groupedLinearQuantity(lengths);
}
export function newAssessmentOption(id){return {id,brand:'',article:'',price:'',quantity:'',remarks:'',photo:null,ratings:[0,0,0,0]}}
export function optionQuantity(group,option){return option.quantity===''||option.quantity===undefined?group.quantity:Number(option.quantity)}
export function optionTotal(group,option){return option.price===''?null:Number(option.price)*optionQuantity(group,option)}
export function selectedAssessment(assessment={}){
 const result=new Map();for(const [key,g] of Object.entries(assessment.groups||{})){const option=g.options?.find(o=>o.id===g.selectedId);if(option)result.set(key,option)}return result;
}
export function productTechnicalRows(rows,assessment){
 const choices=selectedAssessment(assessment);
 return rows.flatMap(row=>{const selected=choices.get(assessmentKey(row.code,row.linear));if(!selected)return [];
  return [{...row,code:[row.code,selected.brand,selected.article].filter(Boolean).join('\n'),icon:'',override:{...row.override,fixture:selected.photo||null},selectedProduct:selected}];
 });
}

export function savedAssessmentGroup(group,groups,variants){
 const exact=groups?.[group.id];
 if(exact)return exact;
 if(group.id===group.baseId)return groups?.[group.variantId];
 const legacy=groups?.[group.baseId];
 if(!legacy)return undefined;
 const matches=(option,current)=>current.catalogOptions.some(candidate=>candidate.id===option.id||
  !option.id.startsWith('catalog-')&&norm(candidate.brand)===norm(option.brand)&&norm(candidate.article)===norm(option.article));
 const options=legacy.options.filter(option=>matches(option,group));
 const selected=options.find(option=>option.id===legacy.selectedId);
 const unique=selected&&variants.filter(current=>current.baseId===group.baseId&&matches(selected,current)).length===1;
 return {options,selectedId:unique?selected.id:''};
}

export function assessmentSelection(group,assessment,variants){
 const saved=savedAssessmentGroup(group,assessment?.groups,variants);
 const option=saved?.options.find(option=>option.id===saved.selectedId);
 return option&&group.ipRating!==undefined?{...option,quantity:''}:option;
}

export function linkedAssessmentGroup(group,saved){
 if(saved?.recommendation?.status==="approved")return saved;
 const prior=saved?.options||[];let selectedId='';
 const options=group.catalogOptions.map(option=>{const old=prior.find(o=>o.id===option.id)||prior.find(o=>!o.id.startsWith('catalog-')&&norm(o.brand)===norm(option.brand)&&norm(o.article)===norm(option.article));if(old&&old.id===saved?.selectedId)selectedId=option.id;return {...option,quantity:'',remarks:old?.remarks??option.remarks,...(old?.review?{review:old.review}:{}),...(old?.selectedAccessoryIds?{selectedAccessoryIds:old.selectedAccessoryIds}:{}),ratings:old?.ratings?.slice()||option.ratings.slice()};});
 return {options,selectedId,...(saved?.recommendation?{recommendation:saved.recommendation}:{})};
}
export function manufacturerSpecUrl(product){return /^https:\/\//i.test(product?.specs?.datasheet||'')?product.specs.datasheet:'';}

// Count source fixture occurrences, not circuit groups or uploaded file-list order.
export function assessmentDesignMedia(data,products=[]){
 const byIndex=new Map();
 for(const row of buildColumnTable(data,data.assessmentZones||[],products).rows)for(const i of row.sourceIndices)byIndex.set(i,row.override||{});
 const headers=(data.headers||[]).map(norm),codeColumn=['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE'].map(k=>headers.indexOf(k)).find(i=>i>=0),counts=new Map();
 if(codeColumn===undefined)return new Map();
 (data.rows||[]).forEach((row,i)=>{const code=norm(row[codeColumn]);if(!code)return;if(!counts.has(code))counts.set(code,{reference:new Map(),fixture:new Map()});for(const kind of ['reference','fixture']){const media=byIndex.get(i)?.[kind];if(!media?.url)continue;const key=media.driveFileId||media.url,all=counts.get(code)[kind],found=all.get(key);if(found)found.count++;else all.set(key,{count:1,media});}});
 return new Map([...counts].map(([code,kinds])=>[code,Object.fromEntries(Object.entries(kinds).map(([kind,all])=>[kind,[...all.values()].sort((a,b)=>b.count-a.count)[0]?.media||null]))]));
}
