import {useTechnicalAutosave,finishTechnicalEdits} from './technical-autosave.js';
import React,{useEffect,useId,useRef,useState} from 'react';
import {annotationLimit,annotationTools,commentLimit,penPointLimit,sheetHeight,sheetWidth} from './spec-annotations.mjs';

const labels={line:'Line',arrow:'Arrow',rectangle:'Rectangle',triangle:'Triangle',pen:'Pen'};
const initial=[];
const axis=value=>Math.max(0,Math.min(10000,Math.round(value*10000)));
const px=([x,y])=>[x*sheetWidth/10000,y*sheetHeight/10000];
const point=event=>{
 const bounds=event.currentTarget.getBoundingClientRect();
 return [axis((event.clientX-bounds.left)/bounds.width),axis((event.clientY-bounds.top)/bounds.height)];
};

function Mark({mark,index,active,reveal,leave,focusComment,arrowId}){
 const [x,y]=px(mark.points[0]),[endX,endY]=px(mark.points.at(-1));
 const left=Math.min(x,endX),top=Math.min(y,endY),width=Math.abs(endX-x),height=Math.abs(endY-y);
 const common={stroke:active?'#1d4e89':'#bc2834',strokeWidth:3,strokeLinejoin:'round',strokeLinecap:'round'};
 let shape;
 if(mark.kind==='rectangle')shape=<rect x={left} y={top} width={width} height={height} fill="transparent" {...common}/>;
 else if(mark.kind==='triangle')shape=<polygon points={`${left+width/2},${top} ${left+width},${top+height} ${left},${top+height}`} fill="transparent" {...common}/>;
 else {
  const coordinates=mark.points.map(p=>px(p).join(',')).join(' ');
  shape=<><polyline points={coordinates} fill="none" stroke="transparent" strokeWidth="18" pointerEvents="stroke"/>
   <polyline points={coordinates} fill="none" markerEnd={mark.kind==='arrow'?`url(#${arrowId})`:undefined} {...common}/></>;
 }
 const badgeX=Math.min(sheetWidth-13,Math.max(13,left+13)),badgeY=Math.max(13,top);
 const open=event=>{event.stopPropagation();reveal(mark.id);};
 return <g data-annotation={mark.kind} className={reveal?'spec-mark-selectable':undefined}
  role={reveal?'button':undefined} tabIndex={reveal?0:undefined}
  aria-label={reveal?`Annotation ${index+1} · ${labels[mark.kind]}`:undefined}
  onPointerEnter={reveal&&open} onPointerLeave={leave}
  onFocus={reveal&&open} onBlur={leave}
  onPointerDown={reveal&&open} onKeyDown={reveal&&(event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();open(event);focusComment();}
  })}>{shape}
  {index!=null&&<g pointerEvents="none"><circle cx={badgeX} cy={badgeY} r="10" fill={common.stroke}/>
   <text x={badgeX} y={badgeY} dy=".35em" textAnchor="middle" fill="#fff" fontFamily="Arial,sans-serif" fontSize="10">{index+1}</text></g>}
 </g>;
}

export function useSpecSheetMarkup({marks:stored=initial,onSave,onRemoveComment,onRemoveMark,onDirtyChange,autoEdit=false}={}){
 const [draft,setDraft]=useState(null),[tool,setTool]=useState(''),[visible,setVisible]=useState(''),[editingComment,setEditingComment]=useState('');
 const [preview,setPreview]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const drawing=useRef(null),saving=useRef(false),commentRef=useRef(null),panelRef=useRef(null),hideTimer=useRef(null);
 const arrowId='spec-arrow-'+useId().replace(/[^\w-]/g,'');
 const marks=draft??stored;
 const dirty=draft!==null;
 useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
 useEffect(()=>()=>clearTimeout(hideTimer.current),[]);
 useEffect(()=>{if(editingComment)commentRef.current?.focus({preventScroll:true});},[editingComment]);

 function start(event){
  if(!onSave||busy||!annotationTools.includes(tool)||event.button!==0||drawing.current)return;
  if(marks.length>=annotationLimit){setError('This sheet has reached the annotation limit.');return;}
  event.preventDefault();
  const first=point(event);
  const mark={id:crypto.randomUUID(),kind:tool,points:[first,first],comment:''};
  drawing.current={id:event.pointerId,mark};
  event.currentTarget.setPointerCapture(event.pointerId);
  closeComment();setError('');setPreview(mark);
 }
 function extend(event){
  const gesture=drawing.current;
  if(gesture?.id!==event.pointerId)return;
  const next=point(event),{mark}=gesture;
  const previous=mark.points.at(-1);
  if(mark.kind==='pen'&&Math.hypot(next[0]-previous[0],next[1]-previous[1])<18)return;
  const points=mark.kind==='pen'?[...mark.points.slice(0,penPointLimit-1),next]:[mark.points[0],next];
  gesture.mark={...mark,points};
  setPreview(gesture.mark);
 }
 function finish(event){
  if(drawing.current?.id!==event.pointerId)return;
  extend(event);
  const {mark}=drawing.current;
  cancel();
  const [first]=mark.points;
  const final=mark.points.at(-1);
  const large=mark.kind==='rectangle'||mark.kind==='triangle'?
   Math.min(Math.abs(first[0]-final[0]),Math.abs(first[1]-final[1]))>=25:
   mark.points.some(p=>Math.hypot(p[0]-first[0],p[1]-first[1])>=25);
  if(large){setDraft([...marks,mark]);reveal(mark.id);}
 }
 function cancel(){drawing.current=null;setPreview(null);}
 function keepOpen(){clearTimeout(hideTimer.current);}
 function reveal(id){keepOpen();setVisible(id);}
 function leave(){
  keepOpen();
  hideTimer.current=setTimeout(closeComment,240);
 }
 function closeComment(){keepOpen();setVisible('');setEditingComment('');}
 function focusComment(){
  requestAnimationFrame(()=>{
   const panel=panelRef.current;
   (panel?.querySelector('button:not(:disabled)')||panel)?.focus({preventScroll:true});
  });
 }
 async function persist(action){
  if(saving.current)return;
  saving.current=true;setBusy(true);setError('');
  try{await action();setDraft(null);if(!autoEdit)closeComment();return true;}
  catch(error){setError(error.message||'Could not save annotations.');return false;}
  finally{saving.current=false;setBusy(false);}
 }
 function save(){if(dirty&&onSave)return persist(()=>onSave(marks));}
 const autosave=useTechnicalAutosave({dirty:autoEdit&&dirty&&!!onSave,ready:!busy,change:draft,save});
 const switchTool=value=>{cancel();closeComment();setTool(value);setError('');};
 const active=marks.find(mark=>mark.id===(editingComment||visible));
 const savedActive=stored.find(mark=>mark.id===active?.id);
 const mayEdit=Boolean(onSave&&(!savedActive?.comment||savedActive.canEditComment));
 const drawingMode=Boolean(onSave&&tool);
 const activeId=active?.id;
 useEffect(()=>{
  const panel=panelRef.current;
  if(!panel)return;
  const place=()=>panel.style.setProperty('--comment-height',`${panel.offsetHeight}px`);
  place();
  const observer=new ResizeObserver(place);
  observer.observe(panel);
  return ()=>observer.disconnect();
 },[activeId]);
 const index=marks.indexOf(active);
 const panelStyle=active?{
  '--mark-x':`${Math.min(...active.points.map(([x])=>x))/100}%`,
  '--mark-y':`${Math.min(...active.points.map(([,y])=>y))/100}%`,
 }:undefined;
 const commentId=`${arrowId}-comment`;
 return {
  actions:onSave&&<button type="button" disabled={busy} aria-pressed={drawingMode}
    onClick={()=>switchTool(drawingMode?'':'rectangle')}>Annotate and comment</button>,
  toolbar:(drawingMode||dirty||error)&&<div className="spec-markup-toolbar" aria-label="Sheet annotation controls">
   {drawingMode&&annotationTools.map(kind=><button type="button" key={kind}
    disabled={busy} aria-pressed={tool===kind} onClick={()=>switchTool(kind)}>{labels[kind]}</button>)}
   {drawingMode&&<button type="button" disabled={busy} onClick={()=>switchTool('')}>Done</button>}
   {dirty&&(autoEdit?<span role="status">{autosave.failed?<>Changes pending <button type="button" disabled={busy} onClick={autosave.retry}>Retry</button></>:'Saving annotations…'}</span>:<button type="button" className="spec-sheet-primary-btn" disabled={busy} onClick={save}>{busy?'Saving…':'Save annotations'}</button>)}
   {error&&<p role="alert">{error}</p>}
  </div>,
  overlay:(marks.length>0||drawingMode)&&<>
   <svg className={`spec-markup-layer${drawingMode&&!busy?' is-editing':''}`}
     viewBox={`0 0 ${sheetWidth} ${sheetHeight}`} aria-label="Sheet annotations" onPointerDown={start}
     onPointerMove={extend} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <defs><marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6"
     orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#bc2834"/></marker></defs>
    {marks.map((mark,i)=><Mark key={mark.id} mark={mark} index={i} active={mark.id===active?.id}
     reveal={!busy?reveal:undefined} leave={leave} focusComment={focusComment} arrowId={arrowId}/>)}
    {preview&&<Mark mark={preview} arrowId={arrowId}/>}
   </svg>
   {active&&<section className="spec-markup-comment" ref={panelRef} tabIndex={-1} style={panelStyle} aria-labelledby={commentId}
    onPointerEnter={keepOpen} onPointerLeave={leave} onFocus={keepOpen}
    onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))leave();}}
    onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();closeComment();}}}>
    <header>
     <h3 id={commentId}>Comment {index+1}</h3>
     {onRemoveComment&&savedActive?.canEditComment&&savedActive.comment&&
      <button type="button" disabled={busy||dirty} aria-label="Remove comment" title="Remove comment"
       onClick={()=>persist(()=>onRemoveComment(active.id))}>×</button>}
    </header>
    {editingComment===active.id&&mayEdit?<>
     <textarea aria-label="Comment text" placeholder="Write a comment…" ref={commentRef} rows={3}
      maxLength={commentLimit} readOnly={busy} value={active.comment}
      onChange={event=>setDraft(marks.map(mark=>mark.id===active.id?{...mark,comment:event.target.value}:mark))}/>
     <div className="spec-markup-comment-actions">
      {!autoEdit&&<button type="button" className="spec-sheet-primary-btn" disabled={busy||!dirty||!active.comment.trim()} onClick={save}>Save comment</button>}
      <button type="button" disabled={busy} onClick={async()=>{if(!autoEdit||await finishTechnicalEdits())closeComment()}}>Close</button>
     </div>
    </>:<>
     {active.comment&&<p>{active.comment}</p>}
     <div className="spec-markup-comment-actions">
      {mayEdit&&<button type="button" disabled={busy} onClick={()=>setEditingComment(active.id)}>{active.comment?'Edit comment':'Add comment'}</button>}
      {onSave&&!savedActive&&<button type="button" disabled={busy}
       onClick={()=>{const next=marks.filter(mark=>mark.id!==active.id);setDraft(next.length===stored.length&&next.every((mark,i)=>mark===stored[i])?null:next);closeComment();}}>Discard mark</button>}
      {onRemoveMark&&savedActive?.canRemoveMark&&<button type="button" disabled={busy||dirty}
       onClick={()=>persist(()=>onRemoveMark(active.id))}>Remove mark</button>}
     </div>
    </>}
   </section>}
  </>,
 };
}
