import './AssistantLayout.css';
import React,{useEffect,useRef,useState} from 'react';
import AssistantWork from './AssistantWork.jsx';
import AssistantAccounts from './AssistantAccounts.jsx';
import AssistantChat from './AssistantChat.jsx';

function AgentAssistant({request,name}){
 const host=useRef(null);
 useEffect(()=>{
  let active=true,dispose;
  const path='/enlighten-assistant.mjs';
  import(/* @vite-ignore */ path).then(({mountAssistant})=>{
   if(active)dispose=mountAssistant(host.current,(action,payload)=>request(action,payload,'POST',130000),name);
  }).catch(()=>{if(active)host.current.textContent='Unable to load the assistant. Reopen to retry.'});
  return ()=>{active=false;dispose?.()};
 },[request]);
 return <div ref={host}/>;
}
const modes={'agents':'Agent reports & chat','chat':'Private chat','accounts':'Accounts entry','mom':'Meeting minutes','time':'Time entry','meeting':'Meeting agenda','visit':'Site visit brief','email':'Email follow-up','whatsapp':'WhatsApp follow-up'};
export function assistantDraft(kind,words,context){
 const text=words.trim(),heading=[context.project,context.task].filter(Boolean).join(' · ');
 const hours=text.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/i);
 const mins=text.match(/\b(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/i);
 const time=(Number(hours?.[1]||0)+Number(mins?.[1]||0)/60).toFixed(2);
 if(kind==='time')return {body:text,hours:Number(time)>0?time:''};
 if(kind==='email'||kind==='whatsapp')return {body:['Hello,',heading,text,'Thank you.'].filter(Boolean).join('\n\n')};
 return {body:[modes[kind],heading,text].filter(Boolean).join('\n\n')};
}
export default function ExecutiveAssistant({profileApi,workUser,workProjects,workRequest,userId,project,task,onApply,sections=[],onNavigate,theme:T,buttonStyle,inputStyle,fallbackName='assistant'}){
 const staffAccounts=Boolean(workRequest&&workUser?.userId&&/^(admin|user)$/i.test(workUser.appAccess));
 const [open,setOpen]=useState(false),[kind,setKind]=useState(staffAccounts?'accounts':'mom'),[words,setWords]=useState(''),[draft,setDraft]=useState(null),[listening,setListening]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{if(!open||!workRequest||document.getElementById('enlighten-google-login'))return;const script=document.createElement('script');script.id='enlighten-google-login';script.src='https://accounts.google.com/gsi/client';script.async=true;document.head.appendChild(script);},[open,workRequest]);
 const draftMode=kind!=='agents'&&kind!=='accounts'&&kind!=='chat';
 const nameKey=userId?'enlighten-assistant-name:'+userId:'';
 const readName=()=>{try{return nameKey?localStorage.getItem(nameKey)||'':'';}catch{return '';}};
 const [name,setName]=useState(readName),[nameDraft,setNameDraft]=useState(readName);
 useEffect(()=>{const sync=()=>{const next=readName();setName(next);setNameDraft(next);};sync();window.addEventListener('enlighten-assistant-name',sync);return()=>window.removeEventListener('enlighten-assistant-name',sync);},[nameKey]);
 const profileRequest=workRequest||profileApi;
 const [profileBusy,setProfileBusy]=useState(false);
 useEffect(()=>{if(!nameKey||!profileRequest)return;let live=true;
  profileRequest('assistantProfile',{action:'read'},'POST').then(async r=>{
   if(!live)return;
   const existing=readName();
   const saved=r.name||(existing?(await profileRequest('assistantProfile',{action:'save',name:existing},'POST')).name:'');
   if(!live||!saved)return;
   try{localStorage.setItem(nameKey,saved);}catch{}
   setName(saved);setNameDraft(saved);
  }).catch(()=>{});return()=>{live=false;};
 },[nameKey,profileRequest]);
 const saveName=async()=>{const next=nameDraft.trim();if(!next||profileBusy)return;setProfileBusy(true);
  try{const saved=profileRequest?(await profileRequest('assistantProfile',{action:'save',name:next},'POST')).name:next;
   try{localStorage.setItem(nameKey,saved);}catch{}
   setName(saved);setNameDraft(saved);setMessage('Assistant name saved.');
  }catch(e){setMessage(e.message||'Could not save assistant name.');}finally{setProfileBusy(false);}
 };
 const recentKey=userId?'enlighten-assistant-recents:'+userId:'';
 const [recents,setRecents]=useState([]),[interim,setInterim]=useState(''),[recentId,setRecentId]=useState(null);
 const readRecents=()=>{try{const values=JSON.parse(localStorage.getItem(recentKey)||'[]');return Array.isArray(values)?values:[];}catch{return [];}};
 useEffect(()=>{setRecents(recentKey?readRecents():[]);setRecentId(null);},[recentKey,open]);
 const saveRecent=()=>{
  if(!recentKey||!draft)return;
  const id=recentId||crypto.randomUUID();
  const item={id,kind,words:words.slice(0,12000),draft:{...draft,body:draft.body.slice(0,12000)},project,task,at:new Date().toISOString()};
  const next=[item,...readRecents().filter(r=>r.id!==id)].slice(0,20);
  try{localStorage.setItem(recentKey,JSON.stringify(next));setRecents(next);setRecentId(id);setMessage('Saved to Recents.');}catch{setMessage('Could not save to Recents.');}
 };
 const removeRecent=id=>{const next=readRecents().filter(r=>r.id!==id);try{localStorage.setItem(recentKey,JSON.stringify(next));setRecents(next);if(recentId===id)setRecentId(null);}catch{setMessage('Could not remove this recent draft.');}};
 const ref=useRef(null),dialog=useRef(null);
 useEffect(()=>()=>{const r=ref.current;if(r){r.onend=null;r.onerror=null;r.onresult=null;r.abort();}window.speechSynthesis?.cancel();},[]);
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 const start=()=>{
  if(listening){ref.current?.stop();return;}
  if(!Recognition)return;
  setMessage('');
  const r=new Recognition();ref.current=r;r.lang='en-IN';r.interimResults=true;
  r.onresult=e=>{const results=Array.from(e.results).slice(e.resultIndex);const phrase=results.filter(x=>x.isFinal).map(x=>x[0].transcript).join(' ');setInterim(Array.from(e.results).filter(x=>!x.isFinal).map(x=>x[0].transcript).join(' '));if(phrase)setWords(value=>[value,phrase].filter(Boolean).join(' '));};
  r.onerror=()=>{setMessage('Voice input wasn’t available. Try again or type your notes.');setListening(false);};
  r.onend=()=>{setListening(false);setInterim('');};
  try{r.start();setListening(true);}catch{setMessage('Could not start voice input. You can type instead.');}
 };
 const close=()=>{ref.current?.abort();window.speechSynthesis?.cancel();setOpen(false);};
 return <><button type="button" style={buttonStyle} onClick={()=>{setOpen(true);setMessage('');}}>Talk to {name||fallbackName}</button>{open&&<div style={{position:'fixed',inset:0,zIndex:16000,background:'#08192d77',display:'grid',placeItems:'center',padding:16}}><section className="assistant-dialog-layout" ref={dialog} role="dialog" aria-modal="true" aria-label="Executive assistant" onKeyDown={e=>{if(e.key==='Escape')close();}} style={{width:'min(620px,100%)',maxHeight:'90vh',overflow:'auto',background:T.paper,padding:'clamp(18px, 4vw, 28px)',boxSizing:'border-box'}}>
 <h2>{name||'Executive assistant'}</h2><details style={{margin:'8px 0 14px'}}><summary style={{cursor:'pointer',fontWeight:600}}>Learn more</summary><p>Your assistant helps with tasks, time, and project communication.</p><ul><li><strong>Tasks and timesheets:</strong> Find or create work, start, pause, resume, or stop a timer, and sync saved sessions to Google Calendar from Home.</li><li><strong>Meetings and site visits:</strong> Draft agendas, prepare visit briefs, and capture meeting minutes for review. Direct scheduling from this dialog is planned.</li><li><strong>Private chat:</strong> Continue a conversation saved to your account. Choose a task to reopen its discussion.</li><li><strong>Communication:</strong> Draft and edit email and WhatsApp follow-ups. Sending from this dialog is planned.</li><li><strong>Workspace:</strong> Open available sections and save drafts to Recents.</li><li><strong>Accounts entries:</strong> Say what was paid or received for Enlighten or Retina, attach the bill photo, and confirm. Accounts gets a task to check it, and you get a task to collect any missing bill.</li></ul><h3>Example: Log work with Susie</h3><ol>
<li><strong>Say what you’re doing.</strong> Try “Susie, I’m working on the system right now,” then click Review voice action. If there’s a matching open task, select it. Otherwise, choose a project and create “Work on enLIGHTen OS.”</li>
<li><strong>Confirm and start.</strong> Choose Start timer or Create task and start. The task moves to In progress without calendar alignment. If another timer is running, pause or stop it before switching.</li>
<li><strong>Stop and save.</strong> Say “Susie, stop logging,” or type it, then review and confirm with Stop and save time. Stopping leaves the task open. Paused time is excluded from logged work.</li>
<li><strong>Review and sync.</strong> The dialog shows how much time was saved, for example, “Saved 42 min to your work log.” Click Sync work to Google Calendar to add the recorded sessions. If sync fails, the work log stays saved and you can retry without adding another work log entry.</li>
</ol><p>Automatic timer switching, spoken confirmations, and automatic calendar sync are planned.</p></details>{nameKey&&!name&&<div className="assistant-name-setup"><label>Assistant name <input style={inputStyle} maxLength={32} placeholder="e.g. Susie" value={nameDraft} onChange={e=>setNameDraft(e.target.value)}/></label><button type="button" style={buttonStyle} disabled={profileBusy||!nameDraft.trim()} onClick={saveName}>Save name</button></div>}{(project||task)&&<p>{[project,task].filter(Boolean).join(' · ')}</p>}{draftMode&&<p>Dictate or type your notes, then review the draft. Voice input uses your browser’s speech service.</p>}
 <label className="assistant-field">Assistant mode <select autoFocus style={inputStyle} value={kind} onChange={e=>{ref.current?.abort();setKind(e.target.value);setDraft(null);}}>{Object.entries(modes).filter(([k])=>!['agents','accounts','chat'].includes(k)||staffAccounts).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {draftMode&&(Recognition?<button type="button" aria-pressed={listening} aria-label={listening?'Stop voice input':'Start voice input'} title={listening?'Stop listening':'Start voice input'} style={{width:46,height:46,margin:'10px 0',border:0,borderRadius:'50%',background:listening?T.redline:T.navy,color:'#fff',display:'inline-grid',placeItems:'center',cursor:'pointer'}} onClick={start}>{listening?<span aria-hidden="true">■</span>:<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 11v2m4-5v8m5-12v16m5-12v8m4-5v2"/></svg>}</button>:<p>Voice input is unavailable in this browser. Type below.</p>)}
 {draftMode&&<><label className="assistant-field">Transcript<textarea style={{...inputStyle,minHeight:90}} value={words} onChange={e=>setWords(e.target.value)}/></label>{listening&&<p role="status">{interim||"Listening…"}</p>}</>}
 {kind==='agents'&&staffAccounts&&<AgentAssistant key={userId} request={workRequest} name={name}/>}
 {kind==='chat'&&staffAccounts&&<AssistantChat key={userId} request={workRequest} assistantName={name||'your assistant'}/>}
 {kind==='accounts'&&staffAccounts&&<AssistantAccounts key={userId} request={workRequest} assistantName={name||'Assistant'} buttonStyle={buttonStyle} inputStyle={inputStyle}/>}
 {draftMode&&workRequest&&workUser?.userId&&/^(admin|user)$/i.test(workUser.appAccess)&&<AssistantWork words={words} request={workRequest} projects={workProjects} user={workUser} buttonStyle={buttonStyle} inputStyle={inputStyle}/>}
 {draftMode&&<button type="button" style={buttonStyle} disabled={!words.trim()||listening} onClick={()=>setDraft(assistantDraft(kind,words,{project,task}))}>Prepare draft</button>}
 {draft&&draftMode&&<><label style={{display:'block'}}>Editable draft<textarea style={{...inputStyle,minHeight:110}} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label>
 {kind==='time'&&<label>Hours <input type="number" min=".01" step=".01" style={inputStyle} value={draft.hours} onChange={e=>setDraft({...draft,hours:e.target.value})}/></label>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" style={buttonStyle} disabled={!draft.body.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(draft.body);setMessage('Draft copied.');}catch{setMessage('Select the draft text to copy it.');}}}>Copy draft</button>
 {window.speechSynthesis&&<button type="button" style={buttonStyle} onClick={()=>{window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(draft.body));}}>Read draft aloud</button>}
 {onApply&&['time','mom'].includes(kind)&&<button type="button" style={buttonStyle} disabled={kind==='time'&&!(Number(draft.hours)>0)} onClick={()=>{onApply(draft,kind);close();}}>Use in task form</button>}</div></>}
 {draft&&draftMode&&recentKey&&<button type="button" style={buttonStyle} onClick={saveRecent}>Save to Recents</button>}
 {draftMode&&recentKey&&<details><summary>Recents ({recents.length})</summary>{recents.length?recents.map(r=><div key={r.id} style={{display:'flex',gap:8,margin:'6px 0'}}><button type="button" style={buttonStyle} disabled={listening} onClick={()=>{setKind(r.kind);setWords(r.words);setDraft(r.draft);setRecentId(r.id);setMessage('Opened saved draft'+(r.task?' from '+r.task:'')+'.');}}>{modes[r.kind]} · {r.task||r.project||String(r.words).slice(0,32)}</button><button type="button" style={buttonStyle} onClick={()=>removeRecent(r.id)}>Remove</button></div>):<p>Save a draft to find it here later.</p>}</details>}
 {onNavigate&&sections.length>0&&<details><summary>Open workspace</summary><div style={{display:'flex',gap:8,flexWrap:'wrap',padding:'8px 0'}}>{sections.map(section=><button type="button" key={section.id} style={buttonStyle} onClick={()=>{close();onNavigate(section.id);}}>{section.label}</button>)}</div></details>}
 {message&&<p role="status">{message}</p>}<button type="button" style={buttonStyle} onClick={close}>Close</button>
 </section></div>}</>;
}
