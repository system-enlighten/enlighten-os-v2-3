import React,{useEffect,useMemo,useRef,useState} from 'react';
import {assessmentGroups} from './product-assessment.mjs';
import ScheduleHeading from './ScheduleHeading.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import {recommendationCatalogue,resolveRecommendation,recommendationLabel} from './RecommendationPicker.jsx';
import {recommendationValue,recommendationDecision,recommendationDecisionKey} from './recommendations.mjs';

export default function RecommendedProducts({project,projectId,request,canEdit,onNext}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
 const saving=useRef(false);
 const [pendingRow,setPendingRow]=useState(null);
 const [editingDecision,setEditingDecision]=useState(null);
 const [decisionError,setDecisionError]=useState(null);
 useEffect(()=>{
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
 },[projectId,request]);

 const catalogue=useMemo(()=>recommendationCatalogue(data?.products||[]),[data?.products]);
 const rows=useMemo(()=>{
  if(!data)return [];
  const {design,products}=data;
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
    return {id:recommendationDecisionKey(group.id,code),group,code,summary,
     option:resolveRecommendation(code,catalogue,group.catalogOptions),
     label:recommendationLabel(code,catalogue,group.catalogOptions)};
   });
  });
 },[data,catalogue]);
 const status=row=>recommendationDecision(data.assessment,row.group.id,row.code);
 async function decide(row,decision){
  if(saving.current)return;
  saving.current=true;setBusy(true);setPendingRow(row.id);setDecisionError(null);
  try{
   const option=row.option;
   const options=option?[{
    id:option.id,brand:option.brand,article:option.article,price:option.price,quantity:option.quantity,
    remarks:option.remarks,photo:option.photo,ratings:option.ratings,fittingId:option.fittingId,productId:option.productId
   }]:[];
   const saved={options,selectedId:decision==='approved'?option.id:'',recommendation:{code:row.code,status:decision}};
   const groupsFor=assessment=>{
   const groups={...assessment.groups,[row.id]:saved};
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
   setEditingDecision(null);
  }catch(error){setDecisionError({id:row.id,message:error.message||'The decision could not be saved. Try again.'})}
  finally{saving.current=false;setBusy(false);setPendingRow(null)}
 }
 function showSpec(option){
  const fitting=data.products.find(item=>item.id===option.fittingId);
  const product=option.exactProduct||fitting?.products.find(item=>item.id===option.productId);
  if(product)setPreview({fitting,product});
 }
 return <section className="project-product-documents">
  <div className="project-document-paper">
   <ScheduleHeading project={project}/>
   {data&&
   <div className="project-quantities-scroll"><table className="project-quantities">
    <thead><tr><th>Fitting</th><th>Circuit</th><th>Recommended variant</th><th>Manufacturer</th><th>Quantity</th><th>Client decision</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id} className={status(row)==='approved'?'recommendation-approved-row':undefined}>
     <td>{row.group.code}</td><td>{row.summary.circuits.join(', ')}</td>
     <td>{row.label}</td>
     <td>{row.option?<button type="button" onClick={()=>showSpec(row.option)}>{row.option.brand} · View specification</button>:'Resolve catalogue product in Output'}</td>
     <td>{row.summary.quantity} {row.summary.unit}</td>
     <td>
      <div className="recommendation-decision">
       <span role="status" className={'recommendation-decision-status '+(status(row)==='approved'?'is-approved':'')}>
        {pendingRow===row.id?'Saving…':({approved:'Approved',declined:'Declined'})[status(row)]||'Awaiting approval'}
       </span>
       {canEdit&&status(row)==='approved'&&editingDecision!==row.id&&
        <button type="button" className="recommendation-change-decision" disabled={busy}
         onClick={()=>setEditingDecision(row.id)}>Change decision</button>}
       {canEdit&&(status(row)!=='approved'||editingDecision===row.id)&&<div className="recommendation-decision-actions">
        <button type="button" disabled={busy||status(row)==='approved'||!row.option?.brand||!row.option?.article} onClick={()=>decide(row,'approved')}>Approve</button>
        <button type="button" disabled={busy||status(row)==='declined'} onClick={()=>decide(row,'declined')}>Decline</button>
        {status(row)==='approved'&&<button type="button" className="recommendation-change-decision" disabled={busy}
         onClick={()=>{setEditingDecision(null);setDecisionError(null)}}>Cancel</button>}
       </div>}
      </div>
      {decisionError?.id===row.id&&<p className="recommendation-decision-error" role="alert">{decisionError.message}</p>}
     </td>
    </tr>)}</tbody>
   </table></div>
   }
   {!data&&!error&&<p>Loading recommendations…</p>}
   {data&&!rows.length&&<p>No strong recommendations entered.</p>}
  </div>
  {error&&<p role="alert" style={{color:'#8b2f1b'}}>{error}</p>}
  {data&&<button onClick={onNext}>Open Luminaire Schedule</button>}
  {preview&&<div className="vendor-editor-overlay"><section className="vendor-editor">
   <ProductSpecSheet {...preview} onClose={()=>setPreview(null)}/>
  </section></div>}
 </section>;
}
