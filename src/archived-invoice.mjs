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
