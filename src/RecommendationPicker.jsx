import React,{useId,useState} from 'react';
import {familyModelProduct} from './manufacturer-family.mjs';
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
    const details=[model.article,model.size,configured.specs.power&&configured.specs.power+' W',
     ...Object.values(variant?.configuration||{})].filter(Boolean).join(' · ');
    return [id,{...entry,id,article:specs.article||configured.model,details,exactProduct}];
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
 if(local.length===1)return local[0];
 const matches=options.filter(exact);
 return matches.length===1?matches[0]:undefined;
}

export function recommendationLabel(value,options,preferred){
 return resolveRecommendation(value,options,preferred)?.article||(value.startsWith('catalog:')?'Product unavailable':value);
}

export default function RecommendationPicker({value,options,label,onSelect,disabled,autoFocus=false}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(-1);
 const listId=useId();
 const terms=query.toLowerCase().trim().split(/\s+/);
 const matches=query.trim()?options.filter(option=>!option.legacyFamily&&terms.every(term=>
  [option.article,option.brand,option.model,option.code,option.details].join(' ').toLowerCase().includes(term)
 )):[];
 const expanded=open&&!!query.trim();
 function select(option){
  onSelect(option?'catalog:'+option.id:'');
  setOpen(false);
 }
 return <div style={{position:'relative',textAlign:'left'}} onBlur={event=>{
  if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);
 }}>
  <input type="text" role="combobox" aria-label={label} aria-expanded={expanded}
   aria-controls={expanded?listId:undefined} aria-autocomplete="list"
   aria-activedescendant={expanded&&matches[active]?listId+'-'+active:undefined}
   autoComplete="off" autoFocus={autoFocus} disabled={disabled}
   value={open?query:value} style={{width:'100%',boxSizing:'border-box',font:'inherit',color:'inherit',textAlign:'inherit',border:0,background:'transparent',padding:'6pt 0',minHeight:'28pt'}}
   onFocus={event=>{setQuery(value);setActive(-1);event.currentTarget.select()}}
   onChange={event=>{setQuery(event.target.value);setActive(-1);setOpen(true)}}
   onKeyDown={event=>{
    if(event.key==='Escape'){setOpen(false);return}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
     event.preventDefault();
     if(!open){setQuery(value);setOpen(true)}
     setActive(index=>Math.max(0,Math.min(matches.length-1,index+(event.key==='ArrowDown'?1:-1))));
    }
    if(event.key==='Enter'&&open){
     if(!query.trim()&&value){event.preventDefault();select(null);return}
     event.preventDefault();
     if(matches[active]||matches.length===1)select(matches[active]||matches[0]);
    }
   }}/>
  {expanded&&<div style={{position:'absolute',top:'100%',left:0,zIndex:12,minWidth:'max(100%, 180pt)',background:'#fff',border:'1px solid #b9b2a3',boxShadow:'0 3px 8px #0002'}}>
   <div id={listId} role="listbox" aria-label={label} style={{maxHeight:'145pt',overflow:'auto'}}>
    {matches.map((option,index)=><div key={option.id} id={listId+'-'+index} role="option"
     aria-selected={index===active} onMouseDown={event=>event.preventDefault()} onClick={()=>select(option)}
     style={{padding:'5pt',cursor:'pointer',background:index===active?'#e5efed':'#fff'}}>
     {[option.article,option.model,option.brand,option.details,option.code].filter((part,pos,parts)=>part&&parts.indexOf(part)===pos).join(' · ')}
    </div>)}
   </div>
   {expanded&&!matches.length&&<div role="status" style={{padding:'5pt'}}>No matching catalogue products</div>}
  </div>}
 </div>;
}
