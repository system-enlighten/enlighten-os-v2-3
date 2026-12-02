import {csvRows,transactionDate} from './design-transactions.mjs';

const header=value=>String(value??'').toLowerCase().replace(/[^a-z]/g,'');
export function parseHolidayList(rows,readDate=transactionDate){
 const headerIndex=rows.findIndex(row=>row.some(cell=>['date','holidaydate'].includes(header(cell)))&&
  row.some(cell=>['holiday','holidayname','occasion','festival','name'].includes(header(cell))));
 if(headerIndex<0)return null;
 const headings=rows[headerIndex].map(header);
 const dateColumn=headings.findIndex(cell=>['date','holidaydate'].includes(cell));
 const nameColumn=headings.findIndex(cell=>['holiday','holidayname','occasion','festival','name'].includes(cell));
 const entries=new Map();
 rows.slice(headerIndex+1).forEach((row,index)=>{
  if(!row.some(value=>String(value??'').trim()))return;
  const date=readDate(row[dateColumn]),details=String(row[nameColumn]??'').trim();
  if(!date||!details||details.length>240)throw Error('Check the date and holiday name on row '+(headerIndex+index+2)+'.');
  if(entries.has(date)&&entries.get(date)!==details)throw Error('Use one holiday name per date. Check '+date+'.');
  entries.set(date,details);
 });
 return [...entries].sort(([a],[b])=>a.localeCompare(b)).map(([date,details])=>({date,details}));
}

export async function readHolidayList(file){
 if(file.size>5*1024*1024)throw Error('Choose a holiday list under 5 MB.');
 let entries;
 if(/\.csv$/i.test(file.name))entries=parseHolidayList(csvRows(await file.text()));
 else if(/\.xlsx?$/i.test(file.name)){
  const {read,utils,SSF}=await import('xlsx');
  const workbook=read(await file.arrayBuffer(),{type:'array'});
  const readDate=value=>{
   if(typeof value!=='number')return transactionDate(value);
   const parsed=SSF.parse_date_code(value,{date1904:!!workbook.Workbook?.WBProps?.date1904});
   return parsed?transactionDate([parsed.y,parsed.m,parsed.d].join('-')):'';
  };
  const sheets=workbook.SheetNames.map(name=>parseHolidayList(utils.sheet_to_json(workbook.Sheets[name],{header:1,defval:''}),readDate)).filter(Boolean);
  if(sheets.length>1)throw Error('Choose a workbook with one holiday list.');
  entries=sheets[0];
 }else throw Error('Choose a CSV, XLS, or XLSX holiday list.');
 if(!entries?.length)throw Error('Use a list with Date and Holiday name columns.');
 if(entries.length>366)throw Error('Import up to 366 holiday dates at a time.');
 return entries;
}
