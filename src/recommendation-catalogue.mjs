import {defaultVariantSku,familyModelProduct} from './manufacturer-family.mjs';
import {catalogOptionsForCode} from './product-assessment.mjs';

function variantId(base,model,variant){
 let hash=2166136261;
 for(const character of JSON.stringify([model.id,variant?.id]))hash=Math.imul(hash^character.charCodeAt(0),16777619);
 return base+'-'+(hash>>>0).toString(36);
}

export function recommendationCatalogue(fittings){
 const products=new Map(fittings.flatMap(fitting=>(fitting.products||[]).map(product=>[
  JSON.stringify([fitting.id,product.id]),product
 ])));
 const codes=new Set(fittings.map(fitting=>String(fitting.fittingType||'').trim()));
 return [...new Map([...codes].flatMap(code=>catalogOptionsForCode(code,fittings).map(option=>{
  const product=products.get(JSON.stringify([option.fittingId,option.productId]));
  const entry={...option,code,model:product?.model||''};
  const variants=(product?.specs?.manufacturerFamily?.models||[]).flatMap(model=>{
   const configurations=model.variants?.length?model.variants:[null];
   return configurations.map(variant=>{
    const configured=familyModelProduct(product,model,variant?.configuration||{},variant);
    const specs={...configured.specs};
    delete specs.manufacturerFamily;
    const exactProduct={...configured,specs};
    const id=variantId(option.id,model,variant);
    const clean=value=>String(value??'').trim();
    const configuration=variant?.configuration||{};
    const details=[model.size,configured.specs.power&&Number(configured.specs.power)+' W',
     configuration.cct,configuration.beam&&configuration.beam+'°',configuration.led,
     configuration.reflector,configuration.trim,configuration.control].map(clean)
     .filter(value=>value&&!/^(not applicable|n\/?a|nan w)$/i.test(value));
    const title=clean(model.article)||entry.model||specs.article;
    const suffix=defaultVariantSku('',configuration);
    const sku=clean(variant?.sku);
    const generatedSku=Boolean(suffix&&sku.endsWith(' · '+suffix));
    return [id,{...entry,id,article:specs.article||configured.model,title,generatedSku,details:[...new Set(details)].join(' · '),exactProduct}];
   });
  });
  return [[option.id,{...entry,legacyFamily:variants.length>0}],...variants];
 }).flat())).values()];
}

export function resolveRecommendation(value,options,preferred=[]){
 if(value.startsWith('catalog:'))return options.find(option=>option.id===value.slice(8));
 if(!value.trim())return undefined;
 const exact=option=>option.article.trim().toUpperCase()===value.trim().toUpperCase();
 const local=preferred.filter(exact);
 if(local.length===1)return options.find(option=>option.id===local[0].id)||local[0];
 const matches=options.filter(exact);
 return matches.length===1?matches[0]:undefined;
}

export function recommendationLabel(value,options,preferred){
 const option=resolveRecommendation(value,options,preferred);
 return (option?.title?[option.title,option.details].filter(Boolean).join(' · '):option?.article)||(value.startsWith('catalog:')?'Product unavailable':value);
}

export function recommendationShortLabel(value,options,preferred){
 const option=resolveRecommendation(value,options,preferred);
 return option?.title||option?.article||(value.startsWith('catalog:')?'Product unavailable':value);
}
