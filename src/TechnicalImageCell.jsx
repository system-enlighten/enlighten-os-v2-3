import React,{useEffect,useRef,useState} from 'react';
import {frameValues,reframeImage} from './technical-image-framing.mjs';

const point=event=>({x:event.clientX,y:event.clientY});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

export default function TechnicalImageCell({media,label,onPick,onCommit,renderImage}){
 const button=useRef(null),draft=useRef(null),latest=useRef({media,onCommit});
 const pointers=useRef(new Map()),gesture=useRef(null),nativePinch=useRef(null),wheelTimer=useRef(null);
 const blockClick=useRef(false);
 const [preview,setPreview]=useState(null),[dragging,setDragging]=useState(false);
 latest.current={media,onCommit};

 function geometry(){
  const node=button.current,image=node?.querySelector('img');
  if(!image?.naturalWidth||!image.naturalHeight)return null;
  const frame=node.getBoundingClientRect();
  if(!frame.width||!frame.height)return null;
  return {frame,image:{width:image.naturalWidth,height:image.naturalHeight}};
 }

 function adjust(from,to,scale=1){
  const shape=geometry();
  if(!shape)return false;
  const {frame,image}=shape;
  const local=p=>({x:p.x-frame.left,y:p.y-frame.top});
  const next=reframeImage(draft.current||latest.current.media,frame,image,local(from),local(to),scale);
  draft.current=next;
  setPreview(next);
  return true;
 }

 function commit(){
  clearTimeout(wheelTimer.current);
  if(!draft.current)return;
  const previous=frameValues(latest.current.media),next=draft.current;
  draft.current=null;
  setPreview(null);
  if(Object.keys(next).some(key=>Math.abs(next[key]-previous[key])>0.001))latest.current.onCommit(next);
 }

 useEffect(()=>{
  const node=button.current;
  const wheel=event=>{
   if(!event.ctrlKey||nativePinch.current!==null||!geometry())return;
   event.preventDefault();
   const anchor=point(event);
   const unit=event.deltaMode===1?16:event.deltaMode===2?node.clientHeight:1;
   adjust(anchor,anchor,Math.exp(-event.deltaY*unit*.008));
   clearTimeout(wheelTimer.current);
   wheelTimer.current=setTimeout(commit,160);
  };
  // Safari exposes a separate trackpad pinch gesture.
  const start=event=>{if(geometry()){event.preventDefault();nativePinch.current=1;}};
  const change=event=>{
   if(nativePinch.current===null||!event.scale)return;
   event.preventDefault();
   const frame=node.getBoundingClientRect();
   const anchor=Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)?point(event):
    {x:frame.left+frame.width/2,y:frame.top+frame.height/2};
   adjust(anchor,anchor,event.scale/nativePinch.current);
   nativePinch.current=event.scale;
  };
  const end=event=>{
   if(nativePinch.current===null)return;
   event.preventDefault();nativePinch.current=null;commit();
  };
  const listeners=[['wheel',wheel],['gesturestart',start],['gesturechange',change],['gestureend',end]];
  for(const [type,handler] of listeners)node.addEventListener(type,handler,{passive:false});
  return ()=>{
   for(const [type,handler] of listeners)node.removeEventListener(type,handler);
   clearTimeout(wheelTimer.current);
  };
 },[]);

 function start(event){
  if(event.button!==0||!geometry())return;
  if(pointers.current.size===0){
   blockClick.current=false;
   gesture.current={origin:point(event),moved:false};
  }
  pointers.current.set(event.pointerId,point(event));
  event.currentTarget.setPointerCapture(event.pointerId);
  if(pointers.current.size>1){
   blockClick.current=true;
   gesture.current.moved=true;
   setDragging(true);
  }
 }

 function move(event){
  if(!pointers.current.has(event.pointerId))return;
  const before=[...pointers.current.values()],position=point(event);
  pointers.current.set(event.pointerId,position);
  const after=[...pointers.current.values()];
  if(after.length>1){
   const oldDistance=distance(before[0],before[1]);
   if(oldDistance>0)adjust(midpoint(before[0],before[1]),midpoint(after[0],after[1]),distance(after[0],after[1])/oldDistance);
  }else{
   if(!gesture.current.moved&&distance(gesture.current.origin,position)<4)return;
   adjust(gesture.current.moved?before[0]:gesture.current.origin,position);
   gesture.current.moved=true;
   blockClick.current=true;
   setDragging(true);
  }
 }

 function end(event){
  if(!pointers.current.delete(event.pointerId)||pointers.current.size)return;
  gesture.current=null;setDragging(false);commit();
 }

 function keyDown(event){
  if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  const shape=geometry();
  if(!shape)return;
  const directions={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};
  const direction=directions[event.key];
  const scale=event.key==='+'||event.key==='='?1.15:event.key==='-'?1/1.15:1;
  if(!direction&&scale===1)return;
  event.preventDefault();
  const anchor={x:shape.frame.left+shape.frame.width/2,y:shape.frame.top+shape.frame.height/2};
  adjust(anchor,{x:anchor.x+(direction?.[0]||0),y:anchor.y+(direction?.[1]||0)},scale);
  commit();
 }

 return <button type="button" ref={button} className="technical-image-cell"
  aria-label={label} aria-description="Pinch or use plus and minus to zoom. Drag or use arrow keys to move the image."
  title="Pinch to zoom · Drag to reframe · Click to choose an image" data-dragging={dragging}
  onClick={event=>{if(!blockClick.current||event.detail===0)onPick();blockClick.current=false;}}
  onDragStart={event=>event.preventDefault()} onKeyDown={keyDown}
  onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
  {renderImage(preview?{...media,...preview}:media)}
 </button>;
}
