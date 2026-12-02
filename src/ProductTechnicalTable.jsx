import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import {useTechnicalBackgroundRefresh} from './useTechnicalBackgroundRefresh.js';
import React,{useEffect,useState} from 'react';
import GeneratedTechnicalTable from './GeneratedTechnicalTable.jsx';
export default function ProductTechnicalTable({projectId,projectName,projectCode,request}){
 const [assessment,setAssessment]=useState(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;setAssessment(null);setError('');if(projectId)request('getProductAssessment',{projectId},'POST',90000).then(r=>live&&setAssessment(r)).catch(e=>live&&setError(e.message));return()=>{live=false}},[projectId,revision]);
 useTechnicalBackgroundRefresh({request,action:'getProductAssessment',projectId,enabled:!!assessment,onUpdate:next=>setAssessment(current=>current?.version===next.version?current:next)});
 return <>{error&&<p role="alert">{error}</p>}{projectId&&!assessment&&!error&&<TechnicalDocumentLoading>Loading selected products…</TechnicalDocumentLoading>}{assessment&&<GeneratedTechnicalTable key={projectId} projectId={projectId} projectName={projectName} projectCode={projectCode} request={request} canEdit={false} productAssessment={assessment} onRefreshProducts={()=>{request.invalidate?.('getProductAssessment',{projectId});request.invalidate?.('getTechnicalDocumentation',{projectId});request.invalidate?.('listTechnicalFittings');setRevision(n=>n+1);}}/>}</>;
}
