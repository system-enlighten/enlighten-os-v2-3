import LinkedPayments from './LinkedPayments.jsx';
import EmployeeImprestWorkspace from "./EmployeeImprestWorkspace.jsx";
import {NestedAccountHeadPicker,NestedAccountChart} from './NestedAccountHeadPicker.jsx';
import {expectedInvoiceTds,receiptSettlementAmount,tdsRateBasisPoints} from './accounts-tds.mjs';
import AccountsPurchaseOrders from './AccountsPurchaseOrders.jsx';
import {accountsDocumentDeletionBlockReason,accountsEstimateInvoiceToReuse,accountsInvoiceHasPayments,accountsInvoiceMatchesEstimate,accountsReceiptBalance,accountsReceiptEligibleInvoice,accountsUninvoicedBalance,accountsInvoiceProjectIssue,accountsEstimateConversion} from './accounts-invoice-links.mjs';
import {importedEstimate} from './archived-invoice.mjs';
import {salaryDisbursed,salaryReference} from './payslip-disbursement.mjs';
import PayslipRegister,{payslipEmployeeKey} from './PayslipRegister.jsx';
import {PayrollOvertime} from './PayrollSetup.jsx';
import BalanceSheet from './BalanceSheet.jsx';
import {buildTrialBalance,buildTrialLedger,trialBalanceSides} from './trial-balance.mjs';
import {ReconciliationSummary} from './AccountsRecurringTasks.jsx';
import {reconciliationSummary} from './accounts-task-summary.mjs';
import PayrollAttendance from './PayrollAttendance.jsx';
import AccountsCompletionImport from './AccountsCompletionImport.jsx';
import {journalParty,partyLedger} from './party-ledger.mjs';
import DesignTransactions from './DesignTransactions.jsx';
import StudioHeading from './StudioHeading.jsx';
import AccountsReconciliation from './AccountsReconciliation.jsx';
import {ProjectBilling} from './ProjectBilling.jsx';
import {invoiceForDisplay,compareEstimateNumbers} from './InvoiceHistory.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import './Accounts.css';
import PaymentDashboard from './PaymentDashboard.jsx';
import {AccountsDashboard, BankingOverview, GstOverview, bankAccounts} from './AccountsOverview.jsx';
import PagesInvoice, {printPagesInvoice} from './PagesInvoice.jsx';
import { Mail, Share2, Printer, Edit3, Download, Search, CheckCircle, ArrowRight, Trash2, X, Asterisk } from 'lucide-react';

export const accountsPages = ['Petty Cash Reconciliation','Projects & Clients','Payment Dashboard','Estimates','Invoices','Debit / Credit','Banking','GST','Chart of Accounts','Party Ledger','Payroll','Financial Reports'];
const banks = bankAccounts;
const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
const currencyFormatter = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const formatMoney = n => currencyFormatter.format((n||0)/100);
const total = (rows,key) => rows.reduce((sum,row)=>sum+(Number(row[key])||0),0);
const freshItem = () => ({description:'',sac:'99839',unit:'LS',quantity:1,rate:''});

const makeDraft = kind => ({
  kind,
  id: crypto.randomUUID(),
  date: today(),
  bank: 'IDFC',
  direction: 'Outflow',
  documentType: 'Invoice',
  ...(kind==='invoice'?{items:[freshItem()],tdsMode:'none',tdsRate:10}:{}),
  ...(kind==='payroll'?{method:'Working days',multiplier:1}:{})
});

const AccountsDataReady = React.createContext(true);
const emptyAccounts = {records:[],projects:[],employees:[],heads:[]};

function Table({columns,rows,empty='No records yet.'}){
  const ready = React.useContext(AccountsDataReady);
  return <div className="accounts-scroll"><table><thead><tr>{columns.map(x=><th key={x} scope="col">{x}</th>)}</tr></thead>
    <tbody>{rows.length?rows.map((row,i)=><tr key={row.key||i} data-status={row.status} style={row.style}>{row.cells.map((x,j)=><td key={j}>{x}</td>)}</tr>):
      <tr><td colSpan={columns.length}>{ready?empty:undefined}</td></tr>}</tbody></table></div>;
}

// In-page iframe print helper that bypasses browser pop-up blockers completely
function printMarkup(node, title){
  if(node?.shadowRoot) { printPagesInvoice(node,title); return; }
  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.title = title || 'Enlighten Document';
    doc.head.innerHTML = `<style>
      @page { size: A4; margin: 14mm; }
      body { font: 10pt Arial, sans-serif; color: #222; margin: 0; background: #fff; }
      h1, h2 { text-align: center; margin: 10px 0 4px; }
      .invoice-brand { font-size: 28pt; font-weight: 300; letter-spacing: .1em; border-bottom: 1px solid #333; margin: 0 0 6px; }
      .invoice-brand svg { width: 380px; max-width:100%; height:auto; }
      .invoice-address { text-align: center; line-height: 1.45; font-size: 9pt; }
      .invoice-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 34px 0 20px; font-size: 9.5pt; }
      .invoice-meta p { margin: 4px 0; white-space: pre-line; }
      table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9.5pt; }
      th, td { text-align: left; vertical-align: top; padding: 7px 5px; border-bottom: 1px solid #bbb; }
      th { background: #252525; color:#fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; font-weight: 600; }
      tr, .invoice-footer { break-inside: avoid; }
      td:first-child, td:nth-child(n+3) { white-space: nowrap; }
      .invoice-totals { text-align: right; line-height: 1.7; margin-top: 12px; font-size: 10pt; }
      .invoice-footer { margin-top: 25px; line-height: 1.5; font-size: 9pt; }
    </style>`;

    doc.body.appendChild(node.cloneNode(true));
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(() => {
      try { document.body.removeChild(iframe); } catch(e){}
    }, 2500);
  } catch(e) {
    const popup = window.open('','_blank','width=920,height=900');
    if (!popup) throw Error('Please allow pop-ups to print this document.');
    popup.document.title = title;
    popup.document.body.appendChild(node.cloneNode(true));
    popup.focus();
    popup.print();
  }
}

function numberWords(n){
  const small=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const tens=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  if(n<20)return small[n];
  if(n<100)return tens[Math.floor(n/10)]+(n%10?' '+small[n%10]:'');
  const [size,label]=[[10000000,'Crore'],[100000,'Lakh'],[1000,'Thousand'],[100,'Hundred']].find(([size])=>n>=size);
  return numberWords(Math.floor(n/size))+' '+label+(n%size?' '+numberWords(n%size):'');
}

function Invoice({invoice,printRef}){
  const words=invoice.unverifiedSource?'':invoice.words||(numberWords(Math.floor(invoice.amount/100))+(invoice.amount%100?' and '+numberWords(invoice.amount%100)+' Paise':'')+' Only');
  return <PagesInvoice invoice={{...invoice,words}} printRef={printRef}/>;
}

function draftInvoice(draft,projects){
  const items=(draft.items||[]).map(item=>{
    const qty=Number(item.quantity),unitRate=Math.round(Number(String(item.rate).replace(/,/g,''))*100);
    const quantity=Number.isSafeInteger(qty)&&qty>0&&qty<=10000?qty:0;
    const rate=Number.isSafeInteger(unitRate)&&unitRate>0&&Number.isSafeInteger(unitRate*quantity)?unitRate:0;
    return {...item,quantity,rate,amount:quantity*rate};
  });
  const tdsBasisPoints=tdsRateBasisPoints(draft.tdsRate);
  return {...draft,tdsBasisPoints,number:draft.number||'Draft · assigned when saved',projectName:projects.find(project=>project.id===draft.projectId)?.name||draft.projectName,items,amount:total(items,'amount')};
}

function originalInvoice(attachment){
  const url=/^https:\/\/drive\.google\.com\//i.test(attachment||'')?new URL(attachment):null;
  const id=url?.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1]||url?.searchParams.get('id');
  if(!id||!/^[-\w]+$/.test(id))return {};
  const preview=new URL('https://drive.google.com/file/d/'+id+'/preview');
  const key=url.searchParams.get('resourcekey');
  if(key)preview.searchParams.set('resourcekey',key);
  return {url:url.href,preview:preview.href};
}

function InvoiceDocument({invoice,documentRef}){
  const displayed=invoiceForDisplay(invoice);
  const clean=value=>String(value||'').replace(/\s/g,'');
  const numberDiff=displayed.completeHistory&&clean(displayed.number)!==clean(displayed.registerNumber);
  const amountDiff=displayed.completeHistory&&displayed.amount!==displayed.registerAmount;
  return <>
    {(numberDiff||amountDiff||displayed.sourceWarning)&&<div className="invoice-source-notice" role="note">
      {numberDiff&&<p>PDF invoice number {displayed.number} · Register number {displayed.registerNumber}</p>}
      {amountDiff&&<p>PDF total {formatMoney(displayed.amount)} · Register total {formatMoney(displayed.registerAmount)}</p>}
      {displayed.sourceWarning&&<p>{displayed.sourceWarning}</p>}
      {displayed.sourceUrl&&<a href={displayed.sourceUrl} target="_blank" rel="noreferrer">View source PDF</a>}
    </div>}
    <Invoice invoice={displayed} printRef={documentRef}/>
  </>;
}

function InvoiceWorkspace({records,invoice,editing,busy,form,onChoose,onNew,onEdit,onClose,onPayment,canPay,sent,onMarkSent,isEstimate,onViewInvoice,onPrepare,onDelete,deleteBlocked,recordedReceipts,onViewReceipt,onDeleteReceipt,projects=[],onChangeProject,projectIssues=new Map(),purchaseOrders,estimateFilter,onEstimateFilter}){
  const documentRef=useRef(null), editorRef=useRef(null);
  const [message,setMessage]=useState('');
  const [query,setQuery]=useState('');
  const [sendOpen,setSendOpen]=useState(false);
  const [destination,setDestination]=useState(null);
  const [uploadPO,setUploadPO]=useState(false);

  const documentLabel=isEstimate?'Estimate':'Invoice';
  const archived=invoice?.kind==='archivedEstimate';
  const archiveLoading=archived&&!invoice.pages;
  const printable=!editing&&!archiveLoading&&!invoice?.unverifiedSource&&!invoiceForDisplay(invoice||{}).incompleteHistory;
  const number=invoice?invoiceForDisplay(invoice).number:undefined;
  const projectName=projects.find(project=>project.id===String(invoice?.projectId||''))?.name||invoice?.projectName;
  useEffect(()=>{setMessage('');setSendOpen(false);setDestination(null);setUploadPO(false);},[invoice?.id,editing]);
  const original=invoice?.kind==='legacyInvoice'?originalInvoice(invoiceForDisplay(invoice).sourceUrl||invoice.attachment):{};
  const summary=invoice?[number,invoice.client,invoice.projectName,formatMoney(invoice.amount)].filter(Boolean).join(' · '):'';

  const shareText = useMemo(() => {
    if (!invoice) return '';
    return `*${documentLabel} ${number} from Enlighten Designs*\n` +
      `Client: ${invoice.client || '—'}\n` +
      `Project: ${invoice.projectName || '—'}\n` +
      `Amount Due: ${formatMoney(invoice.amount)}\n` +
      `Date: ${invoice.date || '—'}\n\n` +
      `*Bank Remittance Details:*\n` +
      `Account: Enlighten Designs\n` +
      `Bank: IDFC First Bank, Punjabi Bagh\n` +
      `A/C#: 10148974324\n` +
      `IFSC: IDFB0020126\n` +
      (original.url ? `\nView Document: ${original.url}` : '');
  }, [invoice, number, original, documentLabel]);

  const share=async()=>{
    try{
      if(navigator.clipboard){
        await navigator.clipboard.writeText(shareText);
        setMessage('✓ Document and bank remittance details copied to clipboard!');
      } else if(navigator.share){
        await navigator.share({title:number,text:shareText,...(original.url?{url:original.url}:{})});
      }
    }catch(e){
      if(e.name!=='AbortError') setMessage('Could not copy details.');
    }
  };

  const print=()=>{
    setMessage('');
    try{
      printMarkup(documentRef.current, number);
      setMessage('✓ Document sent to printer.');
    } catch(e){
      setMessage(e.message);
    }
  };

  // Gmail direct compose URL (works flawlessly in browser without requiring Apple Mail desktop app)
  const recipientEmail = invoice?.contactEmail || '';
  const emailSubject = `${documentLabel} ${number} - Enlighten Designs - ${invoice?.projectName || ''}`;
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(recipientEmail)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(shareText)}`;
  const mailtoUrl = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(shareText)}`;

  const ready=React.useContext(AccountsDataReady);
  const search=query.trim().toLowerCase();
  const visible=records.filter(record=>[record.number,record.sourceNumber,record.client,record.projectName].some(value=>String(value||'').toLowerCase().includes(search)));

  if(!ready)return <div className="accounts-document-loading" role="status"><span className="accounts-document-loading-line" aria-hidden="true"/>Loading {documentLabel.toLowerCase()}s…</div>;

  return <div className="invoice-workspace">
    <aside className="invoice-list" aria-label={documentLabel+" list"}>
      <header><h2>{isEstimate?"Estimates":"Invoices"}</h2>{onNew&&<button type="button" disabled={editing} onClick={onNew}>＋ Add New Estimate</button>}</header>
      <input type="search" className="invoice-search" aria-label={`Search ${documentLabel.toLowerCase()}s`} placeholder="Search by client, project, or number…" value={query} onChange={e=>setQuery(e.target.value)}/>
      {onEstimateFilter&&<label className="invoice-estimate-filter">Show estimates
        <select value={estimateFilter} disabled={editing||busy} onChange={event=>onEstimateFilter(event.target.value)}>
          <option value="open">Still to invoice</option>
          <option value="converted">Converted to invoice</option>
          <option value="all">All estimates</option>
        </select>
      </label>}

      {visible.map(record=><button className="invoice-list-row" type="button" key={record.id} disabled={editing||busy} aria-current={invoice?.id===record.id?'true':undefined} onClick={()=>onChoose(record)}>
        <strong>{record.client||record.projectName||record.number}</strong><strong>{record.unverifiedSource?'—':formatMoney(record.amount)}</strong>
        <span>{[record.sourceNumber||record.number,record.date].filter(Boolean).join(' · ')}</span>
        <small>{record.kind==='legacyInvoice'?'Imported':record.documentType}</small>
        {projectIssues.has(record.id)&&<strong className="accounts-project-warning">{projectIssues.get(record.id).message}</strong>}
      </button>)}
      {!visible.length&&ready&&<p>{!search&&estimateFilter==='open'?'No estimates left to invoice.':!search&&estimateFilter==='converted'?'No fully converted estimates.':search?`No matching ${documentLabel.toLowerCase()}s.`:`No ${documentLabel.toLowerCase()}s yet.`}</p>}
    </aside>

    <section className="invoice-detail" aria-label="Invoice detail">
      {invoice?<><header className="invoice-detail-heading">
        {!isEstimate&&!editing?<dl className="invoice-header-summary">
          <div><dt>Client &amp; project</dt><dd>{invoice.client||'—'}</dd>{projectName&&<small>{projectName}</small>}</div>
          <div><dt>Invoice details</dt><dd>{number||'—'}</dd>{invoice.date&&<small>{invoice.date}</small>}</div>
          <div><dt>Invoice amount</dt><dd>{formatMoney(invoice.amount)}</dd></div>
        </dl>:<div>
          <small>{invoice.projectName||invoice.client||'Invoice'}</small>
          <h2>{editing?`${invoice.isEdit?'Edit':'New'} ${documentLabel.toLowerCase()}`:number}</h2>
        </div>}
        {onClose&&<button type="button" onClick={onClose} aria-label={editing?'Cancel invoice draft':'Close invoice'}>×</button>}
      </header>

        {projectIssues.has(invoice.id)&&<p className="accounts-project-warning accounts-project-notice" role="status">
          <strong>{projectIssues.get(invoice.id).message}.</strong> Review the project allocation for the Payment Dashboard.
        </p>}
        <nav className="invoice-toolbar" aria-label="Invoice actions">
          {archived?<button type="button" disabled={!onPrepare} onClick={()=>onPrepare(invoice)}>Prepare estimate</button>:editing ? (
            <button type="button" onClick={()=>editorRef.current?.querySelector('input,select')?.focus()} title="Jump to draft fields">Jump to Form</button>
          ) : (
            <button type="button" disabled={!onEdit||busy} onClick={()=>onEdit?.(invoice)} title={`Edit ${documentLabel.toLowerCase()} details`}>
              <Edit3 size={13} style={{marginRight:4}}/> Edit {documentLabel}
            </button>
          )}

          <button type="button" disabled={editing||archived} onClick={()=>setSendOpen(!sendOpen)} style={{background:sendOpen?'#eee':undefined}}>
            <Mail size={13} style={{marginRight:4}}/> Send {documentLabel}
          </button>

          {onChangeProject&&<button type="button" disabled={busy} aria-expanded={destination!==null}
            onClick={()=>setDestination(destination===null?String(invoice.projectId||''):null)}>Change Project</button>}

          {!editing&&isEstimate&&onViewInvoice&&<button type="button" disabled={busy} onClick={onViewInvoice}><ArrowRight size={13}/> View Invoice</button>}

          <button type="button" disabled={editing||archived} onClick={share} title="Copy WhatsApp/Slack summary with remittance details">
            <Share2 size={13} style={{marginRight:4}}/> Share Details
          </button>

          {purchaseOrders?.onUpload&&<button type="button" disabled={busy} aria-expanded={uploadPO}
            onClick={()=>setUploadPO(open=>!open)}>Upload PO</button>}
          <button type="button" disabled={!printable} onClick={print}>
            <Printer size={13} style={{marginRight:4}}/> Print / Save PDF
          </button>

          {onDelete&&<button type="button" className="estimate-delete"
            disabled={busy||deleteBlocked} title={deleteBlocked||undefined}
            onClick={()=>onDelete(invoice)}><Trash2 size={13} aria-hidden="true"/> Delete estimate</button>}

          <button type="button" disabled={!canPay} onClick={onPayment} style={{fontWeight:600,color:canPay?'#2e7d32':undefined}}>
            <span className="record-payment-currency" aria-hidden="true">₹</span>Record Payment
          </button>
        </nav>
        {onChangeProject&&destination!==null&&<form className="accounts-actions" aria-label="Change invoice project" onSubmit={async event=>{
          event.preventDefault();
          if(!destination||busy||destination===String(invoice.projectId||'')&&!projectIssues.get(invoice.id))return;
          if(await onChangeProject(invoice,destination))setDestination(null);
        }}>
          <label>Destination project <select required value={destination} disabled={busy} onChange={event=>setDestination(event.target.value)}>
            <option value="">Select a project</option>
            {projects.map(project=><option key={project.id} value={project.id}>{[project.projectNo,project.name].filter(Boolean).join(' · ')}</option>)}
          </select></label>
          <button type="submit" disabled={busy||!destination||destination===String(invoice.projectId||'')&&!projectIssues.get(invoice.id)}>{busy?'Updating…':'Apply project change'}</button>
          <button type="button" disabled={busy} onClick={()=>setDestination(null)}>Cancel</button>
          <p>This changes where the invoice and its linked receipts appear in the Payment Dashboard. The issued invoice and existing bank matches are preserved.</p>
        </form>}
        {purchaseOrders&&<AccountsPurchaseOrders key={invoice.id} estimate={invoice} busy={busy}
          {...purchaseOrders} uploadOpen={uploadPO} onCloseUpload={()=>setUploadPO(false)}/>}


        {message&&<p className="invoice-action-message" role="status" style={{background:'#e8f5e9',padding:'8px 12px',borderRadius:3,color:'#1b5e20'}}>{message}</p>}

        {/* Send Invoice Modal / Drawer */}
        {sendOpen && !editing && (
          <div style={{background:'#fbfbfb',borderBottom:'2px solid #ddd',padding:14,fontSize:13}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
              <strong>Send {documentLabel} {number} to Client</strong>
              <button type="button" onClick={()=>setSendOpen(false)} style={{border:0,background:'transparent',cursor:'pointer',fontSize:16}}>×</button>
            </div>
            <p style={{margin:'0 0 10px',color:'#555'}}>Choose how you want to send this {documentLabel.toLowerCase()}:</p>
            <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>
              <a href={gmailUrl} target="_blank" rel="noreferrer" className="accounts-overview-primary" style={{textDecoration:'none',padding:'7px 12px',display:'inline-flex',alignItems:'center',gap:6}}>
                <Mail size={14}/> Open in Gmail Web
              </a>
              <button type="button" onClick={share}>Copy Full Email Draft</button>
              <a href={mailtoUrl} style={{textDecoration:'none',padding:'7px 12px',border:'1px solid #ccc',background:'#fff',color:'#333'}}>Open Default Mail Client</a>
              {!sent && onMarkSent && <button type="button" onClick={onMarkSent} disabled={busy}>Mark As Sent</button>}
              {sent && <span style={{color:'#2e7d32',fontWeight:600}}>✓ Marked sent on {sent.date}</span>}
            </div>
          </div>
        )}

        {!editing&&form}

        <div className={editing?'invoice-live invoice-live-editing':'invoice-live'}>
          {editing&&form&&<div ref={editorRef}>{form}</div>}
          <div className="invoice-paper-pane">
            {editing&&<div className="invoice-draft-label">Draft · Live preview</div>}
            {archiveLoading?<p role="status">Loading estimate preview…</p>:<InvoiceDocument invoice={invoice} documentRef={documentRef}/>}
            {archived&&invoice.unverifiedSource&&invoice.pages&&<details>
              <summary>Review original billing details</summary>
              {invoice.preview&&<img className="archive-invoice-preview" src={invoice.preview} alt="Original estimate"/>}
              {invoice.pages.map((source,index)=><p key={index} className="archive-source-text">{source}</p>)}
            </details>}
          </div>
          {!editing&&recordedReceipts.length>0&&<section className="invoice-receipts" aria-label="Recorded payments">
            <h3>Recorded payments</h3>
            <ul>{recordedReceipts.map(receipt=><li key={receipt.id}>
              <time dateTime={receipt.date}>{receipt.date}</time>
              <span>{receipt.bank==='IDFC'?'IDFC First Bank':receipt.bank==='Cash'?'Cash in Hand':receipt.bank}</span>
              <strong>{formatMoney(receipt.amount)}</strong>
              {receipt.tdsAmount>0&&<span>TDS withheld {formatMoney(receipt.tdsAmount)}</span>}
              {receipt.reference&&<span>{receipt.reference}</span>}
              {banks.includes(receipt.bank)&&<button type="button" disabled={busy} onClick={()=>onViewReceipt(receipt)}>View in {receipt.bank==='Cash'?'Cash book':'Banking'}</button>}
              {onDeleteReceipt&&<button type="button" className="transaction-delete" disabled={busy}
                onClick={()=>onDeleteReceipt(receipt)}>Delete payment</button>}
            </li>)}</ul>
          </section>}
        </div>
      </>:<p className="invoice-action-message">Select {isEstimate?"an estimate":"an invoice"} to preview it.</p>}
    </section>
  </div>;
}

export default function Accounts({page,request,user,onNavigate,reconciliationBank,reconciliationTransaction,payrollPeriod}){
  const payrollPage=page==='Payroll';
  const [fullData,setFullData]=useState(null),[payrollData,setPayrollData]=useState(null);
  const data=payrollPage?payrollData:fullData;
  const setData=payrollPage?setPayrollData:setFullData;
  const loadGeneration=useRef(0);
  const [draft,setDraft]=useState(null),[selected,setSelected]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [asOf,setAsOf]=useState(today);
  const [reportFY,setReportFY]=useState('current');
  const [archivedEstimates,setArchivedEstimates]=useState([]);
  const [estimateFilter,setEstimateFilter]=useState('open');
  const archiveRequest=useRef(0);
  const [payrollTab,setPayrollTab]=useState('attendance');
  const [attendanceTarget,setAttendanceTarget]=useState(null);
  const [payrollTarget,setPayrollTarget]=useState(null);
  const [payMonth,setPayMonth]=useState(''),[payslipEmployee,setPayslipEmployee]=useState('');
  const [selectedPayslipId,setSelectedPayslipId]=useState(null);
  useEffect(()=>{
    if(page!=='Payroll'||!payrollPeriod)return;
    if(payrollPeriod.tab==='attendance'){
      setAttendanceTarget({month:payrollPeriod.month});
      setPayrollTab('attendance');
    }else{
      setPayMonth(payrollPeriod);setPayrollTab('payslips');
    }
  },[page,payrollPeriod]);
  const [coaQuery,setCoaQuery]=useState('');
  const [headDraft,setHeadDraft]=useState(null),[partyKey,setPartyKey]=useState('');
  const [partyQuery,setPartyQuery]=useState(''),[partyDraft,setPartyDraft]=useState(null);
  const [ledgerFrom,setLedgerFrom]=useState(''),[ledgerTo,setLedgerTo]=useState('');
  const [ledgerPeriod,setLedgerPeriod]=useState('all');
  const ledgerPrintRef=useRef(null);
  const recordsById=useMemo(()=>new Map((data?.records||[]).map(record=>[record.id,record])),[data]);
  const parties=useMemo(()=>partyLedger(page==='Party Ledger'?data?.records||[]:[]),[data,page]);
  const [bank,setBank]=useState('IDFC');
  const [reportView,setReportView]=useState('Overview');
  const [showZeroBalances,setShowZeroBalances]=useState(false),[trialHead,setTrialHead]=useState(''),[trialEdit,setTrialEdit]=useState(null),[trialDetail,setTrialDetail]=useState(null);
  const trialLedgerRef=useRef(null);
  useEffect(()=>{if(page==='Financial Reports'&&reportView==='Trial Balance'&&trialHead)trialLedgerRef.current?.scrollIntoView({block:'start',behavior:'smooth'});},[trialHead,page,reportView]);
  const saving=useRef(false);
  const invoiceToOpen=useRef(null);
  const [invoiceClosed,setInvoiceClosed]=useState(false);

  const readOnly=!data||/^viewer$/i.test(user.appAccess);
  const money=value=>data?formatMoney(value):"—";

  async function deleteParty(party){
    if(busy||readOnly||!party.profile?.id)return;
    if(!window.confirm('Delete the party profile for '+party.name+'? Linked transactions stay in the accounts.'))return;
    setBusy(true);setError('');
    try{
      const result=await request('deleteAccountsParty',{id:party.profile.id},'POST');
      if(!result?.deleted)throw Error('Party deletion was not confirmed.');
      setData(current=>({...current,records:current.records.filter(record=>record.id!==party.profile.id)}));
      setPartyKey('');
      setNotice('Party deleted.');
    }catch(error){setError(error.message);}
    finally{setBusy(false);}
  }

  const transactionSaved=async record=>{
    if(record?.id&&(record.deleteFingerprint||record.kind==='reconciliation')){setData(current=>current?{...current,records:current.records.some(r=>r.id===record.id)?current.records.map(r=>r.id===record.id?record:r):[...current.records,record]}:current);return;}
    await load();
  };

  const load=async()=>{
    const generation=++loadGeneration.current;
    setError('');
    try{
      const result=await request('getAccounts',payrollPage?{scope:'payroll'}:{});
      if(generation===loadGeneration.current)setData(result);
    }catch(e){if(generation===loadGeneration.current)setError(e.message);}
  };

  useEffect(()=>{
    load();
    return ()=>{loadGeneration.current++;};
  },[payrollPage]);
  useEffect(()=>{
    if(page!=='Estimates')return;
    let active=true;
    request('businessDocumentArchive',{kind:'invoice',action:'list'},'POST')
      .then(result=>{if(active)setArchivedEstimates(result.documents);})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;archiveRequest.current++;};
  },[page,request]);
  useEffect(()=>{if(page==='Banking'&&reconciliationBank)setBank(reconciliationBank);},[page,reconciliationBank]);
  useEffect(()=>{setDraft(null);setPayrollTarget(null);setSelected(invoiceToOpen.current);invoiceToOpen.current=null;setInvoiceClosed(false);setNotice('');setHeadDraft(null);setPartyKey('');setPartyDraft(null);},[page]);

  const save=async e=>{
    if(e?.preventDefault)e.preventDefault();
    if(saving.current||draft?.kind==='payroll'&&(!payrollSummary||payrollSummary.blockers.length||reviewStatus!=='finalized'))return;
    if(draft.kind==='receipt'&&receiptLimit!==null&&draftSettlement>receiptLimit){
      setError('Bank receipt plus TDS exceeds the outstanding balance.');
      return;
    }
    saving.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      const record=await request('saveAccounts',draft.kind==='payroll'?{...draft,payrollVersion:payrollSummary.version}:draft);
      setData(d=>({...d,records:[...d.records.filter(r=>r.id!==record.id),record]}));
      if(record.kind==='receipt')await load();
      setDraft(null);setNotice(record.generatedInvoiceId?'Payment recorded and a new invoice issued.':
        record.kind==='receipt'&&record.proformaId?'Payment linked to the existing invoice.':'Saved to Accounts.');
      if(record.kind==='payroll')setSelectedPayslipId(record.id);
      else if(record.purchaseOrderId&&page==='Estimates'){
        invoiceToOpen.current=record;
        onNavigate('Invoices');
      }else if(['invoice','legacyInvoice'].includes(record.kind))setSelected(record);
    }catch(e){setError(e.message);}
    finally{saving.current=false;setBusy(false);}
  };

  const savePayslip=async(run,advance,expectedAdvance)=>{
    if(saving.current||readOnly)return;
    saving.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      const saved=await request('saveAccounts',{kind:'payroll',isEdit:true,id:run.id,date:run.date,
        expectedAdvance,advance});
      setData(current=>({...current,records:current.records.map(row=>row.id===saved.id?saved:row)}));
      setNotice('Payslip updated.');
    }finally{saving.current=false;setBusy(false);}
  };

  const changeInvoiceProject=async(invoice,projectId)=>{
    if(saving.current||readOnly)return false;
    saving.current=true;setBusy(true);setError('');setNotice('');
    try{
      const updated=await request('changeAccountsInvoiceProject',{
        id:invoice.id,projectId,expectedProjectId:String(invoice.projectId||'')
      },'POST');
      const byId=new Map([updated.invoice,...updated.receipts].map(record=>[record.id,record]));
      setData(current=>({...current,records:current.records.map(record=>byId.get(record.id)||record)}));
      setSelected(updated.invoice);
      setNotice('Invoice project updated. Existing bank matches were preserved.');
      return true;
    }catch(error){setError(error.message);return false;}
    finally{saving.current=false;setBusy(false);}
  };

  async function uploadPurchaseOrder(estimate,draft){
    if(readOnly||saving.current)return false;
    saving.current=true;setBusy(true);setError('');setNotice('');
    try{
      const attachment=draft.attachmentId?{id:draft.attachmentId}:await request('uploadAccountsTransactionAttachment',{
        transactionId:draft.id,name:draft.file.name,mimeType:draft.file.type,base64:await draft.encoded
      },'POST',90000);
      draft.onUploaded?.(attachment.id);
      const saved=await request('saveAccounts',{id:draft.id,kind:'purchaseOrder',proformaId:estimate.id,
        projectId:estimate.projectId,reference:draft.reference,date:draft.date,amount:draft.amount,attachmentId:attachment.id},'POST');
      setData(current=>({...current,records:[...current.records.filter(record=>record.id!==saved.id),saved]}));
      setNotice('Purchase order attached to the proforma.');
      return true;
    }catch(error){setError(error.message);return false;}
    finally{saving.current=false;setBusy(false);}
  }

  async function downloadPurchaseOrder(order){
    if(saving.current)return;
    saving.current=true;setBusy(true);setError('');
    try{
      const file=await request('getAccountsTransactionAttachment',{attachmentId:order.attachmentId},'POST',90000);
      const bytes=Uint8Array.from(atob(file.base64),byte=>byte.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:file.mimeType}));
      const link=document.createElement('a');
      link.href=url;link.download=file.name;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){setError(error.message);}
    finally{saving.current=false;setBusy(false);}
  }

  const deleteInvoice=async invoice=>{
    if(!invoice?.id||saving.current||readOnly)return;
    const label=invoice.documentType==='Proforma Invoice'?'estimate':'invoice';
    if(!window.confirm('Delete this '+label+' from Accounts? Its original record will be retained for audit.'))return;
    saving.current=true;setBusy(true);setError('');setNotice('');
    try{
      await request('deleteAccountsInvoice',{id:invoice.id},'POST');
      setData(current=>({...current,records:current.records.map(record=>record.id===invoice.id?
        {...record,kind:'deletedInvoice',postings:[],originalRecord:record}:record)}));
      setDraft(null);setSelected(null);setInvoiceClosed(false);
      setNotice(label==='estimate'?'Estimate deleted.':'Invoice deleted.');
    }catch(e){setError(e.message);}
    finally{saving.current=false;setBusy(false);}
  };

  const deleteReceipt=async receipt=>{
    if(readOnly||saving.current)return;
    if(!window.confirm('Delete the recorded payment of '+formatMoney(receipt.amount)+' dated '+receipt.date+'? The payment will be removed from the books and kept in the audit history.'))return;
    saving.current=true;setBusy(true);setError('');setNotice('');
    try{
      await request('deleteAccountsReceipt',{id:receipt.id},'POST');
      setData(current=>({...current,records:current.records.filter(record=>record.id!==receipt.id)}));
      setNotice('Payment deleted. The invoice balance has been updated.');
    }catch(error){setError(error.message);}
    finally{saving.current=false;setBusy(false);}
  };

  const saveHead=async(remove=false)=>{
    if(saving.current||readOnly)return;
    saving.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      const heads=await request('saveAccountsHead',{...headDraft,remove});
      setData(current=>({...current,heads}));
      setHeadDraft(null);
      setNotice(remove?'Account head deleted.':'Account head saved.');
    }catch(e){setError(e.message);}
    finally{saving.current=false;setBusy(false);}
  };

  const [payrollRead,setPayrollRead]=useState(null),[payrollRevision,reloadPayroll]=useState(0);
  const payrollEmployee=draft?.kind==='payroll'?draft.employeeId:'';
  const payrollDate=draft?.kind==='payroll'?draft.date:'';
  const payrollKey=payrollEmployee&&payrollDate?JSON.stringify([payrollEmployee,payrollDate,payrollRevision]):'';
  const payrollStatus=payrollRead?.key===payrollKey?payrollRead:null;
  const payrollSummary=payrollStatus?.summary;
  const reviewStatus=payrollSummary?.review?.status;
  useEffect(()=>{
    if(!payrollKey||payrollTab!=='attendance'||page!=='Payroll')return;
    let live=true;
    request('getPayrollDraft',{employeeId:payrollEmployee,date:payrollDate,refresh:payrollRevision},'POST',60000)
      .then(summary=>{if(live)setPayrollRead({key:payrollKey,summary});})
      .catch(error=>{if(live)setPayrollRead({key:payrollKey,error:error.message});});
    return()=>{live=false;};
  },[payrollKey,payrollEmployee,payrollDate,payrollRevision,payrollTab,page,request]);

  const accountData=data||emptyAccounts;
  const {records,projects,employees}=accountData;
  const heads=accountData.heads.filter(([head])=>head!=='Kotak');
  const invoices=records.filter(accountsReceiptEligibleInvoice);
  const receipts=records.filter(r=>r.kind==='receipt');
  const projectIssues=new Map(invoices.flatMap(invoice=>{
    const issue=accountsInvoiceProjectIssue(invoice,receipts,projects);
    return issue?[[invoice.id,issue]]:[];
  }));

  const projectReviewLabel=projectIssues.size+' '+(projectIssues.size===1?'invoice needs':'invoices need')+' project review';

  const invoicePayments=new Map();
  for(const receipt of receipts){
    for(const id of new Set([receipt.invoiceId,receipt.proformaId].filter(Boolean))){
      const totals=invoicePayments.get(id)||{bank:0,tds:0,settled:0};
      totals.bank+=Number(receipt.amount)||0;
      totals.tds+=Number(receipt.tdsAmount)||0;
      totals.settled+=receiptSettlementAmount(receipt);
      invoicePayments.set(id,totals);
    }
  }
  const paymentsFor=id=>invoicePayments.get(id)||{bank:0,tds:0,settled:0};

  function recordPayment(invoice,linkedInvoice){
    const balance=Math.min(accountsReceiptBalance(invoice,receipts),
      linkedInvoice?accountsReceiptBalance(linkedInvoice,receipts):Infinity);
    begin('receipt',{invoiceId:invoice.id,direction:'Inflow',targetInvoice:invoice,
      amount:expectedInvoiceTds(linkedInvoice||invoice)>0?'':(balance/100).toFixed(2),
      receiptInvoiceChoice:linkedInvoice?.id});
  }

  const begin=(kind,fields={})=>{
    setSelected(null);
    if(kind==='payroll')reloadPayroll(value=>value+1);
    setDraft({...makeDraft(kind),...fields});
    setError('');setNotice('');
    if(kind!=='payroll')setTimeout(()=>document.querySelector('.accounts-form')?.scrollIntoView({behavior:'smooth',block:'nearest'}),100);
  };

  const update=(key,value)=>setDraft(d=>({...d,[key]:value}));
  const savedInvoice=draft?.kind==='invoice'&&draft.isEdit?records.find(record=>record.id===draft.id):null;
  const invoiceDeletionBlock=savedInvoice?accountsDocumentDeletionBlockReason(savedInvoice,records):'';
  const field=(label,key,type='text',required=false,options={})=><label>{label}<input type={type} required={required} value={draft[key]??''} onChange={e=>update(key,e.target.value)} {...options}/></label>;
  const options=(label,key,values,required=false,callback)=><label>{label}<select value={draft[key]??''} required={required} onChange={e=>{update(key,e.target.value);callback?.(e.target.value);}}><option value="">Select</option>
    {values.map(v=>{const [value,name]=Array.isArray(v)?v:[v,v];return <option key={value} value={value}>{name}</option>;})}</select></label>;

  const projectOptions=projects.map(p=>[p.id,p.name]);
  const milestones=records.filter(r=>r.kind==='milestone');
  const age=r=>Math.max(0,Math.floor((Date.parse(today())-Date.parse(r.dueDate||r.date))/86400000));
  const settled=r=>r.amount<=paymentsFor(r.id).settled;

  // Financial Reports filtering by Fiscal Year
  const currentFiscalYear = Number(today().slice(0,4)) - (today().slice(5,7) < '04' ? 1 : 0);
  const fyYears = [currentFiscalYear, currentFiscalYear - 1, currentFiscalYear - 2];
  
  let reportStartDate = '';
  let reportEndDate = today();
  if (reportFY !== 'all') {
    const y = Number(reportFY === 'current' ? currentFiscalYear : reportFY);
    reportStartDate = `${y}-04-01`;
    reportEndDate = [reportEndDate,`${y + 1}-03-31`].sort()[0];
  }

  const reportRecords = page==='Financial Reports'?records.filter(r => r.date >= reportStartDate && r.date <= reportEndDate):[];
  const report=reportRecords.flatMap(r=>r.postings||[]);
  const reportBalances=new Map();
  for(const posting of report)reportBalances.set(posting.head,(reportBalances.get(posting.head)||0)+(Number(posting.debit)||0)-(Number(posting.credit)||0));
  const headRows=heads.map(([name,type])=>({name,type,balance:reportBalances.get(name)||0}));
  const balance=type=>total(headRows.filter(r=>r.type===type),'balance');
  const margin=-balance('Revenue')-balance('Direct expense');
  const surplus=margin-balance('Expense');

  const payrollRuns=records.filter(r=>r.kind==='payroll');
  const cashFlows={'Operating':0,'Investing':0,'Financing':0,'Unclassified':0};
  const classifications={
    'Asset':'Unclassified','Liability':'Unclassified','Equity':'Financing',
    'Revenue':'Operating','Expense':'Operating','Direct expense':'Operating'
  };
  const cashType=head=>{
    if(/fixed assets|building renovation|hardware & software|fixed deposit/i.test(head))return 'Investing';
    if(/^(loan|intercompany clearing)$/i.test(head))return 'Financing';
    if(/accounts receivable|accounts payable|payroll payable|gst composition payable|employee advances|advance from customers|payroll deductions payable/i.test(head))return 'Operating';
    return classifications[heads.find(([h])=>h===head)?.[1]]||'Unclassified';
  };

  const cashMovement=postings=>postings.reduce((net,p)=>banks.includes(p.head)?net+(p.debit||0)-(p.credit||0):net,0);
  const openingCash=page==='Financial Reports'?total(records.filter(r=>r.date<reportStartDate).map(r=>({net:cashMovement(r.postings||[])})),'net'):0;
  const openingJournals=cashMovement(reportRecords.filter(r=>r.kind==='opening').flatMap(r=>r.postings||[]));
  const cashPostings=reportRecords.filter(r=>r.kind!=='opening').flatMap(r=>r.postings||[]);
  let cashIn=0,cashOut=0;
  if(page==='Financial Reports'&&reportView==='Cash Flow'){
    for(const row of reportRecords.filter(r=>r.kind!=='opening')){
      const postings=row.postings||[];
      for(let i=0;i+1<postings.length;i+=2){
        const [dr,cr]=postings.slice(i,i+2);
        const debitCash=banks.includes(dr.head),creditCash=banks.includes(cr.head);
        if(debitCash===creditCash)continue;
        const net=debitCash?dr.debit:-cr.credit;
        cashFlows[cashType(debitCash?cr.head:dr.head)]+=net;
        cashIn+=Math.max(0,net);
        cashOut+=Math.max(0,-net);
      }
    }
  }
  const closingCash=openingCash+cashMovement(report);

  const registeredInvoices=records.filter(r=>['invoice','legacyInvoice'].includes(r.kind)&&(page==='Estimates'?r.documentType==='Proforma Invoice':r.documentType!=='Proforma Invoice'))
    .sort((a,b)=>compareEstimateNumbers(a,b));
  const linkedSources=new Set([
    ...registeredInvoices.map(record=>record.sourceArchiveId),
    ...records.filter(record=>record.kind==='deletedInvoice').map(record=>record.originalRecord?.sourceArchiveId||record.sourceArchiveId)
  ].filter(Boolean));
  const estimates=page==='Estimates'?[
    ...registeredInvoices,
    ...archivedEstimates.filter(record=>!linkedSources.has(record.id)).map(record=>({
      ...record,...record.estimate,kind:'archivedEstimate',number:record.reference||record.title,sourceArchiveId:record.id,
      projectName:record.estimate?.projectName||record.title,documentType:'Proforma Invoice',
    }))
  ].sort(compareEstimateNumbers):[];
  const conversions=new Map(estimates.map(estimate=>[estimate.id,accountsEstimateConversion(estimate,invoices,receipts)]));
  const invoiceList=page!=='Estimates'?registeredInvoices:estimates.filter(estimate=>
    estimateFilter==='all'||conversions.get(estimate.id).converted===(estimateFilter==='converted'));
  function changeEstimateFilter(filter){
    archiveRequest.current++;
    setEstimateFilter(filter);setSelected(null);setInvoiceClosed(false);
  }
  async function chooseInvoice(record){
    const token=++archiveRequest.current;
    setInvoiceClosed(false);setDraft(null);setSelected(record);
    if(record.kind!=='archivedEstimate')return;
    try{
      const detail=await request('businessDocumentArchive',{kind:'invoice',action:'read',id:record.id},'POST');
      if(token===archiveRequest.current){
        const parsed=importedEstimate(detail);
        setSelected({...detail,...parsed,kind:'archivedEstimate',hideSignature:true,
          items:parsed.usable?parsed.items:[],amount:parsed.usable?parsed.amount:0,
          unverifiedSource:!parsed.usable,sourceArchiveId:detail.id});
      }
    }catch(error){if(token===archiveRequest.current)setError(error.message);}
  }
  function prepareArchivedEstimate(record){
    const {client,address,state,stateCode,gstin,po,contact,phone,projectName,items}=record;
    const project=projects.find(row=>row.name?.trim().toLowerCase()===projectName?.trim().toLowerCase());
    begin('invoice',{id:'estimate-'+record.id.slice(0,32),sourceArchiveId:record.id,
      documentType:'Proforma Invoice',date:record.date||today(),projectId:project?.id||'',
      client,address,state,stateCode,gstin,po,contact,phone,
      items:record.usable?items.map(item=>({...item,rate:(item.rate/100).toFixed(2)})):[freshItem()]});
  }
  const selectedInList=selected&&(page!=='Estimates'||invoiceList.some(record=>record.id===selected.id))&&
    ['invoice','legacyInvoice','archivedEstimate'].includes(selected.kind);
  const activeInvoice=draft?.kind==='receipt'?draft.targetInvoice:draft?.kind==='invoice'?draftInvoice(draft,projects):
    selectedInList?selected:invoiceClosed?null:invoiceList.find(record=>record.kind!=='archivedEstimate');
  const estimateInvoices=conversions.get(activeInvoice?.id)?.invoices||[];
  const outstandingEstimateInvoice=estimateInvoices.find(invoice=>accountsReceiptBalance(invoice,receipts)>0);
  const convertedInvoice=outstandingEstimateInvoice||estimateInvoices[0];
  const openIssuedInvoice=invoice=>{
    invoiceToOpen.current=invoice;
    onNavigate('Invoices');
  };
  function raisePurchaseOrderInvoice(estimate,order){
    const project=projects.find(item=>item.id===estimate.projectId);
    const details=Object.fromEntries(['client','address','state','stateCode','gstin','contact','contactEmail','phone']
      .map(field=>[field,estimate[field]||'']));
    const items=order.remaining===estimate.amount&&estimate.items?.length?estimate.items.map(item=>({...item,rate:(item.rate/100).toFixed(2)})):
      [{...freshItem(),description:`Services against ${estimate.number} · PO ${order.reference}`,rate:(order.remaining/100).toFixed(2)}];
    const date=order.date>today()?order.date:today();
    begin('invoice',{...details,date,dueDate:date,documentType:'Invoice',projectId:estimate.projectId,
      purchaseOrderId:order.id,po:order.reference,orderDate:order.date,items,
      tdsMode:estimate.tdsMode||'none',tdsRate:estimate.tdsBasisPoints?estimate.tdsBasisPoints/100:10,
      contractReference:estimate.contractReference||project?.contractNumber||'',
      contractSignedDate:estimate.contractSignedDate||project?.contractDate||''});
  }
  const activeOrders=activeInvoice?.documentType==='Proforma Invoice'?records.filter(order=>order.kind==='purchaseOrder'&&
    order.proformaId===activeInvoice.id).map(order=>({...order,invoices:estimateInvoices.filter(invoice=>invoice.purchaseOrderId===order.id),remaining:Math.max(0,Math.min(
      accountsUninvoicedBalance(order,records),accountsUninvoicedBalance(activeInvoice,records)))})):[];
  const sent=records.find(r=>r.kind==='invoiceDispatch'&&r.sentInvoiceId===activeInvoice?.id);

  const markSent=async()=>{
    if(saving.current)return;
    saving.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      const record=await request('saveAccounts',{kind:'invoiceDispatch',id:crypto.randomUUID(),date:today(),sentInvoiceId:activeInvoice.id});
      setData(current=>({...current,records:[...current.records.filter(r=>r.id!==record.id),record]}));
      setNotice(page==='Estimates'?'Estimate marked as sent.':'Invoice marked as sent.');
    }catch(e){setError(e.message);}
    finally{saving.current=false;setBusy(false);}
  };

  const disburseSalary=run=>{
    begin('transaction',{
      bank:'IDFC',
      direction:'Outflow',
      head:'Payroll Payable',
      payrollId:run.id,
      amount:(run.amount/100).toFixed(2),
      beneficiary:run.employee,
      description:`Salary disbursement for ${run.employee} (${run.date.slice(0,7)})`,
      reference:salaryReference(run)
    });
  };

  // Export report to CSV
  const exportCsv=(filename, headers, rows)=>{
    if(!data)return;
    const content = [headers.join(','), ...rows.map(r=>r.join(','))].join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const receiptEstimate=draft?.kind==='receipt'&&draft.targetInvoice?.documentType==='Proforma Invoice'?draft.targetInvoice:null;
  const receiptInvoiceOptions=receiptEstimate?invoices.filter(invoice=>
    accountsInvoiceMatchesEstimate(invoice,receiptEstimate,receipts)&&accountsReceiptBalance(invoice,receipts)>0):[];
  const requiresReceiptInvoiceChoice=receiptEstimate&&(draft.date<today()||receiptInvoiceOptions.length>0);
  const uninvoiced=receiptEstimate?accountsUninvoicedBalance(receiptEstimate,records):Infinity;
  const receiptInvoiceChoice=draft?.receiptInvoiceChoice??(requiresReceiptInvoiceChoice||uninvoiced<=0?'':'issue');
  const selectedReceiptInvoice=receiptInvoiceOptions.find(invoice=>invoice.id===receiptInvoiceChoice);
  const invoiceToReuse=receiptEstimate&&invoices.some(invoice=>accountsEstimateInvoiceToReuse(invoice,receiptEstimate,receipts));
  const receiptLimit=draft?.targetInvoice?Math.min(accountsReceiptBalance(draft.targetInvoice,receipts),
    selectedReceiptInvoice?accountsReceiptBalance(selectedReceiptInvoice,receipts):receiptInvoiceChoice==='issue'?uninvoiced:Infinity):null;
  const amountInPaise=value=>Math.round((Number(value)||0)*100);
  const draftSettlement=draft?.kind==='receipt'?amountInPaise(draft.amount)+amountInPaise(draft.tdsAmount):0;
  const receiptDocument=selectedReceiptInvoice||draft?.targetInvoice;
  const receiptPayments=paymentsFor(receiptDocument?.id);
  const editor=draft&&<form onSubmit={save} className="accounts-form">
      <h2>{({
        milestone:'Schedule milestone',
        invoice: draft.documentType==='Proforma Invoice' ? (draft.isEdit?'Edit estimate':'New estimate') : (draft.isEdit?'Edit invoice':'New invoice'),
        receipt: draft.targetInvoice ? `Record receipt · ${draft.targetInvoice.number}` : 'Record receipt',
        transaction:'Record transaction',
        payroll: draft.isEdit ? 'Edit payroll' : 'Post payroll',
        reconciliation:'Reconcile statement line',
        opening:'Add opening journal',
        gstFiling:'Record GST filing'
      })[draft.kind]}</h2>

      {draft.kind==='receipt'&&draft.targetInvoice&&(
        <div style={{background:'#e8f5e9',border:'1px solid #c8e6c9',padding:10,borderRadius:4,marginBottom:12,fontSize:13}}>
          <strong>Document</strong> {receiptDocument.number} · <strong>Client</strong> {receiptDocument.client}<br/>
          <strong>Total amount</strong> {money(receiptDocument.amount)} · <strong>Received</strong> {money(receiptPayments.bank)}
          {receiptPayments.tds>0&&<> · <strong>TDS withheld</strong> {money(receiptPayments.tds)}</>}
          {' · '}<strong>Outstanding</strong> {money(receiptDocument.amount-receiptPayments.settled)}
          {expectedInvoiceTds(receiptDocument)>0&&<><br/><strong>Expected TDS on document</strong> {money(expectedInvoiceTds(receiptDocument))}</>}
          {draftSettlement>0&&<> · <strong>This payment settles</strong> {money(draftSettlement)}</>}
        </div>
      )}

      <fieldset disabled={busy}><div className="accounts-fields">
      {draft.kind==='payroll'?<label>Payroll month<input type="month" value={draft.date.slice(0,7)} readOnly/></label>:
       field(draft.kind==='milestone'?'Scheduled date':draft.kind==='receipt'?'Payment received date':'Date','date','date',true,draft.kind==='receipt'?{max:today()}:undefined)}
      {draft.purchaseOrderId?<label>Project<input readOnly value={projects.find(project=>project.id===draft.projectId)?.name||''}/></label>:
       ['milestone','invoice','transaction','reconciliation'].includes(draft.kind)&&options('Project','projectId',projectOptions,(draft.kind==='milestone'||draft.kind==='invoice'&&!draft.legacyEdit),id=>{
        if(draft.kind==='invoice'){
          const proj = projects.find(p=>p.id===id);
          update('client',proj?.client||'');
          update('address',proj?.clientAddress||'');
          for(const key of ['state','stateCode','gstin','contact','contactEmail','phone'])update(key,proj?.billing?.[key]||'');
          update('contractReference',proj?.contractNumber||'');
          update('contractSignedDate',proj?.contractDate||'');
          update('orderDate','');
          update('milestoneId','');
        }
      })}
      {['milestone','receipt','transaction','reconciliation','opening'].includes(draft.kind)&&
        field(draft.kind==='receipt'?'Amount received (INR)':'Amount (INR)','amount','number',true,{min:'0.01',step:'0.01',max:receiptLimit===null?undefined:(receiptLimit/100).toFixed(2)})}
      {draft.kind==='receipt'&&field('Actual TDS withheld (INR)','tdsAmount','number',false,{min:0,step:'0.01',placeholder:'0.00'})}
      {receiptEstimate&&<label>Apply payment to
        <select value={receiptInvoiceChoice} required onChange={event=>{
          const choice=event.target.value;
          const invoice=receiptInvoiceOptions.find(row=>row.id===choice);
          setDraft(current=>{
            const limit=Math.min(accountsReceiptBalance(receiptEstimate,receipts),
              invoice?accountsReceiptBalance(invoice,receipts):choice==='issue'?uninvoiced:Infinity);
            const remaining=Math.max(0,limit-amountInPaise(current.tdsAmount));
            const amount=Number(current.amount)>remaining/100?(remaining/100).toFixed(2):current.amount;
            return {...current,receiptInvoiceChoice:choice,amount};
          });
        }}>
         <option value="">Select an existing invoice or choose to issue a new one</option>
         {receiptInvoiceOptions.map(invoice=><option key={invoice.id} value={invoice.id}>
          {invoice.sourceNumber||invoice.number} · {invoice.date} · {money(accountsReceiptBalance(invoice,receipts))} outstanding
         </option>)}
         {!invoiceToReuse&&uninvoiced>0&&<option value="issue">Issue a new invoice{draft.date ? ' dated '+draft.date : ''}</option>}
        </select>
      </label>}
      {['transaction','reconciliation','receipt'].includes(draft.kind)&&<>{options('Source account','bank',banks,true)}{field('UTR / cheque / reference','reference','text',draft.kind==='reconciliation')}</>}
      {['transaction','reconciliation'].includes(draft.kind)&&<>
        {options('Flow direction','direction',[['Outflow','Debit · outflow'],['Inflow','Credit · inflow']],true)}
        {options(draft.kind==='reconciliation'?'Clearing ledger if unmatched':'Ledger head','head',heads.filter(([h])=>h!==draft.bank).map(([h])=>h),draft.kind==='transaction')}
      </>}
      {['milestone','transaction','reconciliation'].includes(draft.kind)&&field('Description','description','text',draft.kind==='milestone')}
      {draft.kind==='gstFiling'&&<>
        {field('Reporting period','period','month',true)}
        {options('Form','returnType',['CMP-08 (Quarterly Challan)','GSTR-4 (Annual Return)','GSTR-1','IMS','GSTR-2B','GSTR-3B'],true)}
        {field('Filing / challan reference','reference','text',true,{maxLength:100})}
      </>}
      {draft.kind==='opening'&&<>{options('Debit head','debitHead',heads.map(([h])=>h),true)}{options('Credit head','creditHead',heads.map(([h])=>h),true)}{field('Opening reference','description','text',true)}</>}
      {['transaction','reconciliation'].includes(draft.kind)&&<>{field('Value date','valueDate','date')}{field('Beneficiary','beneficiary')}{options('Classification','classification',['Project direct cost','Studio overhead','Owner drawings'])}{draft.head==='Employee Advances'&&options('Employee','employeeId',employees.map(e=>[e.id,e.name]),true)}</>}
      {draft.kind==='invoice'&&<>
        {options('Document type','documentType',(page==='Estimates'&&!draft.purchaseOrderId?['Proforma Invoice']:draft.purchaseOrderId?['Invoice']:['Invoice','Bill of Supply']),true)}
        {options('Milestone','milestoneId',milestones.filter(m=>m.projectId===draft.projectId&&!invoices.some(r=>r.milestoneId===m.id)).map(m=>[m.id,m.description]),false,id=>{const m=milestones.find(r=>r.id===id);if(m)update('items',[{...freshItem(),description:m.description,rate:m.amount/100}]);})}
        {field('Due date','dueDate','date')}{field('Client','client','text',true)}
        {options('TDS on payment','tdsMode',[['none','No TDS expected'],['expected','TDS expected']],true)}
        {draft.tdsMode==='expected'&&field('Expected TDS rate (%)','tdsRate','number',true,{min:'0.01',max:100,step:'0.01'})}
        <label>Billing address<textarea required={!draft.legacyEdit} value={draft.address||''} onChange={e=>update('address',e.target.value)}/></label>
        {field('State','state')}{field('State code','stateCode')}{field('Client GSTIN','gstin')}{field('PO / Reference','po','text',false,{readOnly:!!draft.purchaseOrderId})}{field('PO / order date','orderDate','date',false,{readOnly:!!draft.purchaseOrderId})}
        {draft.projectId&&<><label>Contract reference<input readOnly value={draft.contractReference||''}/></label>
         <label>Contract signed date<input readOnly value={draft.contractSignedDate||''}/></label>
         <label>Signed contract amount<input readOnly value={projects.find(project=>project.id===draft.projectId)?.contractAmount!=null?
          money(projects.find(project=>project.id===draft.projectId).contractAmount):'—'}/></label></>}{field('Contact person','contact')}{field('Contact email','contactEmail','email')}{field('Contact number','phone','tel')}
      </>}
      {draft.kind==='payroll'&&<>
        <label>Employee<input readOnly value={employees.find(person=>String(person.id)===String(draft.employeeId))?.name||''}/></label>
        {[['Allowances (INR)','allowances'],['Other deductions (INR)','deductions'],['Advance recovery (INR)','advance']].map(([label,key])=><React.Fragment key={key}>{field(label,key,'number',false,{min:0,step:.01})}</React.Fragment>)}
      </>}
      </div>
      {draft.kind==='payroll'&&<>
        {payrollKey&&!payrollStatus&&<p role="status">Loading monthly attendance and HR pay settings…</p>}
        {payrollStatus?.error&&<p role="alert" className="accounts-error">{payrollStatus.error}</p>}
        {payrollSummary&&<>
          <h3>Attendance and pay</h3>
          <div className="accounts-actions">
            <strong>{reviewStatus==='finalized'?'Attendance finalized':reviewStatus==='underReview'?'Attendance frozen · under review':'Attendance to be finalized'}</strong>
          </div>
          <p>Monthly gross {payrollSummary.salary?money(Math.round(payrollSummary.salary.gross*100)):'Pending HR setup'} · {payrollSummary.working} working days · {Number(payrollSummary.present.toFixed(3))} present days · {payrollSummary.leave} paid leave days · {Number(payrollSummary.hours.toFixed(2))} overtime hours</p>
          {payrollSummary.amounts&&<p>Earned pay {money(payrollSummary.amounts.earned)} · Overtime pay {money(payrollSummary.amounts.overtime)} · Estimated net pay {money(payrollSummary.amounts.earned+payrollSummary.amounts.overtime+['allowances','deductions','advance'].reduce((amount,key)=>amount+Math.round((Number(draft[key])||0)*100)*(key==='allowances'?1:-1),0))}</p>}
          {!!payrollSummary.blockers.length&&<ul className="accounts-error">{payrollSummary.blockers.map(reason=><li key={reason}>{reason}</li>)}</ul>}
          <details open>
            <summary>Review attendance by date</summary>
            <Table columns={['Date','Source','Attendance in','Attendance out','Expected out','Paid hours','Late deduction','Overtime']} rows={payrollSummary.days.filter(day=>day.checked||day.leave||day.overtimeReview||day.system||day.machine).map(day=>({
              key:day.date,cells:[day.date,day.leave?'Approved leave':day.source||'—',day.checkIn||'—',day.checkOut||'—',
                day.requiredDeparture||'—',day.leave?'Paid leave':Number((day.creditMinutes/60).toFixed(2)),
                day.lateWarning?'Warning':day.lateMinutes?day.lateMinutes/60+' h':'—',
                day.overtimeReview?'Review':day.overtimeMinutes?Number((day.overtimeMinutes/60).toFixed(2))+' h':'—']
            }))}/>
          </details>
          {!!payrollSummary.overtimeRemarks.length&&<><h3>Overtime remarks</h3><ul>{payrollSummary.overtimeRemarks.map((entry,index)=><li key={index}>{entry.date} · {entry.site} · {entry.work} · {entry.start}–{entry.end}</li>)}</ul></>}
        </>}
        {payrollKey&&payrollStatus&&<div className="accounts-actions"><button type="button" onClick={()=>reloadPayroll(value=>value+1)}>Reload attendance</button></div>}
      </>}
      {draft.kind==='invoice'&&<><h3>Service lines</h3>{draft.items.map((line,i)=><div className="accounts-fields accounts-line" key={i}>
        {[['Description','description','text'],['SAC','sac','text'],['Unit','unit','text'],['Quantity','quantity','number'],['Unit rate (INR)','rate','number']].map(([label,key,type])=><label key={key}>{label}<input required type={type} min={type==='number'?(key==='rate'?.01:1):undefined} step={key==='rate'?.01:undefined} value={line[key]} onChange={e=>update('items',draft.items.map((other,j)=>j===i?{...other,[key]:e.target.value}:other))}/></label>)}
        <button type="button" disabled={draft.items.length===1} onClick={()=>update('items',draft.items.filter((_,j)=>i!==j))}>Remove line</button></div>)}
      <button type="button" disabled={draft.items.length>=25} onClick={()=>update('items',[...draft.items,freshItem()])}>Add line</button></>}
      <div className="accounts-actions"><button type="submit" disabled={draft.kind==='payroll'&&(!payrollSummary||!!payrollSummary.blockers.length||reviewStatus!=='finalized')}>{busy?'Saving…':draft.kind==='invoice'?(draft.documentType==='Proforma Invoice'?(draft.isEdit?'Update estimate':'Save estimate'):(draft.isEdit?'Update invoice':'Save invoice')):draft.kind==='payroll'?'Post payroll':'Save'}</button><button type="button" onClick={()=>{setDraft(null);if(draft.kind==='payroll')setPayrollTarget(null);}}>Cancel</button>{draft.kind==='invoice'&&draft.isEdit&&page==='Invoices'&&<button type="button" style={{color:'#a23424',marginLeft:'auto'}} disabled={busy||readOnly||!!invoiceDeletionBlock} title={invoiceDeletionBlock||undefined} onClick={()=>deleteInvoice(savedInvoice)}>Delete invoice</button>}</div>{page==='Invoices'&&invoiceDeletionBlock&&<p>{invoiceDeletionBlock}</p>}</fieldset>
    </form>;

  function closePayrollWork(){
    if(busy)return;
    setPayrollTarget(null);setDraft(null);
  }
  function openPayrollWork(employeeId,month,posted){
    if(busy||readOnly)return;
    setPayrollTarget({employeeId,month});
    if(posted){setDraft(null);setError('');setNotice('');}
    else begin('payroll',{employeeId,date:month+'-01'});
  }
  function openPayslip(run){
    closePayrollWork();
    setPayslipEmployee(payslipEmployeeKey(run));
    setPayMonth(run.date.slice(0,7));
    setSelectedPayslipId(run.id);
    setPayrollTab('payslips');
  }
  const workRun=payrollTarget&&payrollRuns.find(run=>String(run.employeeId)===String(payrollTarget.employeeId)&&run.date.startsWith(payrollTarget.month+'-'));
  const paidRun=workRun&&salaryDisbursed(workRun,records);
  const payrollWork=payrollTarget&&{...payrollTarget,content:<>
    {workRun&&<section className="accounts-preview">
     <h3>Posted payroll · {workRun.employee}</h3>
     <p>{payrollTarget.month} · Net pay {money(workRun.amount)} · {paidRun?'Disbursed':'Payable'}</p>
     <div className="accounts-actions">
      <button type="button" disabled={busy} onClick={()=>openPayslip(workRun)}>View payslip</button>
      {!paidRun&&!draft&&!readOnly&&<button type="button" disabled={busy} onClick={()=>disburseSalary(workRun)}>Disburse salary</button>}
     </div>
    </section>}
    {editor}
    <details className="accounts-preview"><summary>Office overtime approvals</summary>
     <PayrollOvertime request={request} month={payrollTarget.month} employees={employees} readOnly={readOnly}/>
    </details>
   </>};

  return <AccountsDataReady.Provider value={Boolean(data)}><section className="accounts" aria-busy={!data&&!error}>
    {data?.warnings?.length>0&&<div role="alert" className="accounts-error">{data.warnings.map((warning,i)=><p key={i}>{warning}</p>)}</div>}
    {error&&<p role="alert" className="accounts-error">{error} {!data&&<button type="button" onClick={load}>Retry</button>}</p>}{notice&&<p role="status" style={{background:'#e8f5e9',padding:8,borderRadius:3,color:'#1b5e20'}}>{notice}</p>}
    
    {page==='Home'&&<AccountsDashboard data={accountData} loading={!data} today={today()} onNavigate={onNavigate}/>}
    {page==='Banking'&&<>
      <nav className={'accounts-banking-tabs'+(reconciliationBank?' banking-reconciliation-tabs':'')} aria-label="Banking views" data-sheet-tabs>
        <button type="button" aria-pressed={!reconciliationBank} onClick={()=>onNavigate('Banking')}>Overview</button>
        <button type="button" aria-pressed={Boolean(reconciliationBank)&&bank!=='Cash'} onClick={()=>onNavigate('Banking','IDFC')}>Reconciliation</button>
        <button type="button" aria-pressed={Boolean(reconciliationBank)&&bank==='Cash'} onClick={()=>onNavigate('Banking','Cash')}>Cash book</button>
      </nav>
      {reconciliationBank&&bank!=='Cash'&&data&&<section aria-label="Pending reconciliation summary">
        <ReconciliationSummary rows={reconciliationSummary(records).filter(row=>row.bank===bank)}/>
      </section>}
      {reconciliationBank
        ? <AccountsReconciliation key={reconciliationTransaction||'banking'} focusTransactionId={reconciliationTransaction} loading={!data} records={records} projects={projects} heads={heads} bank={bank} setBank={setBank} request={request} onSaved={transactionSaved} readOnly={readOnly} onNavigate={onNavigate}/>
        : <BankingOverview loading={!data} records={records} today={today()} onNavigate={onNavigate}/>}
    </>}
    {page==='GST'&&<GstOverview loading={!data} records={records} today={today()} onRecord={readOnly||busy?null:period=>begin('gstFiling',{period})}/>}
    
    {page==='Projects & Clients'&&<>
      <StudioHeading title="Projects & Clients" department="Accounts"/>
      <ProjectBilling loading={!data} projects={projects} request={request} readOnly={readOnly} onSaved={(projectId,billing)=>setData(current=>({
      ...current,
      projects:current.projects.map(project=>project.id===projectId?{...project,billing}:project)
    }))}/>
    </>}
    {page==='Payment Dashboard'&&<>
      {projectIssues.size>0&&<details className="site-visit-mom-reminder">
        <summary aria-label={projectReviewLabel} title={projectReviewLabel}>
          <Asterisk size={24} strokeWidth={2.75} aria-hidden="true"/>
        </summary>
        <section className="accounts-project-warning accounts-project-notice" aria-label="Invoice project links needing review">
          <h2>{projectReviewLabel}</h2>
          <p>These invoices or payments need a project allocation before they can appear under the correct project.</p>
          <Table columns={['Invoice','Client','Issue','Affected receipts','Action']} rows={invoices.filter(invoice=>projectIssues.has(invoice.id)).map(invoice=>{
            const issue=projectIssues.get(invoice.id);
            return {key:invoice.id,cells:[invoice.number||invoice.sourceNumber,invoice.client,issue.message,
              money(issue.receipts.reduce((sum,receipt)=>sum+receipt.amount,0)),
              <button type="button" onClick={()=>openIssuedInvoice(invoice)}>Open invoice</button>]};
          })}/>
        </section>
      </details>}
      <PaymentDashboard loading={!data} projects={projects} milestones={milestones} receipts={receipts} invoices={records.filter(r=>['invoice','legacyInvoice'].includes(r.kind))} money={money}/>
      <details className="payment-sheet-actions" open>
        <summary>Billing &amp; Payment Action Center</summary>
        <div style={{display:'flex',gap:10,margin:'12px 0'}}>
          {!readOnly&&<button onClick={()=>begin('milestone')}>＋ Add milestone</button>}
          {!readOnly&&<button className="accounts-overview-primary" onClick={()=>{ onNavigate('Estimates'); }}>＋ Add New Estimate</button>}
        </div>
      <Table columns={['Project','Milestone / invoice','Due','Amount','Received','TDS withheld','Outstanding','Status','Action']} rows={[
        ...milestones.filter(m=>!invoices.some(r=>r.milestoneId===m.id)).map(m=>({key:m.id,cells:[m.projectName,m.description,m.date,money(m.amount),'—','—','—','Scheduled',!readOnly&&<button onClick={()=>{
          onNavigate('Estimates');
          
        }}>Open estimates</button>]})),
        ...invoices.map(invoice=>{
          const {bank,tds,settled:settlement}=paymentsFor(invoice.id);
          const expected=expectedInvoiceTds(invoice);
          const closed=settled(invoice);
          const status=closed?(expected>0&&tds!==expected?'Settled · Review TDS':'Settled'):age(invoice)?'Overdue':'Awaiting payment';
          return {key:invoice.id,status:closed?'settled':'outstanding',cells:[
            projects.find(project=>project.id===String(invoice.projectId||''))?.name||invoice.projectName,
            invoice.number||invoice.sourceNumber,invoice.dueDate||invoice.date,money(invoice.amount),money(bank),tds?money(tds):'—',
            money(Math.max(0,invoice.amount-settlement)),status,
            !readOnly&&!closed&&<button onClick={()=>recordPayment(invoice)}>Record receipt</button>
          ]};
        })
      ]}/>
      </details>
    </>}

    {(page==='Invoices'||page==='Estimates')&&(!error||data)&&<InvoiceWorkspace
      isEstimate={page==='Estimates'&&!draft?.purchaseOrderId}
      onViewInvoice={page==='Estimates'&&convertedInvoice?()=>openIssuedInvoice(convertedInvoice):undefined}
      projectIssues={projectIssues}
      purchaseOrders={page==='Estimates'&&!draft&&['invoice','legacyInvoice'].includes(activeInvoice?.kind)&&activeInvoice.documentType==='Proforma Invoice'&&
        {orders:activeOrders,money,onUpload:!readOnly&&activeInvoice.projectId?uploadPurchaseOrder:undefined,
          onDownload:downloadPurchaseOrder,onViewInvoice:openIssuedInvoice,onRaise:!readOnly?raisePurchaseOrderInvoice:undefined}}

      onDelete={page==='Estimates'&&!readOnly&&!draft&&activeInvoice?.documentType==='Proforma Invoice'&&
        ['invoice','legacyInvoice'].includes(activeInvoice.kind)?deleteInvoice:undefined}
      deleteBlocked={page==='Estimates'&&activeInvoice&&accountsDocumentDeletionBlockReason(activeInvoice,records)}
      recordedReceipts={activeInvoice?receipts.filter(receipt=>receipt.invoiceId===activeInvoice.id||receipt.proformaId===activeInvoice.id):[]}
      onViewReceipt={receipt=>onNavigate('Banking',receipt.bank,receipt.id)}
      onDeleteReceipt={!readOnly&&!draft?deleteReceipt:undefined}
      records={invoiceList}
      estimateFilter={page==='Estimates'?estimateFilter:undefined}
      onEstimateFilter={page==='Estimates'?changeEstimateFilter:undefined}
      invoice={activeInvoice}
      projects={projects}
      onChangeProject={page==='Invoices'&&!readOnly&&!draft&&activeInvoice&&accountsReceiptEligibleInvoice(activeInvoice)
        ?changeInvoiceProject:undefined}
      editing={draft?.kind==='invoice'}
      busy={busy}
      form={editor}
      sent={sent}
      onMarkSent={!readOnly&&!draft?markSent:undefined}
      onChoose={chooseInvoice}
      onPrepare={!readOnly&&activeInvoice?.kind==='archivedEstimate'&&activeInvoice.pages?prepareArchivedEstimate:undefined}
      onNew={readOnly||busy||page!=='Estimates'?undefined:()=>begin('invoice',{documentType:'Proforma Invoice'})}
      onEdit={readOnly||!!draft||activeInvoice?.kind==='archivedEstimate'||activeInvoice&&accountsInvoiceHasPayments(activeInvoice,receipts)?undefined:invoice=>{
        const display=invoiceForDisplay(invoice);
        const items=display.items?.length?display.items:[{...freshItem(),description:display.description||'Lighting design & consultancy services',quantity:1,rate:display.amount}];
        begin('invoice',{
          ...display,kind:'invoice',legacyEdit:invoice.kind==='legacyInvoice',
          isEdit:true,documentType:['Invoice','Bill of Supply','Proforma Invoice'].includes(display.documentType)?display.documentType:'Invoice',
          projectId:invoice.projectId||'',dueDate:display.dueDate||display.date,
          tdsMode:invoice.tdsMode||'none',tdsRate:invoice.tdsBasisPoints?invoice.tdsBasisPoints/100:10,
          items:items.map(i=>({...i,quantity:Number(i.quantity)||1,rate:(Number(i.rate??i.amount)/100).toFixed(2)}))
        });
      }}
      onClose={busy?undefined:()=>{if(draft)setDraft(null);else{archiveRequest.current++;setSelected(null);setInvoiceClosed(true);}}}
      canPay={!readOnly&&!busy&&!draft&&activeInvoice?.kind!=='archivedEstimate'&&activeInvoice&&accountsReceiptBalance(activeInvoice,receipts)>0&&
        (activeInvoice.documentType!=='Proforma Invoice'||accountsUninvoicedBalance(activeInvoice,records)>0||invoices.some(invoice=>
          accountsInvoiceMatchesEstimate(invoice,activeInvoice,receipts)&&accountsReceiptBalance(invoice,receipts)>0))}
      onPayment={()=>recordPayment(activeInvoice,outstandingEstimateInvoice)}
    />}

    {page==='Debit / Credit'&&records.some(r=>r.kind==='legacyDesign')&&<details>
      <summary>Imported Design transactions</summary>
      <Table columns={['Date','Type','Project','Description','Ledger head','Amount','IDFC']} rows={records.filter(r=>r.kind==='legacyDesign').map(r=>({key:r.id,cells:[r.date,r.type,r.projectName,r.description,r.head,money(r.amount),r.idfc?'Matched':'—']}))}/>
    </details>}

    {page==='Petty Cash Reconciliation'&&<EmployeeImprestWorkspace records={records} heads={heads} projects={projects} request={request} onSaved={transactionSaved} readOnly={readOnly} loading={!data}/>}
    {page==='Debit / Credit'&&<LinkedPayments company="Enlighten" request={payload=>request('intercompanyPayment',payload,'POST',90000)} records={records} readOnly={readOnly} onSaved={transactionSaved} HeadPicker={NestedAccountHeadPicker}/>}
    {page==='Debit / Credit'&&<DesignTransactions onReconcile={row=>onNavigate('Banking',row.bank,row.id)} records={records} projects={projects} heads={heads} request={request} onSaved={transactionSaved} readOnly={readOnly}/>}


    {page==='Chart of Accounts'&&<>
      <div className="accounts-toolbar accounts-chart-toolbar">
        <Search size={15} aria-hidden="true"/>
        <input type="search" aria-label="Search accounts" placeholder="Search type, head or sub-head" value={coaQuery} onChange={e=>setCoaQuery(e.target.value)}/>
        {!readOnly&&<button type="button" disabled={busy} onClick={()=>setHeadDraft({head:'',type:'',subhead:''})}>Add Head</button>}
      </div>
      {headDraft&&<form className="accounts-preview" onSubmit={event=>{event.preventDefault();saveHead();}}>
        <h2>{headDraft.previous?'Edit Head':'Add Head'}</h2>
        <div className="accounts-toolbar">
          <label>Type <select required value={headDraft.type} onChange={e=>setHeadDraft({...headDraft,type:e.target.value})}>
            <option value="">Select type</option>
            {['Asset','Liability','Equity','Revenue','Direct expense','Expense'].map(type=><option key={type}>{type}</option>)}
          </select></label>
          <label>Head <input required maxLength={120} value={headDraft.head} onChange={e=>setHeadDraft({...headDraft,head:e.target.value})}/></label>
          {!headDraft.previous&&<label>Parent (optional) <NestedAccountHeadPicker heads={accountData.heads.filter(row=>!headDraft.type||row[1]===headDraft.type)} value={headDraft.parent||''} onChange={parent=>setHeadDraft({...headDraft,parent,head:parent?parent+' | ':'',type:accountData.heads.find(row=>row[0]===parent)?.[1]||headDraft.type})} label="Parent head" placeholder="Select a parent head"/></label>}
          <label>Sub-head <input maxLength={120} value={headDraft.subhead} onChange={e=>setHeadDraft({...headDraft,subhead:e.target.value})}/></label>
          <button type="submit" disabled={busy}>Save Head</button>
          {headDraft.previous&&<button type="button" disabled={busy} onClick={()=>setHeadDraft({head:headDraft.head+' | ',parent:headDraft.head,type:headDraft.type,subhead:''})}>Add Sub-head</button>}
          <button type="button" disabled={busy} onClick={()=>setHeadDraft(null)}>Cancel</button>
          {headDraft.previous&&<button type="button" disabled={busy} onClick={()=>{
            if(window.confirm(`Delete the account head “${headDraft.previous}”?`))saveHead(true);
          }}>Delete Head</button>}
        </div>
      </form>}
      {(()=>{
        const query=coaQuery.trim().toLowerCase();
        const categories=new Map(['Income','Expense','Asset','Liability','Equity'].map(label=>[label,[]]));
        for(const row of accountData.heads){
          const type=row[1];
          const category=type==='Revenue'?'Income':type==='Direct expense'?'Expense':type;
          if(![category,...row].join(' ').toLowerCase().includes(query))continue;
          if(!categories.has(category))categories.set(category,[]);
          categories.get(category).push(row);
        }
        const visible=[...categories].filter(([,rows])=>!query||rows.length);
        return visible.length?<div className="accounts-chart-groups" key={query}>{visible.map(([label,rows])=>
          <details key={label} open className={label==='Equity'?'accounts-chart-equity':undefined}>
            <summary>{{Asset:'Assets',Liability:'Liabilities',Expense:'Expenses'}[label]||label}</summary>
            <div className="accounts-chart-children">
      <NestedAccountChart rows={rows} query={query} readOnly={readOnly} busy={busy} onEdit={row=>{
        const [head,type,subhead='']=row;
        setHeadDraft({previous:head,expected:[head,type,subhead],head,type,subhead});
      }}/>
            </div>
          </details>
        )}</div>:<p>No account heads match your search.</p>;
      })()}
    </>}

    {page==='Party Ledger'&&(()=>{
      const sortedParties=[...parties].sort(([,a],[,b])=>a.name.localeCompare(b.name));
      const query=partyQuery.trim().toLowerCase();
      const visibleParties=sortedParties.filter(([,party])=>party.name.toLowerCase().includes(query));
      const activeKey=visibleParties.some(([key])=>key===partyKey)?partyKey:visibleParties[0]?.[0];
      const party=parties.get(activeKey);
      const matches=party?projects.filter(p=>String(p.billing?.client||p.client||'').trim().replace(/\s+/g,' ').toLowerCase()===activeKey):[];
      const profiles=matches.map(p=>p.billing).filter(Boolean);
      const billingProfile=profiles.length&&profiles.every(p=>['address','gstin','contact','phone','contactEmail'].every(k=>(p[k]||'')===(profiles[0][k]||'')))?profiles[0]:{};
      const profile={...billingProfile,...Object.fromEntries(Object.entries(party?.profile||{}).filter(([,v])=>v!==''))};
      const entries=party?.entries.filter(({record})=>(!ledgerFrom||record.date>=ledgerFrom)&&(!ledgerTo||record.date<=ledgerTo))||[];
      const opening=ledgerFrom?(party?.entries.filter(({record})=>record.date<ledgerFrom).at(-1)?.balance||0):0;
      const ledger={party,profile,from:ledgerFrom,to:ledgerTo,entries,opening};
      const fiscalYear=Number(today().slice(0,4))-(today().slice(5,7)<'04'?1:0);
      const firstYear=party?.entries[0]?.record.date;
      const earliest=firstYear?Number(firstYear.slice(0,4))-(firstYear.slice(5,7)<'04'?1:0):fiscalYear;
      const years=Array.from({length:Math.max(1,fiscalYear-earliest+1)},(_,i)=>fiscalYear-i);
      const choosePeriod=value=>{
        setLedgerPeriod(value);
        if(value==='custom')return;
        setLedgerFrom(value==='all'?'':value+'-04-01');
        setLedgerTo(value==='all'?'':(Number(value)+1)+'-03-31');
      };
      const exportLedger=()=>{
        const dr=entries.reduce((n,r)=>n+r.debit,0),cr=entries.reduce((n,r)=>n+r.credit,0);
        const balance=opening+dr-cr;
        exportCsv(party.name.replace(/[^a-z0-9]+/gi,'_')+'_Ledger.csv',['Date','Particulars','Voucher type','Voucher no.','Debit (INR)','Credit (INR)','Closing balance (INR)'],[
          [ledgerFrom,'Opening balance','','',Math.max(opening,0)/100,Math.max(-opening,0)/100,opening/100],
          ...entries.map(({record,debit,credit,balance})=>[record.date,[record.head,record.description,record.projectName].filter(Boolean).join(' · '),record.documentType||record.kind,record.reference||record.number||'',debit/100,credit/100,balance/100]),
          ['','Period subtotal','','',dr/100,cr/100,(dr-cr)/100],
          ['','Total including opening','','',(dr+Math.max(opening,0))/100,(cr+Math.max(-opening,0))/100,balance/100],
          [ledgerTo,'Closing balance','','','','',balance/100]
        ]);
      };
      return <>
      <StudioHeading title="Party Ledger" department="Accounts"/>
      <div className="invoice-workspace party-ledger-workspace">
      <aside className="invoice-list" aria-label="Party list">
        <header><h2>Parties</h2>{!readOnly&&<button type="button" onClick={()=>setPartyDraft({name:"",aliases:[]})}>+ Add Party</button>}</header>
        <input type="search" className="invoice-search" aria-label="Search parties" placeholder="Search by party name…" value={partyQuery} onChange={event=>setPartyQuery(event.target.value)}/>
        {visibleParties.map(([key,party])=>
          <button type="button" className="invoice-list-row" key={key} aria-current={activeKey===key?'true':undefined} onClick={()=>setPartyKey(key)}>
            <strong>{party.name}</strong>
          </button>
        )}
        {data&&!visibleParties.length&&<p className="party-ledger-content">{parties.size?"No parties match your search.":"Add a party from Studio or create a new party."}</p>}
      </aside>
      <section className="invoice-detail" aria-label="Selected party ledger">
      {partyDraft&&<form className="party-ledger-content" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{const saved=await request('saveAccountsParty',partyDraft,'POST');setData(d=>({...d,records:[...d.records.filter(r=>r.id!==saved.id),saved]}));setPartyKey(saved.name.trim().replace(/\s+/g,' ').toLowerCase());setPartyQuery('');setPartyDraft(null);}catch(e){setError(e.message)}finally{setBusy(false)}}}>
       <h2>{partyDraft.id?'Edit party':'Add party'}</h2>
       <div className="party-profile-fields"><label>Studio directory<select value="" onChange={e=>{const source=data.studioParties?.[Number(e.target.value)];if(e.target.value!==''&&source)setPartyDraft(d=>({...d,...source}))}}><option value="">Select existing party (optional)</option>{(data?.studioParties||[]).map((p,i)=><option key={i} value={i}>{p.name}</option>)}</select></label>
       {['name','address','contact','phone','contactEmail','gstin'].map((key,i)=><label key={key}>{['Party name','Address','Contact person','Phone','Email','GSTIN'][i]}<input required={key==='name'} value={partyDraft[key]||''} onChange={e=>setPartyDraft(d=>({...d,[key]:e.target.value}))}/></label>)}
       <label>Other names used in transactions (comma separated)<input value={(partyDraft.aliases||[]).join(',')} onChange={e=>setPartyDraft(d=>({...d,aliases:e.target.value.split(',')}))}/></label></div>
       <button type="submit" disabled={busy}>Save party</button> <button type="button" onClick={()=>setPartyDraft(null)}>Cancel</button>
      </form>}
      {!readOnly&&party&&!partyDraft&&<div className="accounts-actions">
       <button type="button" onClick={()=>setPartyDraft({...party.profile})}>Edit party</button>
       <button type="button" className="transaction-delete" disabled={busy||!party.profile?.id} onClick={()=>deleteParty(party)}>Delete party</button>
      </div>}
        {party?<>
            <header className="invoice-detail-heading"><div>
              <h2>{party.name}</h2>
              <p className="party-ledger-subtitle">
                {party.entries.length} {party.entries.length===1?'ledger entry':'ledger entries'}
                {party.entries.at(-1)?.record.date&&<> · Last activity <time dateTime={party.entries.at(-1).record.date}>{party.entries.at(-1).record.date}</time></>}
              </p>
            </div></header>
            <div className="invoice-toolbar party-ledger-controls">
              <label>Period <select value={ledgerPeriod} onChange={e=>choosePeriod(e.target.value)}>
                <option value="all">All dates</option>{years.map(y=><option key={y} value={y}>FY {y}–{String(y+1).slice(-2)}</option>)}<option value="custom">Custom dates</option>
              </select></label>
              <label>From <input type="date" value={ledgerFrom} max={ledgerTo||undefined} onChange={e=>{setLedgerPeriod('custom');setLedgerFrom(e.target.value);}}/></label>
              <label>To <input type="date" value={ledgerTo} min={ledgerFrom||undefined} onChange={e=>{setLedgerPeriod('custom');setLedgerTo(e.target.value);}}/></label>
              <button type="button" disabled={ledgerFrom&&ledgerTo&&ledgerFrom>ledgerTo} onClick={exportLedger}><Download size={13}/> Export CSV</button>
              <button type="button" disabled={ledgerFrom&&ledgerTo&&ledgerFrom>ledgerTo} onClick={()=>printMarkup(ledgerPrintRef.current,party.name+' - Ledger')}><Printer size={13}/> Print / Save PDF</button>
            </div>
            <div className="party-ledger-content">
              {ledgerFrom&&ledgerTo&&ledgerFrom>ledgerTo?<p role="alert">Choose an end date on or after the start date.</p>:<PagesInvoice invoice={{}} ledger={ledger} printRef={ledgerPrintRef}/>}
            </div>
        </>:data&&<p className="party-ledger-content">{parties.size?"Try a different party name.":"No party ledgers to display."}</p>}
      </section>
      </div>
      </>;
    })()}

    {page==='Payroll'&&<>
      <nav className="accounts-banking-tabs" aria-label="Payroll sections" data-sheet-tabs>
        {[['attendance','Attendance'],['payslips','Payslip register']].map(([id,label])=>
          <button type="button" key={id} disabled={busy} aria-pressed={payrollTab===id} onClick={()=>{
            if(payrollTab===id)return;
            closePayrollWork();
            setPayrollTab(id);
          }}>{label}</button>
        )}
      </nav>
      {payrollTab==='attendance'?<PayrollAttendance key={JSON.stringify(attendanceTarget)}
        employees={employees} request={request} readOnly={readOnly}
        initialMonth={attendanceTarget?.month} initialEmployee={attendanceTarget?.employee}
        payrollRuns={payrollRuns} payrollWork={payrollWork} onOpenPayroll={openPayrollWork}
        onClosePayroll={closePayrollWork} onReviewUpdated={()=>reloadPayroll(value=>value+1)}/>:<>
        <PayslipRegister runs={payrollRuns} employees={employees} employeeKey={payslipEmployee}
          onEmployee={setPayslipEmployee} month={payMonth} onMonth={setPayMonth}
          selectedId={selectedPayslipId} onSelect={setSelectedPayslipId}
          numberWords={numberWords} formatMoney={formatMoney} loading={!data}
          canEdit={readOnly?undefined:run=>!salaryDisbursed(run,records)} onSave={savePayslip} busy={busy}/>
        {!readOnly&&<AccountsCompletionImport kind="payroll" request={request}/>}
      </>}
    </>}

    {page==='Financial Reports'&&(()=>{
      const tabs=['Overview','Profit & Loss','Balance Sheet','Cash Flow','Trial Balance'];
      const trial=reportView==='Trial Balance'?buildTrialBalance(accountData.heads,records,reportStartDate,reportEndDate):null;
      const trialRows=(trial?.rows||[]).filter(row=>showZeroBalances||row.balance!==0);
      const ledgerOpening=trial?.rows.find(row=>row.name===trialHead)?.opening||0;
      const ledger=trial&&trialHead?buildTrialLedger(reportRecords,trialHead,ledgerOpening):{rows:[],closing:0};
      const ledgerRows=ledger.rows;
      const sidedBalance=value=>value?`${money(Math.abs(value))} ${value>0?'Dr':'Cr'}`:money(0);
      const profitRows=[
        ['Design revenue',-balance('Revenue')],['Direct costs',balance('Direct expense')],
        ['Gross profit',margin],['Operating expenses',balance('Expense')],['Net profit',surplus]
      ];
      const cashRows=[
        ['Opening cash',openingCash],
        ...(openingJournals?[['Opening journal movements',openingJournals]]:[]),
        ['Cash received',cashIn],['Cash paid',cashOut],['Closing cash',closingCash]
      ];
      const cashAccountRows=banks.map(bank=>{
        const rows=cashPostings.filter(row=>row.head===bank);
        const debit=total(rows,'debit'),credit=total(rows,'credit');
        return [bank,debit,credit,debit-credit];
      });
      const debitTotal=trial?.debit||0,creditTotal=trial?.credit||0;
      const exportAction=(filename,headers,rows)=><button type="button" disabled={!data} onClick={()=>exportCsv(filename,headers,rows)}>
        <Download size={13} aria-hidden="true"/> Export CSV
      </button>;
      const amountRows=rows=>rows.map(([label,value])=>({cells:[label,money(value)],status:['Gross profit','Net profit','Closing cash'].includes(label)?'report-total':undefined}));
      return <section className="financial-reports">
        <nav className="accounts-banking-tabs" aria-label="Financial report views" data-sheet-tabs>
          {tabs.map(tab=><button key={tab} type="button" aria-pressed={reportView===tab} onClick={()=>setReportView(tab)}>{tab}</button>)}
        </nav>
        <header className="wih-register-head financial-report-heading"><h1 className="studio-page-heading">Financial Reports</h1></header>
        <div className="accounts-toolbar financial-report-toolbar">
          {reportView==='Balance Sheet'?
            <label>As of <input type="date" value={asOf} onChange={e=>setAsOf(e.target.value)}/></label>:
            <><label>Period <select value={reportFY} onChange={e=>setReportFY(e.target.value)}>
              <option value="current">Current FY ({currentFiscalYear}-{String(currentFiscalYear+1).slice(2)})</option>
              <option value={String(currentFiscalYear-1)}>Previous FY ({currentFiscalYear-1}-{String(currentFiscalYear).slice(2)})</option>
              <option value="all">All time</option>
            </select></label><small>{reportStartDate?reportStartDate+' to ': 'Through '}{reportEndDate}</small></>}
        </div>

        {reportView==='Overview'&&<div className="financial-report-metrics">
          {[['Revenue',-balance('Revenue'),'Profit & Loss'],['Expenses',balance('Direct expense')+balance('Expense'),'Profit & Loss'],
            ['Net profit',surplus,'Profit & Loss'],['Closing cash',closingCash,'Cash Flow']].map(([label,value,tab])=>
            <button type="button" key={label} onClick={()=>setReportView(tab)}><span>{label}</span><strong>{money(value)}</strong><small>{tab} ↗</small></button>
          )}
        </div>}

        {reportView==='Profit & Loss'&&<>
          <header className="financial-report-section-head"><h2>Profit &amp; Loss</h2>{exportAction('Profit_and_Loss.csv',['Measure','Amount'],profitRows.map(([label,value])=>[label,value/100]))}</header>
          <Table columns={['Measure','Amount']} rows={amountRows(profitRows)}/>
        </>}

        {reportView==='Balance Sheet'&&<BalanceSheet asOf={asOf||today()} heads={heads} records={records} money={money} exportCsv={exportCsv} loading={!data}/>}

        {reportView==='Cash Flow'&&<>
          <header className="financial-report-section-head"><h2>Cash Flow</h2>{exportAction('Cash_Flow.csv',['Measure','Amount'],[...cashRows,...Object.entries(cashFlows)].map(([label,value])=>[label,value/100]))}</header>
          <Table columns={['Measure','Amount']} rows={amountRows(cashRows)}/>
          <h2>Cash flow by activity</h2>
          <Table columns={['Activity','Net cash flow']} rows={amountRows(Object.entries(cashFlows))}/>
          <h2>Cash movement by account</h2>
          <Table columns={['Cash / bank','Inflows','Outflows','Net']} rows={cashAccountRows.map(([bank,...values])=>({cells:[bank,...values.map(money)]}))}/>
        </>}

        {reportView==='Trial Balance'&&(()=>{
          const negativeRows=trialRows.filter(row=>{const s=trialBalanceSides(row);return s.debit<0||s.credit<0;});
          const negativeCash=negativeRows.filter(row=>banks.includes(row.name)||/^cash$/i.test(row.name));
          return <>
          <header className="financial-report-section-head"><h2>Trial Balance</h2>
            <div className="financial-report-actions">
              {!readOnly&&<button type="button" onClick={()=>begin('opening')}>＋ Add opening journal</button>}
              {exportAction('Trial_Balance.csv',['Particulars','Type','Debit','Credit'],trialRows.map(row=>{const s=trialBalanceSides(row);return [row.name,row.type,s.debit/100,s.credit/100];}))}
            </div>
          </header>
          <div className="financial-report-toolbar accounts-toolbar">
            <p role="status" style={{color:debitTotal===creditTotal?'#2e7d32':'#a52820'}}>
              {!data?'—':debitTotal===creditTotal?'Balanced':'Discrepancy detected'} · Debit {money(debitTotal)} · Credit {money(creditTotal)}
            </p>
            <label><input type="checkbox" checked={showZeroBalances} onChange={e=>setShowZeroBalances(e.target.checked)}/> Show zero balances</label>
          </div>
          {negativeRows.length>0&&<div role="alert" className="trial-negative-alert">
            <strong>{negativeCash.length?'Negative cash / bank balance issue — internal error to fix:':'Negative side balance issue:'}</strong>{' '}
            {negativeRows.map((row,i)=>{const s=trialBalanceSides(row);const amt=s.debit<0?s.debit:s.credit;return <React.Fragment key={row.name}>{i>0?', ':''}<button type="button" className="trial-head-link" onClick={()=>{setTrialHead(row.name);setTrialDetail(null);}}>{row.name} ({money(amt)} {s.debit<0?'Dr':'Cr'})</button></React.Fragment>;})}
            <span> — Click an account above to inspect entries and resolve.</span>
          </div>}
          <Table columns={['Particulars','Type','Debit','Credit']} empty="No non-zero balances as of the period end." rows={[
            ...trialRows.map(row=>{
              const s=trialBalanceSides(row);
              const isNegative=s.debit<0||s.credit<0;
              return {
                key:row.name,
                status:isNegative?'negative-balance':undefined,
                cells:[
                  <button type="button" className="trial-head-link" aria-expanded={trialHead===row.name} onClick={()=>{setTrialHead(h=>h===row.name?'':row.name);setTrialDetail(null)}}>{row.name}</button>,
                  row.type,
                  s.debit?<span className={s.debit<0?'trial-negative-amount':undefined}>{money(s.debit)}</span>:'—',
                  s.credit?<span className={s.credit<0?'trial-negative-amount':undefined}>{money(s.credit)}</span>:'—'
                ]
              };
            }),
            ...(trialRows.length?[{key:'__total__',status:'report-total',cells:['Total','',money(debitTotal),money(creditTotal)]}]:[])
          ]}/>
          {trialHead&&<section className="trial-ledger" ref={trialLedgerRef}><header className="financial-report-section-head"><div><h2>{trialHead}</h2><p>{reportStartDate||'All time'} · {reportEndDate} · {ledgerRows.length} journal entries</p></div><button type="button" onClick={()=>{setTrialHead('');setTrialDetail(null)}}>Close ledger</button></header>
          <p><strong>Opening balance {sidedBalance(ledgerOpening)}</strong></p>
          <Table columns={['Date','Reference / narration','Party / Individual','Project','Debit','Credit','Running balance','Action']} rows={ledgerRows.map(({record,debit,credit,balance})=>({key:record.id,cells:[record.date,<button type="button" className="trial-head-link" onClick={()=>setTrialDetail(record.id)}>{record.description||record.reference||record.number||record.kind}</button>,journalParty(record,recordsById)||'—',record.projectName||'—',debit?money(debit):'—',credit?money(credit):'—',sidedBalance(balance),!readOnly&&record.kind==='transaction'&&record.deleteFingerprint?<button type="button" onClick={()=>setTrialEdit(record.id)}>Edit transaction</button>:<button onClick={()=>setTrialDetail(record.id)}>View entry</button>]}))} empty="No postings in this period."/>
          <p><strong>Period debit {money(total(ledgerRows,'debit'))} · Period credit {money(total(ledgerRows,'credit'))} · Closing balance {sidedBalance(ledger.closing)}</strong></p>
          {trialDetail&&(()=>{const record=records.find(r=>r.id===trialDetail);return record&&<section className="trial-journal"><header className="financial-report-section-head"><h3>Journal entry · {record.date}</h3><button onClick={()=>setTrialDetail(null)}>Close entry</button></header><p>{record.description||record.reference||record.number||record.kind}</p><Table columns={['Account head','Debit','Credit']} rows={(record.postings||[]).map((p,i)=>({key:i,cells:[p.head,p.debit?money(p.debit):'—',p.credit?money(p.credit):'—']}))}/>{!readOnly&&record.kind==='transaction'&&record.deleteFingerprint?<button onClick={()=>setTrialEdit(record.id)}>Edit transaction</button>:<p>Source: {record.kind}. Review the originating accounting document to make permitted corrections.</p>}</section>})()}
          </section>}
          {trialEdit&&(()=>{const record=records.find(r=>r.id===trialEdit);return record&&<div className="trial-edit-overlay"><section className="trial-edit-panel" role="dialog" aria-modal="true" aria-label="Edit ledger transaction"><DesignTransactions key={record.id} initialEdit={record} onCloseEditor={()=>setTrialEdit(null)} records={records} projects={projects} heads={heads} request={request} onSaved={transactionSaved} readOnly={readOnly}/></section></div>})()}
        </>;})()}
      </section>;
    })()}

    {!['Estimates','Invoices','Payroll'].includes(page)&&draft?.kind!=='invoice'&&editor}
  </section></AccountsDataReady.Provider>;
}
