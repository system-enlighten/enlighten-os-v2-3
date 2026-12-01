import React,{useId,useState} from 'react';

export function resolveRecommendation(value,options){
 if(value.startsWith('catalog:'))return options.find(option=>option.id===value.slice(8));
 const matches=options.filter(option=>option.article.trim().toUpperCase()===value.trim().toUpperCase());
 return matches.length===1?matches[0]:undefined;
}

export function recommendationLabel(value,options){
 return resolveRecommendation(value,options)?.article||(value.startsWith('catalog:')?'Product unavailable':value);
}

export default function RecommendationPicker({value,options,label,onSelect,disabled}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(-1);
 const listId=useId();
 const terms=query.toLowerCase().trim().split(/\s+/);
 const matches=options.filter(option=>option.article&&terms.every(term=>
  (option.article+' '+option.brand).toLowerCase().includes(term)
 )).slice(0,30);
 function select(option){
  onSelect(option?'catalog:'+option.id:'');
  setOpen(false);
 }
 return <div style={{position:'relative',textAlign:'left'}} onBlur={event=>{
  if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);
 }}>
  <input type="text" role="combobox" aria-label={label} aria-expanded={open}
   aria-controls={open?listId:undefined} aria-autocomplete="list"
   aria-activedescendant={open&&matches[active]?listId+'-'+active:undefined}
   autoComplete="off" disabled={disabled} placeholder="Search products"
   value={open?query:value} style={{width:'100%',boxSizing:'border-box',font:'inherit'}}
   onFocus={()=>{setQuery('');setActive(-1);setOpen(true)}}
   onChange={event=>{setQuery(event.target.value);setActive(-1);setOpen(true)}}
   onKeyDown={event=>{
    if(event.key==='Escape'){setOpen(false);return}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
     event.preventDefault();
     if(!open){setQuery('');setOpen(true)}
     setActive(index=>Math.max(0,Math.min(matches.length-1,index+(event.key==='ArrowDown'?1:-1))));
    }
    if(event.key==='Enter'&&open){
     event.preventDefault();
     if(matches[active]||matches.length===1)select(matches[active]||matches[0]);
    }
   }}/>
  {open&&<div style={{position:'absolute',top:'100%',left:0,zIndex:12,minWidth:'max(100%, 180pt)',background:'#fff',border:'1px solid #b9b2a3',boxShadow:'0 3px 8px #0002'}}>
   <div id={listId} role="listbox" aria-label={label} style={{maxHeight:'145pt',overflow:'auto'}}>
    {matches.map((option,index)=><div key={option.id} id={listId+'-'+index} role="option"
     aria-selected={index===active} onMouseDown={event=>event.preventDefault()} onClick={()=>select(option)}
     style={{padding:'5pt',cursor:'pointer',background:index===active?'#e5efed':'#fff'}}>
     {[option.article,option.brand].filter(Boolean).join(' · ')}
    </div>)}
   </div>
   {!matches.length&&<div role="status" style={{padding:'5pt'}}>No matching catalogue products</div>}
   {value&&<button type="button" onClick={()=>select(null)}>Clear recommendation</button>}
  </div>}
 </div>;
}
