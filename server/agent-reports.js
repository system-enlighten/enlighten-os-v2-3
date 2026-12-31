import {accountsReceiptBalance,accountsReceiptEligibleInvoice} from '../src/accounts-invoice-links.mjs';
import {compile} from '../src/team-directory.mjs';
export const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const day=v=>String(v||'').slice(0,10);
const yes=v=>/^(yes|1|true)$/i.test(String(v));
const open=r=>!yes(r.completed)&&!yes(r.closed)&&!yes(r.trashed)&&!r.deletedAt&&!r.completedAt&&!/^(completed|closed|done|approved|cancelled|rejected and closed)$/i.test(r.status||'')&&!/^(no|0|false)$/i.test(String(r.active));
const byDate=(a,b)=>(a.date||'9999').localeCompare(b.date||'9999');
const item=(title,detail,source,date='',draft='')=>({title,detail,source,date:day(date),draft});
const cash=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n/100);
export function finances({records,warnings=[]},now=today()){
 const receipts=records.filter(r=>r.kind==='receipt'),invoices=records.filter(accountsReceiptEligibleInvoice).filter(i=>!yes(i.trashed)&&!i.deletedAt&&!/^cancelled$/i.test(i.status));
 let total=0,late=0,skipped=0;
 const rows=[];
 for(const i of invoices){
 const n=accountsReceiptBalance(i,receipts);
 if(!Number.isSafeInteger(n)||i.unverifiedSource){skipped++;continue}
 if(n<=0)continue;
 const label=i.number||i.sourceNumber||i.id;
 const overdue=i.dueDate&&day(i.dueDate)<now;
 total+=n;if(overdue)late+=n;
 rows.push(item([label,i.projectName||i.client].filter(Boolean).join(' · '),cash(n)+(overdue?' overdue':i.dueDate?' outstanding':' · confirm due date'),'Invoice '+i.id,i.dueDate,
 'Hello, could you please confirm the payment date for invoice '+label+'? Our records show '+cash(n)+' outstanding. If already settled, please share the payment reference. Thank you.'))
 }
 const stages=records.filter(r=>r.kind==='milestone'&&open(r)&&!invoices.some(i=>i.milestoneId===r.id)).map(r=>item(r.projectName||'Milestone',r.description+' · verify completion before billing','Unbilled milestone '+r.id,r.date));
 return {summary:[rows.length+' unpaid invoices',cash(total)+' outstanding',cash(late)+' past due',stages.length+' milestones to check',(warnings.length+skipped)+' excluded or unreadable records. Verify against Accounts before contacting clients.'],rows:[...rows.sort(byDate),...stages.sort(byDate)]}
}
export function coordination({projects,tasks,plans,moms,visits,drawings},now=today()){
 const names=new Map(projects.filter(p=>open({...p,status:p.projectStatus})).map(p=>[p.projectId,p.projectName]));
 const dates=new Map(plans.map(p=>[p.projectId+'|'+p.designTaskId,p]));
 const rows=[];
 function add(r,kind,title,owner,due,id){
 if(!names.has(r.projectId)||!open(r))return;
 rows.push(item(names.get(r.projectId)+' · '+(title||kind),[owner||'Owner to confirm',due?(day(due)<now?'Overdue':'Scheduled'):'Date needed'].join(' · '),kind+' '+(id||r.projectId),due))}
 for(const t of tasks){
 if(t.mergedIntoTaskId||yes(t.coverageWithdrawn))continue;
 const p=dates.get(t.projectId+'|'+t.designTaskId)||{};
 const due=[p.internalDueDate,p.clientDueDate,t.plannedCompletionDate].filter(Boolean).map(day).sort()[0];
 add(t,/approv|sign.?off|review/i.test([t.taskType,t.status].join(' '))?'Approval':'Design', [t.taskType,t.area,t.status].filter(Boolean).join(' · '),t.assigneeName,due,t.designTaskId)}
 for(const m of moms)add(m,'MOM',m.title,m.owner,m.dueDate,m.momTaskId);
 for(const v of visits)add(v,'Site visit',v.title||v.stage,'Check site team',v.scheduledDate,v.visitPlanId);
 for(const d of drawings)if(/pending|await|review|approval required/i.test(d.status))add(d,'Drawing',d.drawingType+' · '+d.status,'Check drawing register',null,d.drawingId);
 return {summary:[rows.filter(r=>r.date&&r.date<now).length+' overdue',rows.filter(r=>!r.date).length+' without dates',rows.filter(r=>r.source.startsWith('MOM')).length+' open MOM actions',rows.filter(r=>/^(Drawing|Approval)/.test(r.source)).length+' drawings or approvals to check'],rows:rows.sort(byDate)}
}
export function archive(projects,files){
 const rows=projects.map(p=>{
 const found=files.filter(f=>f.projectId===p.projectId&&!yes(f.trashed)&&!f.trashedAt&&/concept|\.key$|mood.?board/i.test([f.drawingCode,f.drawingType,f.fileName].join(' ')));
 return {...item(p.projectName||p.projectNo,found.length?found.map(f=>[f.folderCategory,f.fileName||f.drawingCode].join(' · ')).join('\n'):'No labelled concept found. Check the archive.',p.projectNo||p.projectId),projectId:p.projectId,num:p.projectNo,name:p.projectName,found:found.length}
 }).sort((a,b)=>a.found-b.found);
 return {summary:[rows.length+' projects',rows.filter(r=>!r.found).length+' to check','Matches use file metadata only. Verify project and revision before uploading.'],rows}
}
export function directory(data){
 const list=compile(data);
 return {summary:[list.length+' profiles',list.filter(r=>!r.mobile&&!r.email&&!r.phone).length+' missing contact details'],rows:list.map(r=>item(r.title,[r.tab,r.sources,!r.mobile&&!r.email&&!r.phone?'Check phone or email':''].filter(Boolean).join(' · '),'Directory '+(r.id||r.contactId)))}
}
export function relationships(records,events,now=today()){
 const rows=records.filter(r=>r.kind==='Relationship'&&!['Archived','Handed over'].includes(r.prospectStage)).map(r=>{
 const entries=events.filter(e=>e.ref===r.id).sort((a,b)=>b.day.localeCompare(a.day));
 const last=entries[0]?.day,follow=entries[0]?.next||r.nextDate;
 const days=last?Math.floor((Date.parse(now)-Date.parse(last))/86400000):null;
 const flag=follow&&follow<=now?'Follow-up due':days===null?'No interaction logged':days>=60?'Dormant':'Recent';
 return {...item(r.title,[flag,r.organisation,last&&'Last contact '+last,entries[0]?.note].filter(Boolean).join(' · '),'Relationship '+r.id,follow,
 'Hello '+r.title+', I wanted to check in. Is there a project where it would help to look at the lighting together? I’d be happy to review a plan with you.'),ref:r.id,flag,entries}
 }).sort(byDate);
 return {summary:['Follow-up due','Dormant','No interaction logged'].map(k=>k+' · '+rows.filter(r=>r.flag===k).length).concat('Dormant after 60 days without a logged interaction.'),rows}
}
export function salesReport(records,now=today()){
 const active=records.filter(r=>r.kind==='Enquiry'&&!['Won','Lost'].includes(r.stage));
 const rows=active.map(r=>{
 const due=[r.nextDate,r.visitDate>=now?r.visitDate:null].filter(Boolean).sort()[0];
 return item(r.title,[r.stage||'New',r.owner||'Unassigned',r.nextDate?'Follow up '+r.nextDate:'Set follow-up date',r.visitDate&&'Visit '+r.visitDate].filter(Boolean).join(' · '),'Enquiry '+r.id,due)
 }).sort(byDate);
 return {summary:[active.length+' open enquiries',active.filter(r=>r.nextDate&&r.nextDate<=now).length+' follow-ups due',active.filter(r=>['Proposal sent','Negotiation / Review'].includes(r.stage)).length+' proposals in progress'],rows}
}
export function overview(work,finance,marketing,relations,archiveReport,now=today()){
 const rows=[];
 const add=(label,report,filter=()=>true)=>{const matches=report.rows.filter(filter);if(matches.length)rows.push(item(label+' · '+matches.length,matches.slice(0,4).map(r=>r.title+' — '+r.detail).join('\n'),label))};
 add('Confirm collections',finance,r=>r.source.startsWith('Invoice'));
 add('Check milestones before invoicing',finance,r=>!r.source.startsWith('Invoice'));
 add('Resolve overdue work',work,r=>r.date&&r.date<now);
 add('Review approvals',work,r=>/^(Approval|Drawing)/.test(r.source));
 add('Set missing deadlines',work,r=>!r.date);
 add('Upcoming work',work,r=>r.date>=now);
 add('Reconnect',relations,r=>/Dormant|due/.test(r.flag));
 const leads=marketing.filter(r=>r.kind==='Enquiry'&&!/^(Won|Lost)$/i.test(r.stage));
 if(leads.length)rows.push(item('Review '+leads.length+' active enquiries',leads.sort((a,b)=>byDate({date:a.nextDate},{date:b.nextDate})).slice(0,5).map(r=>[r.title,r.stage,r.nextDate].filter(Boolean).join(' · ')).join('\n'),'Marketing'));
 rows.push(item('Check concept archive',archiveReport.summary[1],'Studio'));
 return {summary:[...finance.summary,...work.summary,'Payroll target · funds by the 6th for the 7th. Available cash and payroll gap not verified.'],rows}
}
