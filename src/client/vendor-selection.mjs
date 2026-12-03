export function clientInviteItems(project, decisions) {
  return (project.products || []).filter(item => item.recommended === false || decisions[item.id]?.status === 'Approved');
}

const text = value => String(value ?? '').trim();
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validLink = value => {
  if (!value) return true;
  try {return ['https:','http:'].includes(new URL(value).protocol);} catch {return false;}
};

export function createClientVendorInvitation(project,decisions,details,token,createdAt) {
  const vendor = text(details.vendor), vendorEmail = text(details.vendorEmail).toLowerCase();
  const clientEmail = text(details.clientEmail).toLowerCase(), studioEmail = text(details.studioEmail).toLowerCase();
  const eligible = new Map(clientInviteItems(project,decisions).map(item => [item.id,item]));
  const ids = [...new Set(details.productIds || [])];
  if (!token || !vendor || ![vendorEmail,clientEmail,studioEmail].every(validEmail) || !ids.length || !ids.every(id => eligible.has(id))) {
    throw Error('Choose eligible products and enter the vendor, client and Enlighten email addresses.');
  }
  const items = ids.map(id => {
    const {name,spec,qty} = eligible.get(id);
    const manufacturerLink = text(details.links?.[id]);
    if (!validLink(manufacturerLink)) throw Error('Manufacturer links must start with https:// or http://.');
    return {id,name,spec,qty,manufacturerLink};
  });
  return {token,vendor,vendorEmail,clientEmail,studioEmail,items,createdAt,offers:[]};
}

export function vendorInvitationEmail(project,invitation,url) {
  if (url && !validLink(url)) throw Error('The vendor link must use HTTP or HTTPS.');
  const subject = `Product enquiry – ${project.name}`;
  const body = [
    `Hello ${invitation.vendor},`,
    `Please submit your product options for ${project.name} using this link:`,
    url || '[Paste the hosted vendor invitation link here]',
    '',
    ...invitation.items.map(item => `• ${item.id} · ${item.name} · Qty ${item.qty}${item.manufacturerLink ? ' · '+item.manufacturerLink : ''}`),
    '',
    'Please include the manufacturer, model, quote and technical details for each option.',
    'Please reply all with any questions.',
  ].join('\r\n');
  const cc = [...new Set([invitation.clientEmail,invitation.studioEmail])].filter(Boolean).join(',');
  return `mailto:${encodeURIComponent(invitation.vendorEmail).replace(/%40/g,'@')}?${new URLSearchParams({subject,body,cc}).toString().replace(/\+/g,'%20')}`;
}

export function addVendorSubmission(invitation,input,id,submittedAt) {
  if (!invitation || !id || !invitation.items.some(item => item.id === input.productId)) {
    throw Error('Choose a product included in this invitation.');
  }
  const brand = text(input.brand), model = text(input.model), datasheet = text(input.datasheet);
  const price = Number(input.price);
  if (!brand || !model || !text(input.price) || !Number.isFinite(price) || price < 0 || price > 1e9 || !validLink(datasheet)) {
    throw Error('Enter a manufacturer, model, valid unit price and a valid datasheet link if supplied.');
  }
  const option = {id,productId:input.productId,brand,model,price,datasheet,notes:text(input.notes),submittedAt};
  return {...invitation,offers:[...invitation.offers,option]};
}

export function clientVendorOptions(invitations) {
  return invitations.flatMap(invitation => (invitation.offers || []).map(offer => ({
    ...offer,vendor:invitation.vendor,vendorEmail:invitation.vendorEmail,
  })));
}

export function selectClientOption(selections,options,productId,optionId) {
  if (!options.some(option => option.id === optionId && option.productId === productId)) {
    throw Error('Select an option submitted for this product.');
  }
  return {...selections,[productId]:optionId};
}

export function selectionMatchesIssuedBoq(item,option) {
  return Boolean(option && item && option.productId === item.id && option.vendorEmail?.toLowerCase() === item.vendorEmail?.toLowerCase() &&
    Number(option.price) === Number(item.unitPrice) && (!item.model || option.model === item.model));
}

export function seedClientVendorInvitations(project) {
  return (project.boq?.items || []).map(item => ({
    token:`sample-${item.id}`,vendor:item.vendor,vendorEmail:item.vendorEmail,clientEmail:'client@example.com',studioEmail:'studio@enlighten.example',
    items:[{id:item.id,name:item.name,spec:item.spec,qty:item.quantity}],createdAt:'2026-11-25T08:00:00Z',
    offers:[{id:`sample-offer-${item.id}`,productId:item.id,brand:item.vendor,model:item.model || `MODEL-${item.id}`,price:item.unitPrice,
      datasheet:'',notes:'Sample vendor submission.',submittedAt:'2026-11-27T08:00:00Z'}],
  }));
}
