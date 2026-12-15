import React,{useEffect,useRef,useState} from 'react';
import {useContinuousVoice} from './useContinuousVoice.js';
import './AssistantAccounts.css';

export function ConversationLog({turns,older,onOlder,busy}){
 const log=useRef(null),atEnd=useRef(true);
 useEffect(()=>{
  if(atEnd.current&&log.current)log.current.scrollTop=log.current.scrollHeight;
 },[turns]);
 return <div className="aa-log" ref={log} role="log" aria-label="Conversation" onScroll={e=>{
  const el=e.currentTarget;
  atEnd.current=el.scrollHeight-el.scrollTop-el.clientHeight<12;
 }}>
  {older&&<button type="button" className="aa-link" disabled={busy} onClick={onOlder}>Load earlier messages</button>}
  {turns.map(turn=><React.Fragment key={turn.id}>
   <p className="me">{turn.message}</p>
   <p>{turn.reply}</p>
  </React.Fragment>)}
 </div>;
}

export default function AssistantChat({request,assistantName}){
 const [tasks,setTasks]=useState([]),[topic,setTopic]=useState('');
 const [turns,setTurns]=useState([]),[older,setOlder]=useState(null),[message,setMessage]=useState('');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const pending=useRef(null);
 const call=(action,params)=>request('assistantChat',{action,...params},'POST',110000);
 const task=topic?tasks.find(item=>JSON.stringify([item.projectId,item.id])===topic):undefined;

 useEffect(()=>{
  let live=true;
  call('tasks').then(result=>{if(live)setTasks(result.tasks);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false;};
 },[request]);

 useEffect(()=>{
  let live=true;
  setLoading(true);setTurns([]);setOlder(null);
  call('history',{task}).then(result=>{
   if(live){setTurns(result.turns);setOlder(result.older);}
  }).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[request,topic]);

 async function loadEarlier(){
  setBusy(true);setError('');
  try{
   const result=await call('history',{task,before:older});
   setTurns(current=>[...result.turns,...current]);setOlder(result.older);
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }

 const voice=useContinuousVoice({onUtterance:words=>setMessage(current=>[current,words].filter(Boolean).join(' ').slice(0,4000))});

 async function send(e){
  e.preventDefault();
  if(loading||busy||!message.trim())return;
  const body=message.trim();
  if(pending.current?.message!==body||pending.current?.topic!==topic){
   pending.current={message:body,topic,requestId:crypto.randomUUID()};
  }
  setBusy(true);setError('');
  try{
   const {turn}=await call('send',{task,message:body,requestId:pending.current.requestId});
   setTurns(current=>current.some(item=>item.id===turn.id)?current:[...current,turn]);
   pending.current=null;setMessage('');
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }

 return <section className="aa" aria-label="Private assistant chat">
  <label className="assistant-field">Conversation
   <select value={topic} disabled={busy} onChange={e=>{setTopic(e.target.value);setMessage('');setError('');}}>
    <option value="">General chat</option>
    {tasks.map(task=>{
     const id=JSON.stringify([task.projectId,task.id]);
     return <option key={id} value={id}>{[task.title,task.project,task.status].filter(Boolean).join(' · ')}</option>;
    })}
   </select>
  </label>
  <ConversationLog key={topic} turns={turns} older={older} onOlder={loadEarlier} busy={busy}/>
  {loading&&<p role="status">Loading conversation…</p>}
  {error&&<p className="aa-alert" role="alert">{error}</p>}
  {voice.error&&<p className="aa-alert" role="alert">{voice.error}</p>}
  <form className="aa-type" onSubmit={send}>
   <input aria-label={'Message '+assistantName} placeholder={'Message '+assistantName} value={message}
     maxLength={4000} onChange={e=>setMessage(e.target.value)} disabled={busy}/>
   {voice.supported&&<button type="button" aria-pressed={voice.active} onClick={voice.toggle}>{voice.active?'Stop mic':'Dictate'}</button>}
   <button type="submit" disabled={!message.trim()||busy||loading||voice.active}>{busy?'Working…':'Send'}</button>
  </form>
  {voice.active&&<p role="status">{voice.interim||'Listening…'}</p>}
 </section>;
}
