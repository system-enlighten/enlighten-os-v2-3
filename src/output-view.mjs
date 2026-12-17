import {editOutputCell} from './output-row-editing.mjs';
import {outputFinishColumn,outputFinishFields} from './finish-variants.mjs';
import {applyOutputEdits,isLocalOutputHeader} from './technical-editing.mjs';
import {writable} from './output-spreadsheet.mjs';
const norm=v=>String(v??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const priority=[['CN','CIRCUITNUMBER','CIRCUITNO'],['NAME','TYPE','DESCRIPTION'],['HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE'],['BEAMANGLE','BEAMSPREAD','OPTICS'],['APPLICATION'],['SURFACE'],['MOUNT','MOUNTING'],['IP'],['HEIGHT'],['ILLUMINANCE'],['COLOUR','COLOR','COLOURCCT','COLORCCT'],['CONTROL'],['LENGTH'],['LENGTHINMETRE','LENGTHINMETERS','LENGTHINMETRES']];
export function outputColumnOrder(headers){
 const columns=headers.flatMap((header,index)=>isLocalOutputHeader(header)?[]:[{key:norm(header),index}]);
 const order=new Set();
 for(const names of priority)for(const column of columns)if(names.includes(column.key))order.add(column.index);
 for(const column of columns)if(column.key!=='SWL')order.add(column.index);
 for(const column of columns)if(column.key==='SWL')order.add(column.index);
 return [...order];
}
const finishColumns=new Map([[-1,'trimColor'],[-2,'reflectorColor'],[-3,'bodyColor']]);
export function outputEditableColumns(headers){
 const columns=outputColumnOrder(headers);
 if(!columns.length)return columns;
 const codePosition=columns.findIndex(column=>priority[2].includes(norm(headers[column])));
 columns.splice(codePosition<0?Math.min(3,columns.length):codePosition+1,0,...finishColumns.keys());
 return columns;
}
export function outputColumnVisibility(headers,hiddenKeys=[]){
 const hidden=new Set(hiddenKeys),occurrences=new Map();
 const choices=outputEditableColumns(headers).map((column,index)=>{
  const label=outputGridHeading(headers,column);
  const occurrence=occurrences.get(label)||0;
  occurrences.set(label,occurrence+1);
  const key=JSON.stringify([label,occurrence]);
  return {column,index,label,key,visible:!hidden.has(key)};
 });
 let visible=choices.filter(choice=>choice.visible);
 if(!visible.length&&choices.length){
  choices[0].visible=true;
  visible=[choices[0]];
 }
 return {choices,visible};
}
export function outputGridHeading(headers,column){
 return column<0?outputFinishFields[finishColumns.get(column)].label:headers[column];
}
export function outputGridSourceColumn(headers,column){
 return column<0?outputFinishColumn(headers,finishColumns.get(column)):column;
}
export function outputGridValues(data,column){
 const source=outputGridSourceColumn(data.headers,column);
 return data.rows.map(row=>String(row[source]??''));
}
export function outputVisibleRows(data,filters={}){
 const conditions=Object.entries(filters).map(([column,values])=>[outputGridSourceColumn(data.headers,Number(column)),values]);
 return data.rows.map((_,index)=>index).filter(index=>conditions.every(([column,values])=>values.includes(String(data.rows[index][column]??''))));
}
export function outputViewData(data,columns,rows){
 const sourceColumns=columns.map(column=>outputGridSourceColumn(data.headers,column));
 return {headers:columns.map(column=>outputGridHeading(data.headers,column)),
  rows:rows.map(row=>sourceColumns.map(column=>String(data.rows[row][column]??'')))};
}
export function editOutputView(data,columns,rows,edits){
 const finishEdits=[];
 let next=data;
 for(const edit of edits){
  const rowIndex=rows[edit.r],column=columns[edit.c];
  if(rowIndex===undefined||column===undefined)throw Error('Select a visible cell.');
  if(!writable(data,rowIndex,column))throw Error('Existing drawing HANDLE cells are protected.');
  if(column<0){
   const field=finishColumns.get(column);
   if(!field)throw Error('Select a visible cell.');
   const source=outputGridSourceColumn(data.headers,column);
   if(edit.value!==String(data.rows[rowIndex][source]??''))finishEdits.push({rowIndex,field,value:edit.value});
  }else if(edit.value!==String(data.rows[rowIndex][column]??'')){
   next=editOutputCell(next,rowIndex,column,edit.value);
  }
 }
 return finishEdits.length?applyOutputEdits(next,finishEdits):next;
}
export function pasteOutputView(data,columns,rows,start,text){const lines=String(text).replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(s=>s.split('\t'));if(start.r+lines.length>rows.length||lines.some(row=>start.c+row.length>columns.length))throw Error('Paste exceeds the visible table. Insert rows first or select a different starting cell.');return editOutputView(data,columns,rows,lines.flatMap((line,r)=>line.map((value,c)=>({r:start.r+r,c:start.c+c,value}))));}

export function fillOutputView(data,columns,rows,range,{bottom=range.bottom}={}){
 const edits=[];
 const height=range.bottom-range.top+1;
 for(let r=range.bottom+1;r<=bottom;r++){
  const sourceRow=range.top+(r-range.top)%height;
  for(let c=range.left;c<=range.right;c++){
   const column=outputGridSourceColumn(data.headers,columns[c]);
   const value=String(data.rows[rows[sourceRow]][column]??'');
   if(String(data.rows[rows[r]][column]??'')!==value)edits.push({r,c,value});
  }
 }
 return editOutputView(data,columns,rows,edits);
}
