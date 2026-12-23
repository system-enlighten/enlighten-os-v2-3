import React,{useEffect,useMemo,useState} from 'react';
import RecommendationPicker,{recommendationCatalogue} from './RecommendationPicker.jsx';
import {mockupMail} from './sales-mockup-message.mjs';
import {salesEnquiryLocation} from './sales-crm.mjs';

const units=['pcs','m','sets'];
const dateTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const statuses={draft:'Draft',sending:'Sending',sent:'Sent',unconfirmed:'Delivery unconfirmed'};
const sorted=(a,b)=>Number(/retina/i.test(b.brand))-Number(/retina/i.test(a.brand))||a.article.localeCompare(b.article);
const recordTime=record=>dateTime.format(new Date(record.sentAt||record.createdAt));
const viewedStatus=record=>record.status==='sending'&&Date.now()-Date.parse(record.sendingAt)>120000?'Delivery unconfirmed':statuses[record.status];

export default function SalesMockupRequests({enquiry,request,readOnly}){
  const [records,setRecords]=useState(null),[recipient,setRecipient]=useState('');
  const [draft,setDraft]=useState(null),[selected,setSelected]=useState(null);
  const [products,setProducts]=useState(null),[catalogueError,setCatalogueError]=useState('');
  const [pending,setPending]=useState(''),[error,setError]=useState('');
  const enquiryId=enquiry.id;
  const options=useMemo(()=>products?.slice().sort(sorted)||[],[products]);
  const available=useMemo(()=>{
    const added=new Set((draft?.items||[]).map(item=>item.optionId));
    return options.filter(option=>!added.has(option.id));
  },[draft?.items,options]);

  function store(record){
    setRecords(previous=>[record,...(previous||[]).filter(item=>item.id!==record.id)]);
    setSelected(record);
  }

  async function load(){
    setPending('refresh');
    setError('');
    try{
      const result=await request('getSalesMockupRequests',{enquiryId},'POST');
      setRecords(result.requests);
      setRecipient(result.defaultRecipient);
      setSelected(current=>current?result.requests.find(item=>item.id===current.id)||null:null);
    }catch(e){setError(e.message);}
    finally{setPending('');}
  }
  useEffect(()=>{
    let live=true;
    request('getSalesMockupRequests',{enquiryId},'POST').then(result=>{
      if(!live)return;
      setRecords(result.requests);
      setRecipient(result.defaultRecipient);
    }).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;};
  },[enquiryId,request]);

  async function loadCatalogue(){
    setCatalogueError('');
    try{
      const [seed,updates]=await Promise.all([
        fetch('/technical-library/database.json').then(response=>{
          if(!response.ok)throw Error('Could not load the product catalogue.');
          return response.json();
        }),
        request('listTechnicalFittings',{},'GET',90000)
      ]);
      const all=new Map(seed.fittings.map(fitting=>[fitting.id,fitting]));
      for(const fitting of updates)all.set(fitting.id,{...all.get(fitting.id),...fitting});
      setProducts(recommendationCatalogue([...all.values()].filter(fitting=>!fitting.deleted))
        .filter(option=>!option.legacyFamily));
    }catch(e){setCatalogueError(e.message);}
  }

  function start(record=null){
    setError('');
    setSelected(null);
    setDraft(record||{id:crypto.randomUUID(),recipient,site:salesEnquiryLocation(enquiry)||enquiry.title||'',
      siteStage:enquiry.siteStage||'',requiredBy:'',notes:'',items:[]});
    if(!products)loadCatalogue();
  }

  function addProduct(value){
    const option=available.find(item=>'catalog:'+item.id===value);
    if(!option)return;
    setDraft(current=>({...current,items:[...current.items,{optionId:option.id,article:option.article,brand:option.brand,
      code:option.code,details:option.details,quantity:'1',unit:'pcs'}]}));
  }

  function changeItem(id,key,value){
    setDraft(current=>({...current,items:current.items.map(item=>item.optionId===id?{...item,[key]:value}:item)}));
  }

  async function save(event){
    event.preventDefault();
    if(pending)return;
    setPending('save');
    setError('');
    try{
      const {id,version,site,siteStage,requiredBy,notes,items,recipient}=draft;
      const result=await request('saveSalesMockupRequest',{enquiryId,id,expectedVersion:version||'',site,siteStage,requiredBy,notes,items,recipient},'POST',90000);
      store(result);
      setDraft(null);
    }catch(e){setError(e.message);}
    finally{setPending('');}
  }

  async function send(){
    if(pending||selected?.status!=='draft')return;
    setPending('send');
    setError('');
    try{
      const record=await request('sendSalesMockupRequest',{enquiryId,id:selected.id,expectedVersion:selected.version},'POST',90000);
      store(record);
    }catch(e){
      setError(e.message+' Refresh the request to verify its status.');
      try{
        const result=await request('getSalesMockupRequests',{enquiryId},'POST');
        setRecords(result.requests);
        setSelected(result.requests.find(item=>item.id===selected.id)||null);
      }catch{/* Keep the displayed draft and let the user refresh. */}
    }finally{setPending('');}
  }

  const preview=selected&&mockupMail(selected);
  return <section className="studio-home-card sales-record-card sales-mockup-requests" aria-label="Retina mockup requests">
    <header className="sales-card-header"><h2>Retina mockup requests</h2>
      {!draft&&<div className="sales-record-actions">
        <button type="button" disabled={!!pending} onClick={load}>Refresh requests</button>
        {!readOnly&&<button type="button" className="sales-primary-button" disabled={!records||!!pending} onClick={()=>start()}>Request mockup</button>}
      </div>}
    </header>
    {error&&<p role="alert" className="accounts-error">{error}</p>}
    {!records&&!error&&<p role="status">Loading mockup requests…</p>}
    {draft&&<form onSubmit={save} className="sales-capture-form">
      <fieldset className="sales-capture-section" disabled={!!pending}>
        <div className="sales-question-grid">
          {[
            ['Retina email','recipient','email',254,true],['Site or project','site','text',180,true],
            ['Construction stage','siteStage','text',200,false],['Required by','requiredBy','date',10,false]
          ].map(([label,key,type,maxLength,required])=><label key={key}>{label}
            <input type={type} required={required} maxLength={maxLength} value={draft[key]}
              onChange={event=>setDraft(current=>({...current,[key]:event.target.value}))}/>
          </label>)}
          <label>Site and presentation notes
            <textarea rows={3} maxLength={2400} value={draft.notes} onChange={event=>setDraft(current=>({...current,notes:event.target.value}))}/>
          </label>
        </div>
        <h3>Products</h3>
        <p>Search by brand, article or fitting code to add a product.</p>
        <div className="sales-mockup-product-search">
          <RecommendationPicker value="" hideDisplay options={available}
            label="Search product catalogue by brand, article or fitting code"
            disabled={!products||draft.items.length>=40||!!pending} onSelect={addProduct}/>
        </div>
        {catalogueError?<p role="alert">{catalogueError} <button type="button" onClick={loadCatalogue}>Retry</button></p>:
          !products&&<p role="status">Loading product catalogue…</p>}
        {draft.items.length>0&&<div className="accounts-scroll"><table aria-label="Mockup products">
          <thead><tr><th scope="col">Product</th><th scope="col">Quantity</th><th scope="col">Unit</th><th scope="col">Action</th></tr></thead>
          <tbody>{draft.items.map(({optionId,article,brand,code,details,quantity,unit})=><tr key={optionId}>
            <td><strong>{article}</strong><br/>{[brand,code,details].filter(Boolean).join(' · ')}</td>
            <td><input type="number" min="0.000001" max="100000" step="any" required aria-label={`Quantity for ${article}`}
              value={quantity} onChange={event=>changeItem(optionId,'quantity',event.target.value)}/></td>
            <td><select aria-label={`Unit for ${article}`} value={unit} onChange={event=>changeItem(optionId,'unit',event.target.value)}>
              {units.map(value=><option key={value}>{value}</option>)}
            </select></td>
            <td><button type="button" onClick={()=>setDraft(current=>({...current,items:current.items.filter(item=>item.optionId!==optionId)}))}>Remove</button></td>
          </tr>)}</tbody>
        </table></div>}
        <footer className="sales-capture-actions"><button type="button" onClick={()=>setDraft(null)}>Cancel</button>
          <button className="sales-capture-save" type="submit" disabled={!draft.items.length}>{pending==='save'?'Saving…':'Save and review'}</button></footer>
      </fieldset>
    </form>}
    {!draft&&selected&&<section className="sales-capture-section sales-mockup-preview" aria-label="Mockup request email">
      <h3>{preview.subject}</h3>
      <p role="status">To {selected.recipient} · {viewedStatus(selected)}</p>
      {selected.sendError&&<p role="alert">{selected.sendError}</p>}
      <div className="sales-mockup-email">{preview.body}</div>
      <footer className="sales-capture-actions">
        <button type="button" disabled={!!pending} onClick={()=>setSelected(null)}>Close</button>
        {!readOnly&&selected.status==='draft'&&<>
          <button type="button" disabled={!!pending} onClick={()=>start(selected)}>Edit draft</button>
          <button type="button" className="sales-capture-save" disabled={!!pending} onClick={send}>
            {pending==='send'?'Sending…':'Send to Retina'}
          </button>
        </>}
      </footer>
    </section>}
    {!draft&&records?.length>0&&<div className="accounts-scroll"><table aria-label="Mockup request history">
      <thead><tr><th scope="col">Site</th><th scope="col">Products</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead>
      <tbody>{records.map(record=><tr key={record.id}>
        <td><button type="button" disabled={!!pending} onClick={()=>{setError('');setSelected(record);}}>{record.site}</button></td>
        <td>{record.items.length}</td><td>{viewedStatus(record)}</td><td>{recordTime(record)}</td>
      </tr>)}</tbody>
    </table></div>}
    {!draft&&records?.length===0&&<p>No mockup requests for this enquiry.</p>}
  </section>;
}
