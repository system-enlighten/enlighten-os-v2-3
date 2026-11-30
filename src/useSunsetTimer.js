import {useEffect,useState} from 'react';
import {sunsetTimer} from './sunset-timer.mjs';
export function useSunsetTimer(userId,request){
 const [snapshot,setSnapshot]=useState(null),[clock,setClock]=useState(Date.now());
 useEffect(()=>{
  setSnapshot(null);if(!userId)return;
  let live=true,sequence=0;
  const refresh=async()=>{const id=++sequence;try{const data=await request('getStudioDay',{},'POST',60000);if(live&&id===sequence){setSnapshot({userId,data});setClock(Date.now());}}catch{if(live&&id===sequence)setSnapshot(null);}};
  refresh();
  const poll=setInterval(refresh,60000),tick=setInterval(()=>setClock(Date.now()),15000);
  const changed=()=>{setSnapshot(null);refresh();};
  window.addEventListener('enlighten-timer-change',changed);
  window.addEventListener('focus',refresh);
  return()=>{live=false;clearInterval(poll);clearInterval(tick);window.removeEventListener('enlighten-timer-change',changed);window.removeEventListener('focus',refresh);};
 },[userId,request]);
 return snapshot?.userId===userId?sunsetTimer(snapshot.data,clock):null;
}
