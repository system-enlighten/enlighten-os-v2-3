import {receiptSettlementAmount,TDS_RECEIVABLE,tdsRateBasisPoints} from '../src/accounts-tds.mjs';
import {salaryDisbursed} from '../src/payslip-disbursement.mjs';
import {preparedPayrollAmounts} from '../src/payroll-policy.mjs';
import {accountsEstimateInvoiceToReuse,accountsInvoiceHasPayments,accountsInvoiceMatchesEstimate,accountsReceiptBalance,accountsReceiptEligibleInvoice,accountsUninvoicedBalance} from '../src/accounts-invoice-links.mjs';
import {randomUUID} from 'node:crypto';
import {isSystemAdmin} from './permissions.js';

const ACCOUNTS_CASH=['Cash','IDFC'];
const nowIso_=()=>new Date().toISOString();

function accountsText_(value, limit=250) {
  return String(value ?? '').trim().slice(0,limit);
}

function accountsDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10)!==value) throw Error('Enter a valid date.');
  return value;
}

function accountsMoney_(value, zero=false) {
  const s = String(value ?? '').trim().replace(/,/g, '');
  if (!s && zero) return 0;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) throw Error('Enter an INR amount with up to two decimal places.');
  const n = Math.round(Number(s)*100);
  if (!zero && !n) throw Error('Amount must be greater than zero.');
  return n;
}

function accountsInvoiceNumber_(date,records,type='Invoice'){
  const month=date.slice(5,7),year=Number(date.slice(0,4))-(Number(month)<4?1:0);
  const proforma=type==='Proforma Invoice';
  const prefix=(proforma?'E-PI-':'E-IN-')+String(year).slice(-2)+'-'+String(year+1).slice(-2)+'-'+(proforma?'':month);
  const suffix=proforma?/^[0-9]+$/:/^[0-9]{2}$/;
  let last=0;
  for(const record of records){
    for(const original of [record.number,record.sourceNumber,record.originalRecord?.number,record.originalRecord?.sourceNumber]){
      const number=String(original||'').toUpperCase().replace(/\s/g,'');
      const sequence=number.startsWith(prefix)?number.slice(prefix.length):'';
      if(suffix.test(sequence))last=Math.max(last,Number(sequence));
    }
  }
  if(!proforma&&last>=99)throw Error('This month’s invoice sequence has reached 99. Ask Accounts to set up another invoice series.');
  return prefix+String(last+1).padStart(proforma?3:2,'0');
}

function accountsReceiptInvoice_(proforma,receipt,records){
  const {date}=receipt;
  const amount=receiptSettlementAmount(receipt);
  const invoice={...proforma,id:receipt.id+'-INV',kind:'invoice',documentType:'Invoice',date,dueDate:date,
    number:accountsInvoiceNumber_(date,records),proformaId:proforma.id,generatedFromReceiptId:receipt.id,
    author:receipt.author,postings:[{head:'Accounts Receivable',debit:amount,credit:0},{head:'Design Fees',debit:0,credit:amount}]};
  delete invoice.sourceNumber;
  const sourceItems=proforma.items?.length?proforma.items:[
    {description:proforma.description||'Lighting design & consultancy services',quantity:1,unit:'LS',sac:'99839',
      rate:proforma.amount,amount:proforma.amount}
  ];
  if(amount===proforma.amount)return {...invoice,items:sourceItems};
  let remaining=amount;
  const items=sourceItems.map((item,index)=>{
    const value=index===sourceItems.length-1?remaining:Number(BigInt(amount)*BigInt(item.amount)/BigInt(proforma.amount));
    remaining-=value;
    return {...item,description:'Part payment · '+item.description,quantity:1,unit:'LS',rate:value,amount:value};
  }).filter(item=>item.amount>0);
  return {...invoice,words:'',items,amount};
}

function accountsStatementKey_(r){const norm=v=>String(v||'').trim().replace(/\s+/g,' ').toLowerCase(),ref=norm(r.reference);return JSON.stringify([norm(r.bank),r.date,r.valueDate||r.date,r.direction,r.amount,/^(ref|txn)-\d+$/i.test(ref)?'':ref,norm(r.description)]);}
function accountsReconciliationLinks_(records){return new Set(records.filter(r=>r.kind==='reconciliation').flatMap(r=>Array.isArray(r.matchIds)?r.matchIds:r.matchId?[r.matchId]:[]));}
function verifyStatement(payload,data,record){
 if(payload.statementId){
  const statement=data.records.find(r=>r.kind==='statement'&&r.id===payload.statementId);
  if(!statement)throw Error('Select a saved statement line.');
  if(data.records.some(r=>r.kind==='reconciliation'&&r.statementId===statement.id))throw Error('Statement line is already reconciled.');
  for(const key of ['bank','date','amount','direction','reference'])if(record[key]!==statement[key])throw Error('Statement details changed. Refresh before matching.');
 }
}
function accountsReconciliationMatch_(payload,data,record){
 verifyStatement(payload,data,record);
 const used=accountsReconciliationLinks_(data.records);
 const explicit=Array.isArray(payload.matchIds);
 if(explicit){
  if(!payload.matchIds.length||payload.matchIds.length>100||new Set(payload.matchIds).size!==payload.matchIds.length)throw Error('Select between 1 and 100 different book entries.');
  const matches=payload.matchIds.map(id=>data.records.find(r=>r.id===id));
  for(const match of matches)if(!match||!['transaction','receipt'].includes(match.kind)||match.bank!==record.bank||match.direction!==record.direction||used.has(match.id))throw Error('A selected book entry is unavailable, already matched, or belongs to another account/direction.');
  const sum=matches.reduce((n,r)=>n+r.amount,0);
  if(sum>record.amount||sum!==record.amount&&payload.mode!=='split')throw Error('Selected book entries must equal the statement amount, or categorize the remaining amount.');
  return matches;
 }
 if(payload.mode==='manual')return [];
 const candidates=data.records.filter(r=>['transaction','receipt'].includes(r.kind)&&r.bank===record.bank&&(r.valueDate||r.date)===record.date&&r.amount===record.amount&&r.direction===record.direction&&!used.has(r.id));
 const referenceMatches=candidates.filter(r=>r.reference===record.reference);
 if(referenceMatches.length===1)return referenceMatches;
 if(!referenceMatches.length&&candidates.length===1)return candidates;
 if(candidates.length)throw Error('Select the correct book entries in Match Transactions.');
 return [];
}

function contraReconciliation(payload,data,record,add) {
  if(!payload.statementId)throw Error('Select a saved statement line.');
  verifyStatement(payload,data,record);
  const {bank,direction,amount,date}=record;
  const counterpart=ACCOUNTS_CASH.find(account=>account!==bank);
  if(payload.contraAccount!==counterpart)throw Error('Choose a different cash or bank account.');
  const fromAccount=direction==='Outflow'?bank:counterpart;
  const toAccount=direction==='Outflow'?counterpart:bank;
  const linked=accountsReconciliationLinks_(data.records.filter(r=>r.bank===bank));
  const candidates=data.records.filter(r=>['transaction','reconciliation'].includes(r.kind)&&
    r.entryType==='Contra'&&r.date===date&&r.amount===amount&&
    r.fromAccount===fromAccount&&r.toAccount===toAccount&&r.postings?.length&&
    !(r.kind==='reconciliation'&&r.bank===bank)&&!linked.has(r.id));
  const matchId=accountsText_(payload.contraMatchId);
  if(matchId&&!candidates.some(r=>r.id===matchId))throw Error('That transfer is unavailable. Refresh before matching.');
  if(!matchId&&candidates.length&&payload.confirmSeparateContra!==true) {
    throw Error('A matching transfer exists. Select it or confirm a separate transfer.');
  }
  Object.assign(record,{entryType:'Contra',fromAccount,toAccount,head:'',
    description:accountsText_(payload.description),paymentMode:'Cash transfer',
    valueDate:payload.valueDate?accountsDate_(payload.valueDate):date,
    matchId,matchIds:matchId?[matchId]:[],categorizedAmount:matchId?0:amount,statementId:payload.statementId});
  if(!matchId)add(toAccount,fromAccount,amount);
}

function accountsStatementAlreadyMatched_(s,records){return records.some(r=>r.kind==='reconciliation'&&(r.statementId===s.id||r.bank===s.bank&&r.date===s.date&&r.direction===s.direction&&r.amount===s.amount&&String(r.reference||'').toLowerCase()===String(s.reference||'').toLowerCase()));}

function accountsUniqueBankMatches_(records,user){
 const used=accountsReconciliationLinks_(records),statements=records.filter(s=>s.kind==='statement'&&s.bank!=='Cash'&&!accountsStatementAlreadyMatched_(s,records)),books=records.filter(r=>['transaction','receipt'].includes(r.kind)&&!used.has(r.id));
 const same=(s,r)=>s.bank===r.bank&&s.date===r.date&&s.direction===r.direction&&s.amount===r.amount;
 const links=[];for(const statement of statements){const candidates=books.filter(r=>same(statement,r));if(candidates.length!==1)continue;const book=candidates[0];if(statements.filter(s=>same(s,book)).length!==1)continue;links.push({id:randomUUID(),kind:'reconciliation',date:statement.date,valueDate:statement.valueDate||statement.date,bank:statement.bank,direction:statement.direction,amount:statement.amount,reference:statement.reference,description:book.description||statement.description,projectId:book.projectId||'',projectName:book.projectName||'',head:'',matchId:book.id,matchIds:[book.id],statementId:statement.id,categorizedAmount:0,postings:[],author:user.email,createdAt:nowIso_(),matchMethod:'Unique exact date, direction and amount'});}
 return links;
}

export function buildAccountsEntry(payload,data,user,{now=Date.now()}={}) {
    const id = accountsText_(payload.id);
    if (!/^[a-zA-Z0-9-]{12,50}$/.test(id)) throw Error('Invalid record ID.');
    const previous = data.records.find(r=>r.id===id);
    if(previous&&payload.isEdit&&(previous.kind==='receipt'||['invoice','legacyInvoice'].includes(previous.kind)&&accountsInvoiceHasPayments(previous,data.records)))throw Error('Paid documents and receipts cannot be edited.');
    const isEdit = Boolean(payload.isEdit);
    if(isEdit&&!previous)throw Error('Record no longer exists. Refresh before editing.');
    if(isEdit&&previous.kind==='reconciliation')throw Error('Reconciled entries cannot be edited.');

    if (previous && !isEdit) {
      if(previous.kind!==payload.kind||previous.author!==user.email)throw Error('Record ID is already in use.');
      return {record:previous,unchanged:true};
    }

    if (previous && isEdit) {
      const canEdit = isSystemAdmin(user) || user.departmentKey === 'accounts' || previous.author === user.email;
      if (!canEdit) throw Error('Permission denied to update this record.');
    }

    const {kind}=payload;
    if(isEdit&&(previous.kind!==kind||/^deleted/.test(previous.kind)))throw Error('The record type cannot be changed.');
    if(isEdit&&accountsReconciliationLinks_(data.records).has(id))throw Error('Reconciled entries cannot be edited.');
    const date = accountsDate_(payload.date);
    const projectId=accountsText_(payload.projectId);
    const project=data.projects.find(p=>p.id===projectId);
    if (projectId && !project) throw Error('Select an existing project.');
    const record={id,kind,date,projectId,projectName:project?.name||'',author:user.email,postings:[]};
    const add=(debit,credit,amount)=>{
      if (!amount) return;
      if (debit===credit || !data.heads.some(h=>h[0]===debit) || !data.heads.some(h=>h[0]===credit)) throw Error('Select two different ledger heads.');
      record.postings.push({head:debit,debit:amount,credit:0},{head:credit,debit:0,credit:amount});
    };
    const bank=accountsText_(payload.bank), reference=accountsText_(payload.reference);
    const requireBank=()=>{if(!ACCOUNTS_CASH.includes(bank))throw Error('Choose a bank or cash account.');};
    const duplicate=()=>{
      if(!isEdit && reference && data.records.some(r=>r.bank===bank&&r.date===date&&r.amount===record.amount&&String(r.reference||'').toLowerCase()===reference.toLowerCase()))throw Error('This payment reference, date and amount have already been posted.');
    };

    let generatedInvoice=null;
    if(kind==='billingProfile'){
      if(!project)throw Error('Choose a project.');
      for(const key of ['client','address','state','stateCode','gstin','contact','contactEmail','phone'])record[key]=accountsText_(payload[key],key==='address'?1200:250);
      record.gstin=record.gstin.toUpperCase();if(!record.client||!record.address)throw Error('Enter client name and billing address.');if(record.gstin&&!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(record.gstin))throw Error('Enter a valid 15-character GSTIN or leave blank.');
      record.updatedAt=nowIso_();
    }else if(kind==='gstFiling'){
      const period=accountsText_(payload.period);
      const returnType=accountsText_(payload.returnType);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw Error('Select a valid reporting period.');
      if(!['GSTR-1','IMS','GSTR-2B','GSTR-3B','CMP-08','GSTR-4'].includes(returnType))throw Error('Select a GST form.');
      if(!reference||reference.length>100)throw Error('Enter a filing reference of up to 100 characters.');
      if(!isEdit && data.records.some(r=>r.kind===kind&&r.period===period&&r.returnType===returnType))throw Error('A record already exists for this form and reporting period.');
      Object.assign(record,{period,returnType,reference});
    } else if(kind==='invoiceDispatch'){
      const sentInvoiceId=accountsText_(payload.sentInvoiceId);
      if(!data.records.some(r=>r.id===sentInvoiceId&&['invoice','legacyInvoice'].includes(r.kind)))throw Error('Select an existing invoice.');
      const sent=data.records.find(r=>r.kind==='invoiceDispatch'&&r.sentInvoiceId===sentInvoiceId);
      if(sent)return {record:sent,unchanged:true};
      record.sentInvoiceId=sentInvoiceId;
    } else if(kind==='opening'){
      const canManageOpening = isSystemAdmin(user) || user.departmentKey === 'accounts';
      if(!canManageOpening)throw Error('Accounts admin access required for opening balances.');
      record.amount=accountsMoney_(payload.amount);
      record.description=accountsText_(payload.description);
      if(!record.description)throw Error('Enter an opening balance reference.');
      if([payload.debitHead,payload.creditHead].some(head=>['Accounts Receivable','Employee Advances'].includes(head)))throw Error('Opening receivables and employee advances need their project or employee subledger.');
      add(payload.debitHead,payload.creditHead,record.amount);
    } else if(kind==='milestone'){
      if(!project)throw Error('Choose a project.');
      record.amount=accountsMoney_(payload.amount);
      record.description=accountsText_(payload.description);
      if(!record.description)throw Error('Enter a milestone description.');
    } else if(kind==='purchaseOrder'){
      const estimate=data.records.find(row=>row.id===payload.proformaId&&['invoice','legacyInvoice'].includes(row.kind)&&row.documentType==='Proforma Invoice');
      if(!estimate||!project||estimate.projectId!==projectId)throw Error('Choose a saved proforma linked to this project.');
      if(isEdit)throw Error('Purchase orders are retained as received.');
      if(!reference||!payload.attachmentId)throw Error('Enter the PO reference and attach the purchase order.');
      if(data.records.some(row=>row.kind==='purchaseOrder'&&row.proformaId===estimate.id&&
          String(row.reference||'').toLowerCase()===reference.toLowerCase()))throw Error('This purchase order is already attached to the proforma.');
      Object.assign(record,{reference,proformaId:estimate.id,amount:accountsMoney_(payload.amount),attachmentId:accountsText_(payload.attachmentId)});
    } else if(kind==='invoice'){
      if(!project)throw Error('Choose a project.');
      const types=['Proforma Invoice','Invoice','Bill of Supply'];
      if(!types.includes(payload.documentType))throw Error('Select a document type.');
      record.documentType=payload.documentType;
      record.client=accountsText_(payload.client);
      record.address=accountsText_(payload.address,1200);
      record.dueDate=accountsDate_(payload.dueDate||date);
      if(!record.client||!record.address||record.dueDate<date)throw Error('Enter a client, billing address and valid due date.');
      ['state','stateCode','gstin','po','contact','contactEmail','phone','words','orderDate','contractReference','contractSignedDate'].forEach(k=>record[k]=accountsText_(payload[k]));
      record.milestoneId=accountsText_(payload.milestoneId);
      if(record.milestoneId&&(!isEdit||record.milestoneId!==previous.milestoneId||projectId!==previous.projectId) && (!data.records.some(r=>r.id===record.milestoneId&&r.kind==='milestone'&&r.projectId===projectId) ||
        data.records.some(r=>r.id!==id&&r.kind==='invoice'&&r.documentType!=='Proforma Invoice'&&r.milestoneId===record.milestoneId)))throw Error('Choose an unbilled milestone for this project.');
      if(!Array.isArray(payload.items)||!payload.items.length||payload.items.length>25)throw Error('Enter 1 to 25 service lines.');
      record.items=payload.items.map(item=>{
        const description=accountsText_(item.description,1000);
        const quantity=Number(item.quantity);
        const rate=accountsMoney_(item.rate);
        if(!description||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||!Number.isSafeInteger(quantity*rate))throw Error('Enter a description, positive whole quantity and valid rate on each line.');
        return {description,quantity,rate,unit:accountsText_(item.unit)||'LS',sac:accountsText_(item.sac)||'99839',amount:quantity*rate};
      });
      record.amount=record.items.reduce((n,i)=>n+i.amount,0);
      if(!Number.isSafeInteger(record.amount)) throw Error('Invoice total is too large.');
      const tdsMode=payload.tdsMode??previous?.tdsMode;
      if(tdsMode!==undefined){
        if(!['none','expected'].includes(tdsMode))throw Error('Select a TDS option.');
        record.tdsMode=tdsMode;
        if(tdsMode==='expected'){
          const rate=payload.tdsRate??(previous?.tdsBasisPoints!=null?previous.tdsBasisPoints/100:'');
          const basisPoints=tdsRateBasisPoints(rate);
          if(basisPoints===null)throw Error('Enter a TDS rate above 0% and up to 100%, with at most two decimal places.');
          record.tdsBasisPoints=basisPoints;
        }
      }
      const purchaseOrderId=accountsText_(isEdit?previous.purchaseOrderId:payload.purchaseOrderId);
      if(purchaseOrderId){
        if(record.documentType==='Proforma Invoice')throw Error('Raise an invoice against the purchase order.');
        const order=data.records.find(row=>row.id===purchaseOrderId&&row.kind==='purchaseOrder');
        const estimate=order&&data.records.find(row=>row.id===order.proformaId&&['invoice','legacyInvoice'].includes(row.kind)&&row.documentType==='Proforma Invoice');
        if(!order||!estimate||order.projectId!==projectId||estimate.projectId!==projectId)throw Error('Select a purchase order for this project.');
        if(date<order.date)throw Error('The invoice date cannot precede the purchase order date.');
        if(record.amount>accountsUninvoicedBalance(order,data.records,id)||
           record.amount>accountsUninvoicedBalance(estimate,data.records,id)){
          throw Error('Invoice total exceeds the uninvoiced balance of the purchase order or proforma.');
        }
        Object.assign(record,{purchaseOrderId,proformaId:estimate.id,po:order.reference,orderDate:order.date});
      }
      if(isEdit&&record.documentType==='Proforma Invoice'&&data.records.some(row=>row.kind==='purchaseOrder'&&row.proformaId===id)&&
         (previous.projectId!==projectId||record.amount<previous.amount-accountsUninvoicedBalance(previous,data.records))){
        throw Error('This proforma has linked purchase orders. Keep its project and cover the amount already invoiced.');
      }


      if (isEdit && previous?.number) {
        record.number = previous.number;
      } else {
        record.number=accountsInvoiceNumber_(date,data.records,record.documentType);
      }

      if(isEdit) for(const key of ['generatedFromReceiptId','proformaId','purchaseOrderId']) {
        if(previous[key])record[key]=previous[key];
      }
      if(record.documentType!=='Proforma Invoice')add('Accounts Receivable','Design Fees',record.amount);
    } else if(kind==='receipt'){
      requireBank();
      const target=data.records.find(row=>row.id===payload.invoiceId&&
        (accountsReceiptEligibleInvoice(row)||['invoice','legacyInvoice'].includes(row.kind)&&row.documentType==='Proforma Invoice'));
      if(!target)throw Error('Select an existing invoice or proforma.');

      const receipts=data.records.filter(row=>row.kind==='receipt');
      const estimate=target.documentType==='Proforma Invoice'?target:null;
      const choice=accountsText_(payload.receiptInvoiceChoice);
      const today=new Date(now+330*60000).toISOString().slice(0,10);
      let invoice=estimate?null:target;
      if(estimate){
        const candidates=data.records.filter(row=>accountsInvoiceMatchesEstimate(row,estimate,receipts)&&accountsReceiptBalance(row,receipts)>0);
        if(choice&&choice!=='issue'){
          invoice=candidates.find(row=>row.id===choice);
          if(!invoice)throw Error('Choose an outstanding invoice for this estimate.');
        }else if(data.records.some(row=>accountsEstimateInvoiceToReuse(row,estimate,receipts))){
          throw Error('Link this payment to the invoice already created for the estimate.');
        }else if(!choice&&(date<today||candidates.length)){
          throw Error('Choose an existing invoice or confirm that a new invoice should be issued.');
        }
      }

      record.amount=accountsMoney_(payload.amount);
      const tdsAmount=accountsMoney_(payload.tdsAmount,true);
      if(tdsAmount)record.tdsAmount=tdsAmount;
      const settlement=receiptSettlementAmount(record);
      if(settlement>accountsReceiptBalance(target,receipts)||
          invoice&&invoice!==target&&settlement>accountsReceiptBalance(invoice,receipts)){
        throw Error(tdsAmount?'Bank receipt plus TDS exceeds the outstanding balance.':'Receipt exceeds the outstanding balance.');
      }
      if(!invoice&&estimate&&settlement>accountsUninvoicedBalance(estimate,data.records)){
        throw Error('This amount has already been invoiced against the proforma. Select the existing invoice to record payment.');
      }
      if(!invoice&&date<target.date)throw Error('Payment date cannot precede the estimate date when issuing a new invoice.');
      if(date>today)throw Error('Payment received date cannot be in the future.');
      Object.assign(record,{bank,reference,invoiceId:invoice?.id||target.id,
        projectId:target.projectId,projectName:target.projectName,direction:'Inflow',isAdvance:false});
      duplicate();

      const proformaId=estimate?.id||invoice?.proformaId;
      if(proformaId)record.proformaId=proformaId;
      if(!invoice){
        generatedInvoice=accountsReceiptInvoice_(estimate,record,data.records);
        record.invoiceId=generatedInvoice.id;
        record.generatedInvoiceId=generatedInvoice.id;
      }
      add(bank,'Accounts Receivable',record.amount);
      add(TDS_RECEIVABLE,'Accounts Receivable',tdsAmount);
    } else if(kind==='transaction'){
      requireBank();
      record.amount=accountsMoney_(payload.amount);
      const head=accountsText_(payload.head), direction=accountsText_(payload.direction);
      const account=data.heads.find(h=>h[0]===head);
      if(!account||!['Inflow','Outflow'].includes(direction))throw Error('Choose a direction and ledger head.');
      if((direction==='Inflow'&&['Direct expense','Expense'].includes(account[1]))||
        (direction==='Outflow'&&account[1]==='Revenue'))throw Error('The selected direction does not match this ledger head.');
      Object.assign(record,{bank,head,direction,reference,valueDate:accountsDate_(payload.valueDate||date),description:accountsText_(payload.description),beneficiary:accountsText_(payload.beneficiary),classification:accountsText_(payload.classification)});
      const payrollId=accountsText_(previous?.payrollId||payload.payrollId);
      if(payrollId){
        const run=data.records.find(row=>row.id===payrollId&&row.kind==='payroll');
        if(!run||head!=='Payroll Payable'||direction!=='Outflow')throw Error('Select the posted payslip for this salary payment.');
        if(salaryDisbursed(run,data.records.filter(row=>row.id!==id)))throw Error('This salary has already been disbursed.');
        if(record.amount!==run.amount)throw Error('Net pay has changed. Reopen Disburse salary to use the current amount.');
        record.payrollId=run.id;
      }
      if(head==='Accounts Receivable')throw Error('Record the receipt against its invoice in Payment Dashboard or Invoicing.');
      if(head==='Employee Advances'){
        const employee=data.employees.find(p=>p.id===String(payload.employeeId));
        if(!employee)throw Error('Choose an employee for the advance.');
        record.employeeId=employee.id;
        if(direction==='Inflow'){
          const advance=data.records.filter(r=>r.id!==id&&r.employeeId===employee.id).flatMap(r=>r.postings).filter(p=>p.head===head).reduce((n,p)=>n+p.debit-p.credit,0);
          if(record.amount>advance)throw Error('Repayment exceeds the recorded employee advance.');
        }
      }
      duplicate();
      if(direction==='Inflow')add(bank,head,record.amount);else add(head,bank,record.amount);
    } else if(kind==='payroll'&&isEdit){
      if(salaryDisbursed(previous,data.records))throw Error('This salary has already been disbursed.');
      const priorAdvance=previous.advance??0;
      if(payload.expectedAdvance!==priorAdvance)throw Error('The payslip has changed. Refresh before editing.');
      const advance=accountsMoney_(payload.advance,true);
      if(advance===priorAdvance)return {record:previous,unchanged:true};
      const net=previous.amount+priorAdvance-advance;
      if(net<0)throw Error('Deductions exceed earned pay.');
      const balance=data.records.filter(r=>r.id!==id&&r.employeeId===previous.employeeId)
        .flatMap(r=>r.postings||[]).filter(p=>p.head==='Employee Advances').reduce((sum,p)=>sum+p.debit-p.credit,0);
      if(advance>0&&advance>balance)throw Error('Advance recovery exceeds this employee’s recorded advance balance.');
      Object.assign(record,{...previous,advance,amount:net,postings:[]});
      add('Salary and Wages','Payroll Payable',net);
      add('Salary and Wages','Employee Advances',advance);
      add('Salary and Wages','Payroll Deductions Payable',previous.deductions);
    } else if(kind==='payroll'){
      const employee=data.employees.find(p=>p.id===String(payload.employeeId));
      if(!employee)throw Error('Choose an active employee.');
      if(!isEdit && data.records.some(r=>r.kind==='payroll'&&r.employeeId===String(employee.id)&&r.date.slice(0,7)===date.slice(0,7)))throw Error('Payroll already exists for that employee and month.');
      const gross=accountsMoney_(payload.gross), allowances=accountsMoney_(payload.allowances,true);
      const deductions=accountsMoney_(payload.deductions,true), advance=accountsMoney_(payload.advance,true);
      const working=Number(payload.working), present=Number(payload.present), leave=Number(payload.leave), hours=Number(payload.hours), multiplier=Number(payload.multiplier);
      const days=new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0)).getUTCDate();
      if(!Number.isInteger(working)||working<1||working>days||
        ![present,leave,hours,multiplier].every(n=>Number.isFinite(n)&&n>=0)||
        present+leave>days||hours>744||multiplier>5)throw Error('Review the payroll inputs.');
      if(!['Working days','Calendar days'].includes(payload.method))throw Error('Select a daily wage basis.');
      const divisor=payload.method==='Calendar days'?days:working;
      if(present+leave>divisor)throw Error('Payable days exceed the selected pay period.');
      const prepared=Boolean(payload.attendanceSummary);
      if(prepared&&(present+leave>working||!Number.isFinite(payload.dayHours)||payload.dayHours<=0))throw Error('Invalid calculated attendance totals.');
      const {earned,overtime}=prepared?
        preparedPayrollAmounts({gross,working,present,leave,hours,multiplier,divisor,dayHours:payload.dayHours}):
        {earned:Math.round((present+leave)*gross/divisor),overtime:Math.round(hours*gross/(working*8)*multiplier)};
      const total=earned+allowances+overtime;
      const net=total-deductions-advance;
      if(net<0)throw Error('Deductions exceed earned pay.');
      const advanceBalance=data.records.filter(r=>r.id!==id&&r.employeeId===String(employee.id)).flatMap(r=>r.postings).filter(p=>p.head==='Employee Advances').reduce((n,p)=>n+p.debit-p.credit,0);
      if(advance>0&&advance>advanceBalance)throw Error('Advance recovery exceeds this employee’s recorded advance balance.');
      Object.assign(record,{employeeId:String(employee.id),employee:employee.name,gross,allowances,deductions,advance,working,present,leave,hours,multiplier,earned,overtime,amount:net,method:payload.method});
      if(prepared){
        record.attendanceSummary=payload.attendanceSummary;
        if(payload.payslip)record.payslip=payload.payslip;
      }
      add('Salary and Wages','Payroll Payable',net);
      add('Salary and Wages','Employee Advances',advance);
      add('Salary and Wages','Payroll Deductions Payable',deductions);
    } else if(kind==='reconciliation'){
      requireBank();
      record.amount=accountsMoney_(payload.amount);
      const direction=accountsText_(payload.direction);
      if(!['Inflow','Outflow'].includes(direction))throw Error('Select the statement direction.');
      if(!reference)throw Error('Enter the bank statement reference.');
      if(!isEdit && data.records.some(r=>r.kind==='reconciliation'&&r.bank===bank&&r.reference===reference&&r.date===date&&r.amount===record.amount&&r.direction===direction))throw Error('Statement row is already reconciled.');
      Object.assign(record,{bank,reference,direction,createdAt:nowIso_()});
      if(payload.mode==='contra'){
        contraReconciliation(payload,data,record,add);
        return {record,generatedInvoice};
      }
      const matches=accountsReconciliationMatch_(payload,data,record),match=matches[0];
      const categorizedAmount=record.amount-matches.reduce((n,r)=>n+r.amount,0);
      let head=categorizedAmount?accountsText_(payload.head):'';
      if(categorizedAmount&&!head)throw Error('Select a ledger head for this unmatched statement line.');
      const category=data.heads.find(h=>h[0]===head)?.[1];
      if(categorizedAmount&&head!=='Suspense Clearing'&&((direction==='Inflow'&&['Direct expense','Expense'].includes(category))||(direction==='Outflow'&&category==='Revenue')))throw Error('The clearing ledger does not match this statement direction.');
      if(categorizedAmount&&head==='Employee Advances')throw Error('Post the employee advance in Debit / Credit before reconciling.');
      if(categorizedAmount&&head==='Accounts Receivable')throw Error('Record a receipt against the invoice before reconciling.');
      Object.assign(record,{bank,reference,direction,head,description:accountsText_(payload.description),beneficiary:accountsText_(payload.beneficiary),classification:accountsText_(payload.classification),valueDate:payload.valueDate?accountsDate_(payload.valueDate):date,matchId:matches.length===1?match.id:'',matchIds:matches.map(r=>r.id),categorizedAmount,statementId:accountsText_(payload.statementId)});
      if(categorizedAmount){if(direction==='Inflow')add(bank,head,categorizedAmount);else add(head,bank,categorizedAmount);}
    } else throw Error('Unknown Accounts entry.');

    const json=JSON.stringify(record);
    if(json.length>45000)throw Error('Record is too large.');
    return {record,generatedInvoice};
}

export function buildStatementImport(payload,data,user) {
  if(!Array.isArray(payload.rows)||!payload.rows.length||payload.rows.length>1000)throw Error('Import between 1 and 1,000 statement rows at a time.');
  const existing=data.records.filter(r=>r.kind==='statement'),seen=new Map(),rows=[];
  const remember=r=>{const key=accountsStatementKey_(r);if(!seen.has(key))seen.set(key,new Set());seen.get(key).add(r.statementBalance===undefined?'unknown':String(r.statementBalance));};
  existing.forEach(remember);
  for(const input of payload.rows){
   const date=accountsDate_(input.date),bank=accountsText_(input.bank),direction=accountsText_(input.direction),amount=accountsMoney_(input.amount),reference=accountsText_(input.reference),description=accountsText_(input.description,1200),id=accountsText_(input.id);
   if(!ACCOUNTS_CASH.includes(bank))throw Error('Choose an Enlighten bank or cash account.');
   if(!['Inflow','Outflow'].includes(direction)||!reference)throw Error('Every statement row needs a direction and reference.');
   if(!/^[a-zA-Z0-9-]{12,50}$/.test(id))throw Error('Invalid statement row ID.');
   const projectId=accountsText_(input.projectId),head=accountsText_(input.head);
   if(projectId&&!data.projects.some(p=>p.id===projectId))throw Error('Unknown statement project ID: '+projectId);
   if(head&&!data.heads.some(h=>h[0]===head))throw Error('Unknown statement ledger head: '+head);
   const record={id,kind:'statement',date,valueDate:input.valueDate?accountsDate_(input.valueDate):date,bank,direction,amount,reference,description,projectId,head,beneficiary:accountsText_(input.beneficiary),classification:accountsText_(input.classification),author:user.email,importedAt:nowIso_(),postings:[]};
   if(input.statementBalance!==undefined&&input.statementBalance!==''){const balance=String(input.statementBalance);if(!/^-?\d{1,10}(\.\d{1,2})?$/.test(balance))throw Error('Invalid statement balance.');record.statementBalance=Math.round(Number(balance)*100);}
   const key=accountsStatementKey_(record),balances=seen.get(key),balance=record.statementBalance===undefined?'unknown':String(record.statementBalance);if(balances&&(balance==='unknown'||balances.has('unknown')||balances.has(balance)))continue;
   if(data.records.some(r=>r.id===id)||rows.some(r=>r.id===id))throw Error('Statement ID is already in use.');
   remember(record);rows.push(record);
  }
  const links=payload.autoMatch===true?accountsUniqueBankMatches_([...data.records,...rows],user):[],all=rows.concat(links);
  return {rows,links,all};
}
