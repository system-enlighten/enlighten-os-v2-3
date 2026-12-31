import test from 'node:test';
import assert from 'node:assert/strict';
import {workIndex,assistantProject} from '../server/assistant-project.js';
const user={active:true,authorized:true,userId:'a',appAccess:'User',projectRoles:{p:'User'}};
test('requires project access and excludes viewers',async()=>{
 await assert.rejects(assistantProject({projectId:'other'},{user}),{statusCode:403});
 await assert.rejects(assistantProject({projectId:'p'},{user:{...user,appAccess:'Viewer'}}),{statusCode:403});
});
test('only returns registered project drawing metadata and active task links',()=>{
 const f={direction:'Output',fileName:'Lobby.pdf',linkedEntityType:'Design Task',linkedEntityId:'t',driveFileId:'abcdefg1234567',privateValue:'private'};
 const r=workIndex([{designTaskId:'t',assigneeUserId:'a',status:'Completed'},{designTaskId:'b',assigneeUserId:'b'},{designTaskId:'x',coverageWithdrawn:true}],[f,{...f,trashed:true},{...f,direction:'Finance'}],'a');
 assert.equal(r.work.length,2);assert.equal(r.work[0].own,true);assert.equal(r.work[1].own,false);
 assert.equal(r.drawings.length,1);assert.equal(r.drawings[0].taskId,'t');assert.match(r.drawings[0].url,/^https:\/\/drive.google.com/);assert.ok(!('privateValue' in r.drawings[0]));
});
