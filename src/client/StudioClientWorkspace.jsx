import React,{useCallback,useEffect,useState} from 'react';
import ClientPortal from './ClientPortal.jsx';
import {assessmentGroups} from '../product-assessment.mjs';
import {StudioWorkspaceLoading} from '../WorkspaceActivity.jsx';
import './client.css';

async function clientFacingProject(project) {
  const sheets=project.technicalSheets;
  if(!sheets?.design)return project;
  let seed=[];
  let catalogueError='';
  try{
    const response=await fetch('/technical-library/database.json');
    if(!response.ok)throw Error();
    seed=(await response.json()).fittings;
  }catch{
    catalogueError='The base Product Database could not load. Saved project records are available below.';
  }
  const catalogue=new Map(seed.map(fitting=>[fitting.id,fitting]));
  for(const fitting of sheets.catalogue){
    catalogue.set(fitting.id,{...catalogue.get(fitting.id),...fitting});
  }
  const fittings=[...catalogue.values()].filter(fitting=>!fitting.deleted);
  const assessmentFittings=[...fittings,...sheets.assessmentFittings];
  const groups=assessmentGroups(sheets.design,assessmentFittings,{includeMedia:false}).groups;
  const quantities=new Map(groups.map(group=>[group.code,group.quantity]));
  const design={...sheets.design,assessmentZones:sheets.zones};
  return {...project,products:project.products.map(product=>({...product,qty:quantities.get(product.id)??product.qty})),
    technicalSheets:{
      recommendations:{design,assessment:sheets.assessment,products:fittings},
      assessment:{design,assessment:sheets.assessment,products:assessmentFittings},
      scheduleSnapshot:{data:{d:design,z:sheets.zones,fittings,assessment:sheets.assessment},vendors:sheets.vendors},
      catalogueError,
    },
  };
}

export default function StudioClientWorkspace({request}) {
  const [projects,setProjects] = useState([]);
  const [selected,setSelected] = useState('');
  const [loaded,setLoaded] = useState(null);
  const [error,setError] = useState('');
  const technicalRequest=useCallback((operation,payload,method,timeout)=>request('clientTechnicalWorkflow',{
    projectId:selected,operation,payload
  },'POST',timeout),[request,selected]);
  const [loading,setLoading] = useState(true);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');
    request('getClientPortalProjects',{},'POST',60000).then(rows=>{
      if(!active)return;
      setProjects(rows);setSelected(id=>rows.some(row=>row.id===id)?id:rows.find(row=>row.id===new URLSearchParams(window.location.search).get('project'))?.id||rows[0]?.id||'');
    }).catch(error=>{if(active){setProjects([]);setSelected('');setError(error.message);}})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[request]);
  useEffect(()=>{
    if (!selected) return;
    let active=true;
    setLoaded(null);setError('');
    request('getClientPortalProject',{projectId:selected},'POST',90000).then(async data=>{
      if(!active)return;
      const project=await clientFacingProject(data.project);
      if(active)setLoaded({...data,project});
    }).catch(error=>{if(active)setError(error.message);});
    return ()=>{active=false;};
  },[selected,request]);
  if (!error&&(loading||selected&&!loaded)) return <StudioWorkspaceLoading fullHeight/>;
  return <>
    {projects.length>1&&<div className="studio-client-controls"><label>Project <select value={selected} onChange={event=>{setLoaded(null);setSelected(event.target.value);}}>
        {projects.map(project=><option key={project.id} value={project.id}>{project.number} · {project.name}</option>)}
      </select></label></div>}
    {error&&<p className="studio-client-message" role="alert">{error}</p>}
    {!loading&&!error&&!projects.length&&<p className="studio-client-message">No projects have been shared with this Google account.</p>}
    {!error&&loaded?.project.id===selected&&<ClientPortal project={loaded.project} access={loaded.access} preview={false} requestPdf={request} technicalRequest={loaded.access.canManageTechnical?technicalRequest:undefined} manualMail={loaded.access.manualMail}/>}
  </>;
}
