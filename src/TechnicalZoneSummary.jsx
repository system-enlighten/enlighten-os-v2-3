import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import React,{useEffect,useMemo,useRef,useState}from'react';
import{buildZoneSummary,formatZoneLoad,zoneLoadTotal}from'./technical-zone-summary.mjs';
import {documentationProgress,documentationStageLabels} from './documentation-progress.mjs';
import source from'./technical-documentation.json';
import'./TechnicalDocumentation.css';
export default function TechnicalZoneSummary({projectId,projectName,projectCode,request,onStage}){
 const [showReview,setShowReview]=useState(false);
 const [deferredByProject,setDeferredByProject]=useState({});
 const [preferenceError,setPreferenceError]=useState('');
 const deferredKey='lighting-zone-deferred-loads:'+projectId;
 const deferred=useMemo(()=>{
  if(deferredByProject[projectId])return deferredByProject[projectId];
  try{
   const saved=JSON.parse(localStorage.getItem(deferredKey)||'[]');
   return new Set(Array.isArray(saved)?saved:[]);
  }catch{return new Set();}
 },[deferredByProject,projectId,deferredKey]);
 function toggleDeferred(id,checked){
  const next=new Set(deferred);
  if(checked)next.add(id);
  else next.delete(id);
  try{
   localStorage.setItem(deferredKey,JSON.stringify([...next]));
   setPreferenceError('');
  }catch{setPreferenceError('Deferred circuits could not be saved for this browser.');}
  setDeferredByProject(previous=>({...previous,[projectId]:next}));
 }
 useEffect(()=>{setShowReview(false);setPreferenceError('')},[projectId]);
 const [progress,setProgress]=useState(null),[progressError,setProgressError]=useState('');
 const [data,setData]=useState(null),[zones,setZones]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0),[fit,setFit]=useState(true),[width,setWidth]=useState(1200);const generation=useRef(0),host=useRef(null);
 useEffect(()=>{const observer=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));if(host.current)observer.observe(host.current);return()=>observer.disconnect()},[]);
 useEffect(()=>{const n=++generation.current;setData(null);setZones([]);setError('');setBusy(false);if(!projectId)return;setBusy(true);Promise.all([request('getTechnicalDocumentation',{projectId},'POST',90000),request('listFloorZones',{projectId},'POST',90000)]).then(([d,z])=>{if(n===generation.current){setData(d);setZones(z)}}).catch(e=>{if(n===generation.current)setError(e.message)}).finally(()=>{if(n===generation.current)setBusy(false)});return()=>{generation.current++}},[projectId,revision]);
 useEffect(()=>{let live=true;setProgress(null);setProgressError('');if(!data||!projectId)return;Promise.all([request('getProductAssessment',{projectId},'POST',90000),fetch('/technical-library/database.json').then(r=>{if(!r.ok)throw Error('Catalogue unavailable');return r.json()}),request('listTechnicalFittings',{},'GET',90000),request('listVendorProjectFittings',{projectId},'POST',90000)]).then(([assessment,seed,updates,vendor])=>{if(!live)return;const fittings=new Map(seed.fittings.map(f=>[f.id,f]));[...updates,...vendor].forEach(f=>fittings.set(f.id,{...fittings.get(f.id),...f}));setProgress(documentationProgress(data,zones,assessment,[...fittings.values()].filter(f=>!f.deleted)))}).catch(e=>live&&setProgressError(e.message));return()=>{live=false}},[data,zones,projectId,revision,request]);
 const summary=useMemo(()=>buildZoneSummary(data||{},zones,deferred),[data,zones,deferred]),totalLoad=zoneLoadTotal(summary),sheet=source.zones,widths=[...sheet.widths,...(showReview?[250]:[])],tableWidth=widths.reduce((a,b)=>a+b,0),scale=fit?Math.max(.1,Math.min(1,(width-59)/(tableWidth*4/3))):1;
 // Match the design table's fit-to-width typography on the same sheet.
 const designWidth=[...source.table.widths,150].reduce((total,value)=>total+value,0)*4/3;
 const typeScale=Math.max(.1,Math.min(1,(width-32)/designWidth))/scale;
 const style=(c,header=false)=>{const original=sheet.cells[header?0:2][c];return {padding:'4pt',border:'0.5pt solid #999',fontFamily:original.font?.includes('Founders')?'TechnicalFounders':'TechnicalHelvetica',fontSize:(original.size*typeScale)+'pt',fontWeight:original.bold?600:400,textAlign:'center',verticalAlign:'middle',whiteSpace:'pre-wrap',overflowWrap:'anywhere',background:header?'#bff81c':c===0?'#e5e5e5':'white',color:'#000'}};
 return <div ref={host}>{!projectId?<p>Select a project to calculate its zones.</p>:<>{error&&<p role="alert" style={{color:'#a23424'}}>{error}</p>}{busy&&<TechnicalDocumentLoading>Calculating project zones…</TechnicalDocumentLoading>}{data&&<><div className="technical-themed-toolbar technical-design-toolbar lighting-zone-controls"><button type="button" onClick={()=>setFit(v=>!v)}>{fit?'View at 100%':'Fit to width'}</button><button type="button" disabled={busy} onClick={()=>{request.invalidate?.('getTechnicalDocumentation',{projectId});request.invalidate?.('listFloorZones',{projectId});request.invalidate?.('getProductAssessment',{projectId});request.invalidate?.('listTechnicalFittings');request.invalidate?.('listVendorProjectFittings',{projectId});setRevision(n=>n+1)}}>Refresh zones</button><span className="technical-toolbar-status">{summary.rows.length} zones · {Math.round(scale*100)}%</span></div>{!summary.hasOutput&&<p>Upload Output to calculate circuits, luminaires and connected load.</p>}<div className="lighting-zone-sheet">
 <header className="technical-document-heading">
  <h1>Lighting Zone Summary</h1>
  {projectName&&<h2>{projectName}</h2>}
  <p>Circuits, luminaires and connected lighting load by floor and area. Partial loads include the wattage available in the project Output.</p>
 </header>
 <section className="documentation-progress" aria-label="Documentation progress" style={{width:tableWidth*scale*4/3}}>{progressError&&<p role="alert">Progress could not be verified. {progressError}</p>}{!progress&&!progressError&&<p role="status">Checking documentation progress…</p>}<ol>{(progress||documentationStageLabels.map(([id,label])=>({id,label,status:'pending',detail:'',unknown:true}))).map(stage=><li key={stage.id} className={'documentation-stage '+stage.status}><button type="button" disabled={stage.id==='ready'} onClick={()=>onStage?.(stage.id)}><span className="documentation-stage-dot" aria-hidden="true">{stage.status==='complete'?'✓':''}</span><strong>{stage.label}</strong><small>{stage.detail}</small><span className="documentation-stage-state">{stage.unknown?'Not verified':stage.status==='complete'?'Ready':stage.status==='current'?'In progress':'Pending'}</span></button></li>)}</ol></section>
 <p className="technical-file-heading">{projectCode||projectId} - LIGHTING ZONES 01</p>
 <div className="technical-pricing-layout lighting-zone-layout"><div className="technical-pricing-scroll lighting-zone-scroll"><table className="lighting-zone-table" aria-label="Lighting Zone Summary" style={{zoom:scale,width:tableWidth+'pt',tableLayout:'fixed',borderCollapse:'collapse'}}><colgroup>{widths.map((w,i)=><col key={i} style={{width:w+'pt'}}/>)}</colgroup><thead><tr style={{height:sheet.heights[0]*typeScale+'pt'}}>{sheet.cells[0].map((c,i)=><th key={i} scope="col" className={i===6?'lighting-zone-load':undefined} style={style(i,true)}>{i===2?'Area (sq ft)':i===6?'Connected load (W)':c.text}</th>)}{showReview&&<th scope="col" className="lighting-zone-review-edge" style={style(1,true)}>Review</th>}</tr></thead><tbody>{summary.rows.map(row=><tr key={row.id} data-zone={row.code} style={{height:sheet.heights[2]*typeScale+'pt'}}>{[row.code,row.area,row.squareFeet,row.floor,row.totalCircuits??'—',row.totalLuminaires??'—',<span title={row.partial?`${row.missingLoads} entries lack a calculable load`:undefined}>{formatZoneLoad(row)}{row.partial&&<small style={{display:'block',fontSize:'0.8em',color:'#9d5c1d'}}>Partial · {row.missingLoads} missing</small>}</span>].map((value,i)=><td key={i} className={i===6?'lighting-zone-load':i===1?'lighting-zone-area':undefined} data-partial={i===6&&row.partial?'true':undefined} style={style(i)}>{value===''?'\u00a0':value}</td>)}{showReview&&<td className="lighting-zone-area lighting-zone-review-edge" style={style(1)}>
  {row.reviewNotes.map(note=><div key={note}>{note}</div>)}
  {row.loadReviews.map(item=><label className="lighting-zone-load-review" key={item.id}>
   <input type="checkbox" checked={item.excluded} aria-label={`Defer load for circuit ${item.cn} in ${row.floor} zone ${row.code}`} onChange={event=>toggleDeferred(item.id,event.target.checked)}/>
   <span><strong>{item.cn}</strong>{item.excluded?' · Load deferred':` · ${item.rows.join(' ')}`}</span>
  </label>)}
 </td>}</tr>)}
 {showReview&&summary.unassignedWarnings.length>0&&<tr><th scope="row" colSpan={7} style={style(1)}>Unassigned Output rows</th>
  <td className="lighting-zone-area lighting-zone-review-edge" style={style(1)}>{summary.unassignedWarnings.join('\n')}</td></tr>}
 </tbody><tfoot><tr><th colSpan={6} scope="row" style={{...style(0),textAlign:'right',fontWeight:700,background:'#e5e5e5'}}>Total connected load</th><td className="lighting-zone-load" style={{...style(6),fontWeight:700,background:'#e5e5e5'}}>{formatZoneLoad(totalLoad)}{totalLoad.partial&&<small style={{display:'block',fontSize:'0.8em',color:'#9d5c1d'}}>Partial · {totalLoad.missingLoads} missing</small>}</td>{showReview&&<td className="lighting-zone-review-edge" style={style(1)}/>}</tr></tfoot></table></div>
 <aside className="technical-pricing-controls lighting-zone-review-tab"><button type="button" className="technical-pricing-tab" aria-expanded={showReview} onClick={()=>setShowReview(open=>!open)}>Review</button></aside></div>
 {preferenceError&&<p role="alert">{preferenceError}</p>}
 {summary.rows.length>0&&<p className="lighting-zone-load-note"><strong>NOTE</strong><br/>
  The connected load excludes marked furniture, lamp, chandelier, mirror, and vanity lighting points. Revise the load once their wattages are confirmed.
 </p>}
 {!summary.rows.length&&<p>No Floor Zones or supported Output circuits are available for this project.</p>}</div></>}</>}</div>;
}
