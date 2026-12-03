import React,{useEffect,useState} from 'react';
import ClientPortal from './ClientPortal.jsx';
import {assessmentGroups} from '../product-assessment.mjs';
import {designRequirements} from '../vendor-schedule-requirements.mjs';
import './client.css';

function clientFacingProject(project) {
  const sheets = project.technicalSheets;
  if (!sheets?.assessment?.design) return project;
  const {design,products} = sheets.assessment;
  const groups = assessmentGroups(design,products,{includeMedia:false}).groups;
  return {
    ...project,
    products:project.products.map(product=>{
      const group = groups.find(row=>row.code===product.id);
      return {...product,qty:group?.quantity ?? product.qty};
    }),
    technicalSheets:{...sheets,schedule:groups.map(group=>({
      id:group.id,code:group.code,type:group.type,category:'',quantity:group.quantity,unit:group.unit,
      requirements:designRequirements(design,group,[]),
    }))},
  };
}

export default function StudioClientWorkspace({request}) {
  const [projects,setProjects] = useState([]);
  const [selected,setSelected] = useState('');
  const [loaded,setLoaded] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [revision,setRevision] = useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');
    request('getClientPortalProjects',{},'POST',60000).then(rows=>{
      if(!active)return;
      setProjects(rows);setSelected(id=>rows.some(row=>row.id===id)?id:rows[0]?.id||'');
    }).catch(error=>{if(active){setProjects([]);setSelected('');setError(error.message);}})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[request,revision]);
  useEffect(()=>{
    if (!selected) return;
    let active=true;
    setLoaded(null);setError('');
    request('getClientPortalProject',{projectId:selected},'POST',90000).then(data=>{
      if(active)setLoaded({...data,project:clientFacingProject(data.project)});
    }).catch(error=>{if(active)setError(error.message);});
    return ()=>{active=false;};
  },[selected,request,revision]);
  return <>
    <div className="studio-client-controls">
      {projects.length>1&&<label>Project <select value={selected} onChange={event=>{setLoaded(null);setSelected(event.target.value);}}>
        {projects.map(project=><option key={project.id} value={project.id}>{project.number} · {project.name}</option>)}
      </select></label>}
      <button type="button" onClick={()=>{setLoaded(null);setRevision(number=>number+1);}}>Refresh Studio data</button>
    </div>
    {error&&<p className="studio-client-message" role="alert">{error}</p>}
    {!error&&(loading||selected&&!loaded)&&<p className="studio-client-message" role="status">Loading shared Studio project data…</p>}
    {!loading&&!error&&!projects.length&&<p className="studio-client-message">No projects have been shared with this Google account.</p>}
    {!error&&loaded?.project.id===selected&&<ClientPortal project={loaded.project} access={loaded.access} preview={false} requestPdf={request}/>}
  </>;
}
