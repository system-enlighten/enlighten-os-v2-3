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

function Mark({mark,index,active,choose,arrowId}){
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
 return <g data-annotation={mark.kind} className={choose?'spec-mark-selectable':undefined} onPointerDown={choose&&
  (event=>{event.stopPropagation();choose(mark.id);})}>{shape}
  {index!=null&&<g pointerEvents="none"><circle cx={badgeX} cy={badgeY} r="10" fill={common.stroke}/>
   <text x={badgeX} y={badgeY} dy=".35em" textAnchor="middle" fill="#fff" fontFamily="Arial,sans-serif" fontSize="10">{index+1}</text></g>}
 </g>;
}

export function useSpecSheetMarkup({marks:stored=initial,onSave,onDirtyChange}={}){
 const [draft,setDraft]=useState(null),[tool,setTool]=useState(''),[selected,setSelected]=useState('');
 const [preview,setPreview]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const drawing=useRef(null),saving=useRef(false),commentRef=useRef(null);
 const arrowId='spec-arrow-'+useId().replace(/[^\w-]/g,'');
 const marks=draft??stored;
 const dirty=draft!==null;
 useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);

 function start(event){
  if(!onSave||busy||!annotationTools.includes(tool)||event.button!==0||drawing.current)return;
  if(marks.length>=annotationLimit){setError('This sheet has reached the annotation limit.');return;}
  event.preventDefault();
  const first=point(event);
  const mark={id:crypto.randomUUID(),kind:tool,points:[first,first],comment:''};
  drawing.current={id:event.pointerId,mark};
  event.currentTarget.setPointerCapture(event.pointerId);
  setSelected('');setError('');setPreview(mark);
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
  if(large){setDraft([...marks,mark]);setSelected(mark.id);}
 }
 function cancel(){drawing.current=null;setPreview(null);}
 function choose(id){
  setSelected(id);
  if(tool==='comment')requestAnimationFrame(()=>commentRef.current?.focus());
 }
 function changeComment(value){setDraft(marks.map(mark=>mark.id===selected?{...mark,comment:value}:mark));}
 async function save(){
  if(saving.current||!dirty)return;
  saving.current=true;setBusy(true);setError('');
  try{await onSave(marks);setDraft(null);}
  catch(error){setError(error.message||'Could not save annotations.');}
  finally{saving.current=false;setBusy(false);}
 }
 const switchTool=value=>{cancel();setTool(value);setError('');};
 const active=marks.find(mark=>mark.id===selected);
 const editing=Boolean(onSave&&tool);
 const commentMode=tool==='comment'&&!busy;
 return {
  actions:onSave&&<>
   <button type="button" disabled={busy} aria-pressed={editing&&tool!=='comment'}
    onClick={()=>switchTool(editing&&tool!=='comment'?'':'rectangle')}>Annotate</button>
   <button type="button" disabled={busy||!marks.length} aria-pressed={tool==='comment'}
    onClick={()=>{switchTool(tool==='comment'?'':'comment');if(tool!=='comment'&&!active&&marks.length===1)setSelected(marks[0].id);}}>Comment</button>
  </>,
  toolbar:onSave&&(editing||dirty||error)&&<div className="spec-markup-toolbar" aria-label="Sheet annotation controls">
   {editing&&tool!=='comment'&&annotationTools.map(kind=><button type="button" key={kind}
    disabled={busy} aria-pressed={tool===kind} onClick={()=>switchTool(kind)}>{labels[kind]}</button>)}
   {tool==='comment'&&<span>Select a mark on the sheet to add a comment.</span>}
   {editing&&<button type="button" disabled={busy} onClick={()=>switchTool('')}>Done</button>}
   {dirty&&<button type="button" className="spec-sheet-primary-btn" disabled={busy} onClick={save}>{busy?'Saving…':'Save annotations'}</button>}
   {error&&<p role="alert">{error}</p>}
  </div>,
  overlay:(marks.length>0||editing)&&<svg className={`spec-markup-layer${editing&&!busy?' is-editing':''}`}
    viewBox={`0 0 ${sheetWidth} ${sheetHeight}`} aria-hidden="true" onPointerDown={start}
    onPointerMove={extend} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}>
   <defs><marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6"
    orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#bc2834"/></marker></defs>
   {marks.map((mark,index)=><Mark key={mark.id} mark={mark} index={index} active={mark.id===selected}
    choose={commentMode?choose:undefined} arrowId={arrowId}/>)}
   {preview&&<Mark mark={preview} arrowId={arrowId}/>}
  </svg>,
  notes:marks.length>0&&<section className="spec-markup-notes" aria-label="Sheet annotations">
   <h3>Annotations</h3>
   <ol>{marks.map((mark,index)=><li key={mark.id}>
    <button type="button" onClick={()=>choose(mark.id)} aria-pressed={mark.id===selected}>{index+1}. {labels[mark.kind]}</button>
    {mark.comment&&<p>{mark.comment}</p>}
   </li>)}</ol>
   {onSave&&active&&<div className="spec-markup-comment">
    <label>Comment on annotation {marks.indexOf(active)+1}
     <textarea ref={commentRef} rows={2} maxLength={commentLimit} disabled={busy} value={active.comment}
      onChange={event=>changeComment(event.target.value)}/>
    </label>
    <button type="button" disabled={busy} onClick={()=>{setDraft(marks.filter(mark=>mark.id!==active.id));setSelected('');}}>Remove mark</button>
   </div>}
  </section>,
 };
}
