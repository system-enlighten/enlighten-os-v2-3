import React, {createContext, useContext, useEffect, useRef, useState} from 'react';
import {ArrowDownToLine, Building2, CalendarDays, QrCode, Check, ClipboardList, FileStack, Layers3, Lightbulb, MessageSquare, Route, X} from 'lucide-react';
import {project as sampleProject, process, getClientDrawingReleases, clientPageAvailable} from './project.mjs';
import {DashboardMatrixHeader, SHEET_DASHBOARD_WORK, sheetDashboardTone} from '../ProjectDashboardMatrix.jsx';
import {AsBuiltDrawings, BillOfQuantities, BoqAction, ClientPdfRequest, downloadIssuedDrawing, Maintenance, PdfDownload, ReleasedTechnicalDocument} from './ClientProjectDocuments.jsx';
import ClientStudioSheets from './ClientStudioSheets.jsx';
import {createPreviewOrder, recordVendorLeadTime, purchaseOrderBlockers} from './purchase-orders.mjs';
import {PurchaseOrders, ReleasePurchaseOrder, VendorOrderResponse} from './ClientPurchaseOrders.jsx';
import {ClientProductSelection, ClientVendorInvitations, VendorSubmissionForm} from './ClientVendorSelections.jsx';
import {addVendorSubmission, clientVendorOptions, createClientVendorInvitation, seedClientVendorInvitations, selectClientOption, selectionMatchesIssuedBoq} from './vendor-selection.mjs';
import {drawingShareQr} from '../drawing-share.mjs';
import {clientMeetingMinutes} from './meeting-minutes.mjs';
import WorkspaceTitleBlock from '../WorkspaceTitleBlock.jsx';
import '../StudioThemeTokens.css';
import './client.css';

const pages = [
  ['process','How We Work',Route], ['dashboard','Project Dashboard',Layers3],
  ['drawings','Drawings',FileStack], ['register','Drawing Register',FileStack], ['downloads','Drawing Downloads',ArrowDownToLine],
  ['technical','Technical Table',Lightbulb],
  ['vendors','Luminaire Schedule | Design',ClipboardList], ['assessment','Product Assessment',ClipboardList],
  ['final-schedule','Final Luminaire Schedule',ClipboardList], ['specification','Specification Sheet',FileStack], ['boq','Final BOQ',ClipboardList],
  ['as-built','As-built Drawings',FileStack], ['maintenance','Maintenance',CalendarDays],
];
const navGroups = [
  ['Project', ['dashboard']],
  ['Drawings', ['drawings']],
  ['Lighting', ['technical','final-schedule']],
  ['Handover', ['as-built','maintenance']],
];
const technicalPages = ['technical','vendors','assessment'];
const finalPages = ['final-schedule','specification','boq'];
const ClientProject = createContext(sampleProject);
const saveKey = 'enlighten.client-preview.courtyard.v1';

function initialState(key) {
  try {return JSON.parse(localStorage.getItem(key)) || {};} catch {return {};}
}
function currentPage(access,project,defaultPage) {
  const hash = window.location.hash.slice(1).split("/")[0] || defaultPage;
  if (new URLSearchParams(window.location.search).has('drawing')&&!window.location.hash) return 'drawings';
  if (hash === 'register') return 'drawings';
  if (hash === 'home') return 'dashboard';
  if (hash === 'diary') return 'dashboard';
  if (!clientPageAvailable(hash,access,project)) return 'dashboard';
  return pages.some(([id]) => id === hash) ? hash : 'dashboard';
}
function formatDate(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date));
}
function Badge({children,tone=''}) {
  return <span className={`cp-badge ${tone}`}>{children}</span>;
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

function ProcessPage() {
  return <><Header title="How we work">From your first drawings to the mockup and site installation.</Header><ol className="cp-process">{process.map(step =>
    <li className="cp-card" key={step.title}><h2>{step.title}</h2><p>{step.body}</p><Link page={step.page}>{step.action}</Link></li>
  )}</ol></>;
}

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

function Drawings(){
  const project=useContext(ClientProject),request=useContext(ClientPdfRequest);
  const releases=getClientDrawingReleases(project);
  const [qr,setQr]=useState(null),[message,setMessage]=useState('');
  const downloaded=useRef('');
  useEffect(()=>{
    const id=new URLSearchParams(window.location.search).get('drawing');
    if(!id||!request||downloaded.current===id)return;
    downloaded.current=id;
    const file=releases.find(row=>row.file==='portal-pdf:'+id);
    if(!file){setMessage('This published drawing is unavailable to your account.');return;}
    setMessage('Preparing '+file.name+'…');
    downloadIssuedDrawing(request,id,file.name).then(()=>setMessage('Download started.')).catch(error=>setMessage(error.message));
  },[project.id,request,releases]);
  const share=async file=>{
    setMessage('');
    try{
      setQr({...await drawingShareQr(file.file.slice('portal-pdf:'.length)),name:file.name});
    }catch(error){setMessage(error.message);}
  };
  return <><Header title="Drawings"/>
    <section className="cp-card"><h2>Published drawings</h2>
      {message&&<p role="status">{message}</p>}
      {!releases.length?<Empty>No drawings have been published for your account.</Empty>:<ul className="cp-drawing-list">
        {releases.map(file=><li key={file.file}>
          <div><strong>{file.name||file.code}</strong><div><Scope drawing={file.source}/> · Rev {file.rev} · {formatDate(file.date)}</div></div>
          <div className="cp-button-row">
            <PdfDownload file={file.file} name={file.name||file.id} label={file.name} format={file.format}/>
            {file.file.startsWith('portal-pdf:')&&<button className="cp-button secondary" type="button" onClick={()=>share(file)}><QrCode size={15}/> Share QR</button>}
          </div>
        </li>)}
      </ul>}
    </section>
    {qr&&<Modal title="Share published drawing" onClose={()=>setQr(null)}>
      <p>{qr.name}</p><img width="240" height="240" src={qr.image} alt="QR code for the published drawing"/>
      <p>The recipient signs in with a Google account that has access to this drawing.</p>
      <div className="cp-button-row">
        <a className="cp-button secondary" download="drawing-qr.png" href={qr.image}>Download QR</a>
        <button className="cp-button secondary" onClick={()=>navigator.clipboard.writeText(qr.url).then(()=>setMessage('Drawing link copied.')).catch(error=>setMessage(error.message))}>Copy link</button>
        <a href={qr.url}>Open link</a>
      </div>
      {message&&<p role="status">{message}</p>}
    </Modal>}
  </>;
}

function MeetingRecords({mockups}) {
  const project = useContext(ClientProject);
  return <>
    {Object.values(mockups).map(mockup => <section className="cp-card" key={mockup.productId}><div className="cp-section-title"><h2>Mockup shortlist</h2><Badge tone="amber">Pending coordination</Badge></div><h3>{project.products.find(item => item.id === mockup.productId)?.name}</h3><p>Shortlisted options: {mockup.vendors.join(', ')}.</p><p>Enlighten coordinates the session and records the outcome after the meeting.</p></section>)}
    {!project.meetings.length && <Empty>No minutes have been shared for this project.</Empty>}
    {project.meetings.map((meeting,index) => {
      const {visit,sections}=clientMeetingMinutes(meeting,project);
      const visitDate=visit.find(([label])=>label==='Visit date')?.[1];
      const display=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?formatDate(value):value;
      return <details className="cp-card cp-meeting" key={meeting.id} open={index === 0}>
      <summary><CalendarDays size={20}/><span><strong>{meeting.title}</strong><small>{display(visitDate||meeting.date)}</small></span></summary>
      <dl className="cp-visit-grid">{visit.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{display(value)}</dd></div>)}</dl>
      <div className="cp-meeting-content"><div>{sections.map(([title,items])=><section className="cp-meeting-section" key={title}><h3>{title}</h3><List items={items}/></section>)}{meeting.next&&<section className="cp-meeting-section"><h3>Next step</h3><p>{meeting.next}</p></section>}</div>
      {meeting.photo && <figure><a href={meeting.photo} target="_blank" rel="noreferrer"><img src={meeting.photo} alt="Illustration of the evening lighting concept discussed in the review"/></a><figcaption>{meeting.caption}</figcaption></figure>}</div>
    </details>;})}
  </>;
}

export default function ClientPortal({project = sampleProject, access = {}, preview = true, defaultPage = 'dashboard', orderService, vendorService, requestPdf, technicalRequest, manualMail}) {
  return <ClientPdfRequest.Provider value={requestPdf}><ClientProject.Provider value={project}><ClientWorkspace key={project.id} access={access} preview={preview} defaultPage={defaultPage} orderService={orderService} vendorService={vendorService} technicalRequest={technicalRequest} manualMail={manualMail}/></ClientProject.Provider></ClientPdfRequest.Provider>;
}

function ClientWorkspace({access, preview, defaultPage, orderService, vendorService, technicalRequest, manualMail}) {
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
    process:<ProcessPage/>,
    dashboard:<Dashboard mockups={mockups}/>,
    drawings:<Drawings key="drawings"/>,
    register:<Drawings key="drawings"/>,
    downloads:<Drawings key="drawings"/>,
    technical:null,
    vendors:(!project.technicalSheets?.scheduleSnapshot||vendorService)&&<ClientVendorInvitations project={project} decisions={decisions} invitations={invitations} onCreate={canManage ? createInvitation : undefined} preview={preview} loadingError={vendorError}/>,
    assessment:(preview||vendorService)&&<ClientProductSelection project={project} options={vendorOptions} selections={selections}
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
    ...(clientPageAvailable('as-built',access,project) ? {'as-built':<AsBuiltDrawings project={project} Header={Header} Empty={Empty} formatDate={formatDate}/>} : {}),
    ...(clientPageAvailable('maintenance',access,project) ? {maintenance:<Maintenance project={project} formatDate={formatDate} Header={Header} Empty={Empty}/>} : {}),
  };
  return <div className="cp-shell">
    <a className="cp-skip" href="#cp-main" onClick={e => {e.preventDefault();main.current?.focus();}}>Skip to content</a>
    <button type="button" className="cp-mobile-menu" aria-expanded={drawer} aria-controls="cp-sidebar" onClick={() => setDrawer(!drawer)}>{drawer ? 'Close menu' : 'Menu'} · {pageTitle}</button>
    <aside id="cp-sidebar" className={`cp-sidebar ${drawer ? 'is-open' : ''}`}>
      <div className="cp-brand"><div><Building2 size={18} aria-hidden="true"/> Client Portal</div><span>Enlighten Design Co.</span></div>
      <nav aria-label="Client portal">
        {navGroups.filter(([,ids]) => ids.some(id=>clientPageAvailable(id,access,project))).map(([group,ids]) => <section key={group}><div className="cp-nav-group">{group}</div>{pages.filter(([id]) => ids.includes(id) && clientPageAvailable(id,access,project)).map(([id,label,Icon]) => <a key={id} href={`#${id}`} aria-current={id === page || (id === 'drawings' && ['register','downloads'].includes(page)) || (id === 'technical' && technicalPages.includes(page)) || (id === 'final-schedule' && finalPages.includes(page)) ? 'page' : undefined} onClick={() => setDrawer(false)}><Icon size={15} aria-hidden="true"/>{id === 'final-schedule' ? 'Final Schedule & Specification' : label}</a>)}</section>)}
      </nav>
      {preview&&<div className="cp-sidebar-foot"><button className="cp-feedback" onClick={() => {setDrawer(false);setModal({type:'feedback'});}}><MessageSquare size={15}/> Give feedback</button></div>}
    </aside>
    <div className="cp-body">
      <WorkspaceTitleBlock fields={[[ 'Sheet', pageTitle ],['Project',project.name],['Date',new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date())]]}>{preview && <Badge tone="amber">Sample project</Badge>}</WorkspaceTitleBlock>
      <main id="cp-main" className="cp-main" ref={main} tabIndex={-1}>
        {storageError && <p className="cp-notice" role="alert">Browser storage is unavailable. Changes will last until this page is closed.</p>}
        {notice && <div className="cp-notice"><span role="status">{notice}</span><button className="cp-icon" onClick={() => setNotice('')} aria-label="Dismiss message"><X size={17}/></button></div>}
        {technicalPages.includes(page) ? <section className="technical-module">
          <nav className="studio-technical-tabs" aria-label="Technical Table sections">{technicalPages.map(id => <a key={id} href={`#${id}`} aria-current={id === page ? 'page' : undefined}>{id === 'technical' ? 'Recommended Products' : pages.find(([key]) => key === id)[1]}</a>)}</nav>
          {project.technicalSheets?.catalogueError&&<p role="alert">{project.technicalSheets.catalogueError}</p>}
          <ClientStudioSheets key={page} page={page} project={project} technicalRequest={technicalRequest} manualMail={manualMail} decisions={decisions} options={vendorOptions} selections={selections} onDecision={canManage ? (code,type) => {
            const product = project.products.find(item => item.id === code);
            if (product) setModal({type,product});
          } : undefined}/>
          {content[page]}
        </section> : finalPages.includes(page) ? <>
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
  </div>;
}
