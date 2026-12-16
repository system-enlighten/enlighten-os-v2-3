import {wattsFromDescription,rowConnectedWatts} from './technical-zone-summary.mjs';
import {assessmentGroups,assessmentSelection,assessmentKey,selectedAssessment} from './product-assessment.mjs';
import {recommendationCatalogue} from './recommendation-catalogue.mjs';
import {recommendationValue,savedRecommendationDecision} from './recommendations.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
import {productBrightness,productOptics,productPower,specificationUnit} from './spec-sheet.mjs';
export const productTechnicalHeaders=['ZONE','CN','THUMBNAIL','BRAND','NAME / MODEL NO.','BRIGHTNESS','ENERGY USED','OPTICS','HEIGHT','AIM | DIRECTION','COLOUR','CONTROL','RECESS / CUT-OUT WIDTH','QUANTITY'];
const norm=v=>String(v??'').trim().toUpperCase().replace(/\s+/g,'');
const clean=value=>String(value??'').trim();
function savedVariantConfiguration(label){
 const parts=clean(label).split(/\s+·\s+/).slice(1);
 const cct=parts.find(part=>/^\d{4}\s*K$/i.test(part));
 const beam=parts.find(part=>/^\d+(?:\.\d+)?\s*°$/.test(part));
 const led=parts.find(part=>/^(?:static(?: white)?|tunable white|rgbw?)$/i.test(part));
 const control=parts.find(part=>/^(?:on\s*\/\s*off|DALI(?:-2)?|PWM|0[–-]10\s*V|1[–-]10\s*V|phase[- ]cut)$/i.test(part));
 return {cct,beam,led,control};
}
function withoutConfiguration(label){
 const value=clean(label),configuration=savedVariantConfiguration(value);
 return configuration.cct&&(configuration.beam||configuration.led||configuration.control)?value.split(/\s+·\s+/)[0]:value;
}
function technicalProductName(product,option,catalogueOption){
 const name=withoutConfiguration(catalogueOption?.title||product?.model);
 const rawModel=product?.specs?.article||option.article;
 const model=catalogueOption?.generatedSku?'':withoutConfiguration(rawModel);
 const combined=!name||!model||norm(name)===norm(model)?name||model:name+' / '+model;
 // The existing Corvi catalogue label omits the Tube One model name.
 return norm(product?.brand||option.brand)==='CORVI'&&norm(combined)==='TUBELINKABLE'?'Tube Linkable / Tube One':combined;
}
const list=value=>Array.isArray(value)?value:[value];
const distinct=values=>[...new Set(values.map(clean).filter(value=>value&&!/^(?:<>|—|N\/?A|not applicable)$/i.test(value)))];
const join=values=>distinct(values).join(' | ');
function circuitSpecValues(row,headers){
 const normalized=headers.map(header=>norm(header).replace(/[^A-Z0-9]/g,''));
 return pattern=>distinct((row.rows||[]).flatMap(source=>source.filter((_,index)=>pattern.test(normalized[index]))));
}
function technicalProductSpecs(row,product,option,headers,configured){
 const spec=product?.specs||{},d=spec.specSheet||{},saved=savedVariantConfiguration(option.article);
 const fromOutput=circuitSpecValues(row,headers);
 const description=join([row.cmf,row.illuminance]);
 const measure=(text,pattern)=>distinct([...clean(text).matchAll(pattern)].map(match=>match[0]));
 const fluxPattern=/\b\d+(?:[.,]\d+)?\s*(?:lm|lumens?)\b(?!\s*\/W)/gi;
 const powerPattern=/\b\d+(?:[.,]\d+)?\s*(?:watt(?:s)?|w)(?:\s*\/\s*(?:mtr|m))?\b/gi;
 const outputFlux=fromOutput(/^(?:LUMINOUSFLUX|FLUX|LUMENS|BRIGHTNESS)(?:LM)?$/);
 const outputPower=fromOutput(/^(?:WATTAGE|POWER|ENERGYUSED)(?:W)?$/);
 const cutout=d.dimensions?.match(/(?:cut[ -]?out|opening|recess(?:ed)? width)\s*[:=]?\s*((?:[Ø⌀]\s*)?\d+(?:\.\d+)?(?:\s*[×x]\s*\d+(?:\.\d+)?)*(?:\s*(?:mm|cm|m)\b)?)/i)?.[1];
 return {
  productBrightness:specificationUnit(spec.flux,'lm')||productBrightness(spec)||
   join(outputFlux.map(value=>specificationUnit(value,'lm')))||join(measure(description,fluxPattern)),
  productEnergy:(configured?specificationUnit(spec.power,'W'):'')||productPower(spec)||join(outputPower.map(value=>specificationUnit(value,'W')))||join(measure(description,powerPattern)),
  productOptics:productOptics(spec)||saved.beam||join(fromOutput(/^(?:OPTICS|DISTRIBUTION|BEAM(?:ANGLE|SPREAD)?(?:DEG)?)$/)
   .map(value=>/^\d+(?:\.\d+)?$/.test(value)?value+'°':value))||join(measure(description,/\b\d+(?:\.\d+)?\s*°/g)),
  productAim:join([d.aiming,...fromOutput(/^(?:AIM|AIMING|DIRECTION|AIMDIRECTION|BEAMDIRECTION|AIMINGDIRECTION)$/)]),
  productColour:join([...list(spec.colour),...list(spec.spectra),spec.cri!==''&&spec.cri!=null?`CRI ${spec.cri}`:undefined])||
   join([saved.cct,saved.led,...fromOutput(/^(?:CCT|COLOU?R(?:TEMPERATURE)?)$/)])||join(measure(description,/\b\d{4}\s*K\b/gi)),
  productControl:join(list(spec.control))||saved.control||join(fromOutput(/^(?:CONTROL|DIMMING|MODEOFCONTROL)$/)),
  productCutout:specificationUnit(cutout,'mm')||specificationUnit(spec.recess,'mm')||
   join(fromOutput(/^(?:CUTOUT(?:WIDTH|DIAMETER)?|RECESSWIDTH|OPENING(?:WIDTH|DIAMETER)?)(?:MM)?$/).map(value=>specificationUnit(value,'mm'))),
 };
}
export function selectedProductTechnicalRows(rows,assessment,products=[],design){
 const selected=selectedAssessment(assessment),warnings=[];
 const groups=design?assessmentGroups(design,products,{includeMedia:false,splitVariants:true}).groups:[];
 const byIndex=new Map(groups.flatMap(group=>group.sourceIndices.map(index=>[index,group])));
 const options=new Map(groups.map(group=>[group,assessmentSelection(group,assessment,groups)]));
 const savedGroups=assessment?.groups||{};
 const catalogue=recommendationCatalogue(products);
 const catalogueById=new Map(catalogue.map(option=>[option.id,option]));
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
 const matchingArticle=recommended&&!catalogueById.has(option.id)?catalogue.filter(candidate=>
  norm(candidate.brand)===norm(option.brand)&&norm(candidate.article)===norm(option.article)): [];
 const local=matchingArticle.filter(candidate=>candidate.fittingId===option.fittingId&&candidate.productId===option.productId);
 const catalogueOption=catalogueById.get(option.id)||(local.length===1?local[0]:matchingArticle.length===1?matchingArticle[0]:undefined);
 const exact=catalogueOption?.exactProduct||productsByFitting.get(catalogueOption?.fittingId)?.get(catalogueOption?.productId);
 const matches=exact?[exact]:[];
 if(!matches.length&&option.id.startsWith('catalog-')&&!recommended){warnings.push(`${row.cn}: Select a current manufacturer product in Product Assessment.`);return [];}
 if(!matches.length&&!option.id.startsWith('catalog-'))for(const f of products.filter(f=>norm(f.fittingType)===norm(row.code)))for(const p of f.products||[])if(norm(p.brand)===norm(option.brand)&&norm(p.specs?.article||p.model)===norm(option.article))matches.push(p);
 const product=matches.length===1?matches[0]:null,s=product?.specs||{},d=s.specSheet||{};
 if(!product)warnings.push(`${row.cn}: selected ${option.brand} ${option.article} has ${matches.length?'multiple':'no'} matching catalogue specifications. Confirm any design values shown against the manufacturer datasheet.`);
 const photo=product?(product.imageUrl?{url:product.imageUrl,label:product.model||option.article}:null):option.photo||null;
 return [{...row,selectedProduct:option,manufacturerProduct:product,productPhoto:photo,modelNo:s.article||product?.model||option.article||'',productBrand:product?.brand||option.brand||'',productName:technicalProductName(product,option,catalogueOption),...technicalProductSpecs(row,product,option,design?.headers||[],Boolean(catalogueOption?.exactProduct)),productHeight:d.mounting?[String(row.height||'').replace(/\([^)]*\)/g,'').trim(),`(${d.mounting})`].filter(Boolean).join('\n'):row.height}];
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
