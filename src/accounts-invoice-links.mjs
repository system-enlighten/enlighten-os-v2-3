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
    receipt.invoiceId===document.id||receipt.proformaId===document.id?total+receipt.amount:total,0);
}


export function accountsRecordLinksTo(record,id){
  return ['invoiceId','proformaId','generatedInvoiceId','sentInvoiceId','matchId','statementId'].some(key=>record[key]===id)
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
