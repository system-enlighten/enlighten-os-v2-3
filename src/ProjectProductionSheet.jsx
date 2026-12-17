import React,{useMemo,useState} from 'react';
import TechnicalDocumentLoading from './TechnicalDocumentLoading.jsx';
import {downloadProductionSheet,productionSheetColumns,projectProductionSheets} from './project-production-sheets.mjs';

export default function ProjectProductionSheet({projectId,project,data,zones,products,assessment,linear,busy,error,onRefresh}){
 const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
 const model=useMemo(()=>data?projectProductionSheets(data,zones,products,assessment):null,[data,zones,products,assessment]);
 const rows=model?.[linear?'linear':'basic']||[];
 const columns=productionSheetColumns(linear,rows);
 const quantity=rows.reduce((total,row)=>total+row.count,0);
 const reviewCount=rows.filter(row=>row.note).length+(model?.unassigned.length||0);
 const totalLengthMm=linear?rows.reduce((total,row)=>total+(row.lengthMm||0)*row.count,0):0;
 const title=linear?'Linear Light Sheet':'Production Sheet | Basic Products';

 async function exportSheet(){
  setExportError('');setExporting(true);
  try{await downloadProductionSheet(project,model,linear);}
  catch(error){setExportError(error.message||'The production sheet could not be downloaded.');}
  finally{setExporting(false);}
 }

 return <section className="project-product-documents production-sheet">
  <div className="project-document-tools technical-themed-toolbar technical-design-toolbar product-document-toolbar">
   <button type="button" disabled={!projectId||busy||exporting} onClick={onRefresh}>Refresh production sheet</button>
   <button type="button" disabled={!rows.length||busy||exporting} onClick={exportSheet}>{exporting?'Preparing spreadsheet…':'Download Excel'}</button>
  </div>
  {(error||exportError)&&<p role="alert">{error||exportError}</p>}
  {busy&&<TechnicalDocumentLoading>Preparing production sheet…</TechnicalDocumentLoading>}
  {!projectId&&<p>Select a project.</p>}
  {!busy&&model&&<div className="project-document-paper">
   <header className="production-sheet-heading">
    <h1>{title}</h1><p>{[project?.no,project?.name].filter(Boolean).join(' · ')}</p>
   </header>
   {rows.length>0&&<p>{rows.length} {rows.length===1?'line':'lines'} · {quantity} pcs{linear&&
    ` · ${(totalLengthMm/1000).toLocaleString('en-IN',{maximumFractionDigits:3})} m of recorded cuts`}</p>}
   {reviewCount>0&&<details className="project-document-warnings">
    <summary>{reviewCount} {reviewCount===1?'item needs':'items need'} review</summary>
    <ul>{rows.filter(row=>row.note).map(row=><li key={row.id}>{[row.sku,row.floor,row.circuit,row.note].filter(Boolean).join(' · ')}</li>)}
     {model.unassigned.map(note=><li key={note}>{note}</li>)}</ul>
   </details>}
   {rows.length?<div className="project-quantities-scroll">
    <table className="project-quantities production-sheet-grid" aria-label={title}>
     <thead><tr>{columns.map(([key,label])=><th scope="col" key={key}>{label}</th>)}</tr></thead>
     <tbody>{rows.map(row=><tr key={row.id}>{columns.map(([key])=>
      key==='sku'?<th scope="row" key={key}>{row[key]}</th>:<td key={key}>{row[key]??'—'}</td>
     )}</tr>)}</tbody>
    </table>
   </div>:<p>{linear?'No linear fixtures in the saved Output.':'No basic products in the saved Output.'}</p>}
  </div>}
 </section>;
}
