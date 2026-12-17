import assert from 'node:assert/strict';
import test from 'node:test';
import {outputColumnVisibility,outputViewData,outputVisibleRows,pasteOutputView} from '../src/output-view.mjs';
import {outputDownloadText} from '../src/technical-editing.mjs';

test('hiding Output columns preserves values, stable column letters, filters, and edit targets',()=>{
 const output={headers:['CN','HOUSINGNUMBER','COLOUR','CONTROL','BODY_COLOR'],rows:[
  ['A1','D1CS.3S','4000K','On/off','Black'],
  ['A2','D1CS.3S','3000K','DALI','White']
 ]};
 const original=structuredClone(output);
 const {choices}=outputColumnVisibility(output.headers);
 const body=choices.find(choice=>choice.label==='Body Color');
 const control=choices.find(choice=>choice.label==='CONTROL');
 const colour=choices.find(choice=>choice.label==='COLOUR');
 const {visible}=outputColumnVisibility(output.headers,[body.key,control.key]);
 const columns=visible.map(choice=>choice.column);
 const rows=outputVisibleRows(output,{[body.column]:['White']});
 assert.deepEqual(rows,[1]);
 assert.equal(visible.find(choice=>choice.label==='COLOUR').index,colour.index);
 assert.ok(!outputViewData(output,columns,rows).headers.includes('Body Color'));
 const updated=pasteOutputView(output,columns,rows,{r:0,c:columns.indexOf(colour.column)},'3500K');
 assert.deepEqual(updated.rows[1],['A2','D1CS.3S','3500K','DALI','White']);
 assert.deepEqual(output,original);
 assert.match(outputDownloadText(updated),/3500K\tDALI/);
 assert.deepEqual(outputColumnVisibility(updated.headers).visible.map(choice=>choice.column),choices.map(choice=>choice.column));
});

test('saved hidden columns can be restored and duplicates remain independently selectable',()=>{
 const headers=['CN','WIDTH','WIDTH','SWL'];
 const choices=outputColumnVisibility(headers).choices;
 const widths=choices.filter(choice=>choice.label==='WIDTH');
 assert.notEqual(widths[0].key,widths[1].key);
 const hidden=[widths[0].key];
 const updated=outputColumnVisibility(['NEW','CN','WIDTH','WIDTH','SWL'],hidden);
 assert.equal(updated.visible.filter(choice=>choice.label==='WIDTH').length,1);
 assert.equal(outputColumnVisibility(headers,choices.map(choice=>choice.key)).visible.length,1);
 assert.equal(outputColumnVisibility([]).visible.length,0);
});
