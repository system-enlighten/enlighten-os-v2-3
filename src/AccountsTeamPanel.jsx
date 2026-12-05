import React,{useState} from 'react';

export default function AccountsTeamPanel({team,teamBusy,assignments,request,onChanged}){
 const [draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const people=team?.people||[],assignable=people.filter(person=>person.assignable);
 const start=(mode,assigneeUserId='')=>{
  setDraft(mode==='member'?{mode,name:'',email:'',role:''}:{mode,title:'',assigneeUserId,requestId:crypto.randomUUID()});
  setError('');setNotice('');
 };
 const field=(key,value)=>setDraft(current=>({...current,[key]:value}));
 const save=async event=>{
  event.preventDefault();
  if(busy)return;
  setBusy(true);setError('');
  try{
   if(draft.mode==='member'){
    await request('saveTeamMember',{name:draft.name.trim(),email:draft.email.trim(),role:draft.role.trim(),department:'Accounts',appAccess:'User',active:true},'POST');
    setNotice(draft.name.trim()+' added to Accounts.');
   }else{
    await request('assistantWork',{command:'create',projectId:'__internal_ops__',requestId:draft.requestId,
     title:draft.title.trim(),assigneeUserId:draft.assigneeUserId},'POST');
    setNotice('Task assigned to '+assignable.find(person=>person.id===draft.assigneeUserId)?.name+'.');
   }
   setDraft(null);
   onChanged();
  }catch(err){setError(err.message);}
  finally{setBusy(false);}
 };
 return <section className="accounts-tasks-panel accounts-tasks-team" aria-labelledby="accounts-team-title">
  <header className="accounts-tasks-panel-header"><h2 id="accounts-team-title">Accounts team</h2>
   <div className="accounts-period-actions">
    {team?.canAddMember&&<button type="button" disabled={busy||!!draft} onClick={()=>start('member')}>Add team member</button>}
    {team?.canAssign&&assignable.length>0&&<button type="button" className="accounts-task-primary" disabled={busy||!!draft}
     onClick={()=>start('task',assignable.length===1?assignable[0].id:'')}>Assign task</button>}
   </div>
  </header>
  {notice&&<p className="accounts-task-message" role="status">{notice}</p>}
  {draft&&<form className="accounts-period-form accounts-task-create" onSubmit={save}>
   <h3>{draft.mode==='member'?'New Accounts team member':'Assign an Accounts task'}</h3>
   {draft.mode==='member'?<>
    <label>Full name<input required autoFocus maxLength={120} value={draft.name} disabled={busy} onChange={event=>field('name',event.target.value)}/></label>
    <label>Work email<input required type="email" maxLength={254} value={draft.email} disabled={busy} onChange={event=>field('email',event.target.value)}/></label>
    <label>Job title <span className="accounts-team-optional">(optional)</span><input maxLength={120} value={draft.role} disabled={busy} onChange={event=>field('role',event.target.value)}/></label>
   </>:<>
    <label>Team member<select required value={draft.assigneeUserId} disabled={busy} onChange={event=>field('assigneeUserId',event.target.value)}>
     <option value="">Choose a team member</option>{assignable.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>
    <label>Task name<input required autoFocus maxLength={120} value={draft.title} disabled={busy} onChange={event=>field('title',event.target.value)}/></label>
   </>}
   {error&&<p role="alert">{error}</p>}
   <footer><button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button>
    <button type="submit" className="accounts-task-primary" disabled={busy}>{busy?'Saving…':draft.mode==='member'?'Save team member':'Assign task'}</button>
   </footer>
  </form>}
  {people.length?<ul className="accounts-period-list">{people.map(person=><li key={person.id}>
   <div><strong>{person.name}</strong><p>{person.role||'Team member'}</p></div>
   {team.canAssign&&person.assignable&&people.length>1&&<button type="button" aria-label={'Assign task to '+person.name}
    disabled={busy||!!draft} onClick={()=>start('task',person.id)}>Assign</button>}
  </li>)}</ul>:<p className="accounts-task-message">{teamBusy?'Loading team…':team?'No team members assigned.':'Team list unavailable.'}</p>}
  {!!assignments.length&&<details className="accounts-task-details">
   <summary>Team assignments</summary>
   <ul className="accounts-period-list">{assignments.map(task=><li key={task.id}>
    <div><strong>{task.title}</strong><p>{people.find(person=>person.id===task.assigneeId)?.name}</p></div>
    <span className="accounts-task-status" data-status={task.status}>{task.status}</span>
   </li>)}</ul>
  </details>}
 </section>;
}
