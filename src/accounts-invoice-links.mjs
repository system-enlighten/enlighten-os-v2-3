import {receiptSettlementAmount} from './accounts-tds.mjs';

const normalize=value=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');

export function accountsReceiptEligibleInvoice(invoice){
  return ['invoice','legacyInvoice'].includes(invoice.kind)&&invoice.documentType!=='Proforma Invoice';
}

export function accountsInvoiceMatchesEstimate(invoice,estimate,receipts){
  if(!accountsReceiptEligibleInvoice(invoice))return false;
  if(invoice.proformaId&&invoice.proformaId!==estimate.id)return false;
  if(receipts.some(receipt=>receipt.invoiceId===invoice.id&&receipt.proformaId&&receipt.proformaId!==estimate.id))return false;
  if(invoice.proformaId===estimate.id||invoice.id===estimate.id+'-INVOICE')return true;
  const sameProject=invoice.projectId&&estimate.projectId?invoice.projectId===estimate.projectId:
    normalize(invoice.projectName)&&normalize(invoice.projectName)===normalize(estimate.projectName);
  if(!sameProject)return false;
  const invoiceTaxId=normalize(invoice.gstin),estimateTaxId=normalize(estimate.gstin);
  if(invoiceTaxId&&estimateTaxId)return invoiceTaxId===estimateTaxId;
  const client=normalize(invoice.client);
  return !client||!normalize(estimate.client)||client===normalize(estimate.client);
}

export function accountsReceiptBalance(document,receipts){
  return document.amount-receipts.reduce((total,receipt)=>
    receipt.invoiceId===document.id||receipt.proformaId===document.id?total+receiptSettlementAmount(receipt):total,0);
}


export function accountsRecordLinksTo(record,id){
  return ['invoiceId','proformaId','purchaseOrderId','generatedInvoiceId','sentInvoiceId','matchId','statementId'].some(key=>record[key]===id)
    || (Array.isArray(record.matchIds)&&record.matchIds.includes(id));
}

export function accountsDocumentDeletionBlockReason(document,records){
  const {id}=document;
  if(accountsInvoiceHasPayments(document,records))return 'Delete the recorded payment before deleting this document.';
  const linked=records.filter(record=>record.id!==id&&!/^deleted/.test(record.kind));
  if(document.documentType==='Proforma Invoice'&&linked.some(record=>
    accountsReceiptEligibleInvoice(record)&&(record.proformaId===id||record.id===id+'-INVOICE'))){
    return 'Delete the linked invoice before deleting this estimate.';
  }
  if(linked.some(record=>record.kind==='invoiceDispatch'&&record.sentInvoiceId===id)){
    return 'This document has a dispatch record and cannot be deleted.';
  }
  if(linked.some(record=>accountsRecordLinksTo(record,id))){
    return 'This document has linked accounting records and cannot be deleted.';
  }
  return '';
}

export function accountsInvoiceHasPayments(document,receipts){
  return receipts.some(receipt=>receipt.kind==='receipt'&&
    (receipt.invoiceId===document.id||receipt.proformaId===document.id||receipt.id===document.generatedFromReceiptId));
}

export function accountsEstimateInvoiceToReuse(invoice,estimate,receipts){
  return accountsReceiptEligibleInvoice(invoice)&&(invoice.id===estimate.id+'-INVOICE'||
    invoice.proformaId===estimate.id&&Boolean(invoice.generatedFromReceiptId)&&
    !receipts.some(receipt=>receipt.id===invoice.generatedFromReceiptId)&&accountsReceiptBalance(invoice,receipts)>0);
}

export function accountsEstimateConversion(estimate,issuedInvoices,receipts){
  if(estimate.kind==='archivedEstimate'){
    const references=new Set([estimate.sourceNumber,estimate.number,estimate.reference].map(normalize).filter(Boolean));
    const matches=issuedInvoices.filter(invoice=>
      (estimate.sourceArchiveId&&invoice.sourceArchiveId===estimate.sourceArchiveId)||
      [invoice.number,invoice.sourceNumber].some(reference=>references.has(normalize(reference))));
    return {invoices:matches,converted:matches.length===1};
  }
  const linkedByReceipt=new Set(receipts.filter(receipt=>receipt.proformaId===estimate.id).map(receipt=>receipt.invoiceId));
  const invoices=issuedInvoices.filter(invoice=>invoice.proformaId===estimate.id||invoice.id===estimate.id+'-INVOICE'||
    (!invoice.proformaId&&linkedByReceipt.has(invoice.id)));
  const invoiced=invoices.reduce((sum,invoice)=>sum+Number(invoice.amount||0),0);
  return {invoices,converted:invoices.length>0&&Number(estimate.amount)>0&&invoiced>=Number(estimate.amount)};
}

export function accountsUninvoicedBalance(document,records,exceptId){
  const issued=records.filter(invoice=>invoice.id!==exceptId&&accountsReceiptEligibleInvoice(invoice));
  const invoices=document.kind==='purchaseOrder'?issued.filter(invoice=>invoice.purchaseOrderId===document.id):
    accountsEstimateConversion(document,issued,records.filter(record=>record.kind==='receipt')).invoices;
  return document.amount-invoices.reduce((total,invoice)=>total+Number(invoice.amount||0),0);
}

export function accountsReceiptLinkedToInvoice(receipt,invoice){
  if(receipt.invoiceId)return receipt.invoiceId===invoice.id;
  return receipt.generatedInvoiceId===invoice.id||receipt.id===invoice.generatedFromReceiptId;
}

export function accountsInvoiceProjectIssue(invoice,receipts,projects){
  const projectId=String(invoice.projectId||'');
  const linked=receipts.filter(receipt=>accountsReceiptLinkedToInvoice(receipt,invoice));
  const misallocated=linked.filter(receipt=>String(receipt.projectId||'')!==projectId);
  if(!projectId||!projects.some(project=>String(project.id)===projectId)){
    return {message:'Project not linked',receipts:linked};
  }
  if(misallocated.length){
    const missing=misallocated.some(receipt=>!receipt.projectId||!projects.some(project=>String(project.id)===String(receipt.projectId)));
    return {message:missing?'Payment project not linked':'Payment linked to another project',receipts:misallocated};
  }
  return null;
}
