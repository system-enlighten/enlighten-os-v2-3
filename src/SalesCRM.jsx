import React,{useEffect,useState,useRef} from 'react';
import {ClipboardList,Users,FileText,CalendarDays,MapPin,LocateFixed,ArrowLeft,CheckCircle2,Camera,X} from 'lucide-react';
import './Marketing.css';
import './SalesCapture.css';
import ResearchMap from './ResearchMap.jsx';
import SalesMockupRequests from './SalesMockupRequests.jsx';
import {readMomPhoto} from './MomPoints.jsx';
import {REFERENCE_ROLES,CONTACT_TYPE_OPTIONS,departmentForContact,inferContactTypeFromRole,findDatabaseReferences,salesEnquiryTitle,salesEnquiryLocation,isPrivateHomeEnquiry,salesDirectory,salesDirectoryMatches} from './sales-crm.mjs';

export const salesNavigation=[
 {id:'Agents',label:'Agents',group:'SALES',icon:Users},
 {id:'Pipeline',label:'Pipeline',group:'SALES',icon:ClipboardList},
 {id:'Follow-ups',label:'Follow-ups',group:'SALES',icon:CalendarDays},
 {id:'Research',label:'Research',group:'SALES',icon:MapPin},
 {id:'Enquiries',label:'Enquiries',group:'SALES',icon:ClipboardList},
 {id:'Timeline',label:'Timeline',group:'TIMELINE',icon:CalendarDays},
 {id:'Journal',label:'Journal',group:'TIMELINE',icon:FileText},
 {id:'Accounts & Customers',label:'Accounts & Customers',group:'BUSINESS',icon:Users},
 {id:'Design Proposals',label:'Design Proposals',group:'BUSINESS',icon:FileText},
 {id:'Team & Tasks',label:'Team & Tasks',group:'ADMIN',icon:Users},
 {id:'Performance',label:'Performance',group:'ADMIN',icon:ClipboardList},
 {id:'Feedback',label:'Feedback',group:'ADMIN',icon:FileText}
];
const stages=['New','Qualified','Consultation','Proposal sent','Negotiation / Review','Won','Lost'];
const displayStage={New:'Mature Lead',Qualified:'Establish Contact',Consultation:'Design Consultation','Proposal sent':'Proposal / Demo',Won:'Closed Won',Lost:'Closed Lost'};
const labelStage=s=>displayStage[s]||s;
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const blank={records:[],projects:[],contacts:[],people:[]};
const ncrAreas=['North Delhi','South Delhi','East Delhi','West Delhi','Central Delhi','Gurugram','Noida','Greater Noida','Faridabad','Ghaziabad'];
const enquiryLocation=r=>r.region==='Delhi NCR'?['Delhi NCR',r.city||'Area unspecified']:r.region==='Other cities'?['Other cities',r.city||'City unspecified']:['Location unspecified','Area unspecified'];
const currency=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(n));
const closed=r=>['Won','Lost'].includes(r.stage);

function SiteLocationMap({latitude,longitude,locating}){
 const lat=Number(latitude),lon=Number(longitude);
 const valid=latitude!=null&&longitude!=null&&String(latitude).trim()!==''&&String(longitude).trim()!==''&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
 const span=.004,lonSpan=span/Math.max(.15,Math.cos(lat*Math.PI/180));
 const bounds=[Math.max(-180,lon-lonSpan),Math.max(-85,Math.min(85,lat-span)),Math.min(180,lon+lonSpan),Math.max(-85,Math.min(85,lat+span))];
 const url=valid?'https://www.openstreetmap.org/export/embed.html?'+new URLSearchParams({bbox:bounds.join(','),layer:'mapnik',marker:lat+','+lon}):'';
 return <div className="sales-location-preview">
  {valid?<iframe key={url} title="Site location map with saved pin" src={url} referrerPolicy="no-referrer" loading="lazy"/>:<div className="sales-location-placeholder"><MapPin size={28} aria-hidden="true"/><span>{locating?'Finding your location…':'Capture your location to place a pin on the map'}</span></div>}
 </div>;
}

const photoIds=value=>{try{const ids=JSON.parse(value||'[]');return Array.isArray(ids)?ids:[];}catch{return [];}};
function SalesPhotoThumb({id,leadId,request,onRemove,preview}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{if(preview)return;let live=true;request('getSalesSitePhoto',{id,leadId},'POST',60000).then(r=>{if(live)setUrl(r.url)}).catch(()=>{if(live)setFailed(true)});return()=>{live=false};},[id,leadId,request,preview]);
 return <div className="sales-photo-thumb">{(preview||url)?<img src={preview||url} alt="Site photo"/>:<span>{failed?'Unavailable':'Loading…'}</span>}{onRemove&&<button type="button" aria-label="Remove photo" onClick={onRemove}><X size={14}/></button>}</div>;
}

export default function SalesCRM({page,pipelineTab,onNavigate,request,user}){
 const [data,setData]=useState(blank),[tab,setTab]=useState('Site Survey'),[followup,setFollowup]=useState('Upcoming / overdue'),[accountTab,setAccountTab]=useState('Architect Accounts');
 const [selected,setSelected]=useState(''),[draft,setDraft]=useState(null),[query,setQuery]=useState('');
 const [activity,setActivity]=useState(null);
 const photoInput=useRef(null),[photoBusy,setPhotoBusy]=useState(false),[photoError,setPhotoError]=useState(''),[photoPreviews,setPhotoPreviews]=useState({});
 const [locating,setLocating]=useState(false),[locationError,setLocationError]=useState('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const [refreshingDirectory,setRefreshingDirectory]=useState(false),[directoryError,setDirectoryError]=useState('');
 const directoryRequest=useRef(null);
 function refreshDirectory(){
  if(directoryRequest.current)return;
  setRefreshingDirectory(true);
  setDirectoryError('');
  directoryRequest.current=request('getSalesWorkspace',{},'POST').then(({contacts,projects})=>{
   setData(current=>({...current,contacts,projects}));
  }).catch(()=>{
   setDirectoryError('Could not refresh the Directory.');
  }).finally(()=>{
   directoryRequest.current=null;
   setRefreshingDirectory(false);
  });
 }

 const readOnly=/^viewer$/i.test(user.appAccess);
 const leads=data.records.filter(r=>r.kind==='Enquiry');
 const relationships=data.records.filter(r=>r.kind==='Relationship');
 const active=leads.find(r=>r.id===selected);
 const directory=salesDirectory(data.contacts,leads);
 const directoryContact=directory.byEnquiry.get(active?.id);
 const linkedDraftContact=directory.contacts.find(contact=>contact.id===draft?.architectContactId);
 const directoryMatches=draft&&!draft.architectContactId?salesDirectoryMatches(directory.contacts,draft):[];
 const privateHome=isPrivateHomeEnquiry(active);
 const privateDraft=isPrivateHomeEnquiry(draft);
 const surveyDraft=draft?.channel==='Site survey'&&draft?.stage==='New'&&page==='Research';
 const briefEnquiry=!surveyDraft&&(!draft?.id||page==='Enquiries'||page==='Research');
 async function load(){setLoading(true);setError('');try{setData(await request('getSalesWorkspace',{},'POST'));}catch(e){setError(e.message);}finally{setLoading(false);}}
 useEffect(()=>{load();},[request]);
 useEffect(()=>{setSelected('');setDraft(null);setActivity(null);setQuery('');setTab('Site Survey');},[page]);
 const start=(fields={})=>{setActivity(null);refreshDirectory();setLocationError('');setPhotoError('');setDraft({kind:'Enquiry',stage:'New',owner:user.name,createId:crypto.randomUUID(),...fields});};
 const edit=row=>{refreshDirectory();setLocationError('');setPhotoError('');setDraft({...row,activity:''});};
 const open=id=>{setDraft(null);setActivity(null);setSelected(id);};
 const change=(key,value)=>setDraft(d=>{
  const next={...d,[key]:value};
  if(key==='region')return {...next,city:''};
  if(key==='contactType')return {...next,assigneeId:'',assignmentDepartment:departmentForContact(value)};
  if(key==='referenceName')return {...next,referenceFromDatabase:'',referenceContactId:'',relationshipId:'',referenceProjectId:''};
  if(key==='architectContactId'){
   const picked=directory.contacts.find(c=>c.id===value);
   if(picked){
    if(!d.contact||d.architectContactId)next.contact=picked.name||'';
    if(!d.phone||d.architectContactId)next.phone=picked.mobile||next.phone||'';
    if(!d.email||d.architectContactId)next.email=picked.email||next.email||'';
    if(!d.contactType){
     const inferred=inferContactTypeFromRole(picked.role);
     if(inferred){next.contactType=inferred;next.assignmentDepartment=departmentForContact(inferred);next.assigneeId='';}
    }
   }
  }
  return next;
 });
 const confirmReference=match=>setDraft(d=>({...d,referenceName:match.name,referenceRole:match.role||d.referenceRole||'Client',referenceContactId:match.contactId||'',relationshipId:match.relationshipId||'',referenceProjectId:match.projectId||'',referenceFromDatabase:'yes'}));
 const referenceMatches=draft&&!surveyDraft?findDatabaseReferences(draft.referenceName,{contacts:data.contacts,projects:data.projects,relationships}):[];
 const referenceConfirmed=Boolean(draft&&(draft.referenceFromDatabase==='yes'||draft.referenceContactId||draft.relationshipId||draft.referenceProjectId));
 const fields=(label,key,type='text',choices=null,required=false)=>{
  const props={value:draft[key]||'',required,onFocus:key==='referenceName'?refreshDirectory:undefined,onChange:e=>change(key,e.target.value)};
  return <label>{label}{choices?<select {...props}><option value="">Choose…</option>{props.value&&!choices.some(([v])=>v===props.value)&&<option value={props.value}>{props.value}</option>}{choices.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>:type==='textarea'?<textarea rows={3} {...props}/>:<input type={type} {...props}/>}</label>;
 };
 const directoryField=draft&&<section className="sales-reference-lookup" aria-label="Directory contact">
  <h4>Directory contact <span>(optional)</span></h4>
  {draft.architectContactId?<div className="sales-reference-match">
   <span>{linkedDraftContact?.name||'Linked contact unavailable'}</span>
   <button type="button" onClick={()=>change('architectContactId','')}>Unlink</button>
  </div>:directoryMatches.length>0?<div className="sales-reference-matches">
   {directoryMatches.map(match=><div className="sales-reference-match" key={match.id}>
    <span><strong>{match.name}</strong>{[match.role,match.projectName,match.mobile].filter(Boolean).map(value=>' · '+value).join('')}</span>
    <button type="button" aria-label={'Link '+match.name} onClick={()=>change('architectContactId',match.id)}>Link</button>
   </div>)}
  </div>:<p role="status">{refreshingDirectory?'Checking the Directory…':directoryError||
   (draft.contact?.trim()||draft.phone?.trim()?'No directory matches. You can save with the contact details entered.':'Enter a name or phone number to find an existing contact.')}</p>}
 </section>;
 const opts=a=>a.map(s=>[s,s]);
 const assigneeOptions=(data.people||[]).filter(p=>p.department===departmentForContact(draft?.contactType)).map(p=>[p.id,p.name]);
 const named=id=>data.records.find(r=>r.id===id)?.title;
 const projectName=id=>data.projects.find(p=>p.id===id)?.name;
 async function addPhotos(e){
  const files=Array.from(e.target.files||[]);e.target.value='';if(!files.length||photoBusy)return;
  const leadId=draft.id||draft.createId,ids=photoIds(draft.sitePhotosJson);
  if(ids.length+files.length>12){setPhotoError('Add up to 12 photos.');return;}
  setPhotoBusy(true);setPhotoError('');
  try{for(const file of files){
   const image=await readMomPhoto(file);
   const result=await request('uploadSalesSitePhoto',{leadId,mimeType:'image/jpeg',base64:image.original.split(',')[1]},'POST',120000);
   setPhotoPreviews(previous=>({...previous,[result.id]:image.preview}));
   setDraft(d=>d&&(d.id||d.createId)===leadId?{...d,sitePhotosJson:JSON.stringify([...photoIds(d.sitePhotosJson),result.id])}:d);
  }}catch(e){setPhotoError(e.message);}finally{setPhotoBusy(false);}
 }
 async function save(e){e.preventDefault();if(saving||photoBusy)return;setSaving(true);setError('');try{
  const row=await request('saveSalesRecord',{...draft,title:salesEnquiryTitle(draft)},'POST');
  setData(d=>({...d,records:[...d.records.filter(r=>r.id!==row.id),row]}));setDraft(null);setSelected(row.id);
 }catch(e){setError(e.message);}finally{setSaving(false);}}
 const startActivity=(stage=active.stage)=>{setActivity({stage:stages.includes(stage)?stage:'New',note:'',projectId:active.projectId||''});setError('');};
 async function saveActivity(event){
  event.preventDefault();
  if(saving||readOnly)return;
  const note=activity.note.trim();
  if(activity.stage===active.stage&&!note){setError('Enter an activity note or choose a new stage.');return;}
  setSaving(true);setError('');
  try{
   const row=await request('saveSalesRecord',{...active,stage:activity.stage,activity:note,
    projectId:activity.stage==='Won'?activity.projectId:active.projectId},'POST');
   setData(current=>({...current,records:current.records.map(record=>record.id===row.id?row:record)}));
   setActivity(null);
  }catch(error){setError(error.message);}finally{setSaving(false);}
 }
 const rows=leads.filter(r=>{
  if(page==='Research'&&tab==='Site Survey'&&r.channel!=='Site survey'&&!r.surveyUrl&&!photoIds(r.sitePhotosJson).length)return false;
  if(page==='Design Proposals'&&!r.proposalUrl&&!r.designScope&&!['Proposal sent','Negotiation / Review','Won'].includes(r.stage))return false;
  if(page==='Accounts & Customers'&&r.stage!=='Won')return false;
  if(page==='Follow-ups'&&(!r.nextDate||(followup==='Closed'? !closed(r):followup==='Overdue'?closed(r)||r.nextDate>=today():followup==='Upcoming'?closed(r)||r.nextDate<today():closed(r))))return false;
  if(['Enquiries','Pipeline'].includes(page)&&r.channel==='Site survey'&&r.stage==='New')return false;
  return [r.title,r.contact,r.area,r.city,r.region,r.owner,r.contactType,r.developmentType,r.architecturePractice,r.siteStage,labelStage(r.stage)].some(v=>String(v||'').toLowerCase().includes(query.toLowerCase()));
 });
 function location(){
  setLocationError('');
  if(!navigator.geolocation){setLocationError('Location unavailable. Enter the address manually.');return;}
  const draftId=draft.id||draft.createId;
  setLocating(true);
  navigator.geolocation.getCurrentPosition(({coords})=>{
   setDraft(d=>d&&(d.id||d.createId)===draftId?{...d,latitude:String(coords.latitude),longitude:String(coords.longitude)}:d);
   setLocating(false);
  },()=>{setLocating(false);setLocationError('Location could not be captured. Allow location access or enter the address below.');},{timeout:15000,enableHighAccuracy:true});
 }

 const tabs=page==='Research'?['Site Survey',...(!readOnly?['Capture Lead']:[]),'All Leads','Research Map']:page==='Accounts & Customers'?['Architect Accounts','Customers']:null;
 if(page==='Pipeline'&&pipelineTab==='Tasks')return <section className="sales-dashboard"><h1>Pipeline tasks</h1><div className="accounts-scroll"><table><thead><tr><th>Opportunity</th><th>Next action</th><th>Owner</th><th>Due</th></tr></thead><tbody>{leads.filter(r=>!closed(r)&&r.assignmentDepartment!=='marketing').map(r=><tr key={r.id}><td>{r.title}</td><td>{r.nextDate?'Follow up':r.channel==='Site survey'&&r.stage==='New'?'Review surveyed lead':({New:'Establish contact',Qualified:'Arrange consultation',Consultation:'Prepare proposal','Proposal sent':'Review proposal','Negotiation / Review':'Confirm decision'}[r.stage]||'Review opportunity')}</td><td>{r.owner||'Unassigned'}</td><td>{r.nextDate||'—'}</td></tr>)}</tbody></table></div></section>;
 return <section className="accounts marketing-workspace sales-crm">
  {tabs&&<nav className="accounts-banking-tabs" aria-label="Sales views">{tabs.map(t=><button type="button" key={t} aria-pressed={(page==='Research'?tab:accountTab)===t} onClick={()=>{setSelected('');setDraft(null);if(page==='Research'){setTab(t);if(t==='Capture Lead'&&!readOnly)start({channel:'Site survey'});}else setAccountTab(t);}}>{t}</button>)}</nav>}
  <header className="wih-register-head marketing-heading"><h1 className="studio-page-heading">{page==='Home'?'Sales overview':page}</h1>
   {!readOnly&&<button type="button" disabled={loading||saving} onClick={()=>start({channel:page==='Research'?'Site survey':'Inbound enquiry'})}>＋ {page==='Research'?'Capture lead':'Add enquiry'}</button>}
  </header>
  {error&&<p role="alert" className="accounts-error">{error} <button type="button" onClick={load}>Refresh</button></p>}
  {page==='Home'&&<div className="marketing-overview">{[['Open leads',leads.filter(r=>!closed(r)).length],['Follow-ups due',leads.filter(r=>!closed(r)&&r.nextDate&&r.nextDate<=today()).length],['Won',leads.filter(r=>r.stage==='Won').length]].map(([k,v])=><button key={k} onClick={()=>onNavigate(k==='Follow-ups due'?'Follow-ups':k==='Open leads'?'Pipeline':'Accounts & Customers')}>{k}<strong>{loading?'—':v}</strong></button>)}</div>}
  {draft&&<form className="sales-capture-form" onSubmit={save}>
   <header className="sales-capture-heading"><button type="button" className="sales-capture-back" disabled={saving} onClick={()=>setDraft(null)}><ArrowLeft size={16}/> Back to {page}</button><h2>{draft.id?'Edit record':surveyDraft?'Capture a lead':'Add enquiry'}</h2><p>{surveyDraft?'Record the site, people and survey details.':briefEnquiry?'Record the enquiry source, contact and project details.':'Update the opportunity and its next steps.'}</p></header>
   <fieldset disabled={saving} className="sales-capture-body">
{surveyDraft?<>
    <section className="sales-capture-section sales-location-section" aria-label="Site location">
     <div className="sales-location-heading"><MapPin size={24}/><div><h3>Site location</h3><p>{draft.latitude&&draft.longitude?'Location captured':'Capture your position or enter the site address.'}</p></div></div>
     <button type="button" className="sales-locate-button" onClick={location} disabled={locating}><LocateFixed size={19}/>{locating?'Finding your location…':draft.latitude&&draft.longitude?'Update current location':'Use current location'}</button>
     <SiteLocationMap latitude={draft.latitude} longitude={draft.longitude} locating={locating}/>
     {draft.latitude&&draft.longitude&&<div className="sales-location-result"><CheckCircle2 size={17}/><span>{Number(draft.latitude).toFixed(5)}, {Number(draft.longitude).toFixed(5)}</span><a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(draft.latitude+','+draft.longitude)} target="_blank" rel="noreferrer">View on map ↗</a></div>}
     {locationError&&<p role="alert" className="sales-location-error">{locationError}</p>}
     <div className="sales-question-grid">{fields('Area / locality','area')}{fields('House / plot number','houseNumber')}</div>
    </section>
    <section className="sales-capture-section"><h3>Project details</h3><div className="sales-question-grid">
     {fields('Project type','projectType','text',opts(['Residential','Commercial','Hospitality','Retail','Other']))}{fields('Construction stage','siteStage')}{fields('Development type','developmentType','text',opts(['Builder development','Private house','Commercial','Other']))}{fields('Architect / practice','architecturePractice')}<div className="sales-photo-field"><span>Site photos</span><div className="sales-photo-list">{photoIds(draft.sitePhotosJson).map(id=><SalesPhotoThumb key={id} id={id} leadId={draft.id||draft.createId} request={request} preview={photoPreviews[id]} onRemove={()=>change('sitePhotosJson',JSON.stringify(photoIds(draft.sitePhotosJson).filter(x=>x!==id)))}/>)}<button type="button" className="sales-add-photo" disabled={photoBusy||photoIds(draft.sitePhotosJson).length>=12} onClick={()=>photoInput.current.click()}><Camera size={22}/>{photoBusy?'Adding…':'Add photo'}</button></div><input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={addPhotos}/>{photoError&&<p role="alert">{photoError}</p>}</div>{draft.surveyUrl&&fields('Survey link','surveyUrl','url')}
    </div></section>
    <section className="sales-capture-section"><h3>Contact details</h3><div className="sales-question-grid">
     {fields('Contact name','contact')}{fields('Phone','phone','tel')}{fields('Email','email','email')}{fields('Contact type','contactType','text',CONTACT_TYPE_OPTIONS)}{draft.contactType&&<label>Aligned department<input readOnly value={departmentForContact(draft.contactType)==='marketing'?'Marketing · Relationship Management':'Sales'}/></label>}{draft.contactType&&fields('Assigned to','assigneeId','text',assigneeOptions)}{directoryField}
    </div></section>
<section className="sales-capture-section"><h3>Notes and follow-up</h3><div className="sales-question-grid">{fields('Notes','notes','textarea')}</div></section>
    {!privateDraft&&<section className="sales-capture-section"><h3>Lighting information</h3><div className="sales-question-grid">{fields('Lighting consultant','lightingConsultant')}{fields('Lighting approach','lightingApproach','textarea')}</div></section>}</>:<>
    <section className="sales-capture-section"><h3>Lead source & reference</h3><div className="sales-question-grid">
     {fields('Lead source','channel','text',opts(['Site survey','Architect referral','Client referral','Builder referral','Inbound enquiry','Website','Instagram','Social media','Existing client','Referral','Experience Centre','Event','Other']))}{fields('Referred by','referenceName')}{referenceConfirmed?<div className="sales-reference-lookup" role="status"><p>Confirmed from enLIGHTen database: <strong>{draft.referenceName||named(draft.relationshipId)||projectName(draft.referenceProjectId)}</strong>{draft.referenceRole?` · ${draft.referenceRole}`:''}{draft.referenceProjectId&&projectName(draft.referenceProjectId)?` · Project: ${projectName(draft.referenceProjectId)}`:''}</p><div className="sales-reference-actions"><button type="button" onClick={()=>setDraft(d=>({...d,referenceFromDatabase:'',referenceContactId:'',relationshipId:'',referenceProjectId:''}))}>Change</button></div></div>:String(draft.referenceName||'').trim().length>=2&&(referenceMatches.length>0&&draft.referenceFromDatabase!=='no'?<div className="sales-reference-lookup"><p><strong>Is this from an enLIGHTen project?</strong> Matching records found in your database:</p><div className="sales-reference-matches">{referenceMatches.map(m=><div className="sales-reference-match" key={m.key}><span><strong>{m.name}</strong>{' · '}{[m.rawRole||m.role,m.company,m.projectNo&&m.projectName?`${m.projectNo} · ${m.projectName}`:m.projectName].filter(Boolean).join(' · ')}</span><button type="button" className="sales-reference-confirm" onClick={()=>confirmReference(m)}>Confirm &amp; add</button></div>)}</div><div className="sales-reference-actions"><button type="button" onClick={()=>setDraft(d=>({...d,referenceFromDatabase:'no',referenceContactId:'',relationshipId:'',referenceProjectId:''}))}>Not from an enLIGHTen project</button></div></div>:<div className="sales-reference-lookup is-missing">{refreshingDirectory?<p role="status">Checking the Directory…</p>:<><p>{directoryError||'No matching contact in the Directory. You can enter the reference relationship and notes below.'}</p><div className="sales-reference-actions"><button type="button" onClick={refreshDirectory}>Refresh Directory</button></div></>}</div>)}{fields('Reference relationship','referenceRole','text',opts(REFERENCE_ROLES))}{fields('Reference notes','referenceNotes','textarea')}</div></section>    <section className="sales-capture-section"><h3>Contact details</h3><div className="sales-question-grid">
     {fields('Contact name','contact')}{fields('Phone','phone','tel')}{fields('Email','email','email')}{fields('Contact type','contactType','text',CONTACT_TYPE_OPTIONS)}{draft.contactType&&<label>Aligned department<input readOnly value={departmentForContact(draft.contactType)==='marketing'?'Marketing · Relationship Management':'Sales'}/></label>}{draft.contactType&&fields('Assigned to','assigneeId','text',assigneeOptions)}{directoryField}
    </div></section>
{briefEnquiry?<>
    <section className="sales-capture-section"><h3>Project details</h3><div className="sales-question-grid">
     {fields('Project type','projectType','text',opts(['Residential','Commercial','Hospitality','Retail','Other']))}{fields('Construction stage','siteStage')}{fields('Development type','developmentType','text',opts(['Builder development','Private house','Commercial','Other']))}{fields('Architect / practice','architecturePractice')}
    </div></section>
<section className="sales-capture-section"><h3>Location (optional)</h3><div className="sales-question-grid">{fields('Region','region','text',opts(['Delhi NCR','Other cities']))}{draft.region==='Delhi NCR'?fields('Area / city','city','text',opts(ncrAreas)):draft.region==='Other cities'?fields('City','city'):null}{fields('Area / locality','area')}{fields('House / plot number','houseNumber')}</div><details><summary>Location pin</summary><button type="button" className="sales-locate-button" onClick={location} disabled={locating}><LocateFixed size={19}/>{locating?'Finding your location…':'Use current location'}</button><SiteLocationMap latitude={draft.latitude} longitude={draft.longitude} locating={locating}/>{locationError&&<p role="alert">{locationError}</p>}</details></section></>:<>
    <section className="sales-capture-section"><h3>Project details</h3><div className="sales-question-grid">
     {fields('Project type','projectType','text',opts(['Residential','Commercial','Hospitality','Retail','Other']))}{fields('Construction stage','siteStage')}{fields('Development type','developmentType','text',opts(['Builder development','Private house','Commercial','Other']))}{fields('Architect / practice','architecturePractice')}<div className="sales-photo-field"><span>Site photos</span><div className="sales-photo-list">{photoIds(draft.sitePhotosJson).map(id=><SalesPhotoThumb key={id} id={id} leadId={draft.id||draft.createId} request={request} preview={photoPreviews[id]} onRemove={()=>change('sitePhotosJson',JSON.stringify(photoIds(draft.sitePhotosJson).filter(x=>x!==id)))}/>)}<button type="button" className="sales-add-photo" disabled={photoBusy||photoIds(draft.sitePhotosJson).length>=12} onClick={()=>photoInput.current.click()}><Camera size={22}/>{photoBusy?'Adding…':'Add photo'}</button></div><input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={addPhotos}/>{photoError&&<p role="alert">{photoError}</p>}</div>{draft.surveyUrl&&fields('Survey link','surveyUrl','url')}
    </div></section>
    <section className="sales-capture-section sales-location-section" aria-label="Site location">
     <div className="sales-location-heading"><MapPin size={24}/><div><h3>Site location</h3><p>{draft.latitude&&draft.longitude?'Location captured':'Capture your position or enter the site address.'}</p></div></div>
     <button type="button" className="sales-locate-button" onClick={location} disabled={locating}><LocateFixed size={19}/>{locating?'Finding your location…':draft.latitude&&draft.longitude?'Update current location':'Use current location'}</button>
     <SiteLocationMap latitude={draft.latitude} longitude={draft.longitude} locating={locating}/>
     {draft.latitude&&draft.longitude&&<div className="sales-location-result"><CheckCircle2 size={17}/><span>{Number(draft.latitude).toFixed(5)}, {Number(draft.longitude).toFixed(5)}</span><a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(draft.latitude+','+draft.longitude)} target="_blank" rel="noreferrer">View on map ↗</a></div>}
     {locationError&&<p role="alert" className="sales-location-error">{locationError}</p>}
     <div className="sales-question-grid">{fields('Area / locality','area')}{fields('House / plot number','houseNumber')}</div>
    </section>
<section className="sales-capture-section"><h3>Opportunity</h3><div className="sales-question-grid">{fields('Sales owner','owner')}{!privateDraft&&fields('Case study','caseStudyId','text',data.records.filter(r=>r.kind==='Case study').map(r=>[r.id,r.title]))}{!privateDraft&&fields('Next follow-up','nextDate','date')}{!privateDraft&&fields('Experience Centre visit','visitDate','date')}
    </div></section>
    <section className="sales-capture-section"><h3>Design proposal</h3><div className="sales-question-grid">
     {fields('Design scope','designScope','textarea')}{fields('Design fee (INR)','designFee','number')}{fields('Payment milestones','milestones','textarea')}{fields('Proposal document link','proposalUrl','url')}{(!privateDraft||draft.stage==='Won')&&fields('Resulting Studio project','projectId','text',data.projects.map(p=>[p.id,[p.number,p.name].filter(Boolean).join(' · ')]),draft.stage==='Won')}
    </div></section>
<section className="sales-capture-section"><h3>Notes and follow-up</h3><div className="sales-question-grid">{fields('Notes','notes','textarea')}</div></section>
    {!privateDraft&&<section className="sales-capture-section"><h3>Lighting information</h3><div className="sales-question-grid">{fields('Lighting consultant','lightingConsultant')}{fields('Lighting approach','lightingApproach','textarea')}</div></section>}</>}
</>}
<footer className="sales-capture-actions"><button type="button" onClick={()=>setDraft(null)}>Cancel</button><button type="submit" disabled={photoBusy} className="sales-capture-save">{saving?'Saving…':draft.id?'Save changes':surveyDraft?'Save lead':'Save enquiry'}</button></footer>
   </fieldset>
  </form>}

  {!draft&&active&&<div className="sales-record">
   <button type="button" className="sales-record-back" onClick={()=>open('')}><ArrowLeft size={15} aria-hidden="true"/> Back to register</button>
   <header className="sales-record-header">
    <h2>{active.title}</h2>
    {!readOnly&&<div className="sales-record-actions">
     <button type="button" disabled={saving} onClick={()=>startActivity()}>Log activity</button>
     {active.channel==='Site survey'&&active.stage==='New'&&<button type="button" onClick={()=>{setDraft({...active,stage:'Qualified',activity:'Converted surveyed lead to enquiry'});}}>Convert to enquiry</button>}
    </div>}
   </header>
   <ol className="sales-stage-path" aria-label="Sales stages">{[...stages.slice(0,-2),active.stage==='Lost'?'Lost':'Won'].map(s=><li key={s} aria-current={active.stage===s?'step':undefined}>{readOnly?labelStage(s):<button type="button" disabled={saving} onClick={()=>startActivity(s)}>{labelStage(s)}</button>}</li>)}</ol>
   {activity&&<form className="sales-capture-section studio-home-card" onSubmit={saveActivity}>
    <h2>Log activity</h2>
    <fieldset disabled={saving}>
     <div className="sales-question-grid">
      <label>Stage<select autoFocus value={activity.stage} onChange={event=>setActivity({...activity,stage:event.target.value})}>{stages.map(stage=><option key={stage} value={stage}>{labelStage(stage)}</option>)}</select></label>
      <label>Activity note<textarea rows={3} value={activity.note} onChange={event=>setActivity({...activity,note:event.target.value})}/></label>
      {activity.stage==='Won'&&<label>Resulting Studio project<select required value={activity.projectId} onChange={event=>setActivity({...activity,projectId:event.target.value})}><option value="">Choose…</option>{data.projects.map(project=><option key={project.id} value={project.id}>{[project.number,project.name].filter(Boolean).join(' · ')}</option>)}</select></label>}
     </div>
     <footer className="sales-capture-actions"><button type="button" onClick={()=>setActivity(null)}>Cancel</button><button className="sales-capture-save" type="submit">Save activity</button></footer>
    </fieldset>
   </form>}
   <section className="sales-record-card sales-enquiry-details" aria-labelledby="sales-enquiry-details-heading">
    <header className="sales-card-header">
     <h2 id="sales-enquiry-details-heading">Enquiry details</h2>
     {!readOnly&&<div className="sales-record-actions"><button type="button" disabled={saving} onClick={()=>{setActivity(null);edit(active);}}>Edit details</button></div>}
    </header>
    <dl className="sales-record-fields">{[['Contact',active.contact],['Phone',active.phone],['Email',active.email||directoryContact?.email],['Location',salesEnquiryLocation(active)],['Owner',active.owner],['Contact type',active.contactType||(privateHome?'Private homeowner':'')],['Assigned department',active.assignmentDepartment==='marketing'?'Marketing · Relationship Management':active.assignmentDepartment==='sales'?'Sales':active.assignmentDepartment],['Directory contact',active.architectContactId?directory.contacts.find(contact=>contact.id===active.architectContactId)?.name||'Linked contact unavailable':''],['Region',active.region],['Area / city',active.city],['Source',active.channel],['Architect',active.architecturePractice],['Referral',[active.referenceName||named(active.relationshipId),projectName(active.referenceProjectId)].filter(Boolean).join(' · ')],['Reference relationship',active.referenceRole],['Reference contact',data.contacts.find(c=>c.id===active.referenceContactId)?.name],['Reference notes',active.referenceNotes],['Development type',active.developmentType],['Construction stage',active.siteStage],...(privateHome?[]:[['Builder / owner',active.siteOwner],['Lighting consultant',active.lightingConsultant],['Lighting approach',active.lightingApproach],['Case study',named(active.caseStudyId)],['Next follow-up',active.nextDate],['Visit',active.visitDate],['Project',projectName(active.projectId)]])].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v||'—'}</dd></div>)}</dl>
   </section>
   {active.latitude&&active.longitude&&<SiteLocationMap latitude={active.latitude} longitude={active.longitude}/>}
   {photoIds(active.sitePhotosJson).length>0&&<section className="studio-home-card"><h2>Site photos</h2><div className="sales-photo-list">{photoIds(active.sitePhotosJson).map(id=><SalesPhotoThumb key={id} id={id} leadId={active.id} request={request} preview={photoPreviews[id]}/>)}</div></section>}<section className="studio-home-card sales-record-card"><header className="sales-card-header"><h2>Design proposal</h2></header><p>{active.designScope||'Scope pending'}</p><strong>{active.designFee?currency(active.designFee):'Fee pending'}</strong><p>{active.milestones}</p>{active.proposalUrl&&<a href={active.proposalUrl} target="_blank" rel="noreferrer">Open proposal</a>}</section>
   <SalesMockupRequests key={active.id} enquiry={active} request={request} readOnly={readOnly}/>
   <section className="studio-home-card sales-record-card"><header className="sales-card-header"><h2>Activity timeline</h2></header>{JSON.parse(active.salesHistory||'[]').slice().reverse().map((event,i)=><p key={i}><strong>{labelStage(event.stage)}</strong> · {event.note}<br/><small>{event.at} · {event.by}</small></p>)}</section>
  </div>}
  {!draft&&!active&&page!=='Home'&&page==='Accounts & Customers'&&accountTab==='Architect Accounts'&&<div className="accounts-scroll"><table><thead><tr><th>Architect / practice</th><th>Contact</th><th>Opportunity</th></tr></thead><tbody>{data.contacts.filter(c=>/architect|interior/i.test(c.role)).map(c=><tr key={c.id}><td>{c.name}</td><td>{c.role}</td><td>{!readOnly&&<button onClick={()=>start({architectContactId:c.id,architecturePractice:c.name,channel:'Architect referral'})}>Add referral</button>}</td></tr>)}</tbody></table></div>}
  {!draft&&!active&&['Home','Pipeline'].includes(page)&&<section className="sales-dashboard"><h2>Sales pipeline</h2><div className="sales-pipeline">{stages.map(stage=><article key={stage}><h3>{labelStage(stage)}</h3><strong>{leads.filter(r=>r.stage===stage).length}</strong>{leads.filter(r=>r.stage===stage).slice(0,5).map(r=><button key={r.id} onClick={()=>open(r.id)}>{r.title}</button>)}</article>)}</div>{page==='Home'&&<><h2>Follow-ups due</h2>{leads.filter(r=>!closed(r)&&r.nextDate&&r.nextDate<=today()).map(r=><button key={r.id} onClick={()=>open(r.id)}>{r.title} · {r.nextDate}</button>)}</>}</section>}
  {!draft&&!active&&page==='Research'&&tab==='Research Map'&&<ResearchMap rows={rows} open={open}/>}
  {!draft&&!active&&page==='Follow-ups'&&<nav className="accounts-banking-tabs">{['Upcoming / overdue','Overdue','Upcoming','Closed'].map(v=><button key={v} aria-pressed={followup===v} onClick={()=>setFollowup(v)}>{v}</button>)}</nav>}
  {!draft&&!active&&page!=='Home'&&!(page==='Research'&&tab==='Research Map')&&!(page==='Accounts & Customers'&&accountTab==='Architect Accounts')&&<>
   <div className="accounts-toolbar"><input type="search" aria-label="Find opportunity" placeholder="Find opportunity" value={query} onChange={e=>setQuery(e.target.value)}/></div>
   {page==='Enquiries'?<EnquiryGroups rows={rows} open={open}/>:<div className="accounts-scroll"><table><thead><tr>{['Project','Stage','Contact','Area','Owner','Next follow-up','Design fee'].map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.id}><td><button onClick={()=>open(r.id)}>{r.title}</button></td><td>{labelStage(r.stage)}</td><td>{r.contact||'—'}</td><td>{r.area||'—'}</td><td>{r.owner||'—'}</td><td>{r.nextDate||'—'}</td><td>{r.designFee?currency(r.designFee):'—'}</td></tr>)}{!loading&&!rows.length&&<tr><td colSpan={7}>No opportunities found.</td></tr>}</tbody>
   </table></div>}
  </>}
 </section>;
}

function EnquiryGroups({rows,open}){
 const groups=new Map();
 for(const r of rows){const [region,city]=enquiryLocation(r);if(!groups.has(region))groups.set(region,new Map());const cities=groups.get(region);if(!cities.has(city))cities.set(city,[]);cities.get(city).push(r);}
 return <div className="enquiry-groups">{['Delhi NCR','Other cities','Location unspecified'].map(region=>{const cities=groups.get(region)||new Map();const labels=region==='Delhi NCR'?[...ncrAreas,...[...cities.keys()].filter(c=>!ncrAreas.includes(c))]:[...cities.keys()].sort();return <details key={region} open><summary>{region} <small>{[...cities.values()].reduce((n,list)=>n+list.length,0)} enquiries</small></summary>{labels.map(city=>{const list=cities.get(city)||[];return <details key={city}><summary>{city} <small>{list.length} enquiries</small></summary><div className="accounts-scroll"><table><thead><tr>{['Project','Contact','Locality','Source','Assigned department','Assigned to','Stage'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{list.map(r=><tr key={r.id}><td><button onClick={()=>open(r.id)}>{r.title}</button></td><td>{r.contact||'—'}</td><td>{r.area||'—'}</td><td>{r.channel||'—'}</td><td>{r.assignmentDepartment==='marketing'?'Marketing':r.assignmentDepartment==='sales'?'Sales':'Unassigned'}</td><td>{r.owner||'Unassigned'}</td><td>{labelStage(r.stage)}</td></tr>)}{!list.length&&<tr><td colSpan={7}>No enquiries.</td></tr>}</tbody></table></div></details>})}</details>})}</div>;
}
