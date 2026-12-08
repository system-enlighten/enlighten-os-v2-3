import assert from 'node:assert/strict';
import {test} from 'node:test';
import {getWIH} from '../server/design-workspace.js';

const techTable='Documentation- Tech Table';
const schedule='Documentation- Luminaire Schedule';
const projectId='east-punjabi-bagh';
const owner={active:true,authorized:true,authenticated:true,userId:'pradeep',appAccess:'User',
  projectRoles:{[projectId]:'User'}};
const admin={...owner,userId:'studio-admin',appAccess:'Admin',projectRoles:{}};
const person={userId:owner.userId,name:'Pradeep Chauhan',active:true};

function workspace(designTasks=[],completed=false) {
  const tables={
    projects:[{projectId,completed}],
    workflow_delegations:[techTable,schedule].map(subtask=>({
      projectId,task:'Documentation',subtask,responsibleId:person.userId
    })),
    people:[person],
    design_tasks:designTasks
  };
  return {transaction:async (read,options)=>{
    assert.equal(options.readOnly,true);
    return read({rows:async sql=>{
      assert.match(sql,/FROM enlighten_operational\.projects UNION ALL/);
      return Object.entries(tables).flatMap(([table_name,records])=>records.map(cells=>({table_name,cells})));
    }});
  }};
}

const request={fastRead:true,includePendingDocumentation:true};

test('explicit documentation delegations appear in the assigned person’s work list before activation',async()=>{
  for (const user of [owner,admin]) {
    const rows=await getWIH(request,{user,database:workspace()});
    assert.deepEqual(rows.map(row=>row.task.taskType),[techTable,schedule]);
    assert.ok(rows.every(row=>row.assigneeUserId===owner.userId&&row.status==='Blocked'&&row.awaitingWorkflowActivation));
  }
  const coworker={...owner,userId:'another-employee'};
  assert.deepEqual(await getWIH(request,{user:coworker,database:workspace()}),[]);
  assert.deepEqual(await getWIH(request,{user:owner,database:workspace([],true)}),[]);
  assert.deepEqual(await getWIH({fastRead:true},{user:owner,database:workspace()}),[]);
});

test('a real documentation subtask replaces its pending delegation row',async()=>{
  const activated={projectId,designTaskId:'activated-tech-table',parentDesignTaskId:'documentation-stage',
    taskType:techTable,parentTask:'Documentation',assigneeUserId:person.userId,assigneeName:person.name,status:'Ready'};
  const rows=await getWIH(request,{user:owner,database:workspace([activated])});
  assert.deepEqual(rows.map(row=>[row.designTaskId,row.task.taskType,row.awaitingWorkflowActivation===true]),[
    ['activated-tech-table',techTable,false],
    [rows[1].designTaskId,schedule,true]
  ]);
});
