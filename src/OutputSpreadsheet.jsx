import RecommendationPicker,{recommendationLabel} from './RecommendationPicker.jsx';
import {isRecommendationHeader} from './recommendations.mjs';
import {outputColumnOrder,outputVisibleRows,outputViewData,editOutputView,pasteOutputView,fillOutputView} from './output-view.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {insertOutputRow,deleteOutputRow} from './output-row-editing.mjs';
import {bounds,columnName,writable,rangeText} from './output-spreadsheet.mjs';
import {finishColourFields} from './spec-sheet.mjs';
import {applyOutputEdits,sourceFieldValues,outputCellChanges} from './technical-editing.mjs';
import './OutputSpreadsheet.css';
export default function OutputSpreadsheet({data,onChange,editable,onError,catalogue=[]}){
 const [anchor,setAnchor]=useState({r:0,c:0}),[end,setEnd]=useState({r:0,c:0}),[draft,setDraft]=useState(null),[past,setPast]=useState([]),[future,setFuture]=useState([]),[query,setQuery]=useState(''),[pasteOpen,setPasteOpen]=useState(false),[pasteText,setPasteText]=useState('');
 const [filtersEnabled,setFiltersEnabled]=useState(false);
 const [filters,setFilters]=useState({}),[filterColumn,setFilterColumn]=useState(null),[filterSearch,setFilterSearch]=useState(''),[filterValues,setFilterValues]=useState([]);
 const columns=useMemo(()=>outputColumnOrder(data.headers),[data.headers]),visibleRows=useMemo(()=>outputVisibleRows(data,filters),[data.rows,filters]),view=useMemo(()=>outputViewData(data,columns,visibleRows),[data,columns,visibleRows]);
 useEffect(()=>{setAnchor({r:0,c:0});setEnd({r:0,c:0});setDraft(null)},[filters]);
 useEffect(()=>{if(end.r>=visibleRows.length){setAnchor({r:0,c:0});setEnd({r:0,c:0});setDraft(null)}},[visibleRows.length,end.r]);
 const recommendationColumn=columns.findIndex(index=>isRecommendationHeader(data.headers[index]));
 const valueInput=useRef(null);const editing=draft!==null;useEffect(()=>{if(editing)valueInput.current?.focus()},[editing]);
 const grid=useRef(null),range=bounds(anchor,end),hasRows=visibleRows.length>0,changes=useMemo(()=>outputCellChanges(data),[data]);
 const allowed=editable&&hasRows;
 const drag=useRef(null);
 const [fillBottom,setFillBottom]=useState(null);
 const [finishField,setFinishField]=useState('');
 const finishRows=finishField?visibleRows.slice(range.top,range.bottom+1):[];
 const finishLabel=finishColourFields.find(([key])=>key===finishField)?.[1];
 const selectedFinishes=finishRows.length?[...new Set(sourceFieldValues(data,finishRows,finishField).map(row=>row.value.trim()))]:[];
 const finishOptions=useMemo(()=>finishField?[...new Set(sourceFieldValues(data,data.rows.map((_,index)=>index),finishField)
  .map(row=>row.value.trim()).filter(value=>value&&value!=='<>'))]:[],[data,finishField]);
 function applyFinish(event){
  event.preventDefault();
  if(!allowed)return;
  const clear=event.nativeEvent.submitter?.value==='clear';
  const value=clear?'':String(new FormData(event.currentTarget).get('finish')||'').trim();
  if(!value&&!clear)return;
  const edits=sourceFieldValues(data,finishRows,finishField).filter(row=>row.value!==value)
   .map(({rowIndex})=>({rowIndex,field:finishField,value}));
  if(edits.length)run(()=>applyOutputEdits(data,edits));
 }
 useEffect(()=>()=>{if(drag.current)cancelAnimationFrame(drag.current.frame)},[]);
 const isWritable=(r,c)=>visibleRows[r]!==undefined&&writable(data,visibleRows[r],columns[c]);
 const paste=(start,text)=>pasteOutputView(data,columns,visibleRows,start,text);
 const clear=()=>editOutputView(data,columns,visibleRows,view.rows.flatMap((row,r)=>row.flatMap((_,c)=>r>=range.top&&r<=range.bottom&&c>=range.left&&c<=range.right&&isWritable(r,c)?[{r,c,value:''}]:[])));
 const fill=()=>editOutputView(data,columns,visibleRows,view.rows.flatMap((row,r)=>row.flatMap((_,c)=>r>range.top&&r<=range.bottom&&c>=range.left&&c<=range.right?[{r,c,value:view.rows[range.top][c]}]:[])));
 function insert(above){const index=hasRows?visibleRows[end.r]+(above?0:1):data.rows.length;run(()=>insertOutputRow(data,index-1,'manual-'+crypto.randomUUID()));setFilters({});pick(index,0);}
 function openFilter(c){setFilterColumn(c);setFilterSearch('');setFilterValues(filters[c]||[...new Set(data.rows.map(r=>String(r[c]??'')))]);}
 function commit(next){if(next===data){setDraft(null);return}setPast(p=>[...p.slice(-29),data]);setFuture([]);onChange(next);setDraft(null)}
 function run(fn){try{commit(fn())}catch(e){onError(e.message)}}
 function pick(r,c,extend=false){setDraft(null);if(!extend)setAnchor({r,c});setEnd({r,c});grid.current?.focus()}
 function undo(){if(!past.length)return;setFuture(f=>[data,...f]);onChange(past.at(-1));setPast(p=>p.slice(0,-1));setDraft(null);pick(0,0)}
 function redo(){if(!future.length)return;setPast(p=>[...p,data]);onChange(future[0]);setFuture(f=>f.slice(1));setDraft(null);pick(0,0)}
 async function copy(){try{await navigator.clipboard.writeText(rangeText(view,range))}catch{onError('Use Ctrl/Cmd+C with the grid focused to copy the selection.')}}
 function find(){if(!query||!hasRows)return;const count=view.rows.length*view.headers.length,start=end.r*view.headers.length+end.c;for(let i=1;i<=count;i++){const n=(start+i)%count,r=Math.floor(n/view.headers.length),c=n%view.headers.length;if(view.rows[r][c].toLowerCase().includes(query.toLowerCase())){pick(r,c);grid.current?.querySelector(`[data-cell="${r}-${c}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});return}}onError('No matching cells found.')}
 function startFill(event){
  if(!allowed||editing||event.button!==0||drag.current)return;
  event.preventDefault();
  event.stopPropagation();
  const element=grid.current;
  element.focus({preventScroll:true});
  element.setPointerCapture(event.pointerId);
  const pending={pointer:event.pointerId,source:range,bottom:range.bottom,y:event.clientY};
  drag.current=pending;
  function locateRow(autoScroll){
   const rect=element.getBoundingClientRect();
   const endY=Math.min(rect.bottom,window.innerHeight);
   const startY=Math.max(rect.top,0);
   if(autoScroll&&pending.y>endY-24)element.scrollTop+=Math.min(40,Math.max(4,pending.y-endY+24));
   const x=Math.max(0,rect.left)+Math.min(18,rect.width/2);
   const y=Math.min(endY-2,Math.max(startY+1,pending.y));
   const row=document.elementFromPoint(x,y)?.closest('tr[data-output-row]');
   if(row&&element.contains(row)){
    const bottom=Math.max(pending.source.bottom,Number(row.dataset.outputRow));
    if(bottom!==pending.bottom){pending.bottom=bottom;setFillBottom(bottom);}
   }
  }
  pending.locateRow=locateRow;
  function track(){
   if(drag.current!==pending)return;
   locateRow(true);
   pending.frame=requestAnimationFrame(track);
  }
  pending.frame=requestAnimationFrame(track);
 }
 function finishFill(event,apply){
  const pending=drag.current;
  if(!pending||(event.pointerId!==undefined&&event.pointerId!==pending.pointer))return;
  if(apply){pending.y=event.clientY;pending.locateRow(false);}
  drag.current=null;
  cancelAnimationFrame(pending.frame);
  setFillBottom(null);
  if(grid.current?.hasPointerCapture(pending.pointer))grid.current.releasePointerCapture(pending.pointer);
  if(!apply||!allowed||pending.bottom===pending.source.bottom)return;
  try{
   commit(fillOutputView(data,columns,visibleRows,pending.source,{bottom:pending.bottom}));
   setAnchor({r:pending.source.top,c:pending.source.left});
   setEnd({r:pending.bottom,c:pending.source.right});
  }catch(error){onError(error.message)}
 }
 function key(e){if(e.target!==grid.current)return;if(drag.current){if(e.key==='Escape'){e.preventDefault();finishFill(e,false)}return}const mod=e.ctrlKey||e.metaKey;if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();if(editable)(e.shiftKey?redo():undo());return}if(mod&&e.key.toLowerCase()==='y'){e.preventDefault();if(editable)redo();return}if(e.metaKey&&e.key.toLowerCase()==='r'){e.preventDefault();if(editable)redo();return}if(!hasRows)return;if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(e.key)){e.preventDefault();const r=Math.max(0,Math.min(view.rows.length-1,end.r+(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0))),c=Math.max(0,Math.min(view.headers.length-1,end.c+(e.key==='ArrowRight'||e.key==='Tab'&&!e.shiftKey?1:e.key==='ArrowLeft'||e.key==='Tab'&&e.shiftKey?-1:0)));pick(r,c,e.shiftKey&&e.key!=='Tab');grid.current?.querySelector(`[data-cell="${r}-${c}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});}else if(allowed&&['Delete','Backspace'].includes(e.key)){e.preventDefault();run(()=>clear())}else if(allowed&&['Enter','F2'].includes(e.key)&&isWritable(end.r,end.c)){e.preventDefault();setDraft(view.rows[end.r][end.c]);}else if(allowed&&!mod&&!e.altKey&&e.key.length===1&&isWritable(end.r,end.c)){e.preventDefault();setDraft(e.key);}}
 return <div className="output-sheet"><div className="output-sheet-toolbar" role="toolbar" aria-label="Output spreadsheet controls">
 <button disabled={!editable||!past.length} onClick={undo}>↶ Undo</button><button disabled={!editable||!future.length} onClick={redo}>↷ Redo</button><button disabled={!hasRows} onClick={copy}>Copy</button><button disabled={!allowed} onClick={()=>setPasteOpen(v=>!v)}>Paste</button><button disabled={!allowed} onClick={()=>run(()=>clear())}>Clear cells</button><button disabled={!allowed||range.top===range.bottom} onClick={()=>run(()=>fill())}>Fill down</button>
 <button disabled={!editable||!data.headers.length} onClick={()=>insert(true)}>Insert row above</button><button disabled={!editable||!data.headers.length} onClick={()=>insert(false)}>Insert row below</button><button disabled={!allowed} onClick={()=>{if(window.confirm(`Delete Output row ${visibleRows[end.r]+1}?`)){run(()=>deleteOutputRow(data,visibleRows[end.r]));pick(0,0)}}}>Delete row</button>
 <button type="button" aria-pressed={filtersEnabled} className="output-filter-toggle" onClick={()=>{setFiltersEnabled(v=>!v);setFilterColumn(null);if(filtersEnabled)setFilters({})}}>☰ Filter</button>
 <label>Find <input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')find()}}/></label><button disabled={!query||!hasRows} onClick={find}>Find next</button></div>
 {pasteOpen&&<div className="output-paste"><label>Paste cells from Excel or a tab-separated table<textarea value={pasteText} onChange={e=>setPasteText(e.target.value)}/></label><button disabled={!allowed} onClick={()=>{try{commit(paste({r:range.top,c:range.left},pasteText));setPasteOpen(false);setPasteText('')}catch(e){onError(e.message)}}}>Apply paste</button><button onClick={()=>setPasteOpen(false)}>Cancel</button></div>}
 <div className="output-formula"><span>{hasRows?columnName(end.c)+(visibleRows[end.r]+1):'—'}</span><input ref={valueInput} aria-label="Selected cell value" disabled={!allowed||!isWritable(end.r,end.c)} value={draft??view.rows[end.r]?.[end.c]??''} onChange={e=>setDraft(e.target.value)} onBlur={()=>{if(draft!==null)run(()=>paste(end,draft))}} onKeyDown={e=>{if(e.key==='Enter'&&draft!==null)run(()=>paste(end,draft));if(e.key==='Escape')setDraft(null)}}/></div>
 <p className="output-sheet-help">Click to select · Shift-click for a range · Double-click or F2 to edit · Drag the corner to fill down · Cmd+R to redo · Ctrl/Cmd+C/V to copy/paste · Edits save automatically.</p>
 {Object.keys(filters).length>0&&<div className="output-filter-summary">{visibleRows.length} of {data.rows.length} rows shown <button onClick={()=>setFilters({})}>Clear all filters</button></div>}
 {filterColumn!==null&&<div className="output-filter-overlay" onKeyDown={e=>{if(e.key==='Escape')setFilterColumn(null)}}><section className="output-filter-panel" role="dialog" aria-modal="true" aria-label={`Filter ${data.headers[filterColumn]}`}><h3>Filter {data.headers[filterColumn]}</h3><input autoFocus aria-label="Search filter values" placeholder="Search values" value={filterSearch} onChange={e=>setFilterSearch(e.target.value)}/><div className="output-filter-choices"><button onClick={()=>setFilterValues([...new Set(data.rows.map(r=>String(r[filterColumn]??'')))])}>Select all</button><button onClick={()=>setFilterValues([])}>Clear selection</button></div><div className="output-filter-values">{[...new Set(data.rows.map(r=>String(r[filterColumn]??'')))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).filter(v=>v.toLowerCase().includes(filterSearch.toLowerCase())).map(v=><label key={v}><input type="checkbox" checked={filterValues.includes(v)} onChange={e=>setFilterValues(all=>e.target.checked?[...all,v]:all.filter(x=>x!==v))}/><span>{v||'(Blanks)'}</span></label>)}</div><footer><button onClick={()=>{setFilters(f=>({...f,[filterColumn]:filterValues}));setFilterColumn(null)}}>Apply filter</button><button onClick={()=>{setFilters(f=>{const next={...f};delete next[filterColumn];return next});setFilterColumn(null)}}>Clear filter</button><button onClick={()=>setFilterColumn(null)}>Cancel</button></footer></section></div>}
 <div className="technical-pricing-layout output-finish-layout">
 <div className="output-finish-main">
 {finishField&&finishRows.length>0&&<form className="output-finish-editor" onSubmit={applyFinish}
  key={JSON.stringify([finishField,finishRows,selectedFinishes])}>
  <label>{finishLabel} <input name="finish" maxLength={120} list="output-finish-colours" disabled={!allowed}
   defaultValue={selectedFinishes.length===1?selectedFinishes[0]:''} placeholder={selectedFinishes.length>1?'Mixed colors':''}/></label>
  <datalist id="output-finish-colours">{finishOptions.map(value=><option key={value} value={value}/>)}</datalist>
  <span>{finishRows.length===1?'Output row '+(finishRows[0]+1):finishRows.length+' selected rows'}</span>
  {editable&&<><button type="submit" disabled={!allowed}>Apply color</button>
   <button type="submit" value="clear" disabled={!allowed||!selectedFinishes.some(Boolean)}>Clear color</button></>}
 </form>}
 <div ref={grid} className="output-grid" tabIndex={0} onKeyDown={key}
 onPointerMove={event=>{if(drag.current?.pointer===event.pointerId)drag.current.y=event.clientY}}
 onPointerUp={event=>finishFill(event,true)} onPointerCancel={event=>finishFill(event,false)}
 onLostPointerCapture={event=>finishFill(event,false)} onCopy={e=>{if(e.target!==grid.current||!hasRows)return;e.preventDefault();e.clipboardData.setData('text/plain',rangeText(view,range))}} onPaste={e=>{if(e.target!==grid.current||!allowed)return;e.preventDefault();run(()=>paste({r:range.top,c:range.left},e.clipboardData.getData('text/plain')))}}>
 <table aria-label="Output spreadsheet"><thead><tr><th>#</th>{view.headers.map((h,c)=><th key={columns[c]}><small>{columnName(c)}</small><div className="output-column-heading"><span>{h}</span>{filtersEnabled&&<button className={'output-filter-button'+(filters[columns[c]]?' is-filtered':'')} aria-label={`Filter ${h}`} aria-expanded={filterColumn===columns[c]} onClick={()=>openFilter(columns[c])}><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 4h16M5 8h10M7 12h6M9 16h2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg></button>}</div></th>)}</tr></thead><tbody>{view.rows.map((row,r)=><tr key={visibleRows[r]} data-output-row={r}><th><button onClick={()=>{setAnchor({r,c:0});setEnd({r,c:view.headers.length-1});setDraft(null);grid.current?.focus()}}>{visibleRows[r]+1}{data.manualRows?.some(m=>m.rowIndex===visibleRows[r])&&<small>Added</small>}</button></th>{row.map((v,c)=>{const active=end.r===r&&end.c===c,selected=r>=range.top&&r<=range.bottom&&c>=range.left&&c<=range.right,change=changes.get(`${visibleRows[r]}|${columns[c]}`);return <td key={columns[c]} data-cell={`${r}-${c}`} className={(selected?' selected':'')+(active?' active':'')+(change?' corrected':'')+(fillBottom!==null&&r>range.bottom&&r<=fillBottom&&c>=range.left&&c<=range.right?' fill-preview':'')} title={change?'Original: '+(change.before||'(blank)'):undefined} onClick={e=>pick(r,c,e.shiftKey)} onDoubleClick={()=>{if(allowed&&isWritable(r,c)&&c!==recommendationColumn){pick(r,c);setDraft(v)}}}>
 {c===recommendationColumn&&allowed?<div onClick={event=>event.stopPropagation()}>
  <RecommendationPicker value={recommendationLabel(v,catalogue)} options={catalogue}
   label={`Strong Recommendation for Output row ${visibleRows[r]+1}`}
   onSelect={value=>run(()=>editOutputView(data,columns,visibleRows,[{r,c,value}]))}/>
 </div>:c===recommendationColumn?recommendationLabel(v,catalogue)||'\u00a0':v||'\u00a0'}
 {allowed&&!editing&&r===range.bottom&&c===range.right&&r<view.rows.length-1&&<span
  className="output-fill-handle" title="Drag to fill down" aria-hidden="true"
  onPointerDown={startFill} onClick={event=>event.stopPropagation()}/>}</td>})}</tr>)}</tbody></table>{!hasRows&&<p className="output-sheet-help">No rows match these filters.</p>}</div>
 </div>
 {data.rows.length>0&&<aside className="technical-pricing-controls" aria-label="Output finish colors">
  {[...finishColourFields.slice(1),finishColourFields[0]].map(([field,label])=>
   <button key={field} type="button" className="technical-pricing-tab" aria-expanded={finishField===field}
    onClick={()=>setFinishField(current=>current===field?'':field)}>{label}</button>)}
 </aside>}
 </div></div>

}
