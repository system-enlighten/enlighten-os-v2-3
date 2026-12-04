import React from 'react';

const FONT_MONO = "'IBM Plex Mono', 'Courier New', monospace";

export {SHEET_DASHBOARD_WORK} from './dashboard-output-coverage.mjs';
export function sheetDashboardTone(status){
  return ({Pending:{bg:'#F4E5E0',fg:'#853D32'},Open:{bg:'#E8F2E9',fg:'#245C2B'},Aligned:{bg:'#F3F1EA',fg:'#625B48'},'In-progress':{bg:'#FFF4D6',fg:'#7A5A00'},'Up for review':{bg:'#E6EEF4',fg:'#1D4E89'},Completed:{bg:'#E8E3EF',fg:'#58416E'}})[status]||{bg:'transparent',fg:'#16202C'};
}

export function DashboardMatrixHeader({cell,head,headerDivider,receivedLabels,workColumns}){
  return <thead><tr><th colSpan={3} style={{...cell,background:'#D2CDC1',color:'#1C1C19',fontFamily:FONT_MONO,fontWeight:700,borderBottom:'1px solid #B8B5AC'}}/><th colSpan={4} style={{...cell,background:'#D2CDC1',color:'#1C1C19',fontFamily:FONT_MONO,fontWeight:700,borderBottom:'1px solid #B8B5AC',borderLeft:headerDivider,borderRight:headerDivider,textAlign:'center'}}>Drawings Received</th><th colSpan={workColumns.length} style={{...cell,background:'#D2CDC1',color:'#1C1C19',fontFamily:FONT_MONO,fontWeight:700,borderBottom:'1px solid #B8B5AC',textAlign:'center'}}>Work Status</th></tr><tr>{['FLR','CN','AREA'].map(h=><th key={h} style={{...head,textAlign:'left'}}>{h}</th>)}{receivedLabels.map((label,index)=><th key={label} style={{...head,...(index===0?{borderLeft:headerDivider}:{}),...(index===receivedLabels.length-1?{borderRight:headerDivider}:{})}}>{label}</th>)}{workColumns.map(d=><th key={d.label} style={d.label==='Documentation'?{...head,whiteSpace:'nowrap'}:head}>{d.label}</th>)}</tr></thead>;
}
