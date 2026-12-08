import React,{useEffect,useRef,useState} from 'react';
import {CompanyDocument,downloadCompanyDocument,letterDate,printCompanyDocument} from './CompanyDocuments.jsx';
import './HROfferLetters.css';

const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const formatMoney=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const company='Enlighten Designs';
const location='E-256, Naraina Vihar, New Delhi 110028';
const terms=[
 ['Notice Period','A mandatory notice period of 45 days is required in the event of resignation. If the employee does not serve the required notice period, the final settlement and salary dues will be released 45 days after the last working day.'],
 ['Casual Leave Policy','Casual leave encashment or reimbursement will be applicable only after the successful completion of six (6) months of continuous employment. Employees leaving the organization before completing six months will not be eligible for reimbursement of accumulated casual leaves.'],
 ['Job Responsibilities','As Enlighten Designs operates in the field of lighting design, the preparation and execution of lighting mock-ups form an integral part of the job profile. Employees may be required to undertake one site visit per week after sunset, depending on project requirements.'],
 ['Overtime Policy','Site visits will be considered eligible for overtime compensation. Additional hours will be calculated and compensated in the salary based on per hour salary.']
].map(([heading,body],index)=>String(index+1)+'. '+heading+'\n'+body).join('\n\n');

const officeDefaults=date=>{
 if(date>='2027-01-01')return {officeTimings:'Working Days: Monday to Friday\nOffice Hours: 9:00 AM to 7:00 PM',
  flexibleTiming:'Arrival by 9:10 AM without deduction. Expected checkout moves by the same minutes. Office cutoff is 7:30 PM.',
  attendancePolicy:'After 9:10 AM and before 9:30 AM, one hour is deducted. From 9:30 AM through 10:00 AM, two hours are deducted. After 10:00 AM, credit is capped at half a day. Arrivals after lunch receive credit for actual hours logged up to the office cutoff.'};
 if(date>='2026-12-01')return {officeTimings:'Working Days: Monday to Friday\nOffice Hours: 9:00 AM to 7:00 PM',flexibleTiming:'',attendancePolicy:''};
 return {officeTimings:'Working Days: Monday to Saturday\nOffice Hours: 9:30 AM to 6:30 PM',
  flexibleTiming:'Arrival: 9:30 AM – 10:00 AM\nDeparture: 6:00 PM – 6:30 PM',
  attendancePolicy:'Reporting after 11:30 AM will be treated as a Half Day.'};
};

function initialDraft(kind){
 const base={candidate:'',role:'',offerDate:today(),startDate:'',signatory:'',signatoryRole:''};
 return kind==='experience'?{...base,endDate:'',engagement:'internship',body:''}:
  {...base,gross:'',workLocation:location,...officeDefaults(today()),conditions:terms,compensationNote:'',terms:''};
}

function OfferBody({draft,fields}){
 const {candidate,gross,officeTimings,flexibleTiming,attendancePolicy,compensationNote,conditions,terms,signatory}=draft;
 return <div className="company-document-body hr-letter-body">
  <p>To<br/>{candidate||'[Employee name]'}</p>
  <p><strong>Subject: Offer of Employment</strong></p>
  <p>Dear {candidate||'[Employee name]'},</p>
  <p>We are pleased to offer you employment with Enlighten Design Company. We believe your skills and experience will be a valuable addition to our team.</p>
  <h3>Employment Details:</h3>
  <dl className="offer-facts">{fields.map(([label,value])=><React.Fragment key={label}><dt>{label}:</dt><dd>{value}</dd></React.Fragment>)}</dl>
  {[['Office Timings',officeTimings],['Flexible Timing',flexibleTiming],['Attendance Policy',attendancePolicy]].map(([label,value])=>
   value&&<section key={label}><h3>{label}:</h3><p className="offer-policy">{value}</p></section>)}
  <div className="offer-continuation">
   <h3>Salary Structure:</h3>
   <p>The employee will be entitled to a monthly gross salary of {Number(gross)>0?formatMoney.format(Number(gross)):'[Monthly gross salary]'}.</p>
   {compensationNote&&<p className="letter-terms">{compensationNote}</p>}
   {conditions&&<><h3>Terms &amp; Conditions</h3>{conditions.split(/\n\s*\n/).map((section,index)=>{
    const [heading,...body]=section.split('\n');
    return body.length?<section key={index}><h3>{heading}</h3><p className="letter-terms">{body.join('\n')}</p></section>:
     <p className="letter-terms" key={index}>{heading}</p>;
   })}</>}
   {terms&&<p className="letter-terms">{terms}</p>}
   <section className="offer-acceptance">
    <h3>Acceptance of Offer</h3>
    <p>Kindly sign and return a copy of this letter as a token of your acceptance of the above terms and conditions. You are also requested to submit self-attested copies of your Aadhaar Card and PAN Card along with the signed copy of this letter.</p>
    <p>We warmly welcome you to Enlighten Designs and look forward to a successful and rewarding professional association.</p>
    <p>Yours sincerely,<br/>{signatory||'Authorised Signatory'}<br/>{company}</p>
    <h3>Acceptance by Employee</h3>
    <p>I, {candidate||'[Employee name]'}, hereby accept the employment offer and agree to abide by the terms and conditions mentioned above.</p>
    <p>Employee Signature: __________________</p><p>Date: ________________________________</p>
   </section>
  </div>
 </div>;
}

function ExperienceBody({draft}){
 const name=draft.candidate||'[Employee name]',role=draft.role||'[Designation]';
 const details=draft.body?draft.body.split(/\n\s*\n/):[
  `During the ${draft.engagement}, ${name} participated in various stages of the lighting design process, including concept development, technical drawings, fixture selection, and on-site coordination.`,
  `${name} contributed to design discussions and worked under the guidance of our design team.`,
  `We wish ${name} all the best for future endeavours.`
 ];
 return <div className="company-document-body hr-letter-body">
  <p className="letter-salutation">To Whom It May Concern</p>
  <div className="experience-text">
   <p>This is to certify that {name} {draft.engagement==='internship'?'completed an internship':'was employed'} as {role} at Enlighten Designs – Lighting Design Studio from {letterDate(draft.startDate)||'[Start date]'} to {letterDate(draft.endDate)||'[End date]'}.</p>
   {details.map((paragraph,index)=><p className="letter-terms" key={index}>{paragraph}</p>)}
  </div>
  <p>For Enlighten Designs – Lighting Design Studio</p>
  <p className="experience-signature">{draft.signatory||'Authorised Signatory'}{draft.signatoryRole&&<><br/>{draft.signatoryRole}</>}<br/>{company}</p>
 </div>;
}

export default function HRLetters({request,readOnly,kind='offer'}){
 const experience=kind==='experience',label=experience?'experience letter':'offer letter';
 const [letters,setLetters]=useState(null),[selected,setSelected]=useState(null),[draft,setDraft]=useState(()=>initialDraft(kind));
 const [newId,setNewId]=useState(()=>crypto.randomUUID());
 const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [revision,refresh]=useState(0);
 const preview=useRef(null);
 const selectedSaved=letters?.find(letter=>letter.id===selected?.id);
 const changedOnServer=selected&&selectedSaved&&selected.version!==selectedSaved.version;
 const merged=letter=>({...initialDraft(kind),...(!experience?officeDefaults(letter?.draft.startDate||today()):{}),...letter?.draft});
 const canonical=Object.keys(initialDraft(kind));
 const unsaved=!selectedSaved||canonical.some(key=>draft[key]!==merged(selectedSaved)[key]);
 const documentName=(experience?'Experience Letter':'Offer Letter')+' - '+draft.candidate;
 useEffect(()=>{
  let live=true;
  setLoading(true);setError('');
  request('listHROfferLetters',{kind},'POST').then(rows=>{if(live)setLetters(rows);})
   .catch(error=>{if(live)setError(error.message);})
   .finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[kind,request,revision]);
 function choose(letter){
  setSelected(letter||null);
  if(!letter)setNewId(crypto.randomUUID());
  setDraft(merged(letter));setNotice('');setError('');
 }
 async function save(event){
  event.preventDefault();
  if(saving||readOnly)return;
  setSaving(true);setError('');setNotice('');
  try{
   const saved=await request('saveHROfferLetter',{kind,id:selected?.id||newId,version:selected?.version,draft},'POST');
   setLetters(previous=>[saved,...(previous||[]).filter(letter=>letter.id!==saved.id)]);
   choose(saved);setNotice(experience?'Experience letter saved.':'Offer letter saved.');
  }catch(error){setError(error.message);}
  finally{setSaving(false);}
 }
 function change(key,value){
  setDraft(prior=>{
   const next={...prior,[key]:value};
   if(key==='startDate'&&!experience){
    const before=officeDefaults(prior.startDate||today()),after=officeDefaults(value||today());
    for(const field of Object.keys(after))if(prior[field]===before[field])next[field]=after[field];
   }
   return next;
  });
 }
 const field=(key,label,props={})=><label>{label}<input {...props} value={draft[key]} onChange={event=>change(key,event.target.value)}/></label>;
 const area=(key,label,maxLength,rows=3)=><label>{label}<textarea rows={rows} maxLength={maxLength} value={draft[key]}
  onChange={event=>change(key,event.target.value)}/></label>;
 const facts=[['Employee Name',draft.candidate||'—'],['Company Name',company],['Joining Date',letterDate(draft.startDate)||'—'],
  ['Designation',draft.role||'—'],['Work Location',draft.workLocation||'—']];
 return <section className="hr-offers">
  <div className="hr-offers-toolbar">
   <label>Saved {label}s<select value={selected?.id||''} disabled={loading||saving} onChange={event=>choose(letters?.find(letter=>letter.id===event.target.value))}>
    <option value="">{readOnly?'Select a letter':'New '+label}</option>
    {(letters||[]).map(letter=><option key={letter.id} value={letter.id}>{letter.draft.candidate} · {letter.draft.role} · {letterDate(letter.draft.offerDate)}</option>)}
   </select></label>
   <button type="button" disabled={loading||saving} onClick={()=>refresh(value=>value+1)}>Refresh letters</button>
   {changedOnServer&&<button type="button" disabled={saving} onClick={()=>choose(selectedSaved)}>Reload selected letter</button>}
  </div>
  {loading&&<p role="status">Loading {label}s…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {letters!==null&&(selected||!readOnly)&&<div className="hr-offer-layout">
   <form className="hr-offer-form" onSubmit={save}>
    <fieldset disabled={saving||readOnly}>
     <legend>Letter details</legend>
     {field('candidate',experience?'Employee name':'Candidate name',{required:true,maxLength:160})}
     {field('role','Designation',{required:true,maxLength:160})}
     <div className="hr-offer-form-row">
      {field('offerDate',experience?'Issue date':'Offer date',{required:true,type:'date'})}
      {field('startDate','Start date',{required:true,type:'date'})}
     </div>
     {experience?<>
      {field('endDate','End date',{required:true,type:'date'})}
      <label>Engagement<select value={draft.engagement} onChange={event=>change('engagement',event.target.value)}>
       <option value="internship">Internship</option><option value="employment">Employment</option>
      </select></label>
      {area('body','Experience description (optional)',6000,6)}
     </>:<>
      {field('gross','Monthly gross salary (INR)',{required:true,type:'number',min:'.01',max:100000000,step:'.01'})}
      {field('workLocation','Work location',{maxLength:300})}
      <details><summary>Office timings and terms</summary>
       {area('officeTimings','Office timings',1000,2)}
       {area('flexibleTiming','Flexible timing',1000,2)}
       {area('attendancePolicy','Attendance policy',1800)}
       {area('compensationNote','Salary review (optional)',1800)}
       {area('conditions','Terms and conditions',6000,6)}
       {area('terms','Additional terms (optional)',6000)}
      </details>
     </>}
     {field('signatory','Signatory (optional)',{maxLength:160})}
     {experience&&field('signatoryRole','Signatory designation (optional)',{maxLength:160})}
    </fieldset>
    <div className="hr-offers-toolbar">
     {!readOnly&&<button type="submit" disabled={saving||loading||changedOnServer||!unsaved}>{saving?'Saving…':'Save '+label}</button>}
     {selectedSaved&&<>
      <button type="button" disabled={saving||unsaved} onClick={()=>downloadCompanyDocument(preview.current,documentName)}>Download HTML</button>
      <button type="button" disabled={saving||unsaved} onClick={()=>printCompanyDocument(preview.current,documentName)}>Print / Save as PDF</button>
     </>}
    </div>
   </form>
   <CompanyDocument ref={preview} kind={kind} title={label.toUpperCase()} date={draft.offerDate}>
    {experience?<ExperienceBody draft={draft}/>:<OfferBody draft={draft} fields={facts}/>}
   </CompanyDocument>
  </div>}
 </section>;
}
