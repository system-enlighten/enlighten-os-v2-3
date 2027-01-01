import {stages} from './prospects.mjs';
import React,{useEffect,useState} from 'react';
import {BookOpen, ClipboardList, Timer, Users} from 'lucide-react';
import './Marketing.css';

export const marketingNavigation=[
  {id:'Documents',label:'Documents',group:'LIBRARY',icon:BookOpen},
  {id:'Agents',label:'Agents',group:'RESEARCH',icon:Users},
  {id:'Case Studies',label:'Case Studies',group:'RESEARCH',icon:BookOpen},
  {id:'Directory',label:'Directory',group:'RELATIONSHIPS',icon:Users},
  {id:'Prospects',label:'Prospects',group:'RELATIONSHIPS',icon:Users},
  {id:'Relationships',label:'Relationships',group:'RELATIONSHIPS',icon:Users},
  {id:'Medium',label:'Medium',group:'PUBLISHING',icon:ClipboardList},
  {id:'Journal',label:'Journal',group:'PUBLISHING',icon:BookOpen},
  {id:'Lifestyle Catalogue',label:'Lifestyle Catalogue',group:'PUBLICATIONS',icon:BookOpen},
  {id:'Product Guide',label:'Product Guide',group:'PUBLICATIONS',icon:BookOpen},
  {id:'Analytics',label:'Analytics',group:'INTELLIGENCE',icon:ClipboardList},
  {id:'Timeline',label:'Timeline',group:'TIMELINE',icon:Timer},
  {id:'Team & Tasks',label:'Team & Tasks',group:'ADMIN',icon:Users},
  {id:'Meetings & Incentives',label:'Meetings & Incentives',group:'RELATIONSHIPS',icon:ClipboardList},
  {id:'Performance',label:'Performance',group:'ADMIN',icon:ClipboardList},
  {id:'Feedback',label:'Feedback',group:'ADMIN',icon:ClipboardList}
];
const kinds={Prospects:'Relationship','Case Studies':'Case study',Relationships:'Relationship',Medium:'Medium',Journal:'Journal edition','Lifestyle Catalogue':'Lifestyle catalogue','Product Guide':'Product guide'};
const mediums=['LinkedIn','Instagram','Pinterest','Tumblr','Facebook','YouTube','Website','Other'];
const enquiryStages=['New','Qualified','Consultation','Proposal sent','Won','Lost'];
const caseStages=['Draft','In review','Ready to publish','Published'];
const approvalOptions=['Internal only','Permission pending','Approved to share'];
const empty={projects:[],contacts:[],records:[]};

export default function Marketing({page,onNavigate,request,user}){
  const [data,setData]=useState(empty),[draft,setDraft]=useState(null),[query,setQuery]=useState(''),[view,setView]=useState(''),[medium,setMedium]=useState('');
  useEffect(()=>{setView('');setMedium('');setDraft(null);setQuery('');},[page]);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const readOnly=/^viewer$/i.test(user.appAccess);
  async function load(){
    setLoading(true);
    setError('');
    try{setData(await request('getMarketingWorkspace',{},'POST'));}
    catch(error){setError(error.message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[request]);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date());
  const kind=kinds[page];
  const rows=data.records.filter(row=>row.kind===kind&&(page!=='Prospects'||row.prospectStage));
  if(page==='Prospects')rows.sort((a,b)=>a.nextDate.localeCompare(b.nextDate));
  const named=(list,id)=>list.find(row=>row.id===id);
  const recordName=id=>named(data.records,id)?.title;
  const projectName=id=>named(data.projects,id)?.name;
  const projects=data.projects.map(p=>[p.id,[p.number,p.name].filter(Boolean).join(' · ')]);
  const options=type=>data.records.filter(r=>r.kind===type).map(r=>[r.id,r.title]);
  const visible=rows.filter(row=>(!medium||row.channel===medium)&&(page!=='Journal'||view==='Edition Editor'||((view||'Today’s Edition')==='Today’s Edition'?row.editionDate===today:view==='Previous Editions'?row.editionDate<today:row.editionDate>today))&&[row.title,row.owner,row.prospectStage,row.stage,row.organisation,projectName(row.projectId),recordName(row.relationshipId),recordName(row.caseStudyId)]
    .some(value=>String(value||'').toLowerCase().includes(query.trim().toLowerCase())));
  const start=(type,fields={})=>{setError('');setDraft({kind:type,createId:crypto.randomUUID(),owner:user.name,...fields});};
  const edit=row=>start(row.kind,row);
  const navigate=page=>{setQuery('');setDraft(null);onNavigate(page);};
  function newEnquiry(field,id){
    navigate('Enquiries');
    start('Enquiry',{stage:'New',[field]:id});
  }
  async function save(event){
    event.preventDefault();
    if(saving||readOnly)return;
    setSaving(true);setError('');
    try{
      const row=await request('saveMarketingRecord',draft,'POST');
      setData(current=>({...current,records:current.records.some(r=>r.id===row.id)?current.records.map(r=>r.id===row.id?row:r):[...current.records,row]}));
      setDraft(null);
    }catch(error){setError(error.message);}
    finally{setSaving(false);}
  }
  const change=(key,value)=>setDraft(current=>({...current,[key]:value}));
  function field(label,key,type='text',choices=null,required=false){
    const props={value:draft[key]||'',required,onChange:event=>change(key,event.target.value)};
    return <label>{label}{choices?<select {...props}>
      <option value="">Choose…</option>
      {props.value&&!choices.some(([id])=>id===props.value)&&<option value={props.value}>{props.value}</option>}
      {choices.map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>:type==='textarea'?<textarea {...props} rows={3}/>:<input {...props} type={type}/>}</label>;
  }
  const values=list=>list.map(value=>[value,value]);

  const followUps=data.records.filter(r=>r.nextDate&&r.nextDate<=today&&!['Archived','Handed over'].includes(r.prospectStage)&&!['Won','Lost'].includes(r.stage));
  const visits=data.records.filter(r=>r.kind==='Enquiry'&&r.visitDate>=today&&!['Won','Lost'].includes(r.stage))
    .sort((a,b)=>a.visitDate.localeCompare(b.visitDate));
  const openRecord=row=>{navigate(row.kind==='Relationship'&&!row.prospectStage?'Relationships':Object.keys(kinds).find(page=>kinds[page]===row.kind));if(!readOnly)edit(row);};
  return <section className="accounts marketing-workspace" aria-busy={loading}>
    <nav className="accounts-banking-tabs" aria-label="Marketing views">
      {['Home',...Object.keys(kinds)].map(tab=><button type="button" key={tab} aria-pressed={page===tab} disabled={saving}
        onClick={()=>navigate(tab)}>{tab==='Home'?'Overview':tab}</button>)}
    </nav>
    <header className="wih-register-head marketing-heading">
      <h1 className="studio-page-heading">{page==='Home'?'Marketing overview':page}</h1>
      {kind&&!readOnly&&<button type="button" disabled={loading||saving} onClick={()=>start(kind,page==='Prospects'?{prospectStage:'To verify',owner:'Priyanka'}:kind==='Case study'?{stage:'Draft',approval:'Internal only',studyDate:today}:kind==='Journal edition'?{stage:'Draft',editionDate:today}:{stage:'Draft'})}>Add {page==='Prospects'?'prospect':kind.toLowerCase()}</button>}
    </header>
    {loading&&<p role="status">Loading marketing records…</p>}
    {error&&<p className="accounts-error" role="alert">{error} {!draft&&<button type="button" onClick={load}>Retry</button>}</p>}
    {page==='Home'&&<>
      
      <div className="marketing-overview">
        {Object.entries(kinds).map(([page,type])=><button type="button" key={page} onClick={()=>navigate(page)}>
          <span>{page}</span><strong>{loading?'—':data.records.filter(row=>row.kind===type&&(page!=='Prospects'||row.prospectStage)).length}</strong>
        </button>)}
      </div>
      <div className="marketing-overview">
        {[['Follow-ups due',followUps,'nextDate'],['Upcoming Experience Centre visits',visits,'visitDate']].map(([title,items,date])=>
          <section className="studio-home-card" key={title}><h2>{title}</h2>
            {!items.length&&<p>{loading?'—':'None scheduled.'}</p>}
            {items.map(row=><div className="marketing-reminder" key={row.id}><button type="button" onClick={()=>openRecord(row)}>{row.title}</button><time>{row[date]}</time></div>)}
          </section>)}
      </div>
    </>}
    {draft&&<form className="accounts-form" onSubmit={save}>
      <h2>{draft.id?'Edit':'Add'} {draft.kind.toLowerCase()}</h2>
      <fieldset disabled={saving}>
        <div className="accounts-fields">
          {field(draft.kind==='Relationship'?'Name':'Title','title','text',null,true)}
          {field('Owner','owner')}
          {draft.kind==='Case study'&&<>
            {field('Source Studio project','projectId','text',projects)}{field('Study date','studyDate','date')}{field('Presentation date','presentationDate','date')}{field('Presentation status','presented','text',values(['Pending','Presented']))}{field('Location','location')}{field('Category','category')}{field('Architect','architect')}{field('Lighting designer','lightingDesigner')}{field('Reference link','referenceUrl','url')}{field('What we learned','learning','textarea')}{field('How to apply it','application','textarea')}
            {field('Site mockup link','mockupUrl','url')}
            {field('Brief','brief','textarea')}
            {field('What changed and why','decision','textarea')}
            {field('Result','outcome','textarea')}
            {field('Content stage','stage','text',values(caseStages),true)}
            {field('Sharing permission','approval','text',values(approvalOptions),true)}
            {field('Published portfolio link','portfolioUrl','url')}
          </>}
          {draft.kind==='Relationship'&&<>
            {field('Prospect status','prospectStage','text',values(stages))}{field('Research source','sourceUrl','url')}
            {field('Directory contact','contactId','text',data.contacts.map(c=>[c.id,[c.name,c.role].filter(Boolean).join(' · ')]))}
            {field('Project','projectId','text',projects)}{field('Relationship manager','managerId','text',(data.people||[]).map(p=>[p.id,p.name]))}{field('Client satisfaction','satisfaction','text',values(['Excellent','Good','Needs attention']))}{field('Communication history','communication','textarea')}{field('Publication permission','publicationPermission','text',values(approvalOptions))}{field('Organisation','organisation')}{field('Role','role')}{field('Next follow-up','nextDate','date')}
            {field('Notes','notes','textarea')}
          </>}
          {draft.kind==='Medium'&&<>{field('Platform','channel','text',values(mediums),true)}{field('Case study','caseStudyId','text',options('Case study'))}{field('Publish date','publishDate','date')}{field('Stage','stage','text',values(['Idea','Draft','In review','Approved','Published']))}{field('Content','notes','textarea')}{field('Published link','referenceUrl','url')}</>}
          {draft.kind==='Journal edition'&&<>{field('Edition date','editionDate','date',null,true)}{field('Stage','stage','text',values(['Draft','Scheduled','Published']))}{field('Cover photo','coverUrl','url')}{field('Cover headline','headline')}{[['siteNews','On our sites'],['studioNews','In the Studio'],['learning','Learning'],['industryNews','Industry news'],['liveEvents','Live & upcoming'],['projectStories','Project stories'],['notes','Editorial notes']].map(([k,label])=><React.Fragment key={k}>{field(label,k,'textarea')}</React.Fragment>)}</>}
          {['Lifestyle catalogue','Product guide'].includes(draft.kind)&&<>{field('Category','category')}{field('Stage','stage','text',values(caseStages))}{field('Publication link','referenceUrl','url')}{field('Content','notes','textarea')}</>}
          {draft.kind==='Enquiry'&&<>
            {field('Referring relationship','relationshipId','text',options('Relationship'))}
            {field('Case study','caseStudyId','text',options('Case study'))}
            {field('Enquiry source','channel','text',values(['Website','Instagram','Referral','Experience Centre','Event','Other']))}
            {field('Stage','stage','text',values(enquiryStages),true)}
            {field('Next follow-up','nextDate','date')}{field('Experience Centre visit date','visitDate','date')}
            {field('Proposal link','proposalUrl','url')}
            {field('Resulting Studio project','projectId','text',projects,draft.stage==='Won')}
            {field('Notes','notes','textarea')}
          </>}
        </div>
        <div className="accounts-actions"><button type="submit">{saving?'Saving…':'Save'}</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></div>
      </fieldset>
    </form>}
    {page==='Case Studies'&&<><nav className="accounts-banking-tabs">{['Daily Presentations','Case Study Library','Weekly Progress'].map(t=><button key={t} aria-pressed={(view||'Daily Presentations')===t} onClick={()=>setView(t)}>{t}</button>)}</nav>{view==='Weekly Progress'&&<div className="marketing-overview">{(data.people||[]).map(p=>{const day=new Date(today+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);const start=day.toISOString().slice(0,10);day.setUTCDate(day.getUTCDate()+6);const end=day.toISOString().slice(0,10);const weekly=rows.filter(r=>r.owner===p.name&&r.studyDate>=start&&r.studyDate<=end);return <section className="studio-home-card" key={p.id}><h2>{p.name}</h2><p>{weekly.length} / 7 studies</p><p>{weekly.filter(r=>r.presented==='Presented').length} / 7 presented</p></section>})}</div>}</>}
    {page==='Medium'&&<nav className="accounts-banking-tabs">{['',...mediums].map(t=><button key={t} aria-pressed={medium===t} onClick={()=>setMedium(t)}>{t||'All platforms'}</button>)}</nav>}
    {page==='Journal'&&<nav className="accounts-banking-tabs">{['Today’s Edition','Edition Editor','Previous Editions','Scheduled Editions'].map(t=><button key={t} aria-pressed={(view||'Today’s Edition')===t} onClick={()=>{setView(t);if(t==='Edition Editor'&&!readOnly){const existing=rows.find(r=>r.editionDate===today);existing?edit(existing):start('Journal edition',{editionDate:today,stage:'Draft',title:'enLIGHTen · '+today})}}}>{t}</button>)}</nav>}
    {page==='Analytics'&&<div className="marketing-overview">{[['Sales enquiries','Enquiry'],['Marketing case studies','Case study'],['Relationship records','Relationship'],['Publications','Medium'],['Journal editions','Journal edition']].map(([label,type])=><section key={label} className="studio-home-card"><h2>{label}</h2><strong>{data.records.filter(r=>r.kind===type).length}</strong></section>)}<section className="studio-home-card"><h2>Accessible Studio projects</h2><strong>{data.projects.length}</strong></section></div>}
    {page==='Relationships'&&<section className="studio-home-card"><h2>Assigned architect enquiries</h2><div className="accounts-scroll"><table><thead><tr><th>Project</th><th>Contact</th><th>Area</th><th>Relationship manager</th><th>Next follow-up</th><th>Stage</th></tr></thead><tbody>{data.records.filter(r=>r.kind==='Enquiry'&&r.assignmentDepartment==='marketing').map(r=><tr key={r.id}><td>{r.title}</td><td>{r.contact||'—'}</td><td>{[r.city,r.area].filter(Boolean).join(' · ')}</td><td>{r.owner||'Unassigned'}</td><td>{r.nextDate||'—'}</td><td>{r.stage}</td></tr>)}</tbody></table></div></section>}
    {kind&&<>
      <div className="accounts-toolbar"><input type="search" value={query} onChange={event=>setQuery(event.target.value)} aria-label={'Search '+page} placeholder={'Search '+page.toLowerCase()}/></div>
      <div className="accounts-scroll"><table>
        <thead><tr>{['Name','Linked records','Status','Owner','Next step','Actions'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{visible.map(row=><tr key={row.id}>
          <th scope="row"><strong>{row.title}</strong>{row.organisation&&<div>{row.organisation}</div>}</th>
          <td>{[projectName(row.projectId),recordName(row.relationshipId),recordName(row.caseStudyId),named(data.contacts,row.contactId)?.name].filter(Boolean).join(' · ')||'—'}</td>
          <td>{[row.prospectStage,row.stage,row.approval].filter(Boolean).join(' · ')||'—'}</td>
          <td>{row.owner||'—'}</td>
          <td>{row.nextDate&&<div>Follow up {row.nextDate}</div>}{row.visitDate&&<div>Visit {row.visitDate}</div>}
            {row.proposalUrl&&<a href={row.proposalUrl} target="_blank" rel="noreferrer">Open proposal</a>}
            {!row.nextDate&&!row.visitDate&&!row.proposalUrl&&'—'}</td>
          <td><details><summary>Details</summary>
            {[['Research source',row.sourceUrl],['Mockup',row.mockupUrl],['Portfolio',row.portfolioUrl]].filter(([,url])=>url).map(([label,url])=><div key={label}><a href={url} target="_blank" rel="noreferrer">{label}</a></div>)}
            {[['Brief',row.brief],['Design decision',row.decision],['Result',row.outcome],['Source',row.channel],['Role',row.role],['Notes',row.notes],['Study date',row.studyDate],['Presentation date',row.presentationDate],['Presentation status',row.presented],['Learning',row.learning],['Application',row.application],['Platform',row.channel],['Publish date',row.publishDate],['Edition date',row.editionDate],['Headline',row.headline],['On our sites',row.siteNews],['In the Studio',row.studioNews],['Industry news',row.industryNews],['Live & upcoming',row.liveEvents],['Project stories',row.projectStories],['Relationship manager',(data.people||[]).find(p=>p.id===row.managerId)?.name],['Communication',row.communication]].filter(([,value])=>value).map(([label,value])=><p key={label}><strong>{label}</strong><br/>{value}</p>)}
          </details>
          {!readOnly&&<div className="marketing-row-actions"><button type="button" disabled={saving} onClick={()=>edit(row)}>Edit</button>
            
          </div>}</td>
        </tr>)}
        {!visible.length&&!loading&&<tr><td colSpan={6}>{query?'No matching records.':'No records yet.'}</td></tr>}</tbody>
      </table></div>
    </>}
  </section>;
}
