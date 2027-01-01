import {projectSearch} from './assistant-project.mjs';
const routes=[
 ['research',/research|find (?:new )?(?:prospects|architects|hotels)|competitors/i],
 ['content',/case stud|social post|content agent/i],
 ['archive',/archive|missing concepts?|concept files/i],
 ['sales',/sales|enquir|proposal|negotiation/i],
 ['accounts',/account|invoice|payment|collections?|outstanding|receivable|बकाया/i],
 ['relationships',/dormant|relationship|follow.up|priyanka/i],
 ['directory',/directory|database|missing contact/i],
 ['coordinator',/drawing|deadline|approval|overdue|site visit|meeting action|project coordinator/i],
 ['management',/briefing|priorit|management|summary|overview|today|payroll|आज/i]
];
export function suggest(words,ids){
 return routes.find(([id,re])=>ids.includes(id)&&re.test(words))?.[0]||'';
}
export function mountAssistant(root,request,initialName){
 const panel=document.createElement('div');root.replaceChildren(panel);
 panel.innerHTML=`<style>
 .ea{display:grid;gap:12px;font:14px/1.5 Inter,system-ui;color:#132237;min-width:0}
 .ea :is(input,button,select,textarea){font:inherit;min-width:0;max-width:100%;padding:10px;border:1px solid #bfc8ce;background:white;color:#163961;box-sizing:border-box;border-radius:6px}
 .ea :is(input,select,textarea){width:100%;font-size:16px}
 .ea button{cursor:pointer}.ea button:disabled{opacity:.5}.ea .primary{background:#122a4d;color:white}
 .ea details{padding:9px 0;border-bottom:1px solid #ddd6c8}.ea summary{cursor:pointer;font-weight:600}.ea .ea-results{max-height:44dvh;overflow:auto;overflow-wrap:anywhere}.ea .ea-results button{margin:6px 0}.ea .ea-team button{width:100%;text-align:left;margin-top:6px}.ea .ea-team small{display:block;font-weight:400}.ea .ea-team [aria-pressed=true]{background:#e6eef4;border-color:#1d4e89}.ea .ea-team{max-height:38dvh;overflow:auto}
 .ea .actions{display:flex;gap:6px;flex-wrap:wrap}.ea .answer{white-space:pre-wrap;overflow-wrap:anywhere;max-height:40dvh;overflow:auto}
 .ea .answer p{background:#f4f1e8;padding:12px;margin:6px 0}.ea small{color:#455869}
 </style>
 <details><summary>Assistant settings</summary><label>Assistant name<input maxlength="32"></label><button type="button">Save name</button></details>
 <strong aria-live="polite">Connecting…</strong>
 <details class="team-panel"><summary>My AI team</summary><div class="ea-team"></div></details>
 <details class="project-panel"><summary>Find tasks and drawings</summary><p>Check status, open drawings, create review tasks or complete your own work.</p><div class="project-tools"></div></details>
 <div class="answer" role="log"></div>
 <label>Ask or dictate<textarea rows="3" maxlength="4000" placeholder="What needs my attention today?"></textarea></label>
 <section class="drawing-review" style="border-left:3px solid #80cdd7;padding:10px;background:#f5f7fa;overflow-wrap:anywhere">
 <small style="display:block;margin-bottom:8px">Attach a drawing from the project’s Google Drive Output folder. Review sends your instruction to OpenAI. Changes need one confirmation.</small>
 <button type="button" class="primary">Review drawing instruction</button>
 <div aria-live="polite"></div></section>
 <select aria-label="Use agent"><option value="">Suggest an agent</option></select>
 <small class="hint"></small>
 <div class="actions"><button type="button">Dictate</button><button type="button" class="primary">Run</button><button type="button">Ask about report</button><button type="button">Private chat</button></div>
 <div role="status"></div>
 <details class="recent"><summary>Recent reports</summary><p>Reopen a saved result and ask a follow-up question. Run the agent again for current information.</p><select aria-label="Recent reports"><option value="">Choose a saved report</option></select></details>`;
 panel.className='ea';
 const el=s=>panel.querySelector(s),[agent,history]=panel.querySelectorAll('select'),[rename,mic,run,ask,chat]=panel.querySelectorAll('button:not(.drawing-review button)');
 const name=el('input'),words=el('textarea'),answer=el('.answer'),status=el('[role=status]'),hint=el('small');
 const review=el('.drawing-review button'),preview=el('.drawing-review div');
 let reviewed='';
 function renderReview(result){
  preview.replaceChildren();
  const add=(tag,label)=>{const node=document.createElement(tag);node.textContent=label;preview.append(node);return node};
  const button=(label,fn)=>{const b=add('button',label);b.type='button';b.onclick=fn;return b};
  if(result.done){words.value='';reviewed='';add('p',result.message);return}
  if(result.choices){
   add('p','Which '+result.field+'?');
   const select=add('select','');select.setAttribute('aria-label','Select '+result.field);
   select.add(new Option('Choose '+result.field,''));
   for(const c of result.choices)select.add(new Option(c.label,c.id));
   select.onchange=()=>{if(select.value)submit({command:'choose',id:select.value,token:result.token})};
  }else{
   add('p',result.project+' · '+result.task);
   const link=add('a',result.drawing);link.href='https://drive.google.com/open?id='+encodeURIComponent(result.driveId);
   link.target='_blank';link.rel='noopener noreferrer';
   add('p',result.finish?'Link this drawing and mark the task complete. This ends its timer and may unlock dependent tasks.':'Link this drawing only. Task status stays unchanged.');
   button(result.finish?'Confirm attachment & completion':'Confirm attachment',()=>submit({command:'confirm',token:result.token})).className='primary';
  }
  button('Cancel',()=>preview.replaceChildren());
 }
 function submit(payload){
  if(rec||busy)return;
  reviewed=words.value;
  work(async()=>{
   preview.replaceChildren();
   const result=await request('assistantAction',payload);
   if(!disposed&&reviewed===words.value)renderReview(result);
  });
 }
 review.onclick=()=>submit({command:'review',message:words.value.trim()});
 const team=el('.ea-team'),projects=el('.project-panel');
 projects.ontoggle=()=>{if(projects.open&&!el('.project-tools').children.length)projectSearch(el('.project-tools'),request)};
 const call=p=>request('agentDesk',p),speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 let ids=[],labels={},selected=null,busy=false,rec=null,disposed=false;
 const route=()=>agent.value||suggest(words.value,ids);
 const note=(s,tag='p')=>{const n=document.createElement(tag);n.textContent=s;answer.append(n);return n};
 function sync(){
 const id=route(),locked=busy||!!rec;
 if(reviewed!==words.value)preview.replaceChildren();
 review.disabled=locked||!words.value.trim();
 for(const c of preview.querySelectorAll('button,select'))c.disabled=locked;
 for(const c of [name,rename,history,agent,words,...team.children])c.disabled=locked;
 for(const b of team.children)b.setAttribute('aria-pressed',String(b.dataset.agent===id));
 mic.hidden=!speech;mic.disabled=busy;mic.textContent=rec?'Stop mic':'Dictate';
 run.disabled=locked||!id;run.textContent=id?'Run '+labels[id]:'Choose agent';
 chat.disabled=locked||!words.value.trim();ask.hidden=!selected;ask.disabled=locked||!words.value.trim();
 el('small.hint').textContent=(id==='research'?'Public web research. Use public information only. ':id==='content'?'Use approved notes only. ':'Run opens a current report. ')+
 'Private chat sends your text to OpenAI.'+(selected?' Ask about report also sends its summary and an excerpt to OpenAI.':'');
 }
 async function work(fn){
 if(busy||disposed)return;
 busy=true;status.textContent='Working…';sync();
 try{await fn();status.textContent=''}catch(e){status.textContent=e.message}finally{busy=false;sync()}
 }
 function show(job){
 const r=job.report;if(!r)throw Error('Report unavailable.');
 selected=job;answer.replaceChildren();
 note(labels[job.agent]+' · '+new Date(job.started).toLocaleString('en-IN'),'strong');
 note(r.summary.join(' · '));
 for(const row of r.rows.slice(0,60)){
 note([row.title,row.date,row.detail,row.draft].filter(Boolean).join('\n'));
 for(const s of row.sources||[])if(s.url?.startsWith('https://')){const a=note(s.title,'a');a.href=s.url;a.target='_blank';a.rel='noreferrer';answer.append(document.createElement('br'))}
 }
 if(r.rows.length>60)note('Showing 60 items. Open the department report for the full list.');
 answer.scrollTop=0;
 }
 async function list(){
 const d=await call({command:'list'});ids=d.ids;labels=d.labels||{};
 agent.length=1;for(const id of ids)agent.add(new Option(labels[id]||id,id));
 history.length=1;
 for(const j of d.history.filter(h=>['Reviewed','Revise','In review'].includes(h.status)))history.add(new Option((j.daily&&j.status==='In review'?'New · ':'')+(labels[j.agent]||j.agent)+' · '+new Date(j.started).toLocaleString('en-IN'),j.id));
 el('.recent').hidden=history.length===1;
 team.replaceChildren();
 el('.team-panel summary').textContent='My AI team · '+ids.length;
 for(const person of d.team||[]){
 const b=document.createElement('button');b.type='button';b.dataset.agent=person.id;b.textContent=person.name+' · '+person.department;
 const role=document.createElement('small');role.textContent=person.role;b.append(role);
 b.onclick=()=>{agent.value=person.id;el('.team-panel').open=false;selected=null;answer.replaceChildren();history.value='';sync();words.focus()};
 team.append(b)
 }
 }
 function title(){el('strong').textContent=name.value||'Personal assistant'}
 words.oninput=sync;agent.onchange=()=>{selected=null;answer.replaceChildren();history.value='';sync()};
 rename.onclick=()=>work(async()=>{name.value=(await request('assistantProfile',{action:'save',name:name.value})).name;title();el('details').open=false});
 history.onchange=()=>work(async()=>{if(history.value){show(await call({command:'open',id:history.value}));el('.recent').open=false;answer.scrollIntoView({block:'nearest'})}else{selected=null;answer.replaceChildren()}});
 function execute(follow){
 return work(async()=>{
 const id=follow?selected.agent:route(),brief=words.value.trim();
 const job=await call({command:follow?'ask':'run',agent:id,brief,...(follow?{id:selected.id}:{})});
 show(job);words.value='';await list();history.value=job.id;
 })
 }
 run.onclick=()=>execute(false);ask.onclick=()=>execute(true);
 chat.onclick=()=>work(async()=>{
 const message=words.value.trim();
 const {turn}=await request('assistantChat',{action:'send',message,requestId:crypto.randomUUID()});
 if(selected)answer.replaceChildren();selected=null;history.value='';note(message,'strong');note(turn.reply);words.value='';answer.scrollTop=answer.scrollHeight;
 });
 mic.onclick=()=>{
 if(rec){rec.stop();return}
 const r=new speech();rec=r;r.lang='en-IN';r.continuous=false;
 r.onresult=e=>{words.value=[words.value,e.results[0][0].transcript].join(' ').trim().slice(0,4000)};
 r.onend=()=>{rec=null;sync()};r.onerror=()=>{status.textContent='Voice unavailable. Type your request instead.'};
 try{status.textContent='';r.start()}catch{rec=null;status.textContent='Microphone unavailable.'}sync()
 };
 name.value=initialName||'';title();
 work(async()=>{
 const profile=await request('assistantProfile',{action:'read'});name.value=profile.name||initialName||'';title();
 await list()
 });
 return ()=>{disposed=true;rec?.abort();panel.remove()}
}
