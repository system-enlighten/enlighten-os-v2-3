import React,{useEffect,useMemo,useRef,useState} from 'react';
import {accountHeadTree,accountPath,groupedAccountHeadTree,selectedAccountPath,isLegacyIntercompanyHead} from './nested-account-heads.mjs';

export function NestedAccountHeadPicker({heads=[],value='',onChange,label='Ledger head',placeholder='Select ledger head',disabled=false,required=false}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[expanded,setExpanded]=useState(()=>new Set());
 const root=useRef(null),button=useRef(null);
 const groups=useMemo(()=>groupedAccountHeadTree(heads),[heads]),visible=useMemo(()=>groupedAccountHeadTree(heads,query),[heads,query]);
 const current=heads.some(r=>r[0]===value);
 useEffect(()=>{if(!open)return;const outside=e=>{if(root.current&&!root.current.contains(e.target))setOpen(false)};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)},[open]);
 function choose(name){onChange(name);setOpen(false);setQuery('');button.current?.focus()}
 function toggle(key){setExpanded(old=>{let next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next})}
 function draw(nodes){return <ul className="nested-account-tree">{nodes.map(node=>{
  const branch=node.children.length>0,opened=Boolean(query.trim())||expanded.has(node.key),name=node.row?.[0],legacy=isLegacyIntercompanyHead(name);
  return <li key={node.key}>
   <div className="nested-account-tree-row">
    {branch&&<button type="button" aria-expanded={opened} onClick={()=>toggle(node.key)} className="nested-account-expand">{opened?'▾':'▸'} {node.label}</button>}
    {name&&<button type="button" aria-pressed={name===value} className={'nested-account-choice'+(name===value?' is-selected':'')+(legacy?' legacy-intercompany':'')} onClick={()=>choose(name)}>{branch?'Select '+node.label:node.label}{legacy?' · Legacy — review':''}</button>}
   </div>
   {branch&&opened&&draw(node.children)}
  </li>
 })}</ul>}
 return <div ref={root} className="nested-account-picker" onKeyDown={e=>{if(e.key==='Escape'&&open){e.stopPropagation();setOpen(false);button.current?.focus()}}}>
  <button type="button" ref={button} disabled={disabled} aria-label={label+(value?': '+value:'')} aria-expanded={open} className="nested-account-trigger" onClick={()=>{if(!open){setExpanded(new Set(selectedAccountPath(groups,value)));setQuery('')}setOpen(!open)}}>{value?accountPath(value)+(current?'':' (old/unmapped)'):placeholder}<span aria-hidden="true">▾</span></button>
  {open&&<div className="nested-account-dropdown"><input type="search" aria-label="Find an account head" placeholder="Search heads" value={query} onChange={e=>setQuery(e.target.value)}/><div className="nested-account-scroll">{visible.length?draw(visible):<small>No matching heads.</small>}</div>{!required&&<button type="button" onClick={()=>choose('')}>Clear selection</button>}</div>}
 </div>
}

export function NestedAccountChart({rows,query='',readOnly,busy,onEdit}){
 const nodes=useMemo(()=>accountHeadTree(rows,query),[rows,query]),[collapsed,setCollapsed]=useState(()=>new Set());
 const toggle=key=>setCollapsed(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next});
 function draw(items,depth=0){return items.flatMap(node=>{
  const branch=node.children.length>0,open=Boolean(query)||!collapsed.has(node.key),row=node.row,legacy=isLegacyIntercompanyHead(row?.[0]);
  return [<tr key={node.key} className={legacy?'legacy-intercompany':undefined}>
   <td>{row?.[1]||''}</td>
   <td style={{paddingLeft:10+depth*18}}>
    {branch&&<button type="button" className="nested-chart-toggle" aria-expanded={open} onClick={()=>toggle(node.key)}>{open?'▾':'▸'}</button>}
    <strong title={row?.[0]}>{node.label}</strong>{legacy&&<small className="nested-legacy-label">Legacy · Review before reclassification</small>}
   </td><td>{row?.[2]||'—'}</td>
   {!readOnly&&<td>{row&&<button type="button" disabled={busy} onClick={()=>onEdit(row)}>Edit</button>}</td>}
  </tr>,...(branch&&open?draw(node.children,depth+1):[])];
 })}
 return <div className="accounts-scroll"><table><thead><tr>{['Type','Head','Sub-head',...(!readOnly?['Action']:[])].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead><tbody>{draw(nodes)}</tbody></table></div>
}
