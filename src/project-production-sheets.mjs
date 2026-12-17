import {outputFinishReader,finishVariantDescription,finishVariantSuffix} from './finish-variants.mjs';
import {buildColumnTable,shortTechnicalFloor} from './technical-column-logic.mjs';
import {selectedProductTechnicalRows} from './product-technical.mjs';

const clean=value=>String(value??'').trim();
const headerKey=value=>clean(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const circuitKey=value=>clean(value).toUpperCase().replace(/\s+/g,'');
const lengthsInMetres=['LENGTHINMETRE','LENGTHINMETRES','LENGTHINMETERS'];
const lengthsInMillimetres=['CUTLENGTHMM','FINISHEDCUTLENGTHMM','LENGTHINMILLIMETRES','LENGTHINMILLIMETERS','LENGTHMM'];
const measure=/^(\d+(?:\.\d+)?|\.\d+)\s*(mm|m)?$/i;

function readFields(headers){
 const columns=new Map();
 headers.forEach((header,index)=>{
  const key=headerKey(header);
  if(!columns.has(key))columns.set(key,[]);
  columns.get(key).push(index);
 });
 return (row,...names)=>{
  for(const name of names)for(const index of columns.get(name)||[]){
   const value=clean(row[index]);
   if(value&&!/^(?:<>|[—–-])$/.test(value))return value;
  }
  return '';
 };
}

export function projectProductionSheets(data,zones=[],products=[],assessment={}){
 const headers=data.headers||[],sourceRows=data.rows||[],read=readFields(headers);
 const design=buildColumnTable(data,zones,products);
 const byIndex=new Map(design.rows.flatMap(row=>row.sourceIndices.map(index=>[index,row])));
 const selected=selectedProductTechnicalRows(design.rows,assessment,products,data);
 const bySelection=new Map(selected.rows.flatMap(row=>row.sourceIndices.map(index=>[index,row])));
 const readFinishes=outputFinishReader(headers);
 const groups=new Map(),unassigned=[];
 for(const [index,row] of sourceRows.entries()){
  const fittingCode=read(row,'HOUSINGNUMBER','FITTINGTYPE','PRODUCTCODE');
  const orderingSku=read(row,'RETINASKU','ORDERINGSKU','SKU');
  const circuit=circuitKey(read(row,'CN','CIRCUITNUMBER','CIRCUITNO'));
  if(!fittingCode&&!orderingSku){
   unassigned.push(`Output row ${index+1}${circuit?' · '+circuit:''} has no product code.`);
   continue;
  }
  const mapped=byIndex.get(index),approved=bySelection.get(index);
  const sku=orderingSku||fittingCode;
  const description=read(row,'TYPE','NAME','DESCRIPTION')||approved?.productName||'';
  const floor=read(row,'FLOOR','FLOORNAME')||mapped?.floor||'';
  const zone=read(row,'ZONE','AREA')||clean(mapped?.zone?.area||mapped?.zone?.room||mapped?.zone?.areaName||mapped?.zone?.name||mapped?.zone?.zoneName||mapped?.zoneCode);
  const explicitMm=read(row,...lengthsInMillimetres),metres=read(row,...lengthsInMetres);
  const rawLength=explicitMm||metres||read(row,'CUTLENGTH','FINISHEDCUTLENGTH','LENGTH');
  const parsed=measure.exec(rawLength);
  const isLinear=/^(L\d|ALP)/i.test(fittingCode||sku)||/linear|strip|profile|tape/i.test(description)||Boolean(parsed||explicitMm||metres);
  const kind=isLinear?'Linear':'Basic';
  const validLength=Number(parsed?.[1])>0;
  const inMetres=parsed?.[2]?.toLowerCase()==='m'||(!parsed?.[2]&&!explicitMm&&!!metres);
  const millimetres=validLength?Number(parsed[1])*(inMetres?1000:1):0;
  const rounded=Math.round(millimetres);
  const lengthMm=isLinear&&rounded>0&&Number.isSafeInteger(rounded)?rounded:null;
  const note=[!circuit&&'Circuit missing',isLinear&&!lengthMm&&'Cut length missing or invalid',
   isLinear&&lengthMm&&Math.abs(millimetres-lengthMm)>1e-8&&`Confirm rounded cut length (${rawLength})`].filter(Boolean).join(' · ');
  const article=[approved?.productBrand,approved?.modelNo].filter(Boolean).join(' · ');
  const finishes=readFinishes(row);
  const beam=read(row,'BEAMANGLE','BEAMANGLEDEG','BEAMSPREAD','BEAM','OPTICS','DISTRIBUTION')||approved?.productOptics||'';
  const cct=read(row,'CCT','COLORTEMPERATURE','COLOURTEMPERATURE','COLOR','COLOUR')||approved?.productColour||'';
  const control=read(row,'CONTROL','DIMMING')||approved?.productControl||'';
  const bomRevision=read(row,'BOMREVISION','BOMREV');
  const parts=read(row,'PARTSREQUIRED','BOMPARTS');
  // Keep Retina's SKU/circuit/finished-length breakdown and preserve the project's finish variants.
  const id=JSON.stringify([circuitKey(sku),kind,lengthMm,circuit,circuitKey(floor),circuitKey(zone),
   circuitKey(fittingCode),article,finishVariantSuffix(finishes),beam,cct,control,bomRevision,parts,note]);
  if(!groups.has(id))groups.set(id,{id,sku,kind,lengthMm,circuit,floor:shortTechnicalFloor(floor),zone,
   fittingCode,description,article,finishes:finishVariantDescription(finishes),beam,cct,control,bomRevision,parts,note,count:0});
  groups.get(id).count++;
 }
 const rows=[...groups.values()];
 return {basic:rows.filter(row=>row.kind==='Basic'),linear:rows.filter(row=>row.kind==='Linear'),unassigned};
}

export function productionSheetColumns(linear,rows=[]){
 return [
  ['sku','Product / ordering SKU'],['fittingCode','Fitting code'],['description','Description'],['article','Selected manufacturer / article'],
  ['floor','Floor'],['zone','Area'],['circuit','CN'],...(linear?[['lengthMm','Finished cut length (mm)']]:[]),
  ['count','Quantity (pcs)'],['finishes','Finish colors'],['beam','Beam angle / optics'],
  ['cct','Colour temperature'],['control','Control'],['bomRevision','BOM revision'],
  ...(rows.some(row=>row.parts)?[['parts','Parts required']]:[]),['note','Review'],
 ];
}

export async function downloadProductionSheet(project,model,linear){
 const {utils,writeFile}=await import('xlsx');
 const rows=linear?model.linear:model.basic;
 const columns=productionSheetColumns(linear,rows);
 const title=linear?'Linear Light Sheet':'Basic Products';
 const list=rows.map(row=>columns.map(([key])=>row[key]??''));
 const sheet=utils.aoa_to_sheet([[title],['Project',[project?.no,project?.name].filter(Boolean).join(' · ')],
  [],columns.map(([,label])=>label),...list]);
 sheet['!autofilter']={ref:utils.encode_range({s:{r:3,c:0},e:{r:3+rows.length,c:columns.length-1}})};
 sheet['!cols']=columns.map(([,label],index)=>({wch:Math.min(52,Math.max(label.length+2,...list.map(row=>String(row[index]).length+2)))}));
 const book=utils.book_new();
 utils.book_append_sheet(book,sheet,title);
 if(model.unassigned.length)utils.book_append_sheet(book,utils.aoa_to_sheet([['Output rows needing review'],...model.unassigned.map(note=>[note])]),'Output review');
 const filename=[project?.no||project?.name||'Project','Production Sheet',title].join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-');
 writeFile(book,filename+'.xlsx');
}
