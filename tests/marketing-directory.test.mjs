import test from 'node:test';
import assert from 'node:assert/strict';
import {category,compile,roster,columns} from '../src/team-directory.mjs';
const c={id:'1',name:'A',role:'Architect',mobile:'123',projectId:'a'};
const projects=[{id:'a',name:'One'},{id:'b',name:'Two'}];
test('Human and AI share skills view',()=>assert.deepEqual(roster([{role:'Designer'}]).map(r=>r.type),['Human',...Array(9).fill('AI')]));
test('Do not infer wealth or consulting roles',()=>{assert.equal(category('Owner'),'Existing Client List');for(const r of ['Owner:1','Electrical Contractor','Lighting Designer','Lighting Supplier'])assert.equal(category(r),undefined)});
test('Preserve repeated projects and notes',()=>{const rows=compile({projects,contacts:[c,{...c,id:'2',projectId:'b'}],records:[{kind:'Directory',contactId:'2',projectId:'b',pain:'fixture'}]});assert.equal(rows.length,1);assert.equal(rows[0].sources,'One, Two');assert.equal(rows[0].pain,'fixture')});
test('No unmatched contact and no lost link shown',()=>assert.deepEqual(compile({contacts:[c],records:[{kind:'Directory',contactId:'1'}]}),[]));
test('No weak merges',()=>assert.equal(compile({projects,contacts:[{...c,mobile:''},{...c,mobile:'',id:'2'}]}).length,2));
test('Competitor profile is manual',()=>{assert.ok(columns('Competitors').includes('approach'));assert.equal(compile({records:[{kind:'Directory',tab:'Competitors',title:'Test'}]})[0].title,'Test')});
import {getMarketingWorkspace,saveMarketingRecord,getSalesWorkspace} from '../server/marketing.js';
const user={authorized:true,active:true,departmentKey:'marketing',appAccess:'Viewer',projectRoles:{a:'Designer'}};
const database={transaction:fn=>fn({rows:async(sql,args)=>{
 if(sql.includes('marketing_records'))return [{kind:'Directory',details:{contactId:'2',projectId:'b'}},{kind:'Directory',details:{title:'Manual'}}];
 assert.deepEqual(args[0],['a']);
 return sql.includes('project_contacts')?[{cells:{...c,contactId:'1',active:true}},{cells:{...c,role:'Lighting Engineer',contactId:'4',active:true}}]:[{cells:{projectId:'a'}}]
}})};
test('Scoped marketing reads and internal phone suppression',async()=>{const data=await getMarketingWorkspace({},{user,database});assert.equal(data.contacts[0].mobile,'123');assert.equal(data.contacts[1].mobile,undefined);assert.equal(data.records.length,1)});
test('No sales directory notes',async()=>assert.equal((await getSalesWorkspace({},{user:{...user,departmentKey:'sales'},database})).records.length,0));
test('Viewers cannot edit',async()=>assert.rejects(saveMarketingRecord({kind:'Directory'},{user,database}),/View only/));
test('Other teams cannot access marketing',async()=>assert.rejects(getMarketingWorkspace({},{user:{...user,departmentKey:'sales'},database}),/access required/));
