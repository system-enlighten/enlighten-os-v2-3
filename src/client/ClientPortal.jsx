import React, {createContext, useContext, useEffect, useRef, useState} from 'react';
import {ArrowDownToLine, Building2, CalendarDays, Check, ClipboardList, FileStack, Home, Layers3, Lightbulb, MessageSquare, Route, X} from 'lucide-react';
import {project as sampleProject, process, getTasks, getClientDrawingReleases, clientPageAvailable} from './project.mjs';
import {DashboardMatrixHeader, SHEET_DASHBOARD_WORK, sheetDashboardTone} from '../ProjectDashboardMatrix.jsx';
import {AsBuiltDrawings, BillOfQuantities, BoqAction, ClientPdfRequest, Maintenance, PdfDownload, ReleasedTechnicalDocument} from './ClientProjectDocuments.jsx';
import {buildDrawingRegister, ReceivedSentRegister} from '../ReceivedSentRegister.jsx';
import ClientStudioSheets from './ClientStudioSheets.jsx';
import {createPreviewOrder, recordVendorLeadTime, purchaseOrderBlockers} from './purchase-orders.mjs';
import {PurchaseOrders, ReleasePurchaseOrder, VendorOrderResponse} from './ClientPurchaseOrders.jsx';
import {ClientProductSelection, ClientVendorInvitations, VendorSubmissionForm} from './ClientVendorSelections.jsx';
import {addVendorSubmission, clientVendorOptions, createClientVendorInvitation, seedClientVendorInvitations, selectClientOption, selectionMatchesIssuedBoq} from './vendor-selection.mjs';
import WorkspaceTitleBlock from '../WorkspaceTitleBlock.jsx';
import '../StudioThemeTokens.css';
import './client.css';

const pages = [
  ['home','Project Home',Home], ['process','How We Work',Route], ['dashboard','Project Dashboard',Layers3],
  ['drawings','Drawings',FileStack], ['register','Drawing Register',FileStack], ['downloads','Drawing Downloads',ArrowDownToLine],
  ['technical','Technical Table',Lightbulb],
  ['vendors','Luminaire Schedule Design',ClipboardList], ['assessment','Product Assessment',ClipboardList],
  ['final-schedule','Final Luminaire Schedule',ClipboardList], ['specification','Specification Sheet',FileStack], ['boq','Final BOQ',ClipboardList],
  ['site','Site Execution Sheet',Building2], ['as-built','As-built Drawings',FileStack], ['maintenance','Maintenance',CalendarDays],
];
const navGroups = [
  ['Project', ['dashboard']],
  ['Drawings', ['drawings']],
  ['Lighting', ['technical','final-schedule','site']],
  ['Handover', ['as-built','maintenance']],
];
const technicalPages = ['technical','vendors','assessment'];
const finalPages = ['final-schedule','specification','boq'];
const ClientProject = createContext(sampleProject);
const taskStates = ['Completed','In progress','Pending'];
const saveKey = 'enlighten.client-preview.courtyard.v1';

function initialState(key) {
  try {return JSON.parse(localStorage.getItem(key)) || {};} catch {return {};}
}
function currentPage(access,project,defaultPage) {
  const hash = window.location.hash.slice(1).split("/")[0] || defaultPage;
  if (hash === 'diary') return 'dashboard';
  if (!clientPageAvailable(hash,access,project)) return 'dashboard';
  return pages.some(([id]) => id === hash) ? hash : 'home';
}
function formatDate(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date));
}
function Badge({children,tone=''}) {
  return <span className={`cp-badge ${tone}`}>{children}</span>;
}
function Link({page, children, variant='secondary'}) {
  return <a className={`cp-button ${variant}`} href={`#${page}`}>{children}</a>;
}
function Header({title, children}) {
  return <header className="cp-page-heading"><h1>{title}</h1>{children && <p>{children}</p>}</header>;
}
function Empty({children}) {return <p className="cp-empty">{children}</p>;}
function Scope({drawing}) {return <span>{[drawing?.floor,drawing?.area,drawing?.zone].filter(Boolean).join(' · ')}</span>;}
function List({items}) {return <ul className="cp-list">{items.map(item => <li key={item}>{item}</li>)}</ul>;}
function DataTable({title,columns,children}) {
  return <div className="cp-table-wrap" tabIndex={0} role="region" aria-label={title}><table><caption className="cp-sr">{title}</caption><thead><tr>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function Modal({title, children, onClose}) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} className="cp-dialog" aria-labelledby="cp-dialog-title" onCancel={event => {event.preventDefault(); onClose();}}>
    <div className="cp-dialog-title"><h2 id="cp-dialog-title">{title}</h2><button className="cp-icon" type="button" onClick={onClose} aria-label="Close"><X size={20}/></button></div>
    {children}
  </dialog>;
}

function Progress({tasks}) {
  const totals = taskStates.map(status => tasks.filter(task => task.status === status).length);
  const percent = Math.round(totals[0] / Math.max(tasks.length,1) * 100);
  return <section className="cp-card cp-progress"><h2>Project progress</h2>
    <div className="cp-progress-total"><strong>{percent}%</strong><span>{totals[0]} of {tasks.length} tasks complete</span></div>
    <div className="cp-progress-bar" aria-hidden="true">{totals.map((n,index) => <span key={taskStates[index]} style={{flexGrow:n}}/>)}</div>
    <ul>{taskStates.map((status,index) => <li key={status}><i aria-hidden="true"/>{status}<b>{totals[index]}</b></li>)}</ul>
    <Link page="dashboard">View project dashboard</Link>
  </section>;
}
function HomePage({tasks, decisions, onCaseStudy, preview}) {
  const project = useContext(ClientProject);
  const openProducts = project.products.filter(item => item.recommended !== false && !decisions[item.id]);
  const approved = project.products.filter(item => decisions[item.id]?.status === 'Approved');
  const revisions = project.products.filter(item => decisions[item.id]?.status === 'Revision requested');
  return <>
    <header className="cp-page-heading cp-project-heading">
      <div><p className="cp-eyebrow">enLIGHTen / Client desk</p><h1>{project.name}</h1><p>{[project.location,project.stage].filter(Boolean).join(' · ')}</p></div>
      <Link page="process">How we work</Link>
    </header>
    <div className="cp-home-grid">
      <section className="cp-card cp-decisions"><div className="cp-section-title"><h2>Decisions required</h2><Badge tone="amber">{openProducts.length} awaiting review</Badge></div>
        {openProducts.length ? openProducts.map(item => <article className="cp-decision" key={item.id}>
          <span className="cp-decision-icon"><Lightbulb size={20}/></span>
          <div><small>{item.location}</small><h3>{item.name}</h3><p>{item.next}</p></div>
          <a className="cp-button secondary" href={`#technical/${item.id}`}>Review<span className="cp-sr"> {item.name}</span></a>
        </article>) : <Empty>Your recommendations are up to date.</Empty>}
      </section>
      <Progress tasks={tasks}/>
    </div>
    <div className="cp-home-grid cp-home-bottom">
      <section className="cp-card"><h2>Next steps</h2>
        <ul className="cp-steps">
          {openProducts.length > 0 && <li><span>With you</span><a href="#technical">Review the {openProducts.length} lighting recommendations</a></li>}
          {approved.length > 0 && <li><span>With you</span><a href="#vendors">Prepare enquiries for approved products</a></li>}
          {revisions.length > 0 && <li><span>With Enlighten</span><a href="#technical">Review the requested changes</a></li>}
          {preview&&<li><span>With your architect</span><a href="#dashboard">Share the primary suite furniture plan</a></li>}
          {project.meetings.length>0&&<li><span>Latest meeting</span><a href="#dashboard/moms">Read {project.meetings[0].title}</a></li>}
        </ul>
      </section>
      {preview&&project.image&&<section className="cp-card cp-case-study"><h2>Case study</h2>
        <img src={project.image} alt="Concept rendering showing concealed lighting on stone and timber"/>
        <p>A quieter evening scene</p>
        <button className="cp-button secondary" onClick={onCaseStudy}>Open case study</button>
      </section>}
    </div>
  </>;
}

function ProcessPage({access}) {
  return <><Header title="How we work">From your first drawings to the mockup and site installation.</Header><ol className="cp-process">{process.map(step =>
    <li className="cp-card" key={step.title}><h2>{step.title}</h2><p>{step.body}</p><Link page={step.page}>{step.action}</Link></li>
  )}{clientPageAvailable('site',access) && <li className="cp-card"><h2>Track site execution</h2><p>Follow orders, deliveries and installation.</p><Link page="site">Open Site Execution Sheet</Link></li>}</ol></>;
}

function ScopeFilters({scope,setScope}) {
  const project = useContext(ClientProject);
  const floors = [...new Set(project.drawings.map(item => item.floor))];
  const areas = [...new Set(project.drawings.filter(item => !scope.floor || item.floor === scope.floor).map(item => item.area))];
  const zones = [...new Set(project.drawings.filter(item => matches(item,{...scope,zone:''})).map(item => item.zone))];
  return <div className="cp-filters">
    <label>Floor<select value={scope.floor} onChange={e => setScope({floor:e.target.value,area:'',zone:''})}><option value="">All floors</option>{floors.map(floor => <option key={floor}>{floor}</option>)}</select></label>
    <label>Area<select value={scope.area} onChange={e => setScope({...scope,area:e.target.value,zone:''})}><option value="">All areas</option>{areas.map(area => <option key={area}>{area}</option>)}</select></label>
    <label>Zone<select value={scope.zone} onChange={e => setScope({...scope,zone:e.target.value})}><option value="">All zones</option>{zones.map(zone => <option key={zone}>{zone}</option>)}</select></label>
  </div>;
}
function matches(item, scope) {return Object.entries(scope).every(([key,value]) => !value || item?.[key] === value);}
function useScope() {return useState({floor:'',area:'',zone:''});}

const receivedLabels = ['Layout','FC','Detail','3D'];
const matrixCell = {padding:'4px 6px',border:'1px solid #d8d0c2',fontSize:12,lineHeight:1.25};
const matrixHead = {...matrixCell,background:'#d2cdc1',fontFamily:"'IBM Plex Mono',monospace",fontWeight:700,textAlign:'center',height:52};
const matrixDivider = '2px solid #b8b5ac';

function Dashboard({mockups}) {
  const project = useContext(ClientProject);
  const workColumns = SHEET_DASHBOARD_WORK.filter(def => !def.scopeKey || project.dashboard?.scope?.[def.scopeKey] === true);
  const rows = project.dashboard?.rows || [];
  return <><Header title="Project Dashboard"/>
    <section className="cp-project-matrix">
      <dl className="cp-project-summary"><div><dt>Project {project.number}</dt><dd>{project.name}</dd></div><div><dt>Start date</dt><dd>{formatDate(project.startDate)}</dd></div></dl>
      <div className="cp-table-wrap" role="region" aria-label="Project design matrix" tabIndex={0}>
        <table className="studio-design-matrix" aria-label="Project design matrix">
          <colgroup><col style={{width:92}}/><col style={{width:42}}/><col style={{width:152}}/>{receivedLabels.map(label => <col key={label} style={{width:58}}/>)}{workColumns.map(({label}) => <col key={label} style={{width:112}}/>)}</colgroup>
          <DashboardMatrixHeader cell={matrixCell} head={matrixHead} headerDivider={matrixDivider} receivedLabels={receivedLabels} workColumns={workColumns}/>
          <tbody>{rows.map(row => <tr key={JSON.stringify([row.floor,row.zoneCode,row.area])}>
            <td style={matrixCell}>{row.floor}</td><td style={matrixCell}>{row.zoneCode}</td><th style={matrixCell} scope="row">{row.area}</th>
            {receivedLabels.map(label => <td className="cp-received-cell" key={label} style={matrixCell}>{row.received?.includes(label) ? <Check size={16} aria-label="Received"/> : '—'}</td>)}
            {workColumns.map(({label}) => {
              const status = row.work?.[label];
              const tone = sheetDashboardTone(status);
              return <td key={label} style={{...matrixCell,background:tone.bg,color:tone.fg}}>{status || '—'}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      {!rows.length && <Empty>No dashboard rows have been shared for this project.</Empty>}
    </section>
    <section id="moms" className="cp-dashboard-moms"><h2>Minutes of meeting</h2><MeetingRecords mockups={mockups}/></section>
  </>;
}

const drawingCategories = [['3d','3Ds'],['plans','Plans']];
const drawingPackages = ['POP','Electrical','Furniture','Kitchen','Stone'];
const planOrder = new Map(['ZONES','RCP','FLR','CIR'].map((code,index) => [code,index]));

function Drawings({showRegister = false}) {
  const project = useContext(ClientProject);
  const [scope,setScope] = useScope();
  const [category,setCategory] = useState('plans');
  const [pkg,setPackage] = useState('');
  const [query,setQuery] = useState('');
  const releases = getClientDrawingReleases(project);
  const visible = releases.filter(item => matches(item.source,scope) && item.category === category && (!pkg || item.packages?.includes(pkg)));
  const revisions = [...new Set(visible.map(item => item.rev))].sort((a,b) => Number(a)-Number(b) || String(a).localeCompare(String(b),undefined,{numeric:true}));
  const rows = new Map();
  for (const item of visible) {
    const key = JSON.stringify([item.id,item.drawingId]);
    if (!rows.has(key)) rows.set(key,{item,releases:new Map()});
    const entries = rows.get(key).releases;
    if (!entries.has(item.rev)) entries.set(item.rev,item);
  }
  const drawingRows = [...rows.values()].sort((a,b) => (planOrder.get(a.item.code) ?? 99)-(planOrder.get(b.item.code) ?? 99) || a.item.id.localeCompare(b.item.id));
  return <><Header title="Drawings"/>
    <nav className="cp-drawing-views" aria-label="Drawing views"><a href="#drawings" aria-current={!showRegister ? 'page' : undefined}>Published drawings</a><a href="#register" aria-current={showRegister ? 'page' : undefined}>Register</a></nav>
    {!showRegister && <div className="cp-drawing-views" role="group" aria-label="Drawing category">{drawingCategories.map(([id,label]) => <button key={id} type="button" aria-pressed={category === id} onClick={() => {setCategory(id);setPackage('');}}>{label}</button>)}</div>}
    {!showRegister && <ScopeFilters scope={scope} setScope={setScope}/>}
    {!showRegister && <section className="cp-card cp-release-sheet">
      <h2>{drawingCategories.find(([id]) => category === id)?.[1]}</h2>
      {!!visible.length && <div className="cp-table-wrap" role="region" aria-label="Published drawing revisions" tabIndex={0}>
        <table className="cp-revision-table" aria-label="Published drawing revisions">
          <thead><tr><th rowSpan={2} scope="col">Drawing</th>{revisions.map(rev => <th key={rev} scope="col">Rev {rev}</th>)}</tr><tr>{revisions.map(rev => <th key={rev} scope="col">PDF</th>)}</tr></thead>
          <tbody>{drawingRows.map(({item,releases:byRevision}) => <tr key={JSON.stringify([item.id,item.drawingId])}>
            <th scope="row">{item.code || item.source.type}<small>{item.name||item.id} · <Scope drawing={item.source}/></small></th>
            {revisions.map(rev => {
              const file = byRevision.get(rev);
              return <td key={rev}>{file ? <><small>Published {formatDate(file.date)}</small><PdfDownload file={file.file} name={file.name||`${file.id}-R${rev}.pdf`} label={`${file.code||file.id} revision ${rev}`}/></> : '—'}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>}
      {!visible.length && <Empty>No published PDFs match this view.</Empty>}
      {category === 'plans' && <div className="cp-packages" role="group" aria-label="Contractor packages"><h3>Contractor packages</h3><div className="cp-button-row">
        {['',...drawingPackages].map(name => <button type="button" key={name} className="cp-button secondary" aria-pressed={pkg === name} onClick={() => setPackage(name)}>{name ? `${name} contractor` : 'All drawings'}</button>)}
      </div></div>}
    </section>}
    {showRegister && <DrawingRegister project={project} query={query} setQuery={setQuery}/>}
  </>;
}

function DrawingRegister({project,query,setQuery}) {
  const releases = getClientDrawingReleases(project);
  const pdfs = new Map(releases.map(release => [`${release.id}-R${release.rev}.pdf`,release.file]));
  const fixture = {
    drawings:project.drawings.filter(row => row.received).map(row => ({
      drawingId:row.id, projectId:project.id, fileName:row.fileName || `${row.id}.pdf`,
      drawingType:row.type, floor:row.floor, area:row.zone, receivedSentDate:row.received, revisionNo:row.rev ?? 0,
    })),
    files:releases.map(row => ({
      fileId:`${row.id}-R${row.rev}`, sourceDrawingId:row.drawingId, projectId:project.id, direction:'Sent',
      fileName:`${row.id}-R${row.rev}.pdf`, drawingType:row.code || row.source.type,
      floor:row.source.floor, area:row.source.zone, receivedSentDate:row.date, revisionNo:row.rev,
    })),
  };
  const all = buildDrawingRegister(project,project.drawingRegister || fixture).map(group => ({...group,project}));
  const filter = query.trim().toLowerCase();
  const filtered = all.filter(group => [group.received,...group.sent].filter(Boolean).some(row =>
    [row.fileName,row.drawingType,row.revisionNo,...row.coverage.flatMap(area => [area.floor,area.area])].join(' ').toLowerCase().includes(filter)));
  return <><label className="cp-register-search">Search drawing register<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search drawing, floor, area, type or revision"/></label>
    <ReceivedSentRegister filtered={filtered} projectSelected query={query} formatProjectDate={formatDate} link={row => {
      const file = row.portalFile || pdfs.get(row.fileName);
      return file ? <PdfDownload file={file} name={row.fileName} label={row.fileName}/> : '—';
    }}/></>;
}

function MeetingRecords({mockups}) {
  const project = useContext(ClientProject);
  return <>
    {Object.values(mockups).map(mockup => <section className="cp-card" key={mockup.productId}><div className="cp-section-title"><h2>Mockup shortlist</h2><Badge tone="amber">Pending coordination</Badge></div><h3>{project.products.find(item => item.id === mockup.productId)?.name}</h3><p>Shortlisted options: {mockup.vendors.join(', ')}.</p><p>Enlighten coordinates the session and records the outcome after the meeting.</p></section>)}
    {!project.meetings.length && <Empty>No minutes have been shared for this project.</Empty>}
    {project.meetings.map((meeting,index) => <details className="cp-card cp-meeting" key={meeting.id} open={index === 0}>
      <summary><CalendarDays size={20}/><span><strong>{meeting.title}</strong><small>{formatDate(meeting.date)} · {meeting.people}</small></span></summary>
      <div className="cp-meeting-content"><div><h3>Minutes of meeting</h3><List items={meeting.minutes}/><h3>Decisions</h3><List items={meeting.decisions}/><h3>Action items</h3><List items={meeting.actions}/>{meeting.next&&<><h3>Next step</h3><p>{meeting.next}</p></>}</div>
      {meeting.photo && <figure><a href={meeting.photo} target="_blank" rel="noreferrer"><img src={meeting.photo} alt="Illustration of the evening lighting concept discussed in the review"/></a><figcaption>{meeting.caption}</figcaption></figure>}</div>
    </details>)}
  </>;
}

function Site({decisions}) {
  const project = useContext(ClientProject);
  return <><Header title="Site Execution Sheet">Follow ordering, delivery, on-site status and installation. See what can proceed and why items are pending.</Header>
    <section className="cp-card">
      <DataTable title="Site execution" columns={['Item','Location','Stage','Readiness','Next step or reason']}>{project.execution.map(item => {
        const stage = item.stage === 'Awaiting approval' && decisions[item.productId]?.status === 'Approved' ? 'Vendor enquiry' : item.stage;
        const detail = stage === 'Vendor enquiry' ? 'Obtain and review vendor offers before ordering.' : item.detail;
        return <tr key={item.name}><th scope="row">{item.name}</th><td>{item.location}</td><td>{stage}</td><td><Badge tone={item.canProceed ? 'green' : 'amber'}>{item.canProceed ? 'Can proceed' : 'Pending'}</Badge></td><td>{detail}</td></tr>;
      })}</DataTable>
    </section>
  </>;
}

const video = '/client/courtyard-study.mp4';

export default function ClientPortal({project = sampleProject, access = {}, preview = true, defaultPage = 'home', orderService, vendorService, requestPdf}) {
  return <ClientPdfRequest.Provider value={requestPdf}><ClientProject.Provider value={project}><ClientWorkspace key={project.id} access={access} preview={preview} defaultPage={defaultPage} orderService={orderService} vendorService={vendorService}/></ClientProject.Provider></ClientPdfRequest.Provider>;
}

function ClientWorkspace({access, preview, defaultPage, orderService, vendorService}) {
  const project = useContext(ClientProject);
  const storageKey = project.id === sampleProject.id ? saveKey : `${saveKey}.${project.id}`;
  const [location,setLocation] = useState(() => ({page:currentPage(access,project,defaultPage), focusId:window.location.hash.split('/')[1]}));
  const [drawer,setDrawer] = useState(false);
  const {focusId} = location;
  const page = clientPageAvailable(location.page,access,project) ? location.page : 'dashboard';
  const pageTitle = pages.find(([id]) => id === page)[1];
  const [state,setState] = useState(() => initialState(storageKey));
  const [storageError,setStorageError] = useState(false);
  const [modal,setModal] = useState(null);
  const [notice,setNotice] = useState('');
  const main = useRef(null);
  const releaseLock = useRef(false);
  const [liveOrders,setLiveOrders] = useState([]);
  const [orderError,setOrderError] = useState('');
  const [vendorError,setVendorError] = useState('');
  const [liveVendors,setLiveVendors] = useState({invitations:[],selections:{},decisions:{}});
  const [vendorToken,setVendorToken] = useState(() => window.location.hash.startsWith('#vendor-response/') ? window.location.hash.slice(17) : '');
  const canManage = preview || access.canManageVendorWorkflow === true && !!vendorService;
  const tasks = preview ? getTasks(project) : (project.dashboard?.rows||[]).flatMap(row=>Object.values(row.work).filter(status=>status&&status!=='No ceiling').map(status=>({
    status:status==='Completed'?'Completed':status==='Pending'?'Pending':'In progress',
  })));
  const orders = preview ? (state.orders || []) : liveOrders;
  const blockers = purchaseOrderBlockers(project);
  const decisions = preview ? (state.decisions || {}) : liveVendors.decisions;
  const invitations = preview ? (state.vendorInvitations || seedClientVendorInvitations(project)) : liveVendors.invitations;
  const selections = preview ? (state.vendorSelections || {}) : liveVendors.selections;
  const vendorOptions = clientVendorOptions(invitations);
  const selectedOption = item => vendorOptions.find(option => option.id === selections[item.id]);
  const canReleaseItem = item => selectionMatchesIssuedBoq(item,selectedOption(item));
  useEffect(() => {
    function navigate() {
      setVendorToken(window.location.hash.startsWith('#vendor-response/') ? window.location.hash.slice(17) : '');
      setLocation({page:currentPage(access,project,defaultPage),focusId:window.location.hash.split('/')[1]});
      setDrawer(false);
    }
    document.title = 'enLIGHTen · Client Portal';
    window.addEventListener('hashchange',navigate);
    return () => window.removeEventListener('hashchange',navigate);
  },[access,project,defaultPage]);
  useEffect(() => {
    window.scrollTo(0,0);
    if (focusId) document.getElementById(focusId)?.scrollIntoView({block:'center'});
    if (window.location.hash) main.current?.focus({preventScroll:true});
  },[page,focusId]);
  useEffect(() => {
    if (!preview) return;
    try {localStorage.setItem(storageKey,JSON.stringify(state)); setStorageError(false);}
    catch {setStorageError(true);}
  },[state,storageKey,preview]);
  useEffect(() => {
    if (!preview) return;
    const sync = event => {if (event.key === storageKey && event.newValue) setState(initialState(storageKey));};
    window.addEventListener('storage',sync);
    return () => window.removeEventListener('storage',sync);
  },[storageKey,preview]);
  useEffect(() => {
    if (preview || !canManage) return;
    let live = true;
    vendorService.list(project.id).then(result => {if (live) setLiveVendors(result);}).catch(error => {if (live) setVendorError(error.message);});
    return () => {live = false;};
  },[vendorService,preview,project.id,canManage]);
  async function createInvitation(details) {
    if (!canManage) throw Error('Only the assigned client can create a vendor invitation.');
    if (!preview) {
      const invitation = await vendorService.createInvitation({projectId:project.id,...details});
      setLiveVendors(current => ({...current,invitations:[invitation,...current.invitations.filter(item => item.token !== invitation.token)]}));
      return invitation;
    }
    const invitation = createClientVendorInvitation(project,decisions,details,crypto.randomUUID(),new Date().toISOString());
    setState(current => ({...current,vendorInvitations:[invitation,...(current.vendorInvitations || seedClientVendorInvitations(project))]}));
    return invitation;
  }
  async function selectOption(productId,optionId) {
    if (!canManage) throw Error('Only the assigned client can select an option.');
    if (!preview) {
      const next = await vendorService.selectOption({projectId:project.id,productId,optionId});
      setLiveVendors(current => ({...current,selections:next}));
      return;
    }
    const next = selectClientOption(selections,vendorOptions,productId,optionId);
    setState(current => ({...current,vendorSelections:next}));
  }
  useEffect(() => {
    if (preview || !orderService) return;
    let live = true;
    orderService.list(project.id).then(records => {if (live) setLiveOrders(records);}).catch(error => {if (live) setOrderError(error.message);});
    return () => {live = false;};
  },[orderService,preview,project.id]);
  async function releaseOrder(item,billing) {
    if (!canManage) throw Error('Only the assigned client can release this purchase order.');
    if (releaseLock.current) throw Error('A purchase order is already being released.');
    if (blockers.length) throw Error(blockers.join(' · '));
    if (!canReleaseItem(item)) throw Error('Select the vendor option matching the issued BOQ before releasing this order.');
    releaseLock.current = true;
    try {
      if (preview) {
        const record = createPreviewOrder(project,item,billing,orders,new Date().toISOString());
        setState(current => ({...current,orders:[...(current.orders || []).filter(order => order.number !== record.number),record]}));
        return record;
      }
      if (!orderService) throw Error('Purchase order service is unavailable.');
      const record = await orderService.release({projectId:project.id,itemId:item.id,offerId:selections[item.id],boqRevision:project.boq.revision,billing});
      setLiveOrders(current => [...current.filter(order => order.number !== record.number),record]);
      return record;
    } finally {releaseLock.current = false;}
  }
  async function saveDecision(product,status,note='') {
    try {
      if (!canManage) throw Error('Only the assigned client can review recommendations.');
      if (preview) setState(current => ({...current,decisions:{...current.decisions,[product.id]:{status,note}}}));
      else {
        const decisions = await vendorService.saveRecommendation({projectId:project.id,productId:product.id,status,note});
        setLiveVendors(current => ({...current,decisions}));
      }
      setModal(null);
      setNotice(status === 'Approved' ? 'Recommendation approved. The product is available for vendor enquiries.' : 'Revision request saved.');
    } catch (error) {setNotice(error.message);setModal(null);}
  }
  const mockups = state.mockups || {};
  if (preview && vendorToken) {
    return <VendorSubmissionForm projectName={project.name} preview invitation={invitations.find(row => row.token === vendorToken)}
      onSubmit={details => {
        const newest = initialState(storageKey);
        const rows = newest.vendorInvitations || invitations;
        const entry = rows.find(row => row.token === vendorToken);
        const updated = addVendorSubmission(entry,details,crypto.randomUUID(),new Date().toISOString());
        setState({...newest,vendorInvitations:rows.map(row => row.token === vendorToken ? updated : row)});
      }}/>;
  }
  const content = {
    home:<HomePage tasks={tasks} decisions={decisions} preview={preview} onCaseStudy={() => setModal({type:'case'})}/>,
    process:<ProcessPage access={access}/>,
    dashboard:<Dashboard mockups={mockups}/>,
    drawings:<Drawings key="drawings"/>,
    register:<Drawings key="register" showRegister/>,
    downloads:<Drawings key="drawings"/>,
    technical:null,
    vendors:<ClientVendorInvitations project={project} decisions={decisions} invitations={invitations} onCreate={canManage ? createInvitation : undefined} preview={preview} loadingError={vendorError}/>,
    assessment:<ClientProductSelection project={project} options={vendorOptions} selections={selections}
      onSelect={canManage ? selectOption : undefined} onShortlist={preview ? mockup => {
        setState(current => ({...current,mockups:{...current.mockups,[mockup.productId]:mockup}}));
        setNotice('Mockup shortlist saved below the Project Dashboard.');
      } : undefined}/>,
    'final-schedule':<ReleasedTechnicalDocument kind="finalSchedule" project={project} formatDate={formatDate} DataTable={DataTable} Empty={Empty}/>,
    specification:<ReleasedTechnicalDocument kind="specification" project={project} formatDate={formatDate} DataTable={DataTable} Empty={Empty}/>,
    boq:<><BillOfQuantities project={project} formatDate={formatDate} Empty={Empty} orders={orders} blockers={blockers}
      canRelease={canManage && (preview || !!orderService)} canReleaseItem={canReleaseItem} selectedOption={selectedOption} onAction={(type,item) => setModal({type,item})}/>
      {orderError && <p role="alert">{orderError}</p>}
      <PurchaseOrders orders={orders} preview={preview} project={project} onVendorPreview={number => setModal({type:'vendor-order',number})}/></>,
    ...(clientPageAvailable('site',access,project) ? {site:<Site decisions={decisions}/>} : {}),
    ...(clientPageAvailable('as-built',access,project) ? {'as-built':<AsBuiltDrawings project={project} Header={Header} Empty={Empty} formatDate={formatDate}/>} : {}),
    ...(clientPageAvailable('maintenance',access,project) ? {maintenance:<Maintenance project={project} formatDate={formatDate} Header={Header} Empty={Empty}/>} : {}),
  };
  return <div className="cp-shell">
    <a className="cp-skip" href="#cp-main" onClick={e => {e.preventDefault();main.current?.focus();}}>Skip to content</a>
    <button type="button" className="cp-mobile-menu" aria-expanded={drawer} aria-controls="cp-sidebar" onClick={() => setDrawer(!drawer)}>{drawer ? 'Close menu' : 'Menu'} · {pageTitle}</button>
    <aside id="cp-sidebar" className={`cp-sidebar ${drawer ? 'is-open' : ''}`}>
      <div className="cp-brand"><div><Building2 size={18} aria-hidden="true"/> Client Portal</div><span>Enlighten Design Co.</span></div>
      <nav aria-label="Client portal">
        <div className="cp-home-link"><a href="#home" aria-current={page === 'home' ? 'page' : undefined} onClick={() => setDrawer(false)}><Home size={15} aria-hidden="true"/>Home</a></div>
        {navGroups.filter(([,ids]) => ids.some(id=>clientPageAvailable(id,access,project))).map(([group,ids]) => <section key={group}><div className="cp-nav-group">{group}</div>{pages.filter(([id]) => ids.includes(id) && clientPageAvailable(id,access,project)).map(([id,label,Icon]) => <a key={id} href={`#${id}`} aria-current={id === page || (id === 'drawings' && ['register','downloads'].includes(page)) || (id === 'technical' && technicalPages.includes(page)) || (id === 'final-schedule' && finalPages.includes(page)) ? 'page' : undefined} onClick={() => setDrawer(false)}><Icon size={15} aria-hidden="true"/>{id === 'final-schedule' ? 'Final Schedule & Specification' : label}</a>)}</section>)}
      </nav>
      {preview&&<div className="cp-sidebar-foot"><button className="cp-feedback" onClick={() => {setDrawer(false);setModal({type:'feedback'});}}><MessageSquare size={15}/> Give feedback</button></div>}
    </aside>
    <div className="cp-body">
      <WorkspaceTitleBlock fields={[[ 'Sheet', pageTitle ],['Project',project.name]]}>{preview && <Badge tone="amber">Sample project</Badge>}</WorkspaceTitleBlock>
      <main id="cp-main" className="cp-main" ref={main} tabIndex={-1}>
        {storageError && <p className="cp-notice" role="alert">Browser storage is unavailable. Changes will last until this page is closed.</p>}
        {notice && <div className="cp-notice"><span role="status">{notice}</span><button className="cp-icon" onClick={() => setNotice('')} aria-label="Dismiss message"><X size={17}/></button></div>}
        {technicalPages.includes(page) ? <>
          <Header title="Technical Table"/>
          <nav className="cp-drawing-views" aria-label="Technical Table sections">{technicalPages.map(id => <a key={id} href={`#${id}`} aria-current={id === page ? 'page' : undefined}>{id === 'technical' ? 'Recommended Products' : pages.find(([key]) => key === id)[1]}</a>)}</nav>
          <ClientStudioSheets key={page} page={page} project={project} decisions={decisions} options={vendorOptions} selections={selections} onDecision={canManage ? (code,type) => {
            const product = project.products.find(item => item.id === code);
            if (product) setModal({type,product});
          } : undefined}/>
          {content[page]}
        </> : finalPages.includes(page) ? <>
          <Header title="Final Schedule &amp; Specification"/>
          <nav className="cp-drawing-views" aria-label="Final document sections">{finalPages.map(id => <a key={id} href={`#${id}`} aria-current={id === page ? 'page' : undefined}>{pages.find(([key]) => key === id)[1]}</a>)}</nav>
          {content[page]}
        </> : content[page]}
      </main>
    </div>
    {modal?.type === 'purchase' && <ReleasePurchaseOrder project={project} Modal={Modal} item={modal.item} preview={preview} onRelease={releaseOrder} onClose={() => setModal(null)}/>}
    {modal?.type === 'mockup' && <BoqAction project={project} Modal={Modal} type={modal.type} item={modal.item} onClose={() => setModal(null)}/>}
    {preview && modal?.type === 'vendor-order' && <Modal title="Vendor response preview" onClose={() => setModal(null)}>
      <VendorOrderResponse order={orders.find(order => order.number === modal.number)} onSubmit={(order,details) => {
        const updated = recordVendorLeadTime(order,details,new Date().toISOString());
        setState(current => ({...current,orders:current.orders.map(row => row.number === updated.number ? updated : row)}));
      }}/>
    </Modal>}
    {modal?.type === 'approve' && <Modal title="Approve recommendation" onClose={() => setModal(null)}><p>Approve {modal.product.name} for {modal.product.location}?</p><p>{modal.product.next}</p><button className="cp-button primary" onClick={() => saveDecision(modal.product,'Approved')}><Check size={17}/> Confirm approval</button></Modal>}
    {modal?.type === 'revision' && <Modal title="Request a change" onClose={() => setModal(null)}><p>{modal.product.name} · {modal.product.location}</p><form className="cp-form" onSubmit={e => {e.preventDefault(); const note = String(new FormData(e.currentTarget).get('note')).trim(); if (note) saveDecision(modal.product,'Revision requested',note);}}><label>What should Enlighten revise?<textarea name="note" required rows={4} maxLength={1000}/></label><button className="cp-button primary">Save revision request</button></form></Modal>}
    {modal?.type === 'feedback' && <Modal title="Give feedback" onClose={() => setModal(null)}><p>Feedback in this sample is saved in this browser.</p><form className="cp-form" onSubmit={e => {e.preventDefault();const message = String(new FormData(e.currentTarget).get('feedback')).trim();if (!message) return;setState(current => ({...current,feedback:[...(current.feedback || []),message]}));setModal(null);setNotice('Feedback saved in this preview.');}}><label>Your feedback<textarea name="feedback" required rows={4} maxLength={2000}/></label><button className="cp-button primary">Save feedback</button></form></Modal>}
    {modal?.type === 'case' && <Modal title="A quieter evening scene" onClose={() => setModal(null)}>
      <video className="cp-case-video" controls playsInline preload="metadata" poster={project.image} aria-label="Silent concept walkthrough of a limestone and timber living room"><source src={video} type="video/mp4"/></video>
      <p><em>Illustrative study · generated architectural image</em></p><p>Concealed light grazes the limestone wall and brings out its texture. A separate accent circuit lets the light on the artwork stay on while the surrounding room dims.</p>
      <p>At the mockup, review the beam edge from the seating position and compare how the stone reads at different dimming levels.</p>
    </Modal>}
  </div>;
}
