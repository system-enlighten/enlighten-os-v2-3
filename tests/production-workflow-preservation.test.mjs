import assert from 'node:assert/strict';
import {test} from 'node:test';
import {saveMarketingRecord,saveSalesRecord} from '../server/marketing.js';
import {restrictedWriteGate} from '../server/restricted-writes.js';

const id='12345678-aaaa-bbbb-cccc-123456789abc';
const version='af345678-aaaa-bbbb-cccc-123456789abc';

test('workflow write switches are independent of the core production writer',()=>{
  const env={VERCEL_ENV:'production',SUPABASE_DIRECT_OPERATIONAL_WRITES:'1'};
  const cases=[
    ['attendanceDay',{action:'submitLeave'},'SUPABASE_ATTENDANCE_WRITES'],
    ['attendanceDay',{action:'correctTimes'},'SUPABASE_ATTENDANCE_WRITES'],
    ['saveWihPlan',{},'SUPABASE_WIH_WRITES'],
    ['saveAccounts',{kind:'payroll'},'SUPABASE_PAYROLL_BACKFILL_VERIFIED'],
    ['submitVendorSchedule',{},'SUPABASE_VENDOR_SCHEDULE_WRITES'],
    ['submitVendorLuminaireOffer',{},'SUPABASE_VENDOR_SCHEDULE_WRITES'],
    ['saveMarketingRecord',{},'SUPABASE_MARKETING_WRITES'],
    ['saveSalesRecord',{},'SUPABASE_MARKETING_WRITES']
  ];
  for (const [action,body,flag] of cases) {
    assert.equal(restrictedWriteGate(action,body,env),flag);
    if (body.action==='correctTimes') {
      assert.equal(restrictedWriteGate(action,body,{...env,[flag]:'1'}),'SUPABASE_WIH_WRITES');
      assert.equal(restrictedWriteGate(action,body,{...env,[flag]:'1',SUPABASE_WIH_WRITES:'1'}),'');
    } else {
      assert.equal(restrictedWriteGate(action,body,{...env,[flag]:'1'}),'');
    }
  }
  assert.equal(restrictedWriteGate('saveAccounts',{kind:'invoice'},env),'');
  assert.equal(restrictedWriteGate('saveAccounts',{kind:'payroll',isEdit:true},env),'');
  assert.equal(restrictedWriteGate('saveAccounts',{kind:'payroll'},{...env,VERCEL_ENV:'preview'}),'');
});

test('Marketing and Sales edits preserve imported values outside the current forms',async()=>{
  const previous={id,kind:'Enquiry',version,details:{
    title:'Imported enquiry',stage:'New',salesHistory:'[]',historicalReference:{sourceId:'legacy-123'}
  }};
  for (const [save,department] of [[saveMarketingRecord,'marketing'],[saveSalesRecord,'sales']]) {
    let saved;
    const db={transaction:async fn=>fn({
      rows:async sql=>sql.includes('FOR UPDATE')?[previous]:[],
      query:async (sql,args)=>{
        if (sql.startsWith('INSERT')) saved=JSON.parse(args[2]);
      }
    })};
    const user={active:true,authorized:true,authenticated:true,userId:'employee',appAccess:'User',departmentKey:department};
    await save({id,version,kind:'Enquiry',title:'Updated enquiry',stage:'New'},{user,database:db});
    assert.equal(saved.title,'Updated enquiry');
    assert.deepEqual(saved.historicalReference,previous.details.historicalReference);
  }
});
