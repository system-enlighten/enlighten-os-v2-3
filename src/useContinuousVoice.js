import {useEffect,useRef,useState} from 'react';

// Hands-free voice input, built on the lessons from the Spine Companion voice loop:
// - continuous recognition with interim results keeps the mic open through natural pauses;
// - Chrome still ends sessions on its own (silence, about a minute of talking, network blips), so a new
//   session starts only after the old one has fired `end`, and our own stops are labelled so they are
//   never mistaken for failures;
// - we decide when the speaker has finished a sentence (a short pause), then hand over the words;
// - real failures back off and give up after a few tries; permission errors are never retried in a loop.
const fatal=new Set(['not-allowed','service-not-allowed','audio-capture','language-not-supported']);
const messages={'not-allowed':'Microphone access is blocked. Allow it from the icon at the left of the address bar.',
 'service-not-allowed':'This browser does not allow speech recognition here.','audio-capture':'No microphone was found.',
 'language-not-supported':'Speech recognition does not support this language here.',network:'The speech service could not be reached. Check the connection and tap the mic again.'};

export function useContinuousVoice({onUtterance,lang='en-IN',pauseMs=1600}){
 const Recognition=typeof window!=='undefined'&&(window.SpeechRecognition||window.webkitSpeechRecognition);
 const [active,setActive]=useState(false),[interim,setInterim]=useState(''),[error,setError]=useState('');
 const wanted=useRef(false),rec=useRef(null),buffer=useRef(''),timer=useRef(0),failures=useRef(0),restartTimer=useRef(0);
 const emit=useRef(onUtterance);emit.current=onUtterance;

 const flush=()=>{clearTimeout(timer.current);const words=buffer.current.trim();buffer.current='';setInterim('');if(words)emit.current?.(words);};
 const session=()=>{
  if(!Recognition||!wanted.current||rec.current)return;
  const r=new Recognition();rec.current=r;
  r.lang=lang;r.continuous=true;r.interimResults=true;r.maxAlternatives=1;
  let err='',heard=false;const began=Date.now();
  r.onresult=e=>{
   heard=true;failures.current=0;let live='';
   for(let i=e.resultIndex;i<e.results.length;i++){const t=e.results[i][0].transcript;if(e.results[i].isFinal)buffer.current=(buffer.current+' '+t).trim();else live+=t;}
   setInterim((buffer.current+' '+live).trim());
   clearTimeout(timer.current);timer.current=setTimeout(()=>{if(buffer.current)flush();},pauseMs);
  };
  r.onerror=e=>{err=e.error||'unknown';};
  r.onend=()=>{
   rec.current=null;
   if(r._intent||!wanted.current)return;
   if(fatal.has(err)){wanted.current=false;setActive(false);setError(messages[err]);flush();return;}
   const quick=Date.now()-began<1000&&!heard;
   if(err==='network'||quick||(err&&!['no-speech','aborted'].includes(err)))failures.current++;
   if(failures.current>=6){wanted.current=false;setActive(false);setError(messages.network);flush();return;}
   const wait=failures.current?Math.min(4000,400*2**(failures.current-1)):150;
   restartTimer.current=setTimeout(session,wait);
  };
  try{r.start();}catch{rec.current=null;restartTimer.current=setTimeout(session,500);}
 };
 const halt=intent=>{clearTimeout(restartTimer.current);const r=rec.current;if(r){r._intent=intent;try{r.abort();}catch{}}rec.current=null;};
 const start=()=>{if(!Recognition)return;setError('');failures.current=0;wanted.current=true;setActive(true);session();};
 const stop=()=>{wanted.current=false;setActive(false);halt('stop');flush();};

 useEffect(()=>{
  const visible=()=>{if(!wanted.current)return;if(document.hidden){halt('hidden');flush();}else session();};
  document.addEventListener('visibilitychange',visible);
  return()=>{document.removeEventListener('visibilitychange',visible);wanted.current=false;halt('unmount');clearTimeout(timer.current);};
 },[]);
 return {supported:Boolean(Recognition),active,interim,error,start,stop,toggle:()=>(wanted.current?stop():start())};
}
