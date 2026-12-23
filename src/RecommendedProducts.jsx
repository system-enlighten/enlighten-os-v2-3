import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import RecommendationProduct from './RecommendationProduct.jsx';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {assessmentGroups,assessmentQuantityLabel} from './product-assessment.mjs';
import ScheduleHeading from './ScheduleHeading.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import {recommendationCatalogue,resolveRecommendation,recommendationLabel} from './RecommendationPicker.jsx';
import {recommendationValue,recommendationDecision,recommendationDecisionKey} from './recommendations.mjs';
import {printRecommendedProducts} from './vendor-schedule-pdf.mjs';

const formatAmount=new Intl.NumberFormat('en-IN',{maximumFractionDigits:2});
const amount=value=>value===''||value==null||!Number.isFinite(Number(value))?'—':formatAmount.format(Number(value));

export default function RecommendedProducts({project,projectId,request,canEdit,onNext,snapshot,clientDecisions,onClientDecision,headingTitle}){
 const [data,setData]=useState(snapshot || null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
 const saving=useRef(false);
 const paper=useRef(null);
 const [printing,setPrinting]=useState(false),[printError,setPrintError]=useState('');
 const [pendingDecision,setPendingDecision]=useState(null);
 const [decisionError,setDecisionError]=useState(null);
 useEffect(()=>{
  if(!projectId||snapshot)return;
  let live=true;
  Promise.all([request('getTechnicalDocumentation',{projectId},'POST',90000),
   request('getProductAssessment',{projectId},'POST',90000),
   fetch('/technical-library/database.json').then(response=>{if(!response.ok)throw Error('Could not load the Product Database.');return response.json()}),
   request('listTechnicalFittings',{},'GET',90000)]).then(([design,assessment,seed,updates])=>{
   if(!live)return;
   const fittings=new Map(seed.fittings.map(fitting=>[fitting.id,fitting]));
   updates.forEach(fitting=>fittings.set(fitting.id,{...fittings.get(fitting.id),...fitting}));
   setData({design,assessment,products:[...fittings.values()].filter(fitting=>!fitting.deleted)});
  }).catch(error=>live&&setError(error.message));
  return()=>{live=false};
 },[projectId,request,snapshot]);

 const visibleData=snapshot || data;
 const catalogue=useMemo(()=>recommendationCatalogue(visibleData?.products||[]),[visibleData?.products]);
 const rows=useMemo(()=>{
  if(!visibleData)return [];
  const {design,products}=visibleData;
  return assessmentGroups(design,products,{includeMedia:false}).groups.flatMap(group=>{
   const byVariant=new Map();
   group.sourceIndices.forEach(index=>{
    const code=recommendationValue(design,index);
    if(!code)return;
    if(!byVariant.has(code))byVariant.set(code,[]);
    byVariant.get(code).push(design.rows[index]);
   });
   return [...byVariant].map(([code,sourceRows])=>{
    const summary=assessmentGroups({...design,rows:sourceRows},[],{includeMedia:false}).groups[0];
    const option=resolveRecommendation(code,catalogue,group.catalogOptions);
    const fitting=products.find(item=>item.id===option?.fittingId);
    const product=option?.exactProduct||fitting?.products?.find(item=>item.id===option?.productId);
    const price=option?.price;
    const budget=price===''||price==null||summary.missingLengths?null:Number(price)*summary.quantity;
    return {fitting,product,price,budget,id:recommendationDecisionKey(group.id,code),group,code,summary,
     option,
     label:recommendationLabel(code,catalogue,group.catalogOptions)};
   });
  });
 },[visibleData,catalogue]);
 const budgets=rows.map(row=>row.budget).filter(Number.isFinite);
 const totalBudget=budgets.length?budgets.reduce((total,budget)=>total+budget,0):null;
 const status=row=>recommendationDecision(visibleData.assessment,row.group.id,row.code);
 async function print(){
  if(printing||!paper.current||!rows.length)return;
  setPrinting(true);setPrintError('');
  try{await printRecommendedProducts(paper.current);}
  catch{setPrintError('Could not open the print preview. Try again.');}
  finally{setPrinting(false);}
 }
 async function decide(row,decision){
  if(saving.current)return;
  saving.current=true;setBusy(true);setPendingDecision({id:row.id,decision});setDecisionError(null);
  try{
   const option=row.option;
   const options=option?[{
    id:option.id,brand:option.brand,article:option.article,price:option.price,quantity:option.quantity,
    remarks:option.remarks,photo:option.photo,ratings:option.ratings,fittingId:option.fittingId,productId:option.productId
   }]:[];
   const groupsFor=assessment=>{
    const groups={...assessment.groups};
    if(decision===''){
     delete groups[row.id];
     const parent=groups[row.group.id];
     if(parent?.recommendation?.code===row.code){
      groups[row.group.id]={options:parent.options,selectedId:''};
     }
     return groups;
    }
    const saved={options,selectedId:option.id,recommendation:{code:row.code,status:decision}};
    groups[row.id]=saved;
    const siblings=rows.filter(item=>item.group.id===row.group.id);
    if(siblings.length===1&&row.group.sourceIndices.length===row.summary.sourceIndices.length){
     groups[row.group.id]=saved;
    }else if(groups[row.group.id]?.recommendation){
     delete groups[row.group.id];
    }
    return groups;
   };
   const save=assessment=>request('saveProductAssessment',{
    projectId,groups:groupsFor(assessment),expectedVersion:assessment.version
   },'POST',150000);
   const refresh=()=> (request.fresh||request)('getProductAssessment',{projectId},'POST',90000);
   let assessment;
   try{
    assessment=await save(data.assessment);
   }catch(error){
    if(/approve the exact recommended article/i.test(error.message)&&row.code.startsWith('catalog:')){
     throw Error('The live Apps Script deployment rejected the catalogue variant ID. Deploy the ProductAssessment.gs included with this update and try again.');
    }
    const latest=await refresh().catch(()=>null);
    if(!latest)throw error;
    setData(previous=>({...previous,assessment:latest}));
    if(recommendationDecision(latest,row.group.id,row.code)===decision)assessment=latest;
    else if(/another person updated product assessment/i.test(error.message))assessment=await save(latest);
    else throw error;
   }
   if(recommendationDecision(assessment,row.group.id,row.code)!==decision){
    throw Error('Apps Script returned without recording this decision. Check the active deployment and try again.');
   }
   setData(previous=>({...previous,assessment}));
  }catch(error){setDecisionError({id:row.id,message:error.message||'The decision could not be saved. Try again.'})}
  finally{saving.current=false;setBusy(false);setPendingDecision(null)}
 }
 if(!projectId)return <p>Select a project to view recommendations.</p>;
 if(!visibleData&&!error)return <TechnicalDocumentLoading>Loading recommendations…</TechnicalDocumentLoading>;
 return <section className="project-product-documents">
  {rows.length>0&&<div className="project-document-tools technical-themed-toolbar technical-design-toolbar product-document-toolbar">
   <button type="button" disabled={printing||busy} onClick={print}>{printing?'Preparing PDF…':'Print / Save PDF'}</button>
  </div>}
  {printError&&<p className="recommendation-decision-error" role="alert">{printError}</p>}
  <div className="project-document-paper" ref={paper}>
   <ScheduleHeading project={project} title={headingTitle} showNotes={!headingTitle}/>
   {visibleData&&
   <div className="project-quantities-scroll"><table className="project-quantities recommended-products-table">
    <thead><tr><th aria-label="Approved"></th><th>Fitting</th><th>Brand</th><th>Country</th><th>Specifications</th><th data-print-omit>Specification sheet</th><th>Quantity</th><th>Price</th><th>Budget</th></tr></thead>
    <tbody>{rows.map(row=>{
     const pending=pendingDecision?.id===row.id;
     const clientDecision=clientDecisions?.[row.group.code];
     const approved=clientDecision ? clientDecision.status==='Approved' : (pending?pendingDecision.decision:status(row))==='approved';
     const country=row.product?.country||row.product?.countryOfOrigin||row.product?.specs?.country;
     return <tr key={row.id} className={approved?'recommendation-approved-row':undefined}>
      <td className="recommended-approval-cell" aria-busy={pending}
       data-print-status={approved?'Approved':clientDecision?.status||(status(row)==='declined'?'Declined':'Pending')}>
       <input type="checkbox" aria-label={'Approve '+row.group.code+' '+row.label} checked={approved}
        disabled={onClientDecision ? !!clientDecision || !row.option : !canEdit||busy||(!approved&&(!row.option?.brand||!row.option?.article))}
        onChange={event=>onClientDecision ? onClientDecision(row.group.code,'approve') : decide(row,event.target.checked?'approved':'')}/>
       {onClientDecision&&!clientDecision&&<button type="button" onClick={()=>onClientDecision(row.group.code,'revision')}>Request change</button>}
       {clientDecision?.status==='Revision requested'&&<div title={clientDecision.note}>Revision requested</div>}
       {decisionError?.id===row.id&&<p className="recommendation-decision-error" role="alert">{decisionError.message}</p>}
      </td>
      <td><strong>{row.group.code}</strong></td>
      <td className="recommended-brand-cell">{row.option?<RecommendationProduct showBrandOnly option={row.option} product={row.product}/>:'Resolve catalogue product in Output'}</td>
      <td>{country||'—'}</td>
      <td>{row.label}</td>
      <td><button type="button" disabled={!row.product}
       onClick={()=>setPreview({fitting:row.fitting,product:row.product})}>View specification</button></td>
      <td><span className="recommended-fitting-quantity">{assessmentQuantityLabel(row.summary)}</span>
       {row.summary.circuits.length>0&&<div className="recommended-fitting-circuits">{row.summary.circuits.join(', ')}</div>}
      </td>
      <td>{amount(row.price)}</td><td>{amount(row.budget)}</td>
     </tr>;
    })}</tbody>
    {rows.length>0&&<tfoot><tr><th scope="row" colSpan={8}>Total Budget</th><td>{amount(totalBudget)}</td></tr></tfoot>}
   </table></div>
   }

   {visibleData&&!rows.length&&<p>No strong recommendations entered.</p>}
  </div>
  {error&&<p role="alert" style={{color:'#8b2f1b'}}>{error}</p>}
  {visibleData&&<button onClick={onNext}>Open Luminaire Schedule</button>}
  {preview&&<div className="vendor-editor-overlay"><section className="vendor-editor">
   <ProductSpecSheet {...preview} onClose={()=>setPreview(null)}/>
  </section></div>}
 </section>;
}
