import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cellTextRuns,toggleTextMark,trimFormattedCell} from '../src/technical-cell-format.mjs';
import {applyOutputEdits,serializeTechnicalOutput} from '../src/technical-editing.mjs';
import {parseOutputText} from '../src/technical-output.mjs';
import {validateDocumentation} from '../server/technical-documentation-rules.js';

test('overlapping styles affect the selected characters and can be removed independently',()=>{
 const value='Pendant Light';
 const bold=toggleTextMark(value,[],0,7,1);
 const italic=toggleTextMark(value,bold,0,13,2);
 const underline=toggleTextMark(value,italic,8,13,4);
 assert.deepEqual(cellTextRuns(value,underline),[
  {text:'Pendant',marks:3},{text:' ',marks:2},{text:'Light',marks:6},
 ]);
 assert.deepEqual(toggleTextMark(value,underline,0,13,2),[[0,7,1],[8,13,4]]);
});

test('a line break and its formatting survive persistence while the Output export carries plain text',()=>{
 const format=trimFormattedCell('  Pendant\nLight  ',[[2,9,1],[10,15,4]]);
 assert.deepEqual(format,{text:'Pendant\nLight',ranges:[[0,7,1],[8,13,4]]});
 const data=applyOutputEdits({headers:['CN','APPLICATION'],rows:[['F1','Pendant light']],rules:{}},[
  {rowIndex:0,field:'application',value:format.text},
 ]);
 data.overrides={'GF|F1':{textFormat:{application:format}}};
 const validated=validateDocumentation(data);
 assert.deepEqual(validated.overrides['GF|F1'].textFormat.application,format);
 assert.equal(parseOutputText(serializeTechnicalOutput(validated),true).rows[0][1],format.text);
 data.overrides['GF|F1'].textFormat.application.ranges=[[0,14,1]];
 assert.throws(()=>validateDocumentation(data),/Invalid formatted text range/);
});
