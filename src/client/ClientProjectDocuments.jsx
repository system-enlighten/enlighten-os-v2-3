import React, {createContext,useContext,useState} from 'react';
import {ArrowDownToLine} from 'lucide-react';
import {maintenanceVisits, serviceDraft} from './project.mjs';

export const ClientPdfRequest = createContext(null);

export async function downloadIssuedDrawing(request,issueId,name) {
  const maximum = 100 * 1024 * 1024;
  const parts = [];
  let offset = 0;
  let total,mimeType;
  do {
    const chunk = await request('getClientPortalPdfChunk',{issueId,offset},'POST',90000);
    if (!Number.isSafeInteger(chunk.total)||chunk.total<1||chunk.total>maximum||
      (total!==undefined&&chunk.total!==total)||chunk.offset!==offset||
      !Number.isSafeInteger(chunk.nextOffset)||chunk.nextOffset<=offset||chunk.nextOffset>chunk.total) throw Error('The drawing changed during download. Please retry.');
    const bytes=Uint8Array.from(atob(chunk.data),character=>character.charCodeAt(0));
    if (bytes.length!==chunk.nextOffset-offset) throw Error('The drawing could not be downloaded completely. Please retry.');
    total=chunk.total;mimeType=chunk.mimeType;offset=chunk.nextOffset;parts.push(bytes);
  } while (offset<total);
  const url=URL.createObjectURL(new Blob(parts,{type:mimeType||'application/octet-stream'}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function PdfDownload({file,name,label,format='PDF'}) {
  const request=useContext(ClientPdfRequest);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const caption=<><ArrowDownToLine size={15}/> {busy?'Downloading…':'Download '+format}<span className="cp-sr"> {label}</span></>;
  if (!file.startsWith('portal-pdf:')) return <a className="cp-button secondary" href={file} download={name}>{caption}</a>;
  return <><button className="cp-button secondary" type="button" disabled={busy||!request} onClick={async()=>{
    setBusy(true);setError('');
    try {await downloadIssuedDrawing(request,file.slice('portal-pdf:'.length),name);}
    catch(error) {setError(error.message);}
    finally {setBusy(false);}
  }}>{caption}</button>{error&&<p role="alert">{error}</p>}</>;
}

export function ReleasedTechnicalDocument({kind, project, formatDate, DataTable, Empty}) {
  const schedule = kind === 'finalSchedule';
  const title = schedule ? 'Final Luminaire Schedule' : 'Specification Sheet';
  const document = project[kind];
  return <section className="cp-card">
    <div className="cp-section-title"><div><h2>{title}</h2>{document?.issued && <p>Rev {document.revision} · Issued {formatDate(document.issued)}</p>}</div>
      {document?.file && <PdfDownload file={document.file} name={`${title}.pdf`} label={title}/>}</div>
    {document?.issued && !document.items?.length ? null : document?.issued ? <DataTable title={title} columns={schedule ? ['Fitting','Area','Specification','Control','Quantity'] : ['Fitting','Specification','Installation']}>
      {(document.items || []).map(item => <tr key={item.id}><th scope="row">{item.id}<small>{item.name}</small></th>
        {schedule ? <><td>{item.area}</td><td>{item.spec}</td><td>{item.control}</td><td>{item.quantity}</td></> : <><td>{item.spec}</td><td>{item.installation}</td></>}
      </tr>)}
    </DataTable> : <Empty>Enlighten will share this document here after release.</Empty>}
  </section>;
}

const rupees = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});

export function BillOfQuantities({project,formatDate,onAction,Empty,orders,blockers,canRelease,canReleaseItem,selectedOption}) {
  const [vendor,setVendor] = useState('');
  const boq = project.boq;
  if (!boq?.issued) return <section className="cp-card"><h2>Final BOQ</h2><Empty>Enlighten will share the final BOQ here after release.</Empty></section>;
  const vendors = [...new Set(boq.items.map(item => item.vendor))].filter(Boolean).sort();
  const items = boq.items.filter(item => !vendor || item.vendor === vendor);
  const total = items.reduce((sum,item) => sum + item.quantity * item.unitPrice,0);
  return <section className="cp-card cp-boq">
    <div className="cp-section-title"><div><h2>Final BOQ</h2><p>Rev {boq.revision} · Issued {formatDate(boq.issued)}</p></div>{boq.file && <PdfDownload file={boq.file} name="Final BOQ.pdf" label="Final BOQ"/>}</div>
    {!!blockers.length && <p>Before releasing a PO: {blockers.join(' · ')}.</p>}
    <div className="cp-filters"><label>Vendor<select value={vendor} onChange={event => setVendor(event.target.value)}><option value="">All vendors</option>{vendors.map(name => <option key={name}>{name}</option>)}</select></label></div>
    {items.map(item => {
      const released = orders.some(order => order.item.id === item.id && order.boqRevision === boq.revision);
      const choice = selectedOption(item);
      const matches = canReleaseItem(item);
      return <article className="cp-boq-item" key={item.id}>
      <header><h3>{item.id} · {item.name}</h3><span>{item.vendor}</span></header>
      <div className="cp-boq-line"><div><strong>{item.area}</strong><p>{item.spec}</p></div>
        <dl><div><dt>Quantity</dt><dd>{item.quantity} {item.unit}</dd></div><div><dt>Unit price</dt><dd>{rupees.format(item.unitPrice)}</dd></div><div><dt>Total</dt><dd>{rupees.format(item.quantity * item.unitPrice)}</dd></div></dl></div>
      {!released && !matches && <p className="cp-boq-selection">{choice ? 'Your selection differs from this issued BOQ. Wait for a matching revision before releasing the PO.' : 'Select a vendor option in Product Assessment before releasing this PO.'} <a href="#assessment">Review submissions</a></p>}
      <div className="cp-button-row"><button type="button" className="cp-button secondary" disabled={!project.serviceEmail} onClick={() => onAction('mockup',item)}>Arrange mockup<span className="cp-sr"> for {item.id}</span></button>
        <button type="button" className="cp-button primary" disabled={!canRelease || !item.vendorEmail || blockers.length > 0 || released || !matches} onClick={() => onAction('purchase',item)}>{released ? 'PO released' : 'Release PO'}<span className="cp-sr"> for {item.id}</span></button></div>
    </article>;})}
    {!items.length && <Empty>{boq.items.length?'No released products for this vendor.':'Download the issued BOQ to view the product lines.'}</Empty>}
    {!!items.length && <p className="cp-boq-total"><strong>{vendor ? 'Vendor subtotal' : 'BOQ subtotal'} · {rupees.format(total)}</strong></p>}
  </section>;
}

function ContactFields() {
  return <div className="cp-fields cp-contact-fields">
    <label>Your name<input name="name" required maxLength={120}/></label>
    <label>Your email<input type="email" name="email" required maxLength={150}/></label>
  </div>;
}

export function BoqAction({item,onClose,project,Modal}) {
  const [draft,setDraft] = useState('');
  function compose(event) {
    event.preventDefault();
    const data = Object.fromEntries([...new FormData(event.currentTarget)].map(([key,value]) => [key,value.trim()]));
    if (data.name) setDraft(serviceDraft(project,{...data,item,kind:'mockup'}));
  }
  return <Modal title="Arrange mockup" onClose={onClose}>
    <p>{item.id} · {item.name} · {item.vendor}</p>
    <form className="cp-form" onSubmit={compose} onChange={() => setDraft('')}>
      <ContactFields/><label>Preferred date<input type="date" name="date"/></label>
      <label>Notes<textarea name="detail" rows={2} maxLength={400}/></label>
      <div className="cp-button-row"><button className="cp-button primary">Compose email</button>{draft && <a href={draft} className="cp-button secondary">Open email draft</a>}</div>
      {draft && <p role="status">Review and send the draft from your email app.</p>}
    </form>
  </Modal>;
}

function ServiceRequest({project}) {
  const [draft,setDraft] = useState('');
  return <form className="cp-form" onChange={() => setDraft('')} onSubmit={event => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([key,value]) => [key,value.trim()]));
    if (values.name && values.detail) setDraft(serviceDraft(project,values));
  }}>
    <h2>Service request</h2>
    <ContactFields/>
    <div className="cp-fields cp-contact-fields"><label>Area or room<input name="area" maxLength={120}/></label><label>Preferred date<input type="date" name="date"/></label></div>
    <label>What needs attention?<textarea name="detail" required rows={3} maxLength={600}/></label>
    <div className="cp-button-row"><button className="cp-button primary" disabled={!project.serviceEmail}>Compose service request</button>{draft && <a className="cp-button secondary" href={draft}>Open email draft</a>}</div>
    {draft && <p role="status">Review and send the request from your email app.</p>}
  </form>;
}

export function Maintenance({project,formatDate,Header,Empty}) {
  const parts = new Intl.DateTimeFormat('en',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'}).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map(part => [part.type,part.value]));
  const today = [dateParts.year,dateParts.month,dateParts.day].join('-');
  const visits = maintenanceVisits(project.completedAt,today);
  const plans = project.maintenance?.accessPlans || [];
  return <><Header title="Maintenance"/>
    <section className="cp-card"><h2>Maintenance instructions</h2>
      <div className="cp-maintenance-visits">
        <article><h3>Half-yearly cleaning and maintenance</h3>{visits.cleaning && <p><strong>Next due</strong> · {formatDate(visits.cleaning)}</p>}
          <p>The vendor maintenance team cleans fittings and diffusers, checks for loose or damaged parts, and makes a quick room-by-room check of the house lighting.</p></article>
        <article><h3>Yearly lighting designer visit</h3>{visits.review && <p><strong>Next due</strong> · {formatDate(visits.review)}</p>}
          <p>Vendors provide yearly maintenance. Enlighten’s lighting designer reviews the full house, checks aiming, dimming and scenes, and records any adjustments or replacements needed.</p></article>
      </div>
      <p><strong>Annual maintenance contract (AMC)</strong> · A minimum annual fee applies. {project.maintenance?.minimumAmcFee != null ? rupees.format(project.maintenance.minimumAmcFee) : 'Enlighten will confirm the minimum fee for this project.'}</p>
      <p>Switch off fittings and let them cool before wiping accessible surfaces. Use a soft dry cloth. Ask the maintenance team to open fittings or access drivers.</p>
    </section>
    <section className="cp-card"><h2>Access plans</h2>
      {plans.length ? <ul className="cp-access-plans">{plans.map(plan => <li key={plan.name}><span>{plan.name} · Rev {plan.revision}</span><PdfDownload file={plan.file} name={`${plan.name}.pdf`} label={plan.name}/></li>)}</ul> : <Empty>No access plans have been issued.</Empty>}
    </section>
    <section className="cp-card"><ServiceRequest project={project}/></section>
  </>;
}

export function AsBuiltDrawings({project,Header,Empty,formatDate}) {
  const drawings = (project.maintenance?.asBuiltDrawings || []).filter(drawing => drawing.format === 'PDF' && drawing.file && drawing.date);
  return <><Header title="As-built Drawings"/><section className="cp-card">
    {drawings.length ? <ul className="cp-access-plans">{drawings.map(drawing => <li key={drawing.file}>
      <span>{drawing.name} · Rev {drawing.revision} · {formatDate(drawing.date)}</span>
      <PdfDownload file={drawing.file} name={`${drawing.name}.pdf`} label={drawing.name}/>
    </li>)}</ul> : <Empty>Enlighten will share the as-built drawings here after release.</Empty>}
  </section></>;
}
