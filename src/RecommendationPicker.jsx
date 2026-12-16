import React,{useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import './RecommendationPicker.css';
export {recommendationCatalogue,recommendationLabel,recommendationShortLabel,resolveRecommendation} from './recommendation-catalogue.mjs';

export default function RecommendationPicker({value,options,label,onSelect,disabled,autoFocus=false,hideDisplay=false}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(-1);
 const listId=useId(),input=useRef(null),list=useRef(null);
 const [position,setPosition]=useState(null);
 const terms=query.toLowerCase().trim().split(/\s+/);
 const matches=query.trim()?options.filter(option=>!option.legacyFamily&&terms.every(term=>
  [option.article,option.brand,option.model,option.code,option.details].join(' ').toLowerCase().includes(term)
 )):[];
 const expanded=open&&!!query.trim();
 useLayoutEffect(()=>{
  if(!expanded)return;
  function place(){
   const rect=input.current.getBoundingClientRect();
   const width=Math.min(420,window.innerWidth-16);
   const below=window.innerHeight-rect.bottom-12;
   const above=rect.top-12;
   const upward=below<160&&above>below;
   setPosition({
    width,left:Math.max(8,Math.min(rect.left,window.innerWidth-width-8)),
    maxHeight:Math.max(0,Math.min(320,upward?above:below)),
    ...(upward?{bottom:window.innerHeight-rect.top+4}:{top:rect.bottom+4})
   });
  }
  place();
  window.addEventListener('resize',place);
  window.addEventListener('scroll',place,true);
  return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)};
 },[expanded]);
 useLayoutEffect(()=>{
  if(expanded&&active>=0)list.current?.children[active]?.scrollIntoView({block:'nearest'});
 },[active,expanded]);
 function select(option){
  onSelect(option?'catalog:'+option.id:'');
  setOpen(false);
 }
 return <div style={{position:'relative',textAlign:'left'}} onBlur={event=>{
  if(!event.currentTarget.contains(event.relatedTarget))setOpen(false);
 }}>
  <input ref={input} type="text" role="combobox" aria-label={label} aria-expanded={expanded}
   aria-controls={expanded?listId:undefined} aria-autocomplete="list"
   aria-activedescendant={expanded&&matches[active]?listId+'-'+active:undefined}
   autoComplete="off" autoFocus={autoFocus} disabled={disabled}
   value={open?query:hideDisplay?'':value} style={{width:'100%',boxSizing:'border-box',font:'inherit',color:'inherit',textAlign:'inherit',border:0,background:'transparent',padding:'6pt 0',minHeight:'28pt'}}
   onFocus={event=>{setQuery(value);setActive(-1);if(hideDisplay){setOpen(true);requestAnimationFrame(()=>input.current?.select())}else event.currentTarget.select()}}
   onChange={event=>{setQuery(event.target.value);setActive(-1);setOpen(true)}}
   onKeyDown={event=>{
    if(event.key==='Escape'){setOpen(false);return}
    if(value&&(event.key==='Backspace'||event.key==='Delete')){
     const field=event.currentTarget;
     const wholeValue=field.selectionStart===0&&field.selectionEnd===field.value.length;
     if(!field.value||((!open||field.value===value)&&wholeValue)){
      event.preventDefault();
      setQuery('');setActive(-1);select(null);
      return;
     }
    }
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
  {expanded&&position&&createPortal(
   <div ref={list} id={listId} role="listbox" aria-label={label}
    className="recommendation-results" style={position}>
    {matches.map((option,index)=>{
     const title=option.title||option.model||option.article;
     const identity=[option.brand,option.code].filter(Boolean).join(' · ');
     const article=option.article!==title&&(!option.title||!option.article.includes(' · '))?option.article:'';
     return <div key={option.id} id={listId+'-'+index} role="option"
      aria-selected={index===active} onMouseDown={event=>event.preventDefault()} onClick={()=>select(option)}
      className="recommendation-result">
      <strong>{title}</strong>
      {identity&&<span className="recommendation-result-identity">{identity}</span>}
      {(option.details||article)&&<span className="recommendation-result-specs">{[option.details,article].filter(Boolean).join(' · ')}</span>}
     </div>;
    })}
    {!matches.length&&<div role="status" className="recommendation-result-empty">No matching catalogue products</div>}
   </div>,document.body)}
 </div>;
}
