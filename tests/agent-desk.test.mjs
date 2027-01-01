import test from 'node:test';
import assert from 'node:assert/strict';
import {allowed,agentDesk} from '../server/agent-desk.js';
import {archive,coordination,finances,relationships,overview} from '../server/agent-reports.js';
import {candidates} from '../src/agent-list.mjs';
const user={authorized:true,active:true,userId:'1',appAccess:'User',departmentKey:'studio',projectRoles:{p:'User'}};
test('department boundaries',()=>{
 assert.deepEqual(allowed(user),['coordinator','archive']);
 assert.equal(allowed({...user,departmentKey:'marketing'}).length,4);
 assert.deepEqual(allowed({...user,appAccess:'Viewer'}),[]);
 assert.deepEqual(allowed({...user,departmentKey:'accounts'}),['accounts']);
 assert.equal(allowed({...user,appAccess:'Admin',email:'system.enlighten@gmail.com'}).length,9)
});
test('no management access or foreign history',async()=>{
 await assert.rejects(agentDesk({agent:'management',command:'run'},{user,database:{rows:async()=>[]}}),/unavailable/);
 await assert.rejects(agentDesk({command:'open',id:'x'},{user,database:{rows:async(q,args)=>{if(q.includes('agent_access'))return [];assert.match(q,/member_id=.*scope=.*agent=ANY/);assert.equal(args[0],'1');return []}}}),/unavailable/)
});
test('archive only sees permitted project and stores report',async()=>{
 const database={rows:async(q,args)=>{
 if(q.includes('agent_access'))return [];
 if(q.startsWith('INSERT'))return [{id:args[0]}];
 if(q.startsWith('UPDATE'))return [{report:JSON.parse(args[1])}];
 assert.deepEqual(args,[['p']]);return [{cells:{projectId:'p',fileName:'draft.key'}}]}};
 const r=await agentDesk({agent:'archive',command:'run'},{user,database});assert.equal(r.report.rows[0].found,1)
});
test('ignore trash and generic names',()=>{
 assert.equal(archive([{projectId:'p'}],[{projectId:'p',fileName:'Concept.pdf',trashed:true}]).rows[0].found,0);
 assert.equal(candidates({name:'Garden House'},['House.key','Garden.pdf']).length,1)
});
test('payment drafts exclude proformas and settled invoices',()=>{
 const r=finances({records:[{kind:'invoice',id:'x',amount:10000,dueDate:'2025-01-01'},{kind:'invoice',documentType:'Proforma Invoice',amount:1200},{kind:'invoice',id:'a',amount:500},{kind:'receipt',invoiceId:'a',amount:500}]});
 assert.equal(r.rows.length,1);assert.match(r.rows[0].draft,/100.00/)
});
test('dormant contacts and overdue meeting decisions',()=>{
 const rel=relationships([{kind:'Relationship',id:'x',title:'Example'}],[{day:'2024-01-01',ref:'x'}]);
 assert.equal(rel.rows[0].flag,'Dormant');
 const w=coordination({projects:[{projectId:'p'}],tasks:[],plans:[],moms:[{projectId:'p',dueDate:'2024-01-01'},{projectId:'p',completed:true}],visits:[],drawings:[]});
 assert.equal(w.rows.length,1);assert.match(overview(w,{rows:[],summary:[]},[],rel,archive([],[])).rows[0].title,/overdue/)
});
import {salesReport} from '../server/agent-reports.js';
test('admin views show only the selected department',async()=>{
 const admin={...user,appAccess:'Admin',email:'system.enlighten@gmail.com'};
 const database={rows:async()=>[]};
 for(const [department,expected] of Object.entries({Studio:['coordinator','archive'],Sales:['sales'],Accounts:['accounts'],Marketing:['directory','research','relationships','content'],Management:['management']})){
 const result=await agentDesk({command:'list',department},{user:admin,database});assert.deepEqual(result.ids,expected)}
 await assert.rejects(agentDesk({command:'list',department:'Sales'},{user,database}),/access required/)
});
test('Sales only reports open enquiries',()=>{
 const report=salesReport([{kind:'Relationship'},{kind:'Enquiry',stage:'Lost'},{kind:'Enquiry',stage:'Proposal sent',nextDate:'2026-01-01'}],'2026-01-02');
 assert.equal(report.rows.length,1);assert.equal(report.summary[1],'1 follow-ups due')
})
