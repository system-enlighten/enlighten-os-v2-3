import catalogue from '../public/technical-library/database.json' with {type:'json'};
import {assessmentGroups,assessmentSelection,selectedAssessment} from '../src/product-assessment.mjs';
import {buildColumnTable} from '../src/technical-column-logic.mjs';
import {finalScheduleRows,selectedProjectSpecSheets} from '../src/project-product-documents.mjs';
import {dashboardZoneKey} from '../src/dashboard-output-coverage.mjs';
import {readProjectDocumentation} from './technical-documentation.js';
import {readProjectProductAssessment} from './product-assessments.js';
import {listTechnicalFittings} from './technical-tables.js';
import {listVendorProjectFittings} from './vendor-schedule.js';

const coveredCircuits=(data,zones)=>buildColumnTable(data,zones).rows.filter(row=>row.zone);

export function documentationAreaStatuses({data,assessment,products,zones,nativeOutput}){
  const states=new Map();
  if (nativeOutput?.circuits?.length) {
    const native={headers:['CN'],rows:nativeOutput.circuits.map(cn=>[cn])};
    for(const row of coveredCircuits(native,zones))states.set(dashboardZoneKey(row.zone),{
      status:'In-progress',reason:'Technical Table workbook Output uploaded.'
    });
  }
  const circuits=coveredCircuits(data,zones);
  if(!circuits.length)return Object.fromEntries(states);
  const choices=selectedAssessment(assessment);
  const circuitBySource=new Map(circuits.flatMap(circuit=>circuit.sourceIndices.map(index=>[index,circuit])));
  const groups=choices.size?assessmentGroups(data,products,{includeMedia:false,splitVariants:true}).groups.map(group=>{
    const circuitRows=[...new Set(group.sourceIndices.map(index=>circuitBySource.get(index)).filter(Boolean))];
    return {...group,headers:data.headers,rows:group.sourceIndices.map(index=>data.rows[index]),circuitRows,
      areas:[...new Set(circuitRows.map(({zone})=>zone.floor+' · '+(zone.area||zone.room)))]};
  }):[];
  const schedule=new Map(finalScheduleRows(groups,products,assessment).map(row=>[row.id,row]));
  const specs=new Set(selectedProjectSpecSheets(groups,products,assessment).sheets.filter(sheet=>sheet.complete).flatMap(sheet=>sheet.sources));
  const groupIdsBySource=new Map(groups.flatMap(group=>group.sourceIndices.map(index=>[index,group.id])));
  const ready=groupId=>{
    const option=assessmentSelection(groups.find(group=>group.id===groupId)||{},assessment,groups),row=schedule.get(groupId);
    return option?.brand?.trim()&&option?.article?.trim()&&row&&row.quantity>0&&!row.missingLengths&&specs.has(groupId);
  };
  const byArea=new Map();
  for(const circuit of circuits){
    const key=dashboardZoneKey(circuit.zone),previous=byArea.get(key)??true;
    byArea.set(key,previous&&circuit.sourceIndices.every(index=>ready(groupIdsBySource.get(index))));
  }
  for(const [key,complete] of byArea){
    if(states.has(key)&&String(nativeOutput.updatedAt||'')>String(data.updatedAt||''))continue;
    if(complete)states.set(key,{status:'Completed',date:[data.updatedAt,assessment.updatedAt].filter(Boolean).sort().at(-1)||'',
      reason:'Product assessment, final Luminaire Schedule and Spec Sheet are ready for this area.'});
    else states.set(key,{status:'In-progress',reason:'Technical Table Output uploaded. Product assessment or final product documents still need work.'});
  }
  return Object.fromEntries(states);
}

export async function dashboardDocumentationProgress(tx,projectId,zones,user){
  const data=await readProjectDocumentation(tx,projectId);
  const [workbook]=await tx.rows(`SELECT cells->'nativeOutput' AS output FROM enlighten_operational.technical_workbooks
    WHERE cells->>'projectId'=$1 AND cells->'nativeOutput'->>'workbookId'=(cells->>'dataJson')::jsonb->>'workbookId' LIMIT 1`,[projectId]);
  const nativeOutput=workbook?.output;
  const empty={groups:{}};
  if(!data.rows.length)return documentationAreaStatuses({data,assessment:empty,products:[],zones,nativeOutput});
  const assessment=await readProjectProductAssessment(tx,projectId);
  if(!selectedAssessment(assessment).size)return documentationAreaStatuses({data,assessment,products:[],zones,nativeOutput});
  const database={rows:tx.rows,transaction:work=>work(tx)};
  const updates=await listTechnicalFittings({}, {user,database});
  const vendor=await listVendorProjectFittings({projectId},{user,database});
  const products=new Map((catalogue.fittings||[]).map(fitting=>[fitting.id,fitting]));
  for(const fitting of updates)products.set(fitting.id,{...products.get(fitting.id),...fitting});
  for(const fitting of vendor)products.set(fitting.id,fitting);
  return documentationAreaStatuses({data,assessment,products:[...products.values()].filter(fitting=>!fitting.deleted),zones,nativeOutput});
}
