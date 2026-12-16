import React,{useEffect,useMemo,useState} from 'react';
import ProductAssessment from '../ProductAssessment.jsx';
import RecommendedProducts from '../RecommendedProducts.jsx';
import VendorSchedule, {ScheduleTable} from '../VendorSchedule.jsx';
import ScheduleHeading from '../ScheduleHeading.jsx';
import '../ProductAssessment.css';
import {assessmentGroups, assessmentKey, catalogOptionsForCode} from '../product-assessment.mjs';

const unavailableRequest = async () => {throw Error('This issued sheet is read-only.');};

export function sampleTechnicalSheets(project) {
  const products = project.boq.items.map(item => ({
    id:`fitting-${item.id}`, fittingType:item.id, category:item.name,
    products:[{id:`product-${item.id}`,brand:item.vendor,model:`MODEL-${item.id}`,country:'India',notes:item.spec,specs:{article:`MODEL-${item.id}`,price:item.unitPrice}}],
  }));

  const design = {
    headers:['CN','HOUSING NUMBER','TYPE','LENGTH IN METRE','STRONG RECOMMENDATION'],
    rows:project.boq.items.flatMap(item => Array.from({length:item.unit === 'm' ? 1 : item.quantity},() => [
      item.id === 'DL-01' ? 'A1' : 'B1',item.id,item.name,item.unit === 'm' ? item.quantity : '',
      item.id === 'DL-01' ? `MODEL-${item.id}` : '',
    ])),
  };

  const linearOption = catalogOptionsForCode('LL-02',products)[0];
  const assessment = {version:'sample-1',groups:{[assessmentKey('LL-02',true)]:{options:[linearOption],selectedId:''}}};
  return {
    recommendations:{design,assessment,products},
    assessment:{design,assessment,products},
    schedule:project.boq.items.map(item => ({
      id:item.id, code:item.id, type:item.name, category:item.area, requirements:item.spec,
      quantity:item.quantity, unit:item.unit,
    })),
  };
}

function clientAssessmentSnapshot(sheet,options,selections) {
  if (!sheet) return null;
  const slots = new Map();
  for (const offer of options) {
    const id = offer.productId;
    if (!slots.has(id)) slots.set(id,{id:'vendor-client-'+id,fittingType:id,products:[]});
    slots.get(id).products.push({id:offer.id,brand:offer.brand,model:offer.model,notes:offer.notes,
      specs:{article:offer.model,price:offer.price,datasheet:offer.datasheet}});
  }
  const products = [...(sheet.products || []),...slots.values()];
  const groups = Object.fromEntries(assessmentGroups(sheet.design,products,{includeMedia:false,splitVariants:true}).groups.map(group => {
    const selected = group.catalogOptions.find(option => option.productId === selections[group.code]);
    return [group.id,{options:group.catalogOptions,selectedId:selected?.id || ''}];
  }));
  return {...sheet,products,assessment:{...sheet.assessment,groups}};
}

export default function ClientStudioSheets({page,project,decisions,onDecision,options,selections,technicalRequest,manualMail}) {
  const sheets = project.technicalSheets;
  const [vendorFittings,setVendorFittings]=useState(null);
  useEffect(()=>{
    if(page!=='assessment'||!technicalRequest)return;
    let live=true;
    technicalRequest('listVendorSchedules',{projectId:project.id},'POST',90000).then(data=>{
      if(!live)return;
      const submitted=new Set(data.invitations.filter(invitation=>['submitted','approved'].includes(invitation.status)).map(invitation=>invitation.id));
      setVendorFittings(data.products.filter(row=>submitted.has(row.invitationId)).map(row=>({
        id:'vendor-'+row.id,fittingType:row.code,category:row.category,scheduleItemId:row.itemId,products:[{...row.product,accessories:row.accessories}],
      })));
    }).catch(()=>{});
    return()=>{live=false;};
  },[page,project.id,technicalRequest]);
  const refreshedProducts=useMemo(()=>vendorFittings?[
    ...(sheets?.assessment?.products||[]).filter(fitting=>!String(fitting.id).startsWith('vendor-')),...vendorFittings
  ]:null,[vendorFittings,sheets]);
  if (!sheets) return <p>Enlighten will share the project sheets here after they are ready.</p>;

  const studioSnapshot=!!sheets.scheduleSnapshot;
  if (page === 'technical') return <RecommendedProducts project={project} projectId={project.id} snapshot={sheets.recommendations} headingTitle={studioSnapshot?undefined:"Recommended Products"}
    request={unavailableRequest} clientDecisions={decisions} onClientDecision={onDecision} onNext={() => {window.location.hash='vendors';}}/>;
  if (page === 'vendors'&&studioSnapshot) return <VendorSchedule project={project} projectId={project.id}
    request={technicalRequest||unavailableRequest} snapshot={sheets.scheduleSnapshot} clientMode manualMail={manualMail} canEdit={!!technicalRequest} onAssessment={()=>{window.location.hash='assessment';}}/>;
  if (page === 'vendors') return <section className="vendor-schedule"><div className="project-document-paper">
    <ScheduleHeading project={project} title="Luminaire Schedule Design"/><ScheduleTable items={sheets.schedule} products={sheets.scheduleOffers || []}/>
  </div></section>;
  if (page !== 'assessment') return null;
  const sheet = studioSnapshot&&!options.length?sheets.assessment:clientAssessmentSnapshot(sheets.assessment,options,selections);
  if (!sheet) return <p>Enlighten will share Product Assessment when it is ready.</p>;
  const products=refreshedProducts||sheet.products;
  return <ProductAssessment project={project} projectId={project.id} request={technicalRequest||unavailableRequest} clientMode canRequest={!!technicalRequest} canEdit={false}
    snapshot includeRecommendations={!studioSnapshot} initialData={sheet.design} initialAssessment={sheet.assessment} initialProducts={products}/>;
}
