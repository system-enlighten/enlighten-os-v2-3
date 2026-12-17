import React,{useState} from 'react';
import {readFileAsBase64} from './file-base64.mjs';

export default function AccountsPurchaseOrders({
 estimate,orders,busy,money,onUpload,onDownload,onRaise,onViewInvoice,uploadOpen,onCloseUpload
}){
 if(!orders.length&&!uploadOpen)return null;

 return <section className="accounts-purchase-orders" aria-label="Purchase orders">
  <h3>Purchase orders</h3>
  {orders.length>0&&<ul>{orders.map(order=><li key={order.id} className="accounts-actions">
   <div><strong>{order.reference}</strong> · {order.date} · {money(order.amount)}<br/>
    <small>{money(order.remaining)} available to invoice</small></div>
   <button type="button" disabled={busy} onClick={()=>onDownload(order)}>Download PO</button>
   {order.invoices.map(invoice=><button type="button" key={invoice.id} disabled={busy}
    onClick={()=>onViewInvoice(invoice)}>{invoice.number||invoice.sourceNumber}</button>)}
   {onRaise&&order.remaining>0&&<button type="button" disabled={busy} onClick={()=>onRaise(estimate,order)}>Raise Invoice</button>}
  </li>)}</ul>}
  {uploadOpen&&onUpload&&<PurchaseOrderForm estimate={estimate} busy={busy} onUpload={onUpload} onClose={onCloseUpload}/>}
 </section>;
}

function PurchaseOrderForm({estimate,busy,onUpload,onClose}){
 const [draft,setDraft]=useState(()=>({
  id:crypto.randomUUID(),reference:'',date:'',amount:(estimate.amount/100).toFixed(2),file:null
 }));
 const [error,setError]=useState('');
 const update=(field,value)=>setDraft(current=>({...current,[field]:value}));

 return <form className="accounts-form" onSubmit={async event=>{
   event.preventDefault();
   if(!draft.file||busy)return;
   if(await onUpload(estimate,{...draft,onUploaded:attachmentId=>update('attachmentId',attachmentId)}))onClose();
  }}>
   <fieldset disabled={busy} className="accounts-fields">
    <label>PO reference<input required maxLength={120} value={draft.reference} onChange={event=>update('reference',event.target.value)}/></label>
    <label>PO date<input type="date" required value={draft.date} onChange={event=>update('date',event.target.value)}/></label>
    <label>PO amount (INR)<input type="number" min=".01" step=".01" required value={draft.amount} onChange={event=>update('amount',event.target.value)}/></label>
    <label>PO file<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" required onChange={event=>{
      const file=event.target.files?.[0];
      if(!file){update('file',null);return;}
      if(!file.size||file.size>3*1024*1024||!/\.(pdf|png|jpe?g|webp)$/i.test(file.name)){
       event.target.value='';update('file',null);setError('Use a PDF, PNG, JPG, or WebP up to 3 MB.');return;
      }
      const encoded=readFileAsBase64(file);
      encoded.catch(()=>{});
      setError('');
      setDraft(current=>({...current,file,encoded,attachmentId:''}));
     }}/></label>
   </fieldset>
   {error&&<p role="alert">{error}</p>}
   {draft.attachmentId&&<p role="status">File uploaded. You can retry linking it to the proforma.</p>}
   <div className="accounts-actions">
    <button type="submit" disabled={busy||!draft.file}>{busy?'Uploading…':'Attach purchase order'}</button>
    <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
   </div>
 </form>;
}
