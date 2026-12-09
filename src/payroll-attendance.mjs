import {normalizeMachinePunch} from './payroll-work-schedule.mjs';
import {csvRows,transactionDate} from './design-transactions.mjs';

const columnName=value=>String(value||'').toLowerCase().replace(/[^a-z]/g,'');
const punchColumns={
 id:['userid','employeeid','id','empcode','employeecode'],
 name:['name','employee','employeename','username'],
 date:['date','attendancedate'],
 checkIn:['in','intime','intiming','intimings','checkin','checkintime','firstin'],
 checkOut:['out','outtime','outtiming','outtimings','checkout','checkouttime','lastout'],
};

function parseDailyPunches(grid){
 const headings=grid[0]?.map(columnName)||[];
 const columns=Object.fromEntries(Object.entries(punchColumns).map(([key,aliases])=>[key,headings.findIndex(value=>aliases.includes(value))]));
 if(columns.id<0||columns.date<0||columns.checkIn<0&&columns.checkOut<0)throw Error('CSV needs Employee ID, Date, and Check In or Check Out columns.');
 const punches=new Map(),people=new Map();
 for(const [index,row] of grid.slice(1).entries()){
  if(!row.some(cell=>String(cell||'').trim()))continue;
  const line=index+2,id=String(row[columns.id]||'').trim(),name=String(row[columns.name]||'').trim();
  const date=transactionDate(row[columns.date]);
  if(!id||!date)throw Error('Check the employee ID and date on CSV row '+line+'.');
  const time=key=>{
   const value=String(row[columns[key]]||'').trim();
   if(!value)return '';
   const match=/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i.exec(value);
   if(!match)throw Error('Invalid punch time on CSV row '+line+'.');
   const hour=Number(match[1]),meridiem=match[3]?.toUpperCase();
   if(meridiem?(hour<1||hour>12):hour>23)throw Error('Invalid punch time on CSV row '+line+'.');
   return String(meridiem?hour%12+(meridiem==='PM'?12:0):hour).padStart(2,'0')+':'+match[2];
  };
  const checkIn=time('checkIn'),checkOut=time('checkOut');
  if(!checkIn&&!checkOut)continue;
  const person=people.get(id)||{id,name,days:[]};
  if(name&&person.name&&person.name!==name)throw Error('A machine user ID has different names in this report.');
  person.name||=name;
  people.set(id,person);
  const key=JSON.stringify([id,date]),prior=punches.get(key);
  if(prior){
   if(!prior.checkIn||checkIn&&checkIn<prior.checkIn)prior.checkIn=checkIn;
   if(checkOut>prior.checkOut)prior.checkOut=checkOut;
  }else{
   const day={date,checkIn,checkOut};
   punches.set(key,day);
   person.days.push(day);
  }
 }
 return [...people.values()].map(person=>({...person,name:person.name||person.id,days:person.days.map(normalizeMachinePunch)}));
}

export async function readAttendanceReport(file){
 if(!/\.(csv|xlsx?)$/i.test(file.name)||file.size>5*1024*1024)throw Error('Choose a CSV, XLS, or XLSX attendance report under 5 MB.');
 if(/\.csv$/i.test(file.name)){
  const grid=csvRows(await file.text());
  return grid.some(row=>row.includes('Time Card'))?readTimeCards([grid]):parseDailyPunches(grid);
 }
 const x=await import('xlsx');
 const book=x.read(await file.arrayBuffer(),{type:'array'});
 return readTimeCards(book.SheetNames.map(sheet=>x.utils.sheet_to_json(book.Sheets[sheet],{header:1,raw:false,defval:''})));
}

function readTimeCards(grids){
 const people=new Map();
 for(const grid of grids){
  for(const [row,values] of grid.entries()){
   for(const [column,value] of values.entries()){
    if(value!=='Time Card')continue;
    const id=String(grid[row-5]?.[column+9]||'').trim();
    const name=String(grid[row-6]?.[column+9]||'').trim();
    const range=String(grid[row-5]?.[column+1]||'').match(/^(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})$/);
    if(!id&&!name)continue;
    if(!id||!name||!range||grid[row-5]?.[column+8]!=='User ID')throw Error('A Time Card is missing its employee or date range.');
    const start=Date.parse(range[1]),end=Date.parse(range[2]);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>=31*86400000)throw Error('Invalid Time Card date range.');
    if(!people.has(id))people.set(id,{id,name,days:[]});
    const person=people.get(id);
    if(person.name!==name)throw Error('A machine user ID has different names in this report.');
    for(let day=start;day<=end;day+=86400000){
     const date=new Date(day).toISOString().slice(0,10);
     const cells=grid[row+3+(day-start)/86400000];
     if(!cells||Number(String(cells[column]).split(/\s/)[0])!==Number(date.slice(-2)))throw Error('Time Card days do not match the report range.');
     const times=label=>Array.from({length:14},(_,i)=>column+i+1)
      .filter(index=>grid[row+2]?.[index]===label)
      .map(index=>String(cells[index]||'').trim())
      .filter(Boolean).map(time=>{
       if(!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Invalid punch time in the Time Card for '+date+'.');
       return time.padStart(5,'0');
      }).sort();
     const checkIn=times('In')[0]||'',checkOut=times('Out').at(-1)||'';
     if(checkIn||checkOut)person.days.push(normalizeMachinePunch({date,checkIn,checkOut}));
    }
   }
  }
 }
 if(!people.size)throw Error('No employee Time Cards found in the attendance report.');
 return [...people.values()].filter(person=>person.days.length);
}
