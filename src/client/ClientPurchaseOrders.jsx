import React, {useState} from 'react';
import {purchaseOrderDraft} from './project.mjs';
import {purchaseOrderBlockers, purchaseOrderDocument} from './purchase-orders.mjs';

function downloadOrder(order) {
  const url = URL.createObjectURL(new Blob([purchaseOrderDocument(order)],{type:'text/html;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${order.number}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

export function PurchaseOrders({orders,preview,project,onVendorPreview}) {
  if (!orders.length) return null;
  return <section className="cp-card"><h2>Released purchase orders</h2><div className="cp-order-list">
    {orders.map(order => <article key={order.number}>
      <h3>{order.number} · {order.item.name}</h3>
      <p>{order.item.vendor} · {order.response ? `Lead time: ${order.response.days} calendar days` : 'Awaiting vendor lead time'}</p>
      {order.response && <p>Half-yearly and yearly vendor maintenance confirmed. {order.response.note}</p>}
      <div className="cp-button-row">
        <button type="button" className="cp-button secondary" onClick={() => downloadOrder(order)}>Download PO</button>
        <a className="cp-button secondary" href={purchaseOrderDraft(project,order.item,order.billing,order.number)}>Open PO email draft</a>
        {preview && <button type="button" className="cp-button secondary" onClick={() => onVendorPreview(order.number)}>Preview vendor response</button>}
      </div>
    </article>)}
  </div></section>;
}

export function ReleasePurchaseOrder({item,Modal,onClose,onRelease,preview,project}) {
  const [order,setOrder] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const blockers = purchaseOrderBlockers(project);
  async function release(event) {
    event.preventDefault();
    if (busy || order || blockers.length) return;
    const billing = Object.fromEntries([...new FormData(event.currentTarget)].map(([key,value]) => [key,value.trim()]));
    if (!billing.name || !billing.address) {setError('Enter a billing name and address.');return;}
    setBusy(true);setError('');
    try {setOrder(await onRelease(item,billing));}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  return <Modal title="Release purchase order" onClose={onClose}>
    <p>{item.name} · {item.vendor}</p>
    {order ? <><p role="status">Purchase order {order.number} {preview ? 'created in this preview' : 'released'}.</p>
      <div className="cp-button-row"><button className="cp-button secondary" onClick={() => downloadOrder(order)}>Download PO</button>
      <a className="cp-button secondary" href={purchaseOrderDraft(project,order.item,order.billing,order.number)}>Open PO email draft</a></div></> :
      <form className="cp-form" onSubmit={release}>
        {preview && <p>Use sample billing details. This preview keeps the sample order in this browser.</p>}
        <div className="cp-fields cp-contact-fields"><label>Billing name / company<input name="name" required maxLength={120}/></label><label>Billing email<input name="email" type="email" required maxLength={150}/></label></div>
        <label>Billing address<textarea name="address" required rows={2} maxLength={400}/></label>
        <label>GSTIN / tax ID (if applicable)<input name="taxId" maxLength={40}/></label>
        <label>Delivery address (if different)<textarea name="delivery" rows={2} maxLength={400}/></label>
        <p>Once released, the vendor is asked for a lead time and must confirm both half-yearly and yearly maintenance.</p>
        {blockers.length > 0 && <p>{blockers.join(' · ')}</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="cp-button primary" disabled={busy || blockers.length > 0}>{busy ? 'Releasing…' : 'Confirm PO release'}</button>
      </form>}
  </Modal>;
}

export function VendorOrderResponse({order,onSubmit}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  if (!order?.releasedAt) return <p>Lead time opens after the purchase order is released.</p>;
  if (order.response) return <p role="status">Lead time submitted. {order.response.days} calendar days. Both maintenance visits confirmed.</p>;
  return <form className="cp-form" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const data=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try {await onSubmit(order,{days:Number(data.get('days')),halfYearly:data.has('halfYearly'),yearly:data.has('yearly'),note:String(data.get('note')).trim()});}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }}>
    <p>{order.number} · {order.item.name} · {order.item.vendor}</p>
    <label>Lead time (calendar days)<input type="number" name="days" min="1" max="730" step="1" required/></label>
    <fieldset><legend>Vendor maintenance</legend>
      <label className="cp-inline"><input type="checkbox" name="halfYearly" required/> I will provide half-yearly cleaning and maintenance.</label>
      <label className="cp-inline"><input type="checkbox" name="yearly" required/> I will provide yearly maintenance.</label>
    </fieldset>
    <label>Delivery notes<textarea name="note" rows={2} maxLength={400}/></label>
    {error && <p role="alert">{error}</p>}
    <button type="submit" disabled={busy} className="cp-button primary">Submit lead time</button>
  </form>;
}
