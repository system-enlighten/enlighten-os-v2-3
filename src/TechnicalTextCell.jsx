import React,{useLayoutEffect,useRef,useState} from 'react';
import {appendTextRange,cellTextMarks,cellTextRuns,selectedTextMarks,toggleTextMark,trimFormattedCell} from './technical-cell-format.mjs';

const maxLength=4000;
const markProps=marks=>({
 fontWeight:marks&1?'bold':undefined,
 fontStyle:marks&2?'italic':undefined,
 textDecoration:marks&4?'underline':undefined,
});

export function FormattedCellText({value,ranges}){
 if(!value)return '\u00a0';
 return cellTextRuns(value,ranges).map((run,index)=><span key={index} style={markProps(run.marks)}>{run.text}</span>);
}

function readEditor(element){
 let text='';
 const ranges=[];
 function walk(node,marks){
  if(node.nodeType===Node.TEXT_NODE){
   const start=text.length;
   text+=node.data;
   appendTextRange(ranges,start,text.length,marks);
   return;
  }
  const next=node.dataset?.marks===undefined?marks:Number(node.dataset.marks);
  node.childNodes.forEach(child=>walk(child,next));
 }
 walk(element,0);
 return {text,ranges};
}

function renderEditor(element,text,ranges){
 element.replaceChildren(...cellTextRuns(text,ranges).map(run=>{
  if(!run.marks)return document.createTextNode(run.text);
  const node=document.createElement('span');
  node.dataset.marks=run.marks;
  Object.assign(node.style,markProps(run.marks));
  node.textContent=run.text;
  return node;
 }));
}

function selectionOffsets(element){
 const selection=getSelection();
 if(!selection?.rangeCount)return;
 const range=selection.getRangeAt(0);
 if(!element.contains(range.commonAncestorContainer))return;
 function offset(node,index){
  const prefix=document.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(node,index);
  return prefix.toString().length;
 }
 return [offset(range.startContainer,range.startOffset),offset(range.endContainer,range.endOffset)];
}

function selectOffsets(element,start,end){
 function point(offset){
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
   const node=walker.currentNode;
   if(offset<=node.length)return [node,offset];
   offset-=node.length;
  }
  return [element,element.childNodes.length];
 }
 const range=document.createRange();
 range.setStart(...point(start));
 range.setEnd(...point(end));
 const selection=getSelection();
 selection.removeAllRanges();
 selection.addRange(range);
 return range;
}

export default function TechnicalTextCell({value,label,editable,disabled,onCommit,onOpen,ranges=[],registerEditor}){
 const [editing,setEditing]=useState(false);
 const editor=useRef(null),selection=useRef(null),latest=useRef(null);
 latest.current={value,ranges,onCommit};
 useLayoutEffect(()=>{
  if(!editing)return;
  const element=editor.current;
  renderEditor(element,value,ranges);
  element.focus({preventScroll:true});
  selectOffsets(element,value.length,value.length);
  function trackSelection(){
   const offsets=selectionOffsets(element);
   if(offsets)selection.current=offsets;
   const {ranges:current}=readEditor(element);
   const [start,end]=selection.current||[0,0];
   registerEditor?.(controller,selectedTextMarks(current,start,end),start!==end);
  }
  const controller={
   element,
   finish(commit=true){
    if(commit){
     const current=latest.current;
     const {text,ranges}=readEditor(element);
     const draft=trimFormattedCell(text,ranges);
     if(draft.text!==current.value||JSON.stringify(draft.ranges)!==JSON.stringify(current.ranges))current.onCommit(draft.text,draft.ranges);
    }
    setEditing(false);
   },
   toggle(mark){
    const [start,end]=selectionOffsets(element)||selection.current||[0,0];
    if(start===end)return;
    const draft=readEditor(element);
    renderEditor(element,draft.text,toggleTextMark(draft.text,draft.ranges,start,end,mark));
    element.focus({preventScroll:true});
    selectOffsets(element,start,end);
    trackSelection();
   },
  };
  element.formatController=controller;
  function warn(event){
   const current=latest.current,{text,ranges}=readEditor(element);
   const draft=trimFormattedCell(text,ranges);
   if(draft.text!==current.value||JSON.stringify(draft.ranges)!==JSON.stringify(current.ranges)){
    event.preventDefault();
    event.returnValue='';
   }
  }
  document.addEventListener('selectionchange',trackSelection);
  window.addEventListener('beforeunload',warn);
  trackSelection();
  return ()=>{
   document.removeEventListener('selectionchange',trackSelection);
   window.removeEventListener('beforeunload',warn);
   registerEditor?.(null,0,false,controller);
  };
 },[editing]);

 function insertText(input){
  const element=editor.current;
  const [start,end]=selectionOffsets(element)||[element.textContent.length,element.textContent.length];
  const length=element.textContent.length-(end-start);
  const text=input.replace(/\r\n?/g,'\n').slice(0,Math.max(0,maxLength-length));
  const range=selectOffsets(element,start,end);
  range.deleteContents();
  range.insertNode(document.createTextNode(text));
  selectOffsets(element,start+text.length,start+text.length);
 }

 if(!editable)return <FormattedCellText value={value} ranges={ranges}/>;
 if(editing)return <div ref={editor} role="textbox" aria-label={label} aria-multiline="true"
  className="technical-cell-editor" contentEditable suppressContentEditableWarning
  onBeforeInput={event=>{
   const text=event.data??event.nativeEvent.data;
   if(typeof text!=='string')return;
   const [start,end]=selectionOffsets(editor.current)||[0,0];
   if(editor.current.textContent.length-(end-start)+text.length>maxLength)event.preventDefault();
  }}
  onPaste={event=>{event.preventDefault();insertText(event.clipboardData.getData('text/plain'));}}
  onDrop={event=>event.preventDefault()}
  onBlur={event=>{
   if(!event.relatedTarget?.closest('[data-technical-format-toolbar]'))editor.current.formatController.finish();
  }}
  onKeyDown={event=>{
   if(event.nativeEvent.isComposing)return;
   const controller=editor.current.formatController;
   if(event.key==='Escape'){event.preventDefault();controller.finish(false);return;}
   if(event.key==='F10'&&event.altKey){event.preventDefault();document.querySelector('[data-technical-format-toolbar] button:not(:disabled)')?.focus();return;}
   if(event.key==='Enter'){
    event.preventDefault();
    if(event.metaKey||event.ctrlKey||event.shiftKey)insertText('\n');
    else event.currentTarget.blur();
   }
   if(event.metaKey||event.ctrlKey){
    const mark=cellTextMarks.find(([, ,key])=>key===event.key.toLowerCase());
    if(mark){event.preventDefault();controller.toggle(mark[1]);}
   }
  }}/>;
 return <button type="button" aria-label={`Edit ${label}`} title="Click to edit" disabled={disabled} className="technical-cell-display"
  onClick={()=>onOpen?onOpen():setEditing(true)}><FormattedCellText value={value} ranges={ranges}/></button>;
}
