import {assessmentGroups,assessmentSelection} from './product-assessment.mjs';
import {recommendationCodes,recommendationApproved} from './recommendations.mjs';
import {buildColumnTable} from './technical-column-logic.mjs';
import {selectedProductTechnicalRows} from './product-technical.mjs';
import {selectedProjectSpecSheets,finalScheduleRows} from './project-product-documents.mjs';

export const documentationStageLabels=[
 ['table','Technical Table | Design'],['recommendations','Recommended Products'],['schedule-design','Luminaire Schedule | Design'],['assessment','Product Assessment'],['product-table','Technical Table | Product'],['documents','Schedule & Specification Sheets'],['ready','Ready for Issue']
];

export function documentationProgress(data,zones,assessment,products){
 const {groups,warnings}=assessmentGroups(data,products,{includeMedia:false});
 const circuits=buildColumnTable(data,zones,products).rows;
 const covered=new Set(circuits.flatMap(r=>r.sourceIndices));
 const designReady=groups.length>0&&warnings.length===0&&covered.size===data.rows.length&&circuits.every(r=>r.zone&&r.code&&r.application);
 const recommendations=groups.filter(g=>recommendationCodes(data,g).length);
 const decided=recommendations.filter(g=>{
  const decision=assessment.groups?.[g.id]?.recommendation;
  return decision?.code===recommendationCodes(data,g).join(' / ')&&(decision.status==='declined'||recommendationApproved(assessment,g.id));
 });
 const decisionsReady=designReady&&decided.length===recommendations.length;
 const productGroups=assessmentGroups(data,products,{includeMedia:false,splitVariants:true}).groups;
 const remaining=productGroups.filter(g=>!recommendationApproved(assessment,g.baseId));
 const approved=remaining.filter(g=>{const option=assessmentSelection(g,assessment,productGroups);return option?.brand&&option?.article;});
 const scheduleReady=decisionsReady&&remaining.every(g=>g.quantity>0&&!g.missingLengths);
 const assessmentReady=scheduleReady&&approved.length===remaining.length;
 const productTable=selectedProductTechnicalRows(circuits,assessment,products,data);
 const productReady=assessmentReady&&circuits.length>0&&new Set(productTable.rows.flatMap(row=>row.sourceIndices)).size===covered.size&&productTable.warnings.length===0;
 const quantities=productGroups.map(g=>({...g,rows:g.sourceIndices.map(i=>data.rows[i]),headers:data.headers,circuitRows:circuits.filter(r=>r.sourceIndices.some(i=>g.sourceIndices.includes(i))),areas:[]}));
 const sheets=selectedProjectSpecSheets(quantities,products,assessment);
 const documentsReady=productReady&&finalScheduleRows(quantities,products,assessment).length===productGroups.length&&sheets.selectedCount===productGroups.length&&sheets.sheets.every(s=>s.complete);
 const details=[
  ['table','Technical Table | Design',designReady,groups.length?groups.length+' fitting types':'Upload design Output'],
  ['recommendations','Recommended Products',decisionsReady,recommendations.length?decided.length+' of '+recommendations.length+' decisions':'No recommendations entered'],
  ['schedule-design','Luminaire Schedule | Design',scheduleReady,remaining.length?remaining.length+' fittings for assessment':'No remaining fittings'],
  ['assessment','Product Assessment',assessmentReady,approved.length+' of '+remaining.length+' selected'],
  ['product-table','Technical Table | Product',productReady,productTable.rows.length+' of '+circuits.length+' circuits'],
  ['documents','Schedule & Specification Sheets',documentsReady,documentsReady?'Generated from selections':'Awaiting final products'],
  ['ready','Ready for Issue',documentsReady,documentsReady?'Documentation ready':'Awaiting completion']
 ];
 let priorDone=true;
 return details.map(([id,label,complete,detail])=>{
  const status=complete&&priorDone?'complete':priorDone?'current':'pending';
  priorDone=priorDone&&complete;
  return {id,label,status,detail};
 });
}
