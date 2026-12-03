export function purchaseOrderBlockers(project) {
  const blockers = [];
  if (String(project.productAssessment?.status).toLowerCase() !== 'completed') blockers.push('Complete Product Assessment');
  if (!project.finalSchedule?.issued) blockers.push('Issue the Final Luminaire Schedule');
  if (!project.specification?.issued) blockers.push('Issue the Specification Sheet');
  if (!project.boq?.issued) blockers.push('Issue the Final BOQ');
  return blockers;
}

export function createPreviewOrder(project,item,billing,orders,releasedAt) {
  if (purchaseOrderBlockers(project).length || !billing.name || !billing.email || !billing.address) throw Error('Purchase order requirements are incomplete.');
  const boqItem = project.boq.items.find(row => row.id === item.id);
  if (!boqItem?.vendorEmail) throw Error('This item has no available vendor in the issued BOQ.');
  const existing = orders.find(order => order.item.id === item.id && order.boqRevision === project.boq.revision);
  if (existing) return existing;
  const number = `${project.number || project.id}-PO-${String(orders.length+1).padStart(3,'0')}`;
  return {number,projectName:project.name,boqRevision:project.boq.revision,item:{...boqItem},billing:{...billing},releasedAt,response:null};
}

export function recordVendorLeadTime(order,details,submittedAt) {
  const days = Number(details.days);
  if (!order?.releasedAt || !Number.isInteger(days) || days < 1 || days > 730 || details.halfYearly !== true || details.yearly !== true) {
    throw Error('A released PO, lead time and both maintenance commitments are required.');
  }
  return {...order,response:{days,halfYearly:true,yearly:true,note:details.note || '',submittedAt}};
}

const escape = value => String(value??'').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function purchaseOrderDocument(order) {
  const {item,billing} = order;
  const inr = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value);
  const fields = [
    ['Project',order.projectName],['PO number',order.number],['Release date',order.releasedAt.slice(0,10)],
    ['Final BOQ revision',order.boqRevision],['Vendor',item.vendor],['Vendor email',item.vendorEmail],
    ['Bill to',billing.name],['Billing address',billing.address],['Billing email',billing.email],
    ['Tax ID',billing.taxId],['Delivery address',billing.delivery],
  ];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Purchase order ${escape(order.number)}</title>
<style>body{font:15px system-ui;margin:32px auto;padding:0 20px;max-width:750px;color:#132237}h1{border-top:3px solid #0b1b33;padding-top:10px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #d8d0c2;text-align:left;padding:8px;white-space:pre-line}thead{background:#ebe6da}th{min-width:130px}</style>
<h1>Purchase order</h1><table>${fields.filter(([,value])=>value).map(([name,value])=>`<tr><th scope="row">${escape(name)}</th><td>${escape(value)}</td></tr>`).join('')}</table>
<h2>Ordered item</h2><table><thead><tr><th>Fitting</th><th>Quantity</th><th>Unit price</th><th>Total</th></tr></thead>
<tbody><tr><td>${escape(item.id)} · ${escape(item.name)}<br>${escape(item.spec)}</td><td>${escape(item.quantity)} ${escape(item.unit)}</td><td>${escape(inr(item.unitPrice))}</td><td>${escape(inr(item.quantity*item.unitPrice))}</td></tr></tbody></table>
<p>After release, submit the lead time and confirm both half-yearly and yearly maintenance.</p></html>`;
}
