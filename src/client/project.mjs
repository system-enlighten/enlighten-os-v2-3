export const project = {
  id: 'courtyard',
  number: 'CP-01',
  startDate: '2026-11-16',
  name: 'The Courtyard House',
  location: 'Pune, India',
  stage: 'Lighting design',
  status: 'Ongoing',
  serviceEmail: 'service@enlighten.example',
  image: '/client/courtyard.webp',
  drawings: [
    {id:'A-101', type:'Floor plan', floor:'Ground floor', area:'Living & dining', zone:'Living room', received:'2026-11-16'},
    {id:'A-103', type:'Ceiling plan', floor:'Ground floor', area:'Living & dining', zone:'Dining room', received:'2026-11-19'},
    {id:'A-204', type:'Wall elevation', floor:'First floor', area:'Primary suite', zone:'Bedroom', received:'2026-11-20'},
    {id:'A-301', type:'3D view', floor:'Ground floor', area:'Living & dining', zone:'Living room'},
    {id:'A-205', type:'Furniture plan', floor:'First floor', area:'Primary suite', zone:'Bedroom'},
  ],
  releases: [
    {id:'L-301', drawingId:'A-301', rev:1, format:'PDF', category:'3d', code:'3D view', packages:[], date:'2026-11-28', file:'/client/L-301-R1.pdf'},
    {id:'L-101', drawingId:'A-101', rev:2, format:'PDF', category:'plans', code:'FLR', packages:['Electrical'], date:'2026-11-27', file:'/client/L-101-R2.pdf'},
    {id:'L-101', drawingId:'A-101', rev:1, format:'PDF', category:'plans', code:'FLR', packages:['Electrical'], date:'2026-11-20', file:'/client/L-101-R1.pdf'},
    {id:'L-103', drawingId:'A-103', rev:1, format:'PDF', category:'plans', code:'RCP', packages:['POP','Electrical'], date:'2026-11-26', file:'/client/L-103-R1.pdf'},
    {id:'L-204', drawingId:'A-204', rev:1, format:'PDF', category:'plans', code:'Wall elevation', packages:['Furniture'], date:'2026-11-28', file:'/client/L-204-R1.pdf'},
  ],
  tasks: [
    {id:'layout', drawingId:'A-101', title:'Lighting layout', status:'Completed'},
    {id:'ceiling', drawingId:'A-103', title:'Ceiling lighting coordination', status:'Completed'},
    {id:'elevations', drawingId:'A-204', title:'Wall-light placement', status:'Completed'},
    {id:'scene', drawingId:'A-101', title:'Evening scene development', status:'In progress'},
    {id:'aim', drawingId:'A-103', title:'Dining beam and mounting review', status:'In progress'},
    {id:'furniture', drawingId:'A-205', title:'Furniture lighting coordination', status:'In progress'},
  ],
  dashboard: {
    scope:{wardrobe:true},
    rows:[
      {floor:'Ground floor', zoneCode:'A', area:'Living room', received:['Layout'], work:{Concept:'Completed','Wiring Drawings':'Completed',Documentation:'In-progress'}},
      {floor:'Ground floor', zoneCode:'B', area:'Dining room', received:['FC'], work:{'FC Drawings':'Completed','Wiring Drawings':'In-progress'}},
      {floor:'First floor', zoneCode:'C', area:'Primary suite', received:['Detail'], work:{'Wall Elec Drawings':'Completed','Furniture Drawings':'Pending'}},
    ],
  },
  productAssessment:{status:'Completed',completedAt:'2026-11-29'},
  finalSchedule: {
    revision:1, issued:'2026-11-30', file:'/client/Final-Luminaire-Schedule.pdf',
    items:[
      {id:'DL-01', name:'Recessed adjustable downlight', area:'Ground floor · Living room', spec:'9 W · 2700 K · 24° · CRI 90+', quantity:8, control:'Phase dimming'},
      {id:'LL-02', name:'Concealed linear light', area:'Ground floor · Dining room', spec:'10 W/m · 2700 K · recessed', quantity:'4 m', control:'Dimmable remote driver'},
    ],
  },
  boq: {
    revision:1, issued:'2026-11-30', file:'/client/Final-BOQ.pdf',
    items:[
      {id:'DL-01', name:'Recessed adjustable downlight', area:'Ground floor · Living room', spec:'9 W · 2700 K · 24° · CRI 90+', quantity:8, unit:'pcs', unitPrice:3400, model:'MODEL-DL-01', vendor:'Sample Lighting A', vendorEmail:'orders@lighting-a.example'},
      {id:'LL-02', name:'Concealed linear light', area:'Ground floor · Dining room', spec:'10 W/m · 2700 K · recessed aluminium profile', quantity:4, unit:'m', unitPrice:5200, model:'MODEL-LL-02', vendor:'Sample Lighting B', vendorEmail:'orders@lighting-b.example'},
    ],
  },
  maintenance: {
    asBuiltDrawings:[{name:'As-built lighting and access plan', file:'/client/As-Built-Lighting-Plan.pdf', revision:1, date:'2026-11-30', format:'PDF'}],
    accessPlans:[{name:'Lighting maintenance access plan', file:'/client/Maintenance-Access-Plan.pdf', revision:1}],
  },
  specification: {
    revision:1, issued:'2026-11-30', file:'/client/Specification-Sheet.pdf',
    items:[
      {id:'DL-01', name:'Recessed adjustable downlight', spec:'9 W · 2700 K · 24° · CRI 90+', installation:'Coordinate cut-out and ceiling depth against the approved sample. Confirm driver access.'},
      {id:'LL-02', name:'Concealed linear light', spec:'10 W/m · 2700 K · recessed aluminium profile', installation:'Coordinate the profile recess with the timber detail. Leave access to the remote driver.'},
    ],
  },
  products: [
    {id:'DL-01', name:'Recessed adjustable downlight', location:'Ground floor · Living & dining · Living room', intent:'Focus a warm, controlled beam on the seating area and artwork.', spec:'2700 K · 24° beam · CRI 90+', qty:8, next:'Opens vendor enquiries for the living room downlights.'},
    {id:'LL-02', recommended:false, name:'Concealed linear light', location:'Ground floor · Living & dining · Dining room', intent:'Wash the timber wall with a continuous band of warm light.', spec:'2700 K · Dimmable · Recessed profile', qty:4, next:'Opens vendor enquiries for the dining room linear lighting.'},
  ],
  meetings: [
    {id:'design-review', title:'Lighting concept review', date:'2026-11-27', people:'Client, architect and Enlighten', photo:'/client/courtyard.webp', caption:'Concept visual for the proposed evening scene.', minutes:['Reviewed a soft ambient scene for the living room and a separate circuit for accent lighting.', 'The architect confirmed the majority of the ceiling depths. The dining wall detail will be checked before the next release.'], decisions:['Use a warm 2700 K palette in the living and dining rooms.', 'Keep artwork lighting on its own dimming circuit.'], actions:['Client to review the two recommended products.', 'Architect to send the primary suite furniture plan.'], next:'Enlighten will confirm mockup arrangements after vendor options are reviewed.'},
    {id:'kickoff', title:'Project kickoff', date:'2026-11-16', people:'Client, architect and Enlighten', minutes:['Agreed to start with the ground-floor living and dining spaces.', 'The architect will issue plans by floor and confirm revision numbers on each drawing.'], decisions:['Review design floor by floor.'], actions:['Architect to issue reflected ceiling plans.', 'Enlighten to prepare a lighting concept review.'], next:'Review the lighting concept with the client and architect.'},
  ],
  execution: [
    {productId:'DL-01', name:'Living room downlights', location:'Ground floor · Living room', stage:'Awaiting approval', canProceed:false, detail:'Approve the Technical Table recommendation before seeking quotes.'},
    {productId:'LL-02', name:'Dining concealed lighting', location:'Ground floor · Dining room', stage:'Awaiting approval', canProceed:false, detail:'Review the linear light recommendation and confirm a supplier.'},
    {name:'Cable routes', location:'Ground floor · Living & dining', stage:'Installed', canProceed:true, detail:'Coordinate the electrician’s inspection.'},
    {name:'Dimming controls', location:'Ground floor · Electrical cabinet', stage:'Ordered', canProceed:true, detail:'Confirm delivery and prepare cabinet space.'},
    {name:'Mounting profiles', location:'Ground floor · Dining room', stage:'Delivered', canProceed:true, detail:'Verify quantities against the delivery note.'},
    {name:'Driver enclosures', location:'Ground floor · Service zone', stage:'On site', canProceed:true, detail:'Confirm access for maintenance before fixing.'},
  ],
};

export const process = [
  {title:'Share the drawings', body:'Send floor plans, ceiling plans, wall elevations and furniture drawings for each relevant floor, area and zone. We record and classify the files before opening the related tasks.', action:'See required drawings', page:'dashboard'},
  {title:'Follow design progress', body:'Track open tasks by location and status. Find each drawing release and turnaround time in the register, and meeting minutes and actions below the Project Dashboard.', action:'Open Drawings Register', page:'register'},
  {title:'Review and approve recommendations', body:'We review the lighting design together. Approve each Technical Table recommendation or leave a note requesting a change. Approval opens that item for vendor enquiries.', action:'Review Technical Table', page:'technical'},
  {title:'Send enquiries and compare offers', body:'Choose the items to send to each vendor, create the link, and send the email with yourself and Enlighten copied. Review vendor submissions and make the product selections yourself.', action:'Open Luminaire Schedule', page:'vendors'},
  {title:'Arrange the mockup', body:'Shortlist two or three vendor options for a mockup. Enlighten coordinates the session and records its outcome alongside the meeting minutes.', action:'Open meeting minutes', page:'dashboard/moms'},
];

export function getTasks(data) {
  return data.tasks.map(task => {
    const drawing = data.drawings.find(item => item.id === task.drawingId);
    return {...task, drawing, status: drawing?.received ? task.status : 'Pending'};
  });
}

export function getClientDrawingReleases(data) {
  return (data.releases || [])
    .filter(release => release.format === 'PDF' && release.file && release.date)
    .map(release => ({...release, source:data.drawings.find(drawing => drawing.id === release.drawingId)}))
    .filter(release => release.source)
    .sort((a,b) => b.date.localeCompare(a.date) || Number(b.rev) - Number(a.rev));
}

export function clientPageAvailable(page, access, data) {
  if (page === 'site') return access?.siteExecution === true;
  if (page === 'maintenance' || page === 'as-built') return String(data?.status || '').toLowerCase() === 'completed';
  return true;
}

export function previewWorkspace(search) {
  const mode = new URLSearchParams(search).get('preview');
  return {
    project:mode === 'completed' ? {...project,status:'Completed',stage:'Maintenance',completedAt:'2026-11-30'} : project,
    access:{siteExecution:mode === 'site'},
  };
}

function emailDraft(to,subject,body,cc) {
  const query = new URLSearchParams({subject,body:body.filter(Boolean).join('\r\n')});
  if (cc) query.set('cc',cc);
  return `mailto:${encodeURIComponent(to).replace(/%40/g,'@')}?${query.toString().replace(/\+/g,'%20')}`;
}

export function purchaseOrderDraft(data,item,billing,orderNumber) {
  const price = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(value);
  return emailDraft(item.vendorEmail,`Purchase order ${orderNumber || item.id} – ${data.name}`,[
    `Hello ${item.vendor},`,
    `Please confirm the purchase order for ${data.name} against Final BOQ revision ${data.boq.revision}.`,
    orderNumber && `Purchase order: ${orderNumber}`,
    `Item: ${item.id} · ${item.name}`,
    `Specification: ${item.spec}`,
    `Quantity: ${item.quantity} ${item.unit}`,
    `Unit price: ${price(item.unitPrice)}`,
    `BOQ line total: ${price(item.unitPrice * item.quantity)}`,
    `Bill to: ${billing.name}`,
    `Billing address: ${billing.address}`,
    billing.taxId && `GSTIN / tax ID: ${billing.taxId}`,
    `Billing email: ${billing.email}`,
    billing.delivery && `Delivery address: ${billing.delivery}`,
    'After release, please submit the lead time and confirm that you will provide both half-yearly and yearly maintenance.',
    'Please also confirm taxes, delivery and order acknowledgement.',
  ],billing.email);
}

export function serviceDraft(data,{kind,item,name,email,area,detail,date}) {
  const title = kind === 'mockup' ? 'Lighting mockup request' : 'Lighting service request';
  return emailDraft(data.serviceEmail,`${title} – ${data.name}`,[
    'Hello Enlighten,',
    `Project: ${data.name}`,
    item && `Product: ${item.id} · ${item.name} · ${item.vendor}`,
    area && `Area: ${area}`,
    date && `Preferred date: ${date}`,
    detail && `Details: ${detail}`,
    `From: ${name} (${email})`,
  ],email);
}

export function maintenanceVisits(completedAt,today) {
  const completed = new Date(completedAt || '');
  if (!Number.isFinite(completed.getTime())) return {};
  function next(interval) {
    const year = completed.getUTCFullYear();
    const month = completed.getUTCMonth();
    const day = completed.getUTCDate();
    const todayDate = new Date(today);
    const diff = Math.max(0,(todayDate.getUTCFullYear()-year)*12 + todayDate.getUTCMonth()-month);
    for (let offset = Math.max(interval,Math.floor(diff/interval)*interval);; offset += interval) {
      const lastDay = new Date(Date.UTC(year,month+offset+1,0)).getUTCDate();
      const date = new Date(Date.UTC(year,month+offset,Math.min(day,lastDay))).toISOString().slice(0,10);
      if (date >= today) return date;
    }
  }
  return {cleaning:next(6),review:next(12)};
}

export function turnaround(received, released) {
  if (!received || !released) return '—';
  const days = Math.round((Date.parse(released) - Date.parse(received)) / 86400000);
  return Number.isFinite(days) && days >= 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : '—';
}

