import {useTechnicalAutosave} from './technical-autosave.js';
import {outputColumnVisibility,outputGridSourceColumn} from './output-view.mjs';
import {useWorkspaceNavigation} from './workspace-navigation.mjs';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import {recommendationCatalogue} from './RecommendationPicker.jsx';
import {mergeConcurrentOutput} from './output-concurrent-merge.mjs';
import {ensureRecommendationColumn} from './recommendations.mjs';
import './TechnicalOutput.css';
import OutputSpreadsheet from './OutputSpreadsheet.jsx';
import {validateOutputRows} from './output-row-editing.mjs';
import OutputReconciliation from './OutputReconciliation.jsx';
import {compareOutput,mergeOutputReview} from './output-reconcile.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import TechnicalSheetsExport from './TechnicalSheetsExport.jsx';
import {outputCellChanges,downloadTechnicalOutput} from './technical-editing.mjs';
import {parseTechnicalExport} from './technical-column-logic.mjs';
const empty={headers:[],rows:[],rules:{},overrides:{},version:''};
export default function TechnicalOutput({projectId,user,request,canEdit,onImported}){
 const [savedColumns,setSavedColumns]=useWorkspaceNavigation(user,'output-hidden-columns:'+projectId,'[]');
 const [gridReset,setGridReset]=useState(0),[exportOpen,setExportOpen]=useState(false);
 const [data,setData]=useState(empty),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[review,setReview]=useState(null),[selected,setSelected]=useState(null),[dirty,setDirty]=useState(false);const generation=useRef(0),base=useRef(empty);
 const [conflict,setConflict]=useState(null);
 const [catalogue,setCatalogue]=useState([]),[catalogueError,setCatalogueError]=useState('');
 useEffect(()=>{
  let live=true;
  setCatalogue([]);setCatalogueError('');
  if(!projectId)return;
  const seed=fetch('/technical-library/database.json').then(response=>{
   if(!response.ok)throw Error('Could not load the Product Database.');
   return response.json();
  });
  Promise.all([seed,request('listTechnicalFittings',{},'GET',90000)]).then(([baseline,updates])=>{
   if(!live)return;
   const fittings=new Map(baseline.fittings.map(fitting=>[fitting.id,fitting]));
   updates.forEach(fitting=>fittings.set(fitting.id,{...fittings.get(fitting.id),...fitting}));
   setCatalogue(recommendationCatalogue([...fittings.values()].filter(fitting=>!fitting.deleted)));
  }).catch(error=>{if(live)setCatalogueError(error.message)});
  return()=>{live=false};
 },[projectId,request]);
 useEffect(()=>{const n=++generation.current;base.current=empty;setConflict(null);setData(empty);setReview(null);setSelected(null);setDirty(false);setError('');setMessage('');setBusy(false);if(!projectId)return;setBusy(true);request('getTechnicalDocumentation',{projectId},'POST',90000).then(r=>{if(n===generation.current){base.current=ensureRecommendationColumn({...empty,...r});setData(base.current)}}).catch(e=>{if(n===generation.current)setError(e.message)}).finally(()=>{if(n===generation.current)setBusy(false)});return()=>{generation.current++}},[projectId]);
 async function upload(file){if(!file)return;const n=generation.current;setBusy(true);setError('');setMessage('');try{if(file.size>1200000)throw Error('Choose a text export under 1.2 MB.');const text=await file.text(),latest={...empty,...await (request.fresh||request)('getTechnicalDocumentation',{projectId},'POST',90000)};const parsed={...parseTechnicalExport(text,{allowEmpty:latest.rows.length>0}),sourceName:file.name};if(n!==generation.current)return;setData(latest);setReview({plan:compareOutput(latest,parsed),choices:{}})}catch(e){if(n===generation.current)setError(e.message)}finally{if(n===generation.current)setBusy(false)}}
 async function applyReview(){if(!review)return;const n=generation.current;setBusy(true);setError('');try{const merged=mergeOutputReview(review.plan,review.choices);const saved=await request('saveTechnicalDocumentation',{projectId,...merged,expectedVersion:review.plan.system.version},'POST',150000);if(n===generation.current){base.current=ensureRecommendationColumn({...empty,...saved});setData(base.current);setReview(null);setMessage('Reviewed Output saved. Technical Table and quantities use the accepted changes.');onImported?.()}}catch(e){if(n===generation.current)setError(e.message)}finally{if(n===generation.current)setBusy(false)}}
 async function reloadReview(){if(!review)return;const n=generation.current,drawing=review.plan.drawing;setBusy(true);setError('');try{const latest={...empty,...await (request.fresh||request)('getTechnicalDocumentation',{projectId},'POST',90000)};if(n===generation.current){setData(latest);setReview({plan:compareOutput(latest,drawing),choices:{}})}}catch(e){if(n===generation.current)setError(e.message)}finally{if(n===generation.current)setBusy(false)}}

 async function persistRows(candidate,n){
  validateOutputRows(candidate);
  const saved=await request('saveTechnicalDocumentation',{projectId,...candidate,expectedVersion:candidate.version},'POST',150000);
  if(n===generation.current){base.current=ensureRecommendationColumn({...empty,...saved});setData(base.current);setDirty(false);setConflict(null);setMessage('Output saved. Technical Table and quantities will use these changes.');return true;}
 }
 async function recoverConflict(local,n){
  const latest=ensureRecommendationColumn({...empty,...await (request.fresh||request)('getTechnicalDocumentation',{projectId},'POST',90000)});
  if(n!==generation.current)return;
  const merged=mergeConcurrentOutput(base.current,local,latest);
  if(merged.conflicts.length){setConflict({latest,local,choices:{},conflicts:merged.conflicts});setError('');return false;}
  const saved=await persistRows(merged.data,n);if(n===generation.current)setGridReset(current=>current+1);if(n===generation.current)setMessage('Output saved with your changes and the latest team changes merged.');return saved;
 }
 async function saveRows(){const n=generation.current;setBusy(true);setError('');try{return await persistRows(data,n)}catch(e){if(/another person updated this output/i.test(e.message)){try{return await recoverConflict(data,n)}catch(mergeError){if(n===generation.current)setError(mergeError.message)}}else if(n===generation.current)setError(e.message)}finally{if(n===generation.current)setBusy(false)}}
 const autosave=useTechnicalAutosave({dirty,ready:canEdit&&!busy&&!review&&!conflict,change:data,save:saveRows});
 async function resolveConflict(){const n=generation.current;setBusy(true);setError('');try{const merged=mergeConcurrentOutput(base.current,conflict.local,conflict.latest,conflict.choices);await persistRows(merged.data,n);if(n===generation.current)setGridReset(current=>current+1)}catch(e){if(/another person updated this output/i.test(e.message)){try{await recoverConflict(conflict.local,n)}catch(err){setError(err.message)}}else setError(e.message)}finally{if(n===generation.current)setBusy(false)}}
 async function discardRows(){const n=generation.current;setBusy(true);setError('');try{const saved=await (request.fresh||request)('getTechnicalDocumentation',{projectId},'POST',90000);if(n===generation.current){base.current=ensureRecommendationColumn({...empty,...saved});setData(base.current);setDirty(false);setSelected(null);setGridReset(n=>n+1)}}catch(e){if(n===generation.current)setError(e.message)}finally{if(n===generation.current)setBusy(false)}}

 const columnVisibility=useMemo(()=>{
  let hidden=[];
  try{const saved=JSON.parse(savedColumns);if(Array.isArray(saved))hidden=saved;}
  catch{/* Use the default view if the saved preference is invalid. */}
  return outputColumnVisibility(data.headers,hidden);
 },[data.headers,savedColumns]);
 const {choices,visible}=columnVisibility;
 const changes=useMemo(()=>{
  const columns=new Set(choices.map(({column})=>outputGridSourceColumn(data.headers,column)));
  return [...outputCellChanges(data).keys()].filter(key=>columns.has(Number(key.split('|')[1]))).length;
 },[data,choices]);
 if(!projectId)return <p>Select a project to upload its Output.</p>;
 return <section className="output-workspace"><div className="output-actions">{canEdit&&<label className={'output-upload'+(busy||review||dirty?' disabled':'')}>Upload Output<input type="file" accept=".txt,text/plain" disabled={busy||!!review||dirty} onChange={e=>{const f=e.target.files?.[0];e.target.value='';upload(f)}}/></label>}<button disabled={busy||!data.headers.length} onClick={()=>{try{validateOutputRows(data);downloadTechnicalOutput(data,projectId)}catch(e){setError(e.message)}}}>Download .txt</button>{canEdit&&<>{dirty&&autosave.failed&&!conflict&&<button disabled={busy} onClick={autosave.retry}>Retry</button>}<button disabled={busy||!dirty||!!conflict} onClick={discardRows}>Discard</button></>}<span className="output-state" role="status">{dirty?(conflict?'Review required':busy||!autosave.failed?'Saving…':'Changes pending'):busy?'':'Saved'}</span></div>{busy&&<TechnicalDocumentLoading compact={!!data.headers.length}>{dirty?'Saving Output…':'Loading Output…'}</TechnicalDocumentLoading>}<div className="output-summary"><span>{data.rows.length} rows · {visible.length===choices.length?visible.length:visible.length+' of '+choices.length} columns</span><span>{changes} corrected cells · {(data.manualRows||[]).length} added rows</span></div>{error&&<p role="alert" className="output-error">{error}</p>}{message&&<p role="status" className="output-message">{message}</p>}<details className="output-help"><summary>Import help & Google Sheet export</summary><p>Upload a tab-separated CAD text export. Review changes before applying them. Corrections are highlighted; downloads contain clean values for CAD.</p><button disabled={!data.rows.length} onClick={()=>setExportOpen(true)}>Google Sheet export options</button>{exportOpen&&<TechnicalSheetsExport data={data} projectId={projectId} request={request} canEdit={canEdit}/>}</details>{catalogueError&&<p role="alert">{catalogueError}</p>}<OutputSpreadsheet catalogue={catalogue} key={projectId+'|'+gridReset} data={data} columnVisibility={columnVisibility} onHiddenColumns={keys=>setSavedColumns(JSON.stringify(keys))} editable={canEdit&&!busy&&!review&&!conflict} onError={setError} onChange={next=>{setData({...next,version:base.current.version});setDirty(true);setError('')}}/>{!data.rows.length&&!busy&&<p>No Output uploaded for this project.</p>}{conflict&&<div className="output-review-overlay"><section className="output-review" role="dialog" aria-modal="true" aria-label="Resolve concurrent Output edits"><header><div><h2>Resolve conflicting edits</h2><p>Non-conflicting changes will be merged automatically. Your unsaved edits are retained.</p></div></header>{error&&<p role="alert">{error}</p>}<div className="output-review-scroll"><table><thead><tr><th>Fixture / field</th><th>Latest saved value</th><th>Your edit</th></tr></thead><tbody>{conflict.conflicts.map(c=><tr key={c.id}><th>{c.label}<br/>{c.field}</th>{['theirs','mine'].map(side=><td key={side}><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{typeof c[side]==='string'?c[side]:JSON.stringify(c[side],null,2)}</div><button disabled={busy} aria-pressed={conflict.choices[c.id]===side} onClick={()=>setConflict(old=>({...old,choices:{...old.choices,[c.id]:side}}))}>{side==='mine'?'Keep my edit':'Keep saved value'}</button></td>)}</tr>)}</tbody></table></div><footer><button disabled={busy} onClick={()=>setConflict(null)}>Cancel and keep editing</button><button disabled={busy||conflict.conflicts.some(c=>!conflict.choices[c.id])} onClick={resolveConflict}>Apply conflict choices</button></footer></section></div>}{review&&<OutputReconciliation review={review} busy={busy} error={error} onChoose={(id,side)=>setReview(r=>({...r,choices:{...r.choices,[id]:side}}))} onAll={side=>setReview(r=>({...r,choices:side?Object.fromEntries(r.plan.changes.map(c=>[c.id,side])):{}}))} onCancel={()=>{setReview(null);setError('')}} onApply={applyReview} onReload={reloadReview}/>}</section>
}
