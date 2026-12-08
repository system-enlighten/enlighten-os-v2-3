export function archivedInvoice(page){
 const lines=String(page||'').split('\n').map(line=>line.trim()).filter(Boolean);
 const invoiceTitle=lines[0];
 if(!/^invoice$|^per(?:f|for|form|forma).*invoice$|^pro\s*forma invoice$/i.test(invoiceTitle||''))return null;
 const receiver=lines.findIndex(line=>/^to,?$/i.test(line));
 const heading=lines.findIndex(line=>/^Description of Services\b/i.test(line));
 const subtotal=lines.findIndex(line=>/^Subtotal\s*₹/i.test(line));
 const total=lines.findIndex(line=>/^Total\s*₹/i.test(line));
 if(heading<0||subtotal<=heading||total<subtotal||receiver<total)return null;
 const items=[];
 let description=[];
 const pricing=/^([\d.]+)\s+(\S+)\s+(\S+)\s+₹\s*([\d,.]+)\s+₹\s*([\d,.]+)(.*)$/;
 for(const line of lines.slice(heading+1,subtotal)){
  const match=pricing.exec(line);
  if(match){
   if(!description.length||match[6].trim())return null;
   items.push({description:description.join('\n'),sac:match[1],unit:match[2],qty:match[3],rate:match[4],amount:match[5]});
   description=[];
  }else description.push(line);
 }
 if(!items.length||description.length)return null;
 return {invoiceTitle,items,recipient:lines.slice(receiver+1),notes:lines.slice(2,heading).filter(line=>!/^S\.\s*No\.?$|^S\.$|^No\.$/i.test(line)),
  totals:lines.slice(subtotal,total+1),issuer:lines.slice(total+1,receiver).filter(line=>!/^E N L I G H T e n$/i.test(line))};
}

function amountInPaise(raw){
 const cleaned=String(raw||'').replace(/[,₹\s]/g,'');
 if(!/^\d+(\.\d{1,2})?$/.test(cleaned))return null;
 const result=Math.round(Number(cleaned)*100);
 return Number.isSafeInteger(result)?result:null;
}

export function isEnlightenInvoice(record){
 const source=record.pages.join('\n');
 if(record.sources.some(path=>/^Accounts NEW\/Retina\//i.test(path)))return false;
 return /Enlighten Designs|design\.enlighten@gmail\.com|07AAKFE5187A1ZI/i.test(source)||
   record.sources.some(path=>/^Invoice Enlighten |^Enlighten Projects\//i.test(path));
}

export function importedEstimate(record){
 const source=record.pages.join('\n');
 const outgoing=isEnlightenInvoice(record);
 const parsed=archivedInvoice(record.pages[0]);
 const label=(regex)=>source.match(regex)?.[1]?.trim()||'';
 const amount=amountInPaise(parsed?.totals.at(-1)?.replace(/^Total\s*/i,''));
 const items=parsed?.items.map(item=>({
  description:item.description,sac:item.sac,unit:item.unit,quantity:/^L\.?S\.?$/i.test(item.qty)?1:Number(item.qty),displayQuantity:item.qty,
  rate:amountInPaise(item.rate),amount:amountInPaise(item.amount)
 }))||[];
 const usable=items.length>0&&items.every(({quantity,rate,amount})=>Number.isSafeInteger(quantity)&&quantity>0&&rate>0&&quantity*rate===amount)&&
  amount>0&&items.reduce((total,item)=>total+item.amount,0)===amount;
 const recipient=parsed?.recipient||[];
 const client=recipient.find(line=>line&&!/^(?:Address|State|GSTIN|Purchase Order|Invoice No)/i.test(line))||'';
 const address=label(/^Address\s*:\s*(.+)$/im);
 return {
  outgoing,usable,amount:amount??0,items,client,address,
  state:label(/^State\s*:\s*(.+)$/im),stateCode:label(/^State Code\s*:\s*(.+)$/im),
  gstin:label(/^GSTIN\.?\s*:\s*([0-9A-Z]{15})/im),
  po:label(/^Purchase Order\/Ref\. No\s*:\s*(.+)$/im),
  contact:label(/^Contact Person\s*:\s*(.+)$/im),phone:label(/^Contact No\.?\s*:\s*(.+)$/im),
  projectName:label(/^Project Name\s*:\s*(.+)$/im),words:label(/^Rupees\s*:\s*(.+)$/im),
  number:record.reference||record.title,date:record.date||'',documentType:'Proforma Invoice'
 };
}
