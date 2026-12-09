import { db } from './supabase-db.js';
import { requireAccounts } from './permissions.js';
import { randomUUID } from 'node:crypto';
import {normalizeMachinePunch,officeScheduleChange,payrollWorkDay} from '../src/payroll-work-schedule.mjs';

const historicalDeparture=payrollWorkDay('2026-12-01').highlightedDeparture;
const currentDeparture=payrollWorkDay(officeScheduleChange).highlightedDeparture;
const loneMachineCheckout=alias=>`${alias}.check_out IS NULL AND ${alias}.check_in >=
  CASE WHEN ${alias}.attendance_date < DATE '${officeScheduleChange}' THEN TIME '${historicalDeparture}' ELSE TIME '${currentDeparture}' END`;
const machineCheckIn=alias=>`CASE WHEN ${loneMachineCheckout(alias)} THEN NULL ELSE ${alias}.check_in END`;
const machineCheckOut=alias=>`CASE WHEN ${loneMachineCheckout(alias)} THEN ${alias}.check_in ELSE ${alias}.check_out END`;
export const machinePunchColumns=`coalesce(to_char(${machineCheckIn('punch')},'HH24:MI'),'') AS "checkIn",
  coalesce(to_char(${machineCheckOut('punch')},'HH24:MI'),'') AS "checkOut"`;

export async function machineAttendanceStorageReady(reader){
  const [row]=await reader.rows('SELECT to_regclass($1)::text AS relation',['enlighten_operational.payroll_machine_attendance']);
  return Boolean(row?.relation);
}

const entryTable='enlighten_operational.payroll_attendance_entries';
const visitTime=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const entryError=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});

export async function payrollAttendanceEntries(reader,period,employeeId) {
  const rows=await reader.rows(`SELECT cells->>'dataJson' AS data FROM ${entryTable}
    WHERE left((cells->>'dataJson')::jsonb->>'date',length($1::text))=$1::text
      AND ($2::text IS NULL OR (cells->>'dataJson')::jsonb->>'kind'='holiday'
        OR (cells->>'dataJson')::jsonb->>'employeeId'=$2)
    ORDER BY source_row_number NULLS LAST,record_id`,[period,employeeId??null]);
  return rows.map(row=>JSON.parse(row.data));
}

export async function getPayrollAttendanceEntries({year},{user,database=db}) {
  requireAccounts(user);
  if (!/^\d{4}$/.test(String(year??''))) throw entryError('Choose an attendance year.');
  return payrollAttendanceEntries(database,String(year));
}

function attendanceEntry(payload,now) {
  const {kind}=payload,date=String(payload.date||'');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date) {
    throw entryError('Choose a valid attendance date.');
  }
  if (!['holiday','siteVisit'].includes(kind)) throw entryError('Choose holiday or site visit.');
  const details=String(payload.details??'').trim().slice(0,240);
  if (!details) throw entryError(kind==='holiday'?'Enter the holiday name.':'Enter the project or site.');
  if (kind==='holiday') return {id:'holiday-'+date,kind,date,details};
  const {start,end}=payload,employeeId=String(payload.employeeId||''),id=String(payload.id||randomUUID());
  if (!visitTime.test(start)||!visitTime.test(end)||start>=end) throw entryError('Enter a checkout time after check-in, in IST.');
  if (date>new Date(+now+330*60000).toISOString().slice(0,10)) throw entryError('Choose today or an earlier date for a historical visit.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw entryError('Invalid site visit ID.');
  if (!employeeId) throw entryError('Choose an employee.');
  return {id,kind,date,details,employeeId,start,end,work:String(payload.work||'').trim().slice(0,240)};
}

function lockHolidayYear(tx,year){
  return tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['payroll-holidays:'+year]);
}

async function persistAttendanceEntries(tx,entries,user,now) {
  const rows=entries.map(entry=>({id:entry.id,dataJson:JSON.stringify(entry),updatedBy:user.email,updatedAt:new Date(now).toISOString()}));
  const saved=await tx.query(`INSERT INTO ${entryTable} AS prior(cells)
    SELECT value FROM jsonb_array_elements($1::jsonb)
    ON CONFLICT ((cells->>'id')) DO UPDATE SET cells=excluded.cells,updated_at=clock_timestamp()
    WHERE (prior.cells->>'dataJson')::jsonb IS DISTINCT FROM (excluded.cells->>'dataJson')::jsonb
      AND (prior.cells->>'dataJson')::jsonb->>'kind'=(excluded.cells->>'dataJson')::jsonb->>'kind'`,[JSON.stringify(rows)]);
  return saved.rowCount??saved.affectedRows;
}

export async function savePayrollAttendanceEntry(payload,{user,database=db,now=Date.now()}) {
  requireAccounts(user,{write:true});
  const entry=attendanceEntry(payload,now);
  return database.transaction(async tx=>{
    if (entry.kind==='siteVisit'&&!(await tx.rows(`SELECT 1 FROM enlighten_operational.people WHERE cells->>'userId'=$1 LIMIT 1`,[entry.employeeId])).length) {
      throw entryError('Choose an employee.');
    }
    if(entry.kind==='holiday')await lockHolidayYear(tx,entry.date.slice(0,4));
    const saved=await persistAttendanceEntries(tx,[entry],user,now);
    if (!saved) {
      const [prior]=await tx.rows(`SELECT cells->>'dataJson' AS data FROM ${entryTable} WHERE cells->>'id'=$1`,[entry.id]);
      if (JSON.parse(prior.data).kind!==entry.kind) throw entryError('Attendance entry type cannot change.',409);
    }
    return entry;
  });
}

export async function importPayrollHolidayList({entries,year},{user,database=db,now=Date.now()}) {
  requireAccounts(user,{write:true});
  if (!Array.isArray(entries)||entries.length>366) throw entryError('Import up to 366 holiday dates.');
  const holidays=new Map();
  for (const payload of entries) {
    const entry=attendanceEntry({...payload,kind:'holiday'},now);
    if (holidays.has(entry.id)&&holidays.get(entry.id).details!==entry.details) throw entryError('Use one holiday name per date.');
    holidays.set(entry.id,entry);
  }
  const rows=[...holidays.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const calendarYear=String(year??rows[0]?.date.slice(0,4)??'');
  if(!/^20\d{2}$/.test(calendarYear)||rows.some(entry=>!entry.date.startsWith(calendarYear+'-'))){
    throw entryError('Import holidays for one calendar year at a time.');
  }
  return database.transaction(async tx=>{
    await lockHolidayYear(tx,calendarYear);
    const saved=rows.length?await persistAttendanceEntries(tx,rows,user,now):0;
    const removed=await tx.query(`DELETE FROM ${entryTable}
      WHERE (cells->>'dataJson')::jsonb->>'kind'='holiday'
        AND left((cells->>'dataJson')::jsonb->>'date',4)=$1
        AND NOT ((cells->>'dataJson')::jsonb->>'date'=ANY($2::text[]))`,[calendarYear,rows.map(row=>row.date)]);
    return {saved,removed:removed.rowCount??removed.affectedRows};
  });
}

export async function readPayrollMachineAttendance({year}, {user, database=db} = {}) {
  requireAccounts(user);
  if (!/^20\d{2}$/.test(String(year ?? ''))) throw Object.assign(new Error('Select a valid year.'), {statusCode:400});
  return database.rows(`SELECT employee_id AS "employeeId", to_char(attendance_date,'YYYY-MM-DD') AS date,
    ${machinePunchColumns}
    FROM enlighten_operational.payroll_machine_attendance punch
    WHERE attendance_date >= make_date($1::integer,1,1) AND attendance_date < make_date($1::integer+1,1,1)
    ORDER BY attendance_date,employee_id`, [Number(year)]);
}

export async function importPayrollMachineAttendance({rows}, {user, database=db} = {}) {
  requireAccounts(user, {write:true});
  return database.transaction(async tx => {
    if(!await machineAttendanceStorageReady(tx))throw entryError('Machine attendance storage is unavailable. Apply the machine attendance migration.',503);
    const people = await tx.rows("SELECT cells FROM enlighten_operational.people WHERE NULLIF(cells->>'userId','') IS NOT NULL FOR SHARE");
    const staff = new Set(people.filter(({cells})=>!['false','no','0','n',''].includes(String(cells.active ?? '').trim().toLowerCase())).map(({cells})=>String(cells.userId)));
    let punches;
    try {
      punches = validatePayrollPunches(rows, staff);
    } catch (error) {
      error.statusCode=400;
      throw error;
    }
    const checkIn=`coalesce(excluded.check_in,${machineCheckIn('existing')})`;
    const checkOut=`coalesce(excluded.check_out,${machineCheckOut('existing')})`;
    const result = await tx.query(`INSERT INTO enlighten_operational.payroll_machine_attendance AS existing
      (employee_id,attendance_date,check_in,check_out)
      SELECT "employeeId",date::date,nullif("checkIn",'')::time,nullif("checkOut",'')::time
      FROM jsonb_to_recordset($1::jsonb) AS punch("employeeId" text,date text,"checkIn" text,"checkOut" text)
      ORDER BY "employeeId",date
      ON CONFLICT (employee_id,attendance_date) DO UPDATE
      SET check_in=${checkIn},check_out=${checkOut},updated_at=clock_timestamp()
      WHERE (existing.check_in,existing.check_out) IS DISTINCT FROM
        (${checkIn},${checkOut})`, [JSON.stringify(punches)]);
    return {saved:result.rowCount};
  });
}

export function validatePayrollPunches(rows, activeEmployeeIds) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000) throw new Error('Import between 1 and 5,000 employee days.');
  if (!(activeEmployeeIds instanceof Set)) throw new Error('Active employee set required.');
  const incoming = new Map();
  const time = value => {
    if (typeof value !== 'string' || (value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) throw new Error('Invalid attendance time.');
    return value;
  };
  for (const entry of rows) {
    const employeeId = String(entry?.employeeId || '');
    if (!activeEmployeeIds.has(employeeId)) throw new Error('Map punches to active team members before importing.');
    const date = String(entry.date || '');
    const parsed = new Date(date+'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0,10)!==date) throw new Error('Invalid attendance date.');
    const row = normalizeMachinePunch({employeeId,date,checkIn:time(entry.checkIn),checkOut:time(entry.checkOut)});
    if (!row.checkIn && !row.checkOut) throw new Error('An imported date must contain a punch.');
    const key = JSON.stringify([employeeId,date]);
    if (incoming.has(key) && JSON.stringify(incoming.get(key))!==JSON.stringify(row)) throw new Error('Conflicting punches for the same employee and date.');
    incoming.set(key,row);
  }
  return [...incoming.values()];
}
