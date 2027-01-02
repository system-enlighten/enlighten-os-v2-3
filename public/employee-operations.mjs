import {
  addCalendarDays, calendarEntries, calendarRange, calendarWhen, moveCalendarMonth, renderEmployeeCalendar,
} from './employee-operations-calendar.mjs';
import {eventTimeRange,initialTimeRange,installDaySelection,timeField} from './employee-operations-time-range.mjs';

import {mountAssistant} from './enlighten-assistant.mjs';
const installButton = document.querySelector('#install-app');
const installHelp = document.querySelector('#install-help');
const appSettings = document.querySelector('.app-settings');
const signOutButton = document.querySelector('#signout');
const desktopWorkspace = document.querySelector('#desktop-workspace');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;

function updateSettingsVisibility() {
  appSettings.hidden = installButton.hidden && signOutButton.hidden;
  if(appSettings.hidden)appSettings.open=false;
}

function showInstallButton() {
  installButton.hidden = standalone.matches || navigator.standalone === true;
  updateSettingsVisibility();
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
  updateSettingsVisibility();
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
    if (result.outcome === 'accepted') {
      installButton.hidden = true;
      updateSettingsVisibility();
    }
  } catch {
    installHelp.showModal();
  }
});

const sections=[['Home','⌂'],['Tasks','☷'],['Calendar','▦'],['Attendance','◷'],['Petty','◈']];
const main=document.querySelector('#main'), dialog=document.querySelector('#dialog');
const daySelection=installDaySelection(main,key=>calendar.entries.find(entry=>entry.key===key));
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const clock=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
let profile=null, page=readPage(), filter='Open', refreshing=false, sessionMessage='', toastTimer, assistantName='';
const models={tasks:null,attendance:null,expenses:null,paymentHeads:null};
const errors={};
const calendar={day:'',view:'Month',key:'',entries:[],status:'',error:'',sequence:0};
let formTrigger,rescheduling=false;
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
    Object.assign(calendar,{key:'',entries:[],status:'',error:'',sequence:calendar.sequence+1});
    daySelection.clear();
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
// The assistant's own name (set in Assistant settings), e.g. Susie.
async function loadAssistantName(){
  try{assistantName=String((await request('read',{action:'read'},'assistantProfile'))?.name||'');}catch{}
}
const assistantLabel=()=>assistantName||'Assistant';
async function refresh(){
  if(refreshing)return;
  refreshing=true;render();
  try{
    profile=await request('profile');sessionMessage='';
    await Promise.all([
      load(['tasks','attendance','expenses',...(profile.canWrite?['paymentHeads']:[])]),
      page==='Calendar'?loadCalendar(true):null,
      profile.canWrite?loadAssistantName():null,
    ]);
  }catch(error){if(!sessionMessage)sessionMessage=error.message;profile=null;}
  finally{refreshing=false;render();}
}
function go(name){
  if(!sections.some(([value])=>name===value))return;
  if(name!=='Calendar')daySelection.clear();
  page=name;history.replaceState(null,'','#'+name);render();window.scrollTo(0,0);main.focus();
  if(page==='Calendar')void loadCalendar();
}
window.addEventListener('hashchange',()=>{
  page=readPage();
  if(page!=='Calendar')daySelection.clear();
  render();
  if(page==='Calendar')void loadCalendar();
});

async function loadCalendar(force=false) {
  if(!profile)return;
  calendar.day ||= profile.today;
  const range=calendarRange(calendar.day,calendar.view);
  const key=range.start+'/'+range.end;
  if(key===calendar.key&&!force)return;
  if(key!==calendar.key)calendar.entries=[];
  Object.assign(calendar,{key,status:'loading',error:''});
  const sequence=++calendar.sequence;
  if(page==='Calendar')render();
  try {
    const result=await request('calendar',range);
    if(sequence===calendar.sequence)calendar.entries=calendarEntries(result);
  } catch(error) {
    if(sequence===calendar.sequence)calendar.error=error.message;
  } finally {
    if(sequence===calendar.sequence) {
      calendar.status='';
      if(page==='Calendar')render();
    }
  }
}

function changeCalendar(day,view=calendar.view) {
  if(day===calendar.day&&view===calendar.view)return;
  daySelection.clear();
  Object.assign(calendar,{day,view,key:'',entries:[],status:'loading',error:''});
  void loadCalendar();
}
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
  signOutButton.hidden=!profile;
  desktopWorkspace.hidden=!profile;
  updateSettingsVisibility();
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
      +(profile.canWrite?'<div class="actions" style="margin-bottom:16px">'+button(escape(assistantLabel()),'assistant','primary')+'</div>':'')
      +`<div class="grid">${card('Attendance today',attendanceText(),attendanceButton())}
      ${card('Expenses',`<p>${models.expenses?models.expenses.entries.filter(entry=>entry.kind==='expense'&&entry.status==='review').length+' awaiting Accounts review':'Recent submissions'} </p>${visibleError('expenses')}`,button('Open petty cash','navigate','', 'data-page="Petty"'))}</div>
      <div class="spaced">${card('Open tasks',taskList(tasks.filter(task=>!taskDone(task)).slice(0,8)),button('View tasks','navigate','', 'data-page="Tasks"'))}</div>`;
  }else if(page==='Tasks'){
    const shown=tasks.filter(task=>filter==='Completed'?taskDone(task):!taskDone(task)&&(filter!=='Overdue'||task.due&&task.due<profile.today));
    main.innerHTML=heading('My tasks','Assignments from Enlighten Work in Hand.',refreshButton)+card('Assigned to you',
      `<div class="tabs">${['Open','Overdue','Completed'].map(name=>button(name,'task-filter','',`data-filter="${name}" aria-pressed="${filter===name}"`)).join('')}</div>`+taskList(shown));
  }else if(page==='Calendar'){
    calendar.day ||= profile.today;
    const previous=main.querySelector('.calendar-scroll');
    const scroll=previous?.dataset.day===calendar.day&&previous.dataset.loaded==='true' ? previous.scrollTop : null;
    main.innerHTML=renderEmployeeCalendar({...calendar,today:profile.today,
      canSchedule:profile.canWrite&&profile.projects.length>0,canAddTask:profile.canWrite,escape});
    const calendarScroll=main.querySelector('.calendar-scroll');
    if(calendarScroll){
      calendarScroll.dataset.day=calendar.day;
      calendarScroll.dataset.loaded=String(calendar.status!=='loading');
      calendarScroll.scrollTop=scroll??Number(calendarScroll.dataset.firstHour)*calendarScroll.querySelector('.calendar-hour').offsetHeight;
    }
    daySelection.paint();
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
function calendarTimeFields(slot) {
  const selected=slot||initialTimeRange(9*60);
  const date=slot?.day||(calendar.day>=profile.today?calendar.day:profile.today);
  return field('Date',input('date',date,`type="date" required min="${escape(profile.today)}"`))+
    field('Start time (IST)',input('time',timeField(selected.start),'type="time" required'))+
    field('End time (IST)',input('endTime',timeField(selected.end),'type="time" required'));
}

function calendarTaskForm(slot) {
  if(!profile?.canWrite||!slot)return;
  open('Add task',submitForm('calendarTask',
    field('Task name',input('title','','required maxlength="150"'))+
    calendarTimeFields(slot),
    'Save task',`data-request-id="${crypto.randomUUID()}"`));
}

function calendarTimingForm(entry,slot) {
  if(!profile?.canWrite||!entry?.edit)return;
  const eventDay=entry.date||(Number.isFinite(entry.start)?new Date(entry.start+330*60000).toISOString().slice(0,10):calendar.day);
  const range=slot||eventTimeRange(entry,eventDay)||initialTimeRange(9*60);
  const day=eventDay>=profile.today?eventDay:profile.today;
  open('Edit date and time',submitForm('reschedule',
    `<p>${escape(entry.title)}</p>`+calendarTimeFields({...range,day}),
    'Save time',`data-event="${escape(entry.key)}"`));
}

async function saveCalendarTiming(entry,fields) {
  if(!entry?.edit)throw new Error('Refresh the calendar and select the item again.');
  const action=entry.kind==='meeting'?'rescheduleMeeting':'rescheduleCalendarTask';
  const result=await request(action,{...fields,id:entry.edit.id,expectedVersion:entry.edit.version,projectId:entry.projectId});
  if(dialog.open&&dialog.querySelector('[data-form="reschedule"]'))dialog.close();
  daySelection.clear();
  calendar.day=result.date;
  notice(entry.kind==='meeting'?'Meeting time updated.':'Task time updated.');
  await loadCalendar(true);
}

function meetingForm(slot) {
  if(!profile?.canWrite||!profile.projects.length)return;
  open('Schedule meeting',submitForm('meeting',
    field('Project',`<select name="projectId" required><option value="">Choose project</option>${profile.projects.map(project=>
      `<option value="${escape(project.id)}">${escape(project.name)}</option>`).join('')}</select>`)+
    field('Line of Work meeting','<select name="visitPlanId" required disabled><option value="">Choose a project first</option></select>')+
    '<div data-meeting-status role="status" hidden></div>'+
    field('Title',input('title','','required maxlength="150"'))+
    calendarTimeFields(slot)+
    field('Meeting type',`<select name="meetingMode">${options(['Physical on-site meeting','Zoom call'])}</select>`)+
    field('Location or online link',input('location','','maxlength="300"'))+
    field('Participants',input('participants','','maxlength="500" placeholder="Names or email addresses"'))+
    field('Agenda','<textarea name="agenda" maxlength="1500" rows="3"></textarea>'),
    'Schedule meeting',`data-request-id="${crypto.randomUUID()}"`));
}

async function loadMeetingChoices(form) {
  const projectId=form.elements.projectId.value;
  const select=form.elements.visitPlanId;
  const submit=form.querySelector('[type="submit"]');
  const status=form.querySelector('[data-meeting-status]');
  const generation=String(Number(form.dataset.stageGeneration||0)+1);
  form.dataset.stageGeneration=generation;
  select.disabled=true;
  status.hidden=true;
  select.replaceChildren(new Option(projectId?'Loading meetings…':'Choose a project first',''));
  form.dataset.stageLoading=String(Boolean(projectId));
  submit.disabled=Boolean(projectId)||form.dataset.saving==='true';
  if(!projectId)return;
  const current=()=>form.isConnected&&form.dataset.stageGeneration===generation;
  try {
    const {canLink,stages}=await request('meetingChoices',{projectId});
    if(!current())return;
    select.replaceChildren(new Option(stages.length?'Select a meeting':'Other project meeting',stages.length?'':'other'));
    if(stages.length)select.add(new Option('Other project meeting','other'));
    for(const stage of stages){
      const label=[stage.stage,stage.title===stage.stage?'':stage.title,stage.floors,stage.scheduled?'Already scheduled':'']
        .filter(Boolean).join(' · ');
      const option=new Option(label,stage.id);
      option.disabled=stage.scheduled;
      option.dataset.title=stage.title;
      select.add(option);
    }
    select.disabled=false;
    if(!canLink){
      status.textContent='Project admins can schedule meetings linked to Line of Work.';
      status.hidden=false;
    }
  } catch(error) {
    if(!current())return;
    status.textContent=error.message+' ';
    status.insertAdjacentHTML('beforeend',button('Retry','meeting-choices-retry'));
    status.hidden=false;
  } finally {
    if(current()){
      form.dataset.stageLoading=String(select.disabled);
      submit.disabled=select.disabled||form.dataset.saving==='true';
    }
  }
}

dialog.addEventListener('change',event=>{
  const field=event.target;
  const form=field.form;
  if(form?.dataset.form!=='meeting')return;
  if(field.name==='projectId')void loadMeetingChoices(form);
  if(field.name==='projectId'||field.name==='visitPlanId'){
    const title=form.elements.title;
    const suggested=field.name==='visitPlanId'?field.selectedOptions[0]?.dataset.title:'';
    if(!title.value||title.value===form.dataset.suggestedTitle)title.value=suggested||'';
    form.dataset.suggestedTitle=suggested||'';
  }
});

function calendarDetail(key) {
  const item=calendar.entries.find(entry=>entry.key===key);
  if(!item)return;
  const details=[item.projectName,item.workItems?.join(' + '),item.floors?.join(' + '),
    item.meetingMode,item.location,item.participants].filter(Boolean);
  open(item.kind==='meeting'?'Meeting details':item.kind==='task'?'Calendar task':'Personal time block',
    `<div class="stack"><strong>${escape(item.title)}</strong>
      <p>${escape([item.date&&showDate(item.date),calendarWhen(item),'IST'].filter(Boolean).join(' · '))}</p>
      ${details.map(value=>`<p>${escape(value)}</p>`).join('')}
      ${profile?.canWrite&&item.edit?button('Edit date &amp; time','calendar-edit-timing','',`data-event="${escape(item.key)}"`):''}</div>`);
}
function expenseForm(){
  const heads=models.paymentHeads?.paymentHeads||[];
  if(!heads.length){notice('No payment heads are available. Ask Accounts to check the setup.');return;}
  open('Add expense',submitForm('expense',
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
  if(action==='assistant'&&profile?.canWrite){
    open(escape(assistantLabel()),'<div id="employee-assistant"></div>');
    const stop=mountAssistant(dialog.querySelector('#employee-assistant'),(root,payload)=>request(payload.action||'',payload,root));
    dialog.addEventListener('close',()=>{stop();void loadAssistantName().then(render);},{once:true});
  }
  else if(action==='navigate')go(target.dataset.page);
  else if(action==='refresh')void refresh();
  else if(action==='calendar-view')changeCalendar(calendar.day,target.dataset.view);
  else if(action==='calendar-day')changeCalendar(target.dataset.day,'Day');
  else if(action==='calendar-today')changeCalendar(profile.today);
  else if(action==='calendar-step'){
    const step=Number(target.dataset.step);
    changeCalendar(calendar.view==='Day'?addCalendarDays(calendar.day,step):moveCalendarMonth(calendar.day,step));
  }
  else if(action==='calendar-retry')void loadCalendar(true);
  else if(action==='calendar-detail')calendarDetail(target.dataset.event);
  else if(action==='schedule-meeting'||action==='calendar-add-meeting')meetingForm(daySelection.get());
  else if(action==='calendar-add-task')calendarTaskForm(daySelection.get());
  else if(action==='calendar-edit-timing'){
    if(target.dataset.event)calendarTimingForm(calendar.entries.find(entry=>entry.key===target.dataset.event));
    else {
      const slot=daySelection.get();
      calendarTimingForm(slot?.entry,slot);
    }
  }
  else if(action==='calendar-save-timing'){
    const slot=daySelection.get();
    if(!slot?.entry||rescheduling)return;
    rescheduling=true;
    target.disabled=true;
    try{
      await saveCalendarTiming(slot.entry,{date:slot.day,time:timeField(slot.start),endTime:timeField(slot.end)});
    }catch(error){notice(error.message);}
    finally{rescheduling=false;target.disabled=false;}
  }
  else if(action==='calendar-clear-slot')daySelection.clear();
  else if(action==='meeting-choices-retry')void loadMeetingChoices(target.closest('form'));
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
  if(submit.disabled)return;submit.disabled=true;form.dataset.saving='true';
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
    }else if(kind==='reschedule'){
      const entry=calendar.entries.find(item=>item.key===form.dataset.event);
      await saveCalendarTiming(entry,{date:value('date'),time:value('time'),endTime:value('endTime')});
    }else if(kind==='meeting'||kind==='calendarTask'){
      const fields=Object.fromEntries(['title','projectId','visitPlanId','date','time','endTime','meetingMode','location','participants','agenda']
        .map(key=>[key,value(key)]));
      if(fields.visitPlanId==='other')fields.visitPlanId='';
      const meeting=kind==='meeting';
      const result=await request(meeting?'scheduleMeeting':'addCalendarTask',{...fields,requestId:form.dataset.requestId});
      daySelection.clear();
      dialog.close();
      calendar.day=result.date;
      notice(meeting?'Meeting scheduled in Enlighten.':'Task added to your calendar.');
      await loadCalendar(true);
    }else{
      const image=await receiptFile(formData.get('receipt'));
      const fields=Object.fromEntries(['narration','amount','date','mode','head','party','projectId'].map(key=>[key,value(key)]));
      const result=await request('submitExpense',{...fields,image,requestId:form.dataset.requestId});
      const entries=models.expenses?.entries||[];
      models.expenses={entries:[result.entry,...entries.filter(entry=>entry.id!==result.entry.id)]};
      dialog.close();go('Petty');notice('Expense sent to Accounts.');
    }
    render();
  }catch(error){errorBox.textContent=error.message;errorBox.hidden=false;}
  finally{delete form.dataset.saving;submit.disabled=form.dataset.stageLoading==='true';}
});
void refresh();
