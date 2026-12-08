import React,{forwardRef} from 'react';
import wordmark from './AccountsWordmark.svg?raw';
import documentStyles from './CompanyDocuments.css?raw';
import './CompanyDocuments.css';

const logo=wordmark.replace('#fff0cf','#000');
export const dateText=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('.'):'';
const longDate=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
export function letterDate(value){
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(+date)?longDate.format(date):'';
}
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2});
const showMoney=cents=>money.format(cents/100);

export const CompanyDocument=forwardRef(function CompanyDocument({kind,title,date,children},ref){
 return <article ref={ref} className={'company-document company-document--'+kind} aria-label={title}>
  <header className="company-document-header">
   <span className="company-document-brand" dangerouslySetInnerHTML={{__html:logo}}/>
   <div className="company-document-contact">
    E-256, Naraina Vihar, New Delhi 110028<br/>
    Phone : +91 9999277482, Email : design.enlighten@gmail.com<br/>
    GSTIN: 07AAKFE5187A1ZI
   </div>
   <div className="company-document-heading"><h2>{title}</h2>{date&&<time dateTime={date}>{dateText(date)}</time>}</div>
  </header>
  {children}
 </article>;
});

function html(node){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+
  'body{margin:0}'+documentStyles+'</style></head><body>'+node.outerHTML+'</body></html>';
}

export function downloadCompanyDocument(node,name){
 const url=URL.createObjectURL(new Blob([html(node)],{type:'text/html;charset=utf-8'}));
 const link=document.createElement('a');
 link.href=url;
 link.download=name.replace(/[^\p{L}\p{N}_. -]/gu,'-')+'.html';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function printCompanyDocument(node,name){
 const frame=document.createElement('iframe');
 frame.title='Print '+name;
 frame.style.cssText='position:fixed;width:1px;height:1px;right:0;bottom:0;border:0';
 frame.onload=()=>{
  const page=frame.contentWindow;
  page.document.title=name;
  page.addEventListener('afterprint',()=>frame.remove(),{once:true});
  page.focus();page.print();
 };
 frame.srcdoc=html(node);
 document.body.append(frame);
}

function lines(run){
 const adjustments=Math.max(0,(run.gross||0)-run.earned);
 const earnings=[['Basic Pay',run.earned+adjustments],['Allowances',run.allowances],['OT hours',run.overtime]]
  .filter(([,value],index)=>index===0||value>0);
 const deductions=[['Other deductions',run.deductions],['Advance',run.advance],['Attendance adjustment',adjustments]]
  .filter(([,value])=>value>0);
 return {earnings,deductions};
}

export const Payslip=forwardRef(function Payslip({run,employee,numberWords},ref){
 const info=run.payslip||{};
 const {earnings,deductions}=lines(run);
 const total=rows=>rows.reduce((sum,[,amount])=>sum+amount,0);
 const rows=Array.from({length:Math.max(4,earnings.length,deductions.length)});
 const paise=run.amount%100;
 const words=numberWords(Math.floor(run.amount/100))+(paise?' and '+numberWords(paise)+' Paise':'')+' Only';
 const workingHours=Math.round((info.workingHours??run.working*8)*100)/100;
 return <CompanyDocument ref={ref} kind="payslip" title="PAYSLIP" date={info.issuedOn||run.date}>
  <div className="company-document-body payslip-body">
   <div className="payslip-identities">
    <div><p>To,<br/>Name : <strong>{run.employee}</strong><br/>Address : <span className="payslip-address">{info.address||'—'}</span></p>
     <p>State: {info.state||'—'}<br/>Pin Code: {info.pin||'—'}</p></div>
    <div className="payslip-attendance">
     <p>Employee ID : {info.employeeCode||run.employeeId}<br/>Working Days : {run.working}<br/>Working hr. : {Number.isFinite(workingHours)?workingHours+'H':'—'}</p>
     <p>Designation<br/><strong>{info.designation||employee?.role||'—'}</strong></p>
    </div>
   </div>
   <table className="payslip-table" aria-label="Pay breakdown">
    <colgroup>{[7,33,13,34,13].map((size,index)=><col key={index} style={{width:size+'%'}}/>)}</colgroup>
    <thead><tr><th scope="col">S.<br/>No.</th><th scope="col">Earning</th><th scope="col">Amount</th><th scope="col">Deductions</th><th scope="col">Amount</th></tr></thead>
    <tbody>{rows.map((_,index)=>{
     const [earning,credit]=earnings[index]||[],[deduction,debit]=deductions[index]||[];
     return <tr key={index}><td>{earning||deduction?index+1:''}</td><td>{earning}</td><td className="payslip-amount">{credit==null?'':showMoney(credit)}</td>
      <td>{deduction}</td><td className="payslip-amount">{debit==null?'':showMoney(debit)}</td></tr>;
    })}</tbody>
    <tfoot><tr><td/><td>Subtotal</td><td className="payslip-amount">{showMoney(total(earnings))}</td><td>Subtotal</td><td className="payslip-amount">{showMoney(total(deductions))}</td></tr>
     <tr><td/><td/><td/><td>Net Pay</td><td className="payslip-amount">{showMoney(run.amount)}</td></tr></tfoot>
   </table>
   <p className="payslip-words">Rupees: {words}</p>
  </div>
  <div className="payslip-signatures"><div>Employer Signature</div><div>Employee Signature</div></div>
  <div className="payslip-footer">This is system generated payslip</div>
 </CompanyDocument>;
});
