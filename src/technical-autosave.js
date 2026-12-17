import {useEffect,useRef,useState} from 'react';
import {createTechnicalAutosaveQueue} from './technical-autosave-queue.mjs';

const editors=new Set();

export async function finishTechnicalEdits(){
 const results=await Promise.all([...editors].map(editor=>editor()));
 return results.every(Boolean);
}

export function useTechnicalAutosave({dirty,ready,change,save,delay=450}){
 const [failed,setFailed]=useState(false);
 const latest=useRef(null),queueRef=useRef(null);
 latest.current={dirty,ready,change,save};
 if(!queueRef.current)queueRef.current=createTechnicalAutosaveQueue(()=>latest.current,setFailed);
 const queue=queueRef.current;

 useEffect(()=>{
  const warn=event=>{
   if(queue.pending()){
    event.preventDefault();
    event.returnValue='';
   }
  };
  editors.add(queue.finish);
  window.addEventListener('beforeunload',warn);
  return()=>{
   editors.delete(queue.finish);
   window.removeEventListener('beforeunload',warn);
  };
 },[queue]);

 useEffect(()=>{
  if(!dirty){setFailed(false);return;}
  if(!ready)return;
  const timer=setTimeout(()=>{void queue.flush()},delay);
  return()=>clearTimeout(timer);
 },[dirty,ready,change,delay,queue]);

 return {failed,retry:()=>queue.flush(true)};
}
