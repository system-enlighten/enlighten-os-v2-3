import React, {useCallback, useLayoutEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import wordmark from './AccountsWordmark.svg?raw';
import layout from './PagesInvoice.css?raw';
import light from './invoice-assets/HelveticaNeue-Light.woff2?url';
import regular from './invoice-assets/HelveticaNeue.woff2?url';
import bold from './invoice-assets/HelveticaNeue-Bold.woff2?url';
import titleFont from './invoice-assets/EurostileBold.woff2?url';
import dateFont from './invoice-assets/Baskerville.woff2?url';
import courier from './invoice-assets/CourierNewPSMT.woff2?url';
import signature from './invoice-assets/signature.png';

const absolute=url=>new URL(url,window.location.href).href;
const fonts=()=>[['PagesLight',light],['PagesRegular',regular],['PagesBold',bold],['PagesTitle',titleFont],['PagesDate',dateFont],['PagesCourier',courier]].map(([name,url])=>`@font-face{font-family:${name};src:url("${absolute(url)}") format("woff2");font-weight:normal;font-style:normal;font-display:block;}`).join('\n');
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
const lineMoney=n=>money(n).replace(/\.00$/,'');
const date=value=>value?.split('-').reverse().join('.')||'—';

export async function printPagesInvoice(host,title){
  const frame=document.createElement('iframe');
  frame.style.cssText='position:fixed;width:0;height:0;border:0;bottom:0;right:0';
  document.body.appendChild(frame);
  const win=frame.contentWindow,doc=win.document;
  doc.title=title||'Enlighten Invoice';
  doc.head.innerHTML='<meta charset="utf-8">';
  doc.body.innerHTML=host.shadowRoot.innerHTML;
  const paper=doc.querySelector('.pages-paper');
  paper.style.transform='none';
  const style=doc.createElement('style');
  style.textContent='@page{size:A4;margin:0}html,body{margin:0;padding:0;background:white}.pages-paper{margin:0!important;box-shadow:none!important}';
  doc.head.appendChild(style);
  try{
    await Promise.all(['PagesLight','PagesRegular','PagesBold','PagesTitle','PagesDate','PagesCourier'].map(name=>doc.fonts.load('12pt '+name)));
    await doc.fonts.ready;
    await Promise.all([...doc.images].map(img=>img.decode().catch(()=>{})));
    win.addEventListener('afterprint',()=>frame.remove(),{once:true});
    win.focus();win.print();
  }catch(error){frame.remove();throw error;}
}

async function inlineAsset(url){
  const response=await fetch(absolute(url));
  if(!response.ok)throw Error('Could not load the invoice assets.');
  const file=await response.blob();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function downloadPagesInvoice(host,title){
  if(!host?.shadowRoot)throw Error('Open the invoice before downloading.');
  const assets=[light,regular,bold,titleFont,dateFont,courier,signature];
  const embedded=await Promise.all(assets.map(inlineAsset));
  const copy=host.shadowRoot.innerHTML;
  const content=assets.reduce((markup,asset,index)=>markup.replaceAll(absolute(asset),embedded[index]),copy);
  const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><style>body{margin:0;background:#eee}.pages-paper{margin:auto;transform:none!important}@media print{@page{size:A4;margin:0}}</style>'+content+'</body></html>';
  const uri=URL.createObjectURL(new Blob([page],{type:'text/html;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=uri;
  link.download=title.replace(/[^\p{L}\p{N}_. -]/gu,'-')+'.html';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(uri),5000);
}

export default function PagesInvoice({invoice:r,printRef,ledger}){
  const [host,setHost]=useState(null),[root,setRoot]=useState(null);
  const attach=useCallback(node=>{
    if(printRef)printRef.current=node;
    setHost(node);
    if(node)setRoot(node.shadowRoot||node.attachShadow({mode:'open'}));
  },[printRef]);
  useLayoutEffect(()=>{
    if(!host||!root)return;
    if(!document.getElementById('pages-invoice-fonts')){
      const style=document.createElement('style');style.id='pages-invoice-fonts';style.textContent=fonts();document.head.appendChild(style);
    }
    const paper=root.querySelector('.pages-paper');
    const resize=()=>{
      const scale=Math.min(1,host.clientWidth/(595.28*96/72));
      paper.style.transform=`scale(${scale})`;
      host.style.height=`${paper.offsetHeight*scale}px`;
    };
    const observer=new ResizeObserver(resize);observer.observe(host);observer.observe(paper);
    resize();root.querySelectorAll('img').forEach(img=>img.addEventListener('load',resize));
    document.fonts.ready.then(resize);
    return()=>observer.disconnect();
  },[host,root,r,ledger]);
  return <article className="pages-invoice-host" ref={attach} style={{width:'100%',maxWidth:'793.707px',margin:'0 auto',padding:0,background:'white',border:0}}>
    {root&&createPortal(<><style>{fonts()+layout}</style><div className={ledger?"pages-paper ledger-paper":"pages-paper"}>
      <div className="brand" dangerouslySetInnerHTML={{__html:wordmark.replaceAll('#fff0cf','#252525')}}/>
      <div className="brand-rule"/>
      <div className="issuer">{r.issuerAddress||'E-256, Naraina Vihar, New Delhi 110028'}<br/>Phone : +91 9999277482, Email : design.enlighten@gmail.com<br/>GSTIN: 07AAKFE5187A1ZI</div>
      {ledger?<LedgerBody ledger={ledger}/>:<>
      <h1>{(r.documentType||'Invoice').toUpperCase()}</h1>
      <div className="invoice-date">{date(r.date)}</div>
      <section className="details">
        <div className="recipient">To,<br/><b>{r.client}</b>{r.clientDivision&&<><br/><b>{r.clientDivision}</b></>}<br/><b>Address :</b> {r.address}<div className="state">State: {r.state}<br/>State Code: {r.stateCode}<br/>{r.taxIdLabel||'GSTIN.'}: {r.gstin}</div></div>
        <div className="references">Purchase Order/Ref. No: {r.po||r.contractReference||'—'}<br/>Invoice No.: {r.number}<br/>Contract/Order Date: {date(r.orderDate||r.contractSignedDate)}{r.po&&r.contractReference&&<><br/>Contract: {r.contractReference}{r.contractSignedDate&&` · ${date(r.contractSignedDate)}`}</>}<br/>Project Name: {r.projectName}<div className="contact">Contact Person: {r.contact}<br/>Contact No:{r.phone}</div></div>
      </section>
      <main>
        {r.incompleteHistory&&<p>Service lines and billing details await the original invoice document.</p>}
        <table aria-label="Invoice services"><colgroup>{[32.98,173.56,63.54,31.10,29.64,63.79,78.83].map((w,i)=><col key={i} style={{width:w+'pt'}}/>)}</colgroup>
          <thead><tr>{['S.\nNo.','Description of Services','SAC Code','Unit','Qty','Unit Rate','Total Amount'].map(x=><th key={x}>{x}</th>)}</tr></thead>
          <tbody>{(r.items||[]).map((item,i)=><tr className="service" key={i}><td>{i+1}</td><td>{item.description}</td><td>{item.sac}</td><td>{item.unit}</td><td>{item.displayQuantity||item.quantity}</td><td>{lineMoney(item.rate)}</td><td>{lineMoney(item.amount)}</td></tr>)}
          <tr className="sum"><td colSpan="5"/><td>Subtotal</td><td>{r.unverifiedSource?'—':money(r.amount)}</td></tr>
          <tr className="sum grand"><td colSpan="5"/><td>Total</td><td>{r.unverifiedSource?'—':money(r.amount)}</td></tr></tbody>
        </table>
        <footer><p className="words">Rupees: {r.words}</p>{!r.unverifiedSource&&<p className="declaration"><b>Declaration:</b> Composition taxable person, not eligible to collect taxes on supplies</p>}
          {!r.unverifiedSource&&<p className="remittance">Kindly note our Bank Account Number and IFSC for INR remittances:</p>}
          {!r.hideSignature&&!r.unverifiedSource&&<img className="signature" src={absolute(signature)} alt="For Enlighten Designs — Shivam Gupta, Partner"/>}
          {!r.unverifiedSource&&<p className="bank">NAME: Enlighten Designs<br/>A/C#: <b>10148974324</b><br/>IFSC: <b>IDFB0020126</b><br/>BANK: IDFC First, Punjabi Bagh</p>}
        </footer>
      </main>
      </>}
    </div></>,root)}
  </article>;
}

const ledgerAmount=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const ledgerDay=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'2-digit',timeZone:'UTC'});
const ledgerMoney=paise=>ledgerAmount.format(paise/100);
const ledgerDate=value=>{
  if(!value)return '';
  const day=new Date(value.slice(0,10)+'T00:00:00Z');
  return Number.isNaN(day.getTime())?value:ledgerDay.format(day).replace('Sept','Sep').replaceAll(' ','-');
};
const debitCreditSide=(debit,credit)=>debit&&!credit?'To':credit&&!debit?'By':'';

function LedgerBody({ledger}){
  const {party,profile,from,to,entries,opening}=ledger;
  const totalDebit=entries.reduce((sum,row)=>sum+row.debit,Math.max(opening,0));
  const totalCredit=entries.reduce((sum,row)=>sum+row.credit,Math.max(-opening,0));
  const closing=totalDebit-totalCredit;
  const type=record=>({invoice:'Design invoice',receipt:'Receipt',transaction:'Transaction',reconciliation:'Bank transaction',opening:'Opening journal'}[record.kind]||record.documentType||record.kind);
  const label=record=>[record.head,record.description,record.projectName].filter(Boolean).join(' · ')||type(record);
  return <>
    <h1>PARTY LEDGER ACCOUNT</h1>
    <div className="ledger-party-details">
      <div><b>Party name:</b> {party.name}<br/><b>Address:</b> {profile.address||'—'}<br/><b>GSTIN:</b> {profile.gstin||'—'}</div>
      <div><b>Contact:</b> {[profile.contact,profile.phone].filter(Boolean).join(' · ')||'—'}<br/><b>Email:</b> {profile.contactEmail||'—'}<br/><b>Period:</b> {from?date(from):'All dates'}{to?' to '+date(to):''}</div>
    </div>
    <main className="ledger-main">
      <table aria-label="Party ledger statement">
        <colgroup>{[11,26,20,12,15.5,15.5].map((width,i)=><col key={i} style={{width:width+'%'}}/>)}</colgroup>
        <thead><tr>{['Date','Particulars','Vch Type','Vch No.','Debit','Credit'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>
          <tr className="ledger-opening">
            <td>{ledgerDate(from)}</td><td><LedgerParticular side={debitCreditSide(Math.max(0,opening),Math.max(0,-opening))}>Opening Balance</LedgerParticular></td>
            <td/><td/><td>{opening>0?ledgerMoney(opening):''}</td><td>{opening<0?ledgerMoney(-opening):''}</td>
          </tr>
          {entries.map(({record,debit,credit},i)=><tr key={record.id||i}>
            <td>{record.date!==entries[i-1]?.record.date?ledgerDate(record.date):''}</td>
            <td><LedgerParticular side={debitCreditSide(debit,credit)}>{label(record)}</LedgerParticular></td>
            <td className="ledger-voucher-type">{type(record)}</td><td>{record.reference||record.number||''}</td>
            <td>{debit?ledgerMoney(debit):''}</td><td>{credit?ledgerMoney(credit):''}</td>
          </tr>)}
          {!entries.length&&<tr><td colSpan={6}>No posted entries in this period.</td></tr>}
        </tbody>
        <tbody className="ledger-summary">
          <tr className="ledger-subtotal">
            <td colSpan={4}/><td>{ledgerMoney(totalDebit)}</td><td>{ledgerMoney(totalCredit)}</td>
          </tr>
          <tr>
            <td/><td><LedgerParticular side={debitCreditSide(Math.max(0,-closing),Math.max(0,closing))}>Closing Balance</LedgerParticular></td>
            <td/><td/><td>{closing<0?ledgerMoney(-closing):''}</td><td>{closing>=0?ledgerMoney(closing):''}</td>
          </tr>
          <tr className="ledger-final-total">
            <td colSpan={4}/><td>{ledgerMoney(Math.max(totalDebit,totalCredit))}</td><td>{ledgerMoney(Math.max(totalDebit,totalCredit))}</td>
          </tr>
        </tbody>
      </table>
    </main>
  </>;
}

function LedgerParticular({side,children}){
  return <span className="ledger-particular"><span>{side}</span><strong>{children}</strong></span>;
}
