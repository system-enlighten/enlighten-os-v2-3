const installButton = document.querySelector('#install-app');
const installHelp = document.querySelector('#install-help');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;

function showInstallButton() {
  installButton.hidden = standalone.matches || navigator.standalone === true;
}
showInstallButton();
standalone.addEventListener('change', showInstallButton);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installButton.hidden = true;
});
installButton.addEventListener('click', async () => {
  if (!installPrompt) {
    installHelp.showModal();
    return;
  }

  const prompt = installPrompt;
  installPrompt = undefined;
  try {
    const result = await prompt.prompt();
    if (result.outcome === 'accepted') installButton.hidden = true;
  } catch {
    installHelp.showModal();
  }
});

const sections=[['Home','⌂'],['Tasks','☷'],['Attendance','◷'],['Petty','◈']];
const main=document.querySelector('#main'), dialog=document.querySelector('#dialog');
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const clock=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
let profile=null, page=readPage(), filter='Open', refreshing=false, sessionMessage='', toastTimer;
const models={tasks:null,attendance:null,expenses:null,paymentHeads:null};
const errors={};
let formTrigger;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=symbol=>`<span class="ico" aria-hidden="true">${symbol}</span>`;
const button=(label,action,style='',attrs='')=>`<button type="button" class="btn ${style}" data-action="${action}" ${attrs}>${label}</button>`;
const heading=(title,subtitle,action='')=>`<header class="intro"><div><h1>${escape(title)}</h1><p>${escape(subtitle)}</p></div>${action}</header>`;
const info=(title,description)=>`<span class="info"><b>${escape(title)}</b><small>${escape(description)}</small></span>`;
const list=(entries,empty)=>entries.length?`<div class="list">${entries.join('')}</div>`:`<p class="empty">${empty}</p>`;
const card=(title,content,action='')=>`<section class="card"><div class="card-head"><h2>${title}</h2>${action}</div>${content}</section>`;
const badge=(label,tone='')=>`<span class="badge ${tone}">${escape(label)}</span>`;
const showTime=value=>value?clock.format(new Date(value)):'—';
const showDate=value=>value?new Date(value+'T12:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'';
const taskDone=task=>/^completed$/i.test(task.status);
const nameParts=(name='')=>name.trim().split(/\s+/);
const signIn='<a class="btn primary" href="/?employee=1">Sign in to Enlighten OS</a>';
function readPage(){const key=location.hash.slice(1);return sections.some(([name])=>name===key)?key:'Home';}
function notice(message){
  const toast=document.querySelector('#toast');clearTimeout(toastTimer);
  toast.className='notice';toast.textContent=message;toast.hidden=false;
  toastTimer=setTimeout(()=>{toast.hidden=true;},3500);
}
async function request(action,payload={},root='employeeOperations'){
  const response=await fetch('/api',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(root==='employeeOperations'
      ?{action:root,payload:{...payload,action}}:{action:root,payload})});
  const result=await response.json().catch(()=>null);
  if(response.status===401&&root==='employeeOperations'){
    profile=null; for(const key of Object.keys(models))models[key]=null;
    sessionMessage='Your session has ended. Sign in to continue.';
    if(dialog.open)dialog.close();render();
  }
  if(!response.ok||!result?.ok)throw new Error(result?.error?.message||'Enlighten could not load this action.');
  return result.data;
}
async function load(keys){
  await Promise.all(keys.map(async key=>{
    try{const result=await request(key);if(profile){models[key]=result;delete errors[key];}}
    catch(error){errors[key]=error.message;}
  }));
}
async function refresh(){
  if(refreshing)return;
  refreshing=true;render();
  try{
    profile=await request('profile');sessionMessage='';
    await load(['tasks','attendance','expenses',...(profile.canWrite?['paymentHeads']:[])]);
  }catch(error){if(!sessionMessage)sessionMessage=error.message;profile=null;}
  finally{refreshing=false;render();}
}
function go(name){
  if(!sections.some(([value])=>name===value))return;
  page=name;history.replaceState(null,'','#'+name);render();window.scrollTo(0,0);main.focus();
}
window.addEventListener('hashchange',()=>{page=readPage();render();});
const taskRow=task=>`<div class="item">${info(task.title,[task.project,task.area,task.due&&'Due '+showDate(task.due)].filter(Boolean).join(' · '))}${badge(task.status||'Assigned',taskDone(task)?'green':task.due&&task.due<profile.today?'amber':'gray')}</div>`;
const attended=()=>models.attendance?.checkOut?'Checked out':models.attendance?.checkIn?'Checked in':'Ready to check in';
const attendanceButton=()=>profile.canWrite&&models.attendance&&!models.attendance.checkOut
  ?button(models.attendance.checkIn?'Check out':'Check in','punch','primary'):'';
const visibleError=key=>errors[key]?`<p class="module-error" role="alert">${escape(errors[key])}</p>`:'';
const taskList=tasks=>visibleError('tasks')+(models.tasks?list(tasks.map(taskRow),'No assigned tasks in this view.'):'<p>Loading tasks…</p>');
const attendanceText=()=>visibleError('attendance')+(models.attendance?`<div class="stack"><p><strong>${attended()}</strong></p>
  <small>Check-in ${showTime(models.attendance.checkIn)} · Check-out ${showTime(models.attendance.checkOut)} · IST</small>
  ${models.attendance.missedDay?`<p class="banner">Checkout is missing for ${showDate(models.attendance.missedDay)}. Review it in Enlighten OS.</p>`:''}</div>`:'<p>Loading attendance…</p>');
const expenseAction=()=>profile.canWrite?button('＋ Add expense','expense','primary',models.paymentHeads?'':'disabled'):'';
const expenseStatus={review:'Awaiting Accounts review',posted:'Posted by Accounts',rejected:'Rejected'};
function expenseRows(items){
  return list(items.map(row=>`<div class="item">${info(row.narration||row.party||row.head,[row.company,row.project,showDate(row.date)].filter(Boolean).join(' · '))}
    <span><strong>${currency.format(Number(row.amountPaise)/100)}</strong><small>${expenseStatus[row.status]||escape(row.status)}</small></span>
    ${button('Details','expense-detail','',`data-id="${escape(row.id)}"`)}</div>`),'No expenses submitted yet.');
}
function render(){
  const nav=sections.map(([name,symbol])=>`<button type="button" data-action="navigate" data-page="${name}" ${name===page?'aria-current="page"':''}>${icon(symbol)}<span>${name}</span></button>`).join('');
  document.querySelector('#nav').innerHTML=profile?nav:'';
  const mobile=document.querySelector('#mobile');mobile.style.display=profile?'':'none';mobile.innerHTML=profile?nav:'';
  document.querySelector('#section').textContent=page;
  document.querySelector('#signout').hidden=!profile;
  const identity=document.querySelector('#profile');
  identity.style.display=profile?'':'none';
  if(profile)identity.innerHTML=`<span class="avatar">${escape(nameParts(profile.name).slice(0,2).map(word=>word[0]).join('').toUpperCase())}</span><span><b>${escape(profile.name)}</b><small>${escape(profile.department||'Team member')}</small></span>`;
  main.setAttribute('aria-busy',String(refreshing));
  if(!profile){
    main.innerHTML=heading('Employee Operations','Your tasks, attendance, and expenses.')+card(refreshing?'Connecting to Enlighten':'Team sign-in',
      refreshing?'<p>Checking your session…</p>':`<p class="muted">${escape(sessionMessage||'Use your existing Enlighten account to continue.')}</p><div class="actions spaced">${signIn}${button('Retry','refresh')}</div>`);
    return;
  }
  const tasks=models.tasks||[],refreshButton=button(refreshing?'Refreshing…':'Refresh','refresh','',refreshing?'disabled':'');
  if(page==='Home'){
    main.innerHTML=heading('Good day, '+nameParts(profile.name)[0],'Your employee workspace in Enlighten OS.',refreshButton)
      +`<div class="grid">${card('Attendance today',attendanceText(),attendanceButton())}
      ${card('Expenses',`<p>${models.expenses?models.expenses.entries.filter(entry=>entry.kind==='expense'&&entry.status==='review').length+' awaiting Accounts review':'Recent submissions'} </p>${visibleError('expenses')}`,button('Open petty cash','navigate','', 'data-page="Petty"'))}</div>
      <div class="spaced">${card('Open tasks',taskList(tasks.filter(task=>!taskDone(task)).slice(0,8)),button('View tasks','navigate','', 'data-page="Tasks"'))}</div>`;
  }else if(page==='Tasks'){
    const shown=tasks.filter(task=>filter==='Completed'?taskDone(task):!taskDone(task)&&(filter!=='Overdue'||task.due&&task.due<profile.today));
    main.innerHTML=heading('My tasks','Assignments from Enlighten Work in Hand.',refreshButton)+card('Assigned to you',
      `<div class="tabs">${['Open','Overdue','Completed'].map(name=>button(name,'task-filter','',`data-filter="${name}" aria-pressed="${filter===name}"`)).join('')}</div>`+taskList(shown));
  }else if(page==='Attendance'){
    const recent=models.attendance?.recent||[];
    main.innerHTML=heading('Attendance','Record your daily attendance in Enlighten OS.',refreshButton)+
      card('Today',attendanceText(),attendanceButton())+
      `<div class="spaced">${card('Recent attendance',list(recent.map(row=>`<div class="item">${info(showDate(row.day),'IST')}<span>${showTime(row.checkIn)} · ${showTime(row.checkOut)}</span></div>`),'No recent attendance records.'))}</div>`;
  }else{
    const items=(models.expenses?.entries||[]).filter(row=>row.kind==='expense');
    main.innerHTML=heading('Petty cash','Submit expenses to the Enlighten Accounts review queue.',refreshButton)+
      card('My expenses',visibleError('expenses')+visibleError('paymentHeads')+expenseRows(items),expenseAction());
  }
}
function open(title,body){
  if(!dialog.open)formTrigger=document.activeElement;
  dialog.innerHTML=`<div class="card-head"><h2 id="dialog-title">${title}</h2>${button('Close','close')}</div>${body}`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  if(!dialog.open)dialog.showModal();
}
dialog.addEventListener('close',()=>{if(formTrigger?.isConnected)formTrigger.focus();else main.focus();});
const field=(label,control)=>`<label>${label}${control}</label>`;
const input=(name,value='',attributes='')=>`<input name="${name}" value="${escape(value)}" ${attributes}>`;
const submitForm=(kind,body,title,extra='')=>`<form data-form="${kind}" ${extra}><div class="fields">${body}</div><p class="form-error" role="alert" hidden></p><div class="actions dialog-actions"><button class="btn primary" type="submit">${title}</button></div></form>`;
const options=values=>values.map(value=>`<option>${escape(value)}</option>`).join('');
function expenseForm(){
  const heads=models.paymentHeads?.paymentHeads||[];
  if(!heads.length){notice('No payment heads are available. Ask Accounts to check the setup.');return;}
  open('Add expense',submitForm('expense',
    field('Company',`<select name="company" required><option value="">Choose company</option>${options(['Enlighten','Retina'])}</select>`)+
    field('Expense description',input('narration','','required maxlength="500"'))+
    field('Amount in INR',input('amount','','type="number" min="0.01" step="0.01" required inputmode="decimal"'))+
    field('Expense date',input('date',profile.today,`type="date" required max="${escape(profile.today)}"`))+
    field('Paid using',`<select name="mode" required><option value="">Choose payment mode</option>${options(['Float','UPI','Cash','Bank transfer','Card'])}</select>`)+
    field('Payment head',`<select name="head" required><option value="">Choose payment head</option>${options(heads)}</select>`)+
    field('Vendor / payee',input('party','','maxlength="160"'))+
    field('Project',`<select name="projectId"><option value="">General expense</option>${profile.projects.map(project=>`<option value="${escape(project.id)}">${escape(project.name)}</option>`).join('')}</select>`)+
    field('Receipt (optional)',input('receipt','','type="file" accept="image/png,image/jpeg,image/webp,application/pdf"')+'<small>JPG, PNG, WebP or PDF · up to 2 MB</small>'),
    'Submit to Accounts',`data-request-id="${crypto.randomUUID()}"`));
}
function expenseDetail(id){
  const row=models.expenses?.entries.find(entry=>entry.id===id);if(!row)return;
  open('Expense details',`<div class="stack"><div class="row"><strong>${currency.format(Number(row.amountPaise)/100)}</strong>${badge(expenseStatus[row.status]||row.status)}</div>
    <p>${escape(row.narration)}</p><small>${escape([row.company,row.project,showDate(row.date),row.head,row.mode].filter(Boolean).join(' · '))}</small>
    ${row.reviewNote?`<p>Accounts note · ${escape(row.reviewNote)}</p>`:''}
    ${row.hasBill?button('Download receipt','bill','',`data-id="${escape(row.id)}"`):'<small>Receipt pending</small>'}</div>`);
}
async function receiptFile(file){
  if(!file?.size)return undefined;
  if(!['image/png','image/jpeg','image/webp','application/pdf'].includes(file.type)||file.size>2*1024*1024)
    throw new Error('Choose a JPG, PNG, WebP or PDF under 2 MB.');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read the receipt.'));
    reader.readAsDataURL(file);
  });
}
async function downloadBill(id){
  const {image}=await request('bill',{id});
  const match=/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(image||'');
  if(!match)throw new Error('This receipt format is unavailable.');
  const bytes=Uint8Array.from(atob(match[3]),char=>char.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:match[1]}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='Expense-receipt.'+(match[2]||'pdf');
  anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
document.addEventListener('click',async event=>{
  const target=event.target.closest('button[data-action]');if(!target||target.disabled)return;
  const action=target.dataset.action;
  if(action==='navigate')go(target.dataset.page);
  else if(action==='refresh')void refresh();
  else if(action==='task-filter'){filter=target.dataset.filter;render();main.querySelector('[aria-pressed="true"]')?.focus();}
  else if(action==='close')dialog.close();
  else if(action==='expense')expenseForm();
  else if(action==='expense-detail')expenseDetail(target.dataset.id);
  else if(action==='punch'&&models.attendance&&!models.attendance.checkOut){
    const direction=models.attendance.checkIn?'out':'in',verb=direction==='in'?'Check in':'Check out';
    open(verb,submitForm('punch',`<p>${verb} for ${showDate(models.attendance.day)} in Enlighten OS?</p>`,verb,`data-direction="${direction}"`));
  }else if(action==='bill'||action==='signout'){
    target.disabled=true;
    try{
      if(action==='bill')await downloadBill(target.dataset.id);
      else{await request('',{},'authSignOut');location.replace('/?employee=1');}
    }catch(error){notice(error.message);}
    finally{target.disabled=false;}
  }
});
dialog.addEventListener('submit',async event=>{
  const form=event.target,kind=form.dataset.form;if(!kind)return;
  event.preventDefault();const submit=event.submitter;
  if(submit.disabled)return;submit.disabled=true;
  const errorBox=form.querySelector('.form-error');errorBox.hidden=true;
  try{
    const formData=new FormData(form),value=key=>String(formData.get(key)||'').trim();
    if(kind==='punch'){
      const direction=form.dataset.direction;
      const result=await request('punch',{direction,lateReason:value('lateReason')});
      if(result.lateReasonRequired){
        open('Late check-in',submitForm('punch',field('Reason for late arrival',input('lateReason','','required maxlength="250"')),'Save check-in','data-direction="in"'));
        dialog.querySelector('[name="lateReason"]').focus();return;
      }
      models.attendance={...models.attendance,...result};
      dialog.close();render();notice(direction==='in'?'Checked in.':'Checked out.');
      await load(['attendance']);
    }else{
      const image=await receiptFile(formData.get('receipt'));
      const fields=Object.fromEntries(['company','narration','amount','date','mode','head','party','projectId'].map(key=>[key,value(key)]));
      const result=await request('submitExpense',{...fields,image,requestId:form.dataset.requestId});
      const entries=models.expenses?.entries||[];
      models.expenses={entries:[result.entry,...entries.filter(entry=>entry.id!==result.entry.id)]};
      dialog.close();go('Petty');notice('Expense sent to Accounts.');
    }
    render();
  }catch(error){errorBox.textContent=error.message;errorBox.hidden=false;}
  finally{submit.disabled=false;}
});
void refresh();
