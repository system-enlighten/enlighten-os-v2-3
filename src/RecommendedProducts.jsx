import React,{useEffect,useMemo,useState} from 'react';
import {assessmentGroups} from './product-assessment.mjs';
import ScheduleHeading from './ScheduleHeading.jsx';
import ProductSpecSheet from './ProductSpecSheet.jsx';
import {recommendationCatalogue,resolveRecommendation,recommendationLabel} from './RecommendationPicker.jsx';
import {recommendationValue,recommendationDecision,recommendationDecisionKey} from './recommendations.mjs';

export default function RecommendedProducts({project,projectId,request,canEdit,onNext}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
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
  setBusy(true);setError('');
  try{
   const option=row.option;
   const options=option?[{
    id:option.id,brand:option.brand,article:option.article,price:option.price,quantity:option.quantity,
    remarks:option.remarks,photo:option.photo,ratings:option.ratings,fittingId:option.fittingId,productId:option.productId
   }]:[];
   const saved={options,selectedId:decision==='approved'?option.id:'',recommendation:{code:row.code,status:decision}};
   const groups={...data.assessment.groups,[row.id]:saved};
   const siblings=rows.filter(item=>item.group.id===row.group.id);
   if(siblings.length===1&&row.group.sourceIndices.length===row.summary.sourceIndices.length){
    groups[row.group.id]=saved;
   }else if(groups[row.group.id]?.recommendation){
    delete groups[row.group.id];
   }
   const assessment=await request('saveProductAssessment',{projectId,groups,expectedVersion:data.assessment.version},'POST',150000);
   setData(previous=>({...previous,assessment}));
  }catch(error){setError(error.message)}
  finally{setBusy(false)}
 }
 function showSpec(option){
  const fitting=data.products.find(item=>item.id===option.fittingId);
  const product=option.exactProduct||fitting?.products.find(item=>item.id===option.productId);
  if(product)setPreview({fitting,product});
 }
 return <section className="project-product-documents">
  <ScheduleHeading project={project}/>
  <h3>Strong recommendations · Client approval</h3>
  <p>Choose variants in Output, then record the client’s decision for each variant here.</p>
  {error&&<p role="alert">{error}</p>}
  {!data&&!error&&<p>Loading recommendations…</p>}
  {data&&<>
   <div className="project-quantities-scroll"><table className="project-quantities">
    <thead><tr><th>Fitting</th><th>Circuit</th><th>Recommended variant</th><th>Manufacturer</th><th>Quantity</th><th>Client decision</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}>
     <td>{row.group.code}</td><td>{row.summary.circuits.join(', ')}</td>
     <td>{row.label}{row.option?.details&&<div>{row.option.details}</div>}</td>
     <td>{row.option?<button type="button" onClick={()=>showSpec(row.option)}>{row.option.brand} · View specification</button>:'Resolve catalogue product in Output'}</td>
     <td>{row.summary.quantity} {row.summary.unit}</td>
     <td>{status(row)||'Awaiting approval'} {canEdit&&<>
      <button disabled={busy||!row.option||!row.option.brand||!row.option.article} onClick={()=>decide(row,'approved')}>Approve</button>
      <button disabled={busy} onClick={()=>decide(row,'declined')}>Decline</button>
     </>}</td>
    </tr>)}</tbody>
   </table></div>
   {!rows.length&&<p>No strong recommendations entered.</p>}
   <button disabled={rows.some(row=>!status(row))} onClick={onNext}>Continue to remaining fittings</button>
  </>}
  {preview&&<div className="vendor-editor-overlay"><section className="vendor-editor">
   <ProductSpecSheet {...preview} onClose={()=>setPreview(null)}/>
  </section></div>}
 </section>;
}
