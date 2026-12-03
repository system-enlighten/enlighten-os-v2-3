import React, {useState} from 'react';
import {clientInviteItems, vendorInvitationEmail} from './vendor-selection.mjs';

const inr = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const day = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
const dateLabel = value => value ? day.format(new Date(value)) : '';

export function previewInvitationUrl(token) {
  const url = new URL(window.location.href);
  url.hash = `vendor-response/${encodeURIComponent(token)}`;
  return url.href;
}

function InvitationActions({invitation,project,preview}) {
  const [message,setMessage] = useState('');
  const url = preview ? previewInvitationUrl(invitation.token) : invitation.url;
  let email = '';
  try {if (url) email = vendorInvitationEmail(project,invitation,url.startsWith('file:') ? '' : url);} catch {}
  async function copyLink() {
    try {await navigator.clipboard.writeText(url);setMessage('Link copied.');}
    catch {setMessage('Select and copy the link below.');}
  }
  return <>
    {url && <label className="cp-form">Invitation link<input aria-label={`Invitation link for ${invitation.vendor}`} value={url} readOnly onFocus={e => e.currentTarget.select()}/></label>}
    <div className="cp-button-row">
      {url && <button type="button" className="cp-button secondary" onClick={copyLink}>Copy link</button>}
      {email && <a className="cp-button primary" href={email}>Open email draft</a>}
      {preview && url && <a className="cp-button secondary" href={url} target="_blank" rel="noreferrer">Preview vendor form</a>}
    </div>
    {preview && url?.startsWith('file:') && <p>The offline preview link opens in this browser. Replace the placeholder in the draft with a hosted invitation link before sending.</p>}
    {message && <p role="status">{message}</p>}
  </>;
}

export function ClientVendorInvitations({project,decisions,invitations,onCreate,preview,loadingError}) {
  const [selected,setSelected] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [created,setCreated] = useState('');
  const available = clientInviteItems(project,decisions);
  async function create(event) {
    event.preventDefault();
    if (busy || !onCreate) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const productIds = available.filter(item => selected.includes(item.id)).map(item => item.id);
    const links = Object.fromEntries(productIds.map(id => [id,data[`link-${id}`]]));
    setBusy(true);setError('');
    try {const invitation = await onCreate({...data,productIds,links});setCreated(invitation.token);}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  return <>
    <section className="cp-card">
      <form className="cp-form" onSubmit={create}>
        <h2>Create a vendor link</h2>
        <p>Select the products this vendor should quote. You’ll send the invitation from your email app.</p>
        {!onCreate && <p>Vendor invitations will be available when the project is connected.</p>}
        <fieldset><legend>Products to include</legend>
          {available.map(item => <div key={item.id} className="cp-pick">
            <label className="cp-inline"><input type="checkbox" checked={selected.includes(item.id)} onChange={e => setSelected(e.target.checked ? [...selected,item.id] : selected.filter(id => id !== item.id))}/>{item.id} · {item.name}</label>
            {selected.includes(item.id) && <label>Manufacturer link for {item.id} (optional)<input type="url" name={`link-${item.id}`} placeholder="https://"/></label>}
          </div>)}
          {!available.length && <p>Review the recommendations to open products for enquiries.</p>}
        </fieldset>
        <div className="cp-fields cp-contact-fields"><label>Vendor name<input name="vendor" required maxLength={120}/></label><label>Vendor email<input name="vendorEmail" type="email" required maxLength={150}/></label>
          <label>Your email · CC<input name="clientEmail" type="email" required maxLength={150}/></label><label>Enlighten email · CC<input name="studioEmail" type="email" required maxLength={150}/></label></div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="cp-button primary" disabled={busy || !onCreate || !selected.length}>{busy ? 'Creating…' : 'Create link'}</button>
      </form>
      {created && invitations.find(item => item.token === created) && <div className="cp-created-invite" role="status">
        <h3>Invitation link created</h3><InvitationActions invitation={invitations.find(item => item.token === created)} project={project} preview={preview}/>
      </div>}
    </section>
    <section className="cp-card"><div className="cp-section-title"><h2>Vendor invitations &amp; submissions</h2><a className="cp-button secondary" href="#assessment">Review submissions</a></div>
      {loadingError && <p role="alert">{loadingError}</p>}
      {!invitations.length && <p>No vendor invitations yet.</p>}
      <div className="cp-order-list">{invitations.map(invitation => <details key={invitation.token} open={invitation.token === created ? false : undefined}>
        <summary>{invitation.vendor} · {invitation.offers.length ? `${invitation.offers.length} option(s) submitted` : 'Awaiting submission'}</summary>
        <p>{invitation.items.map(item => item.id).join(' · ')}</p>
        <InvitationActions invitation={invitation} project={project} preview={preview}/>
      </details>)}</div>
    </section>
  </>;
}

export function ClientProductSelection({project,options,selections,onSelect,onShortlist}) {
  const [itemId,setItemId] = useState('');
  const [checked,setChecked] = useState([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const items = project.products || [];
  const item = items.find(row => row.id === itemId) || items[0];
  const visible = options.filter(option => option.productId === item?.id);
  const selected = visible.find(option => option.id === selections[item?.id]);
  const shortlisted = visible.filter(option => checked.includes(option.id));
  const distinct = new Set(shortlisted.map(option => option.vendorEmail));
  async function choose(option) {
    if (busy || !onSelect) return;
    setBusy(true);setError('');
    try {await onSelect(item.id,option.id);}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  return <section className="cp-card">
    <div className="cp-section-title"><h2>Vendor submissions</h2>{items.length > 0 && <label>Product <select value={item?.id || ''} onChange={e => {setItemId(e.target.value);setChecked([]);setError('');}}>{items.map(row => <option key={row.id} value={row.id}>{row.id} · {row.name}</option>)}</select></label>}</div>
    <p>Compare the submitted options and select one for each product.</p>
    <p role="status">{selected ? `Your selection: ${selected.vendor} · ${selected.brand} ${selected.model}` : 'No option selected for this product.'}</p>
    {!visible.length && <p>No vendor options have been submitted for this product yet.</p>}
    {!!visible.length && <div className="cp-table-wrap" role="region" aria-label="Vendor submissions" tabIndex={0}><table aria-label="Vendor submissions">
      <thead><tr><th scope="col">Vendor</th><th scope="col">Product option</th><th scope="col">Unit quote</th><th scope="col">Details</th><th scope="col">Mockup</th><th scope="col">Client selection</th></tr></thead>
      <tbody>{visible.map(option => <tr key={option.id}>
        <th scope="row">{option.vendor}<small>{dateLabel(option.submittedAt)}</small></th><td>{option.brand} · {option.model}</td><td>{inr.format(option.price)}</td>
        <td>{option.notes || '—'}{option.datasheet && /^https?:\/\//i.test(option.datasheet) && <div><a href={option.datasheet} target="_blank" rel="noreferrer">Datasheet</a></div>}</td>
        <td><input type="checkbox" aria-label={`Shortlist ${option.vendor} ${option.model}`} checked={checked.includes(option.id)} onChange={e => setChecked(e.target.checked ? [...checked,option.id] : checked.filter(id => id !== option.id))}/></td>
        <td><button className="cp-button secondary" type="button" disabled={busy || !onSelect || selected?.id === option.id} onClick={() => choose(option)}>{selected?.id === option.id ? 'Selected' : 'Select option'}<span className="cp-sr"> {option.vendor} {option.model}</span></button></td>
      </tr>)}</tbody>
    </table></div>}
    {error && <p role="alert">{error}</p>}
    {onShortlist && <div className="cp-button-row"><button className="cp-button secondary" type="button" disabled={distinct.size < 2 || distinct.size > 3 || distinct.size !== shortlisted.length} onClick={() => onShortlist({productId:item.id,vendors:shortlisted.map(row => row.vendor)})}>Save mockup shortlist</button></div>}
  </section>;
}

export function VendorSubmissionForm({projectName,invitation,onSubmit,preview}) {
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (busy || !onSubmit) return;
    const form = event.currentTarget;
    setBusy(true);setError('');setNotice('');
    try {await onSubmit(Object.fromEntries(new FormData(form)));form.reset();setNotice('Option submitted for client review.');}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  return <div className="cp-shell cp-vendor-submit"><main className="cp-main">
    <header className="cp-page-heading"><h1>Submit a product option</h1><p>{projectName}{invitation ? ` · ${invitation.vendor}` : ''}</p></header>
    {!invitation ? <p>This invitation is unavailable in this browser.</p> : <form className="cp-card cp-form" onSubmit={submit}>
      {preview && <p>Sample invitation. The client can review these submissions in this browser.</p>}
      <label>Product<select name="productId" required defaultValue=""><option value="" disabled>Select an invited product</option>{invitation.items.map(item => <option key={item.id} value={item.id}>{item.id} · {item.name} · Qty {item.qty}</option>)}</select></label>
      <details><summary>Invited product requirements</summary>{invitation.items.map(item => <p key={item.id}>{item.id} · {item.spec}{item.manufacturerLink && /^https?:\/\//i.test(item.manufacturerLink) && <> · <a href={item.manufacturerLink} target="_blank" rel="noreferrer">Manufacturer link</a></>}</p>)}</details>
      <div className="cp-fields cp-contact-fields"><label>Manufacturer<input name="brand" required maxLength={120}/></label><label>Model / article<input name="model" required maxLength={120}/></label></div>
      <div className="cp-fields cp-contact-fields"><label>Unit price (INR)<input name="price" type="number" min="0" max="1000000000" step="0.01" required/></label><label>Datasheet URL<input type="url" name="datasheet"/></label></div>
      <label>Technical and commercial notes<textarea name="notes" rows={3} maxLength={600}/></label>
      {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      <button type="submit" className="cp-button primary" disabled={busy || !onSubmit}>Submit option</button>
    </form>}
  </main></div>;
}
