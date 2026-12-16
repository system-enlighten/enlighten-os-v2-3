import {wattsFromDescription,rowConnectedWatts} from './technical-zone-summary.mjs';
import {assessmentGroups,assessmentSelection,assessmentKey,selectedAssessment} from './product-assessment.mjs';
import {recommendationCatalogue} from './recommendation-catalogue.mjs';
import {recommendationValue,savedRecommendationDecision} from './recommendations.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
export const productTechnicalHeaders=['ZONE','CN','THUMBNAIL','BRAND','NAME / MODEL NO.','BRIGHTNESS','ENERGY USED','OPTICS','HEIGHT','AIM | DIRECTION','COLOUR','CONTROL','QUANTITY'];
const norm=v=>String(v??'').trim().toUpperCase().replace(/\s+/g,'');
function withoutConfiguration(label){
 const value=String(label??'').trim();
 const [name,...parts]=value.split(/\s+·\s+/);
 // Older saved catalogue selections may only contain the generated variant label.
 const hasTemperature=parts.some(part=>/^\d{4}\s*K$/i.test(part));
 const hasOtherSpec=parts.some(part=>/^(?:\d+(?:\.\d+)?\s*°|static|not applicable|on\s*\/\s*off)$/i.test(part));
 return parts.length>1&&hasTemperature&&hasOtherSpec?name:value;
}
function technicalProductName(product,option,catalogueOption){
 const name=withoutConfiguration(catalogueOption?.title||product?.model);
 const rawModel=product?.specs?.article||option.article;
 const model=catalogueOption?.generatedSku?'':withoutConfiguration(rawModel);
 if(!name||!model||norm(name)===norm(model))return name||model;
 return name+' / '+model;
}
export function selectedProductTechnicalRows(rows,assessment,products=[],design){
 const selected=selectedAssessment(assessment),warnings=[];
 const groups=design?assessmentGroups(design,products,{includeMedia:false,splitVariants:true}).groups:[];
 const byIndex=new Map(groups.flatMap(group=>group.sourceIndices.map(index=>[index,group])));
 const options=new Map(groups.map(group=>[group,assessmentSelection(group,assessment,groups)]));
 const savedGroups=assessment?.groups||{};
 const catalogueById=new Map(recommendationCatalogue(products).map(option=>[option.id,option]));
 const productsByFitting=new Map(products.map(fitting=>[fitting.id,new Map((fitting.products||[]).map(product=>[product.id,product]))]));
 const entries=design?rows.flatMap(row=>{
  const subsets=new Map();
  row.sourceIndices.forEach((index,position)=>{
   const group=byIndex.get(index);
   if(!group)return;
   const code=recommendationValue(design,index);
   const saved=savedRecommendationDecision(assessment,group.baseId,code);
   const recommendation=saved?.recommendation.status==='approved'?saved.options?.find(option=>option.id===saved.selectedId):undefined;
   const groupRecord=savedGroups[group.id]||savedGroups[group.baseId];
   const assessmentOption=groupRecord?.recommendation?null:options.get(group);
   const option=recommendation||assessmentOption;
   if(!option)return;
   const key=JSON.stringify([group.id,option.id]);
   if(!subsets.has(key))subsets.set(key,{key,option,recommended:Boolean(recommendation),sourceIndices:[],sources:[]});
   const subset=subsets.get(key);
   subset.recommended ||= Boolean(recommendation);
   subset.sourceIndices.push(index);
   subset.sources.push(row.rows[position]);
  });
  return [...subsets.values()].map(({key,option,recommended,sources,sourceIndices})=>{
   if(sources.length===row.rows.length)return [row,option,recommended];
   const [part]=buildColumnTable({...design,rows:sources},row.zone?[row.zone]:[],products).rows;
   return [{...row,...part,id:row.id+'|'+key,sourceIndices},option,recommended];
  });
 }):rows.map(row=>[row,selected.get(assessmentKey(row.code,row.linear)),false]);
 const result=entries.flatMap(([row,option,recommended])=>{
 if(!option)return [];
 const catalogueOption=catalogueById.get(option.id);
 const exact=catalogueOption?.exactProduct||productsByFitting.get(catalogueOption?.fittingId)?.get(catalogueOption?.productId);
 const matches=exact?[exact]:[];
 if(!matches.length&&option.id.startsWith('catalog-')&&!recommended){warnings.push(`${row.cn}: Select a current manufacturer product in Product Assessment.`);return [];}
 if(!matches.length&&!option.id.startsWith('catalog-'))for(const f of products.filter(f=>norm(f.fittingType)===norm(row.code)))for(const p of f.products||[])if(norm(p.brand)===norm(option.brand)&&norm(p.specs?.article||p.model)===norm(option.article))matches.push(p);
 const product=matches.length===1?matches[0]:null,s=product?.specs||{},d=s.specSheet||{};
 if(!product)warnings.push(`${row.cn}: selected ${option.brand} ${option.article} has ${matches.length?'multiple':'no'} matching catalogue specifications. Missing product specifications stay blank.`);
 const power=d.energy||(s.power!==''&&s.power!=null?`${s.power} W`:''),flux=s.flux!==''&&s.flux!=null?`${s.flux} lm`:'';
 const brightness=flux||String(d.brightness||'').match(/\d+(?:\.\d+)?\s*(?:lm|lumens?)\b/i)?.[0]||'';
 const colour=[...(s.colour||[]),...(s.spectra||[]),s.cri!==''&&s.cri!=null?`CRI ${s.cri}`:''].filter(Boolean).join(' | ');
 const photo=product?(product.imageUrl?{url:product.imageUrl,label:product.model||option.article}:null):option.photo||null;
 return [{...row,selectedProduct:option,manufacturerProduct:product,productPhoto:photo,modelNo:s.article||product?.model||option.article||'',productBrand:product?.brand||option.brand||'',productName:technicalProductName(product,option,catalogueOption),productBrightness:brightness,productEnergy:power,productOptics:d.optics||(s.distribution||[]).join(' | '),productColour:colour,productControl:(s.control||[]).join(' | '),productHeight:d.mounting?[String(row.height||'').replace(/\([^)]*\)/g,'').trim(),`(${d.mounting})`].filter(Boolean).join('\n'):row.height}];
 });return {rows:result,warnings};
}

export const driverHeaders=['TOTAL WATTAGE','TOTAL LOAD','PLUS 20%','DRIVER WATTAGE','DRIVER QUANTITY'];

export function circuitDrivers(row,headers=[]){
 const rating=wattsFromDescription(row.productEnergy,{numericWatts:true});
 const spec=row.manufacturerProduct?.specs?.specSheet;
 const capacityColumn=headers.findIndex(h=>norm(h)==='DRIVERWATTAGE');
 const supplied=spec?.driverWattage||'';
 const capacities=[...new Set((row.rows||[]).map(source=>String(source[capacityColumn]??'').trim()).filter(v=>v&&v!=='<>'&&v!=='—'))];
 const capacity=wattsFromDescription(supplied||(capacities.length===1?capacities[0]:''),{numericWatts:true});
 const driverWatts=capacity.watts>0&&!capacity.perMetre?capacity.watts:null;
 const lengthColumns=headers.map((header,index)=>({header,index})).filter(({header})=>/^LENGTH(?:INMET(?:RE|ER)S?)?$/.test(norm(header)));
 const circuitLoads=(row.rows||[]).map(source=>{
  if(!(rating.watts>0))return null;
  if(!rating.perMetre)return rating.watts;
  return rowConnectedWatts(['WATTAGE',...lengthColumns.map(c=>norm(c.header)==='LENGTH'?'LENGTH':'LENGTHINMETRES')],[row.productEnergy,...lengthColumns.map(c=>source[c.index])]).watts;
 });
 const load=circuitLoads.length&&circuitLoads.every(w=>w>0)?circuitLoads.reduce((a,b)=>a+b,0):null;
 const required=load===null?null:load*1.2;
 const quantity=required!==null&&driverWatts!==null?Math.ceil(Number((required/driverWatts).toPrecision(12))):null;
 return {driverWatts,quantity,values:[row.productEnergy,load,required,driverWatts,quantity].map((v,i)=>v==null||v===''?'—':typeof v==='number'?Number(v.toFixed(4))+(i===4?'':' W'):v)};
}
