import {useEffect,useState} from 'react';
import {sunsetTimer} from './sunset-timer.mjs';
export function useSunsetTimer(userId,request){
 const [snapshot,setSnapshot]=useState(null),[clock,setClock]=useState(Date.now());
 useEffect(()=>{
  setSnapshot(null);if(!userId)return;
  let live=true,sequence=0;
  const refresh=async()=>{const id=++sequence;try{let data=await request('getStudioDay',{},'POST',60000);
   if(data?.checkIn&&!data.checkOut&&!data.breakStart&&typeof data.timerRunning!=='boolean'){
    const rows=await request('getWIH',{includeCompleted:true,fastRead:true,homeDeadlines:true},'GET',60000);
    if(Array.isArray(rows)){
     const own=rows.filter(row=>String(row.assigneeUserId||row.task?.assigneeUserId||'')===String(userId));
     const running=own.some(row=>/in.?progress|running/i.test(row.status||row.task?.status||''));
     const last=Math.max(Date.parse(data.checkIn)||0,...own.flatMap(row=>[row.lastPauseAt,row.stopAt]).map(v=>Date.parse(v)||0));
     data={...data,timerRunning:running,idleSince:last?new Date(last).toISOString():''};
    }
   }
   if(live&&id===sequence){setSnapshot({userId,data});setClock(Date.now());}}catch{if(live&&id===sequence)setSnapshot(null);}};
  refresh();
  const poll=setInterval(refresh,60000),tick=setInterval(()=>setClock(Date.now()),15000);
  const changed=()=>{setSnapshot(null);refresh();};
  window.addEventListener('enlighten-timer-change',changed);
  window.addEventListener('focus',refresh);
  return()=>{live=false;clearInterval(poll);clearInterval(tick);window.removeEventListener('enlighten-timer-change',changed);window.removeEventListener('focus',refresh);};
 },[userId,request]);
 return snapshot?.userId===userId?sunsetTimer(snapshot.data,clock):null;
}
