import assert from 'node:assert/strict';
import test from 'node:test';
import {accountsEstimateConversion,accountsUninvoicedBalance,accountsReceiptEligibleInvoice} from '../src/accounts-invoice-links.mjs';
import {editOutputView,fillOutputView,outputEditableColumns,outputViewData,outputVisibleRows,pasteOutputView} from '../src/output-view.mjs';
import {outputDownloadText} from '../src/technical-editing.mjs';
import {vendorScheduleGroups} from '../src/vendor-schedule-requirements.mjs';

test('only fully invoiced estimates are classified as converted, even when the invoice is unpaid',()=>{
 const estimate={id:'estimate-test',kind:'invoice',documentType:'Proforma Invoice',amount:10000,projectId:'same-project'};
 const invoice={id:'invoice-test',kind:'invoice',proformaId:estimate.id,amount:4000};
 const unrelated={...invoice,id:'other-invoice',proformaId:undefined,amount:10000,projectId:estimate.projectId};
 const deleted={...invoice,id:'deleted-invoice',kind:'deletedInvoice',amount:3000};
 const otherRows=[estimate,invoice,unrelated,deleted];
 assert.equal(accountsEstimateConversion(estimate,otherRows.filter(accountsReceiptEligibleInvoice),[]).converted,false);
 assert.equal(accountsUninvoicedBalance(estimate,otherRows),6000);
 const historical={...invoice,id:'historical-invoice',proformaId:undefined,amount:6000,kind:'legacyInvoice'};
 const receipt={id:'historical-receipt',kind:'receipt',invoiceId:historical.id,proformaId:estimate.id,amount:3000};
 const rows=[...otherRows,historical,receipt];
 assert.deepEqual(accountsEstimateConversion(estimate,rows.filter(accountsReceiptEligibleInvoice),[receipt]),
  {invoices:[invoice,historical],converted:true});
 assert.equal(accountsUninvoicedBalance(estimate,rows),0);
});

test('an archived duplicate matches its issued invoice by exact reference, with ambiguous matches left visible',()=>{
 const archive={kind:'archivedEstimate',number:'E-IN-26-27-013',sourceArchiveId:'archive-a'};
 const invoice={kind:'legacyInvoice',sourceNumber:'E-IN-26-27-013',amount:35000000};
 assert.deepEqual(accountsEstimateConversion(archive,[invoice],[]),{invoices:[invoice],converted:true});
 assert.equal(accountsEstimateConversion({...archive,number:'E-PI-26-27-013'},[invoice],[]).converted,false);
 assert.equal(accountsEstimateConversion(archive,[invoice,{...invoice}],[]).converted,false);
});

test('finish columns support ordinary cell edits, paste, fill, filter, and clearing',()=>{
 const data={
  headers:['CN','HOUSINGNUMBER','BEAM ANGLE','Body Colour'],
  rows:[['A1','D1CS.3S','15',''],['A2','D1CS.3S','36',''],['A3','D1CS.3S','36','']]
 };
 const columns=outputEditableColumns(data.headers),rows=[0,1,2];
 const view=outputViewData(data,columns,rows);
 const trim=view.headers.indexOf('Trim Color'),reflector=view.headers.indexOf('Reflector Color'),body=view.headers.indexOf('Body Color');
 assert.equal(body,reflector+1);
 assert.equal(reflector,trim+1);
 assert.deepEqual(view.rows.map(row=>row.slice(trim,body+1)),Array(3).fill(['','','']));
 assert.equal(editOutputView(data,columns,rows,[{r:0,c:trim,value:''}]),data);
 assert.equal(vendorScheduleGroups(data,{}).length,1);

 const edited=pasteOutputView(data,columns,rows,{r:0,c:trim},'White\tSilver\tBlack\nWhite\tSilver\tWhite');
 const filled=fillOutputView(edited,columns,rows,{top:1,bottom:1,left:trim,right:body},{bottom:2});
 assert.deepEqual(outputVisibleRows(filled,{[columns[body]]:['White']}),[1,2]);
 assert.deepEqual(vendorScheduleGroups(filled,{}).map(group=>[group.finishes.bodyColor,group.quantity]),
  [['Black',1],['White',2]]);
 assert.equal(filled.headers.filter(header=>/^body/i.test(header)).length,1);
 assert.equal(outputDownloadText(filled).split('\n')[0],'CN\tHOUSINGNUMBER\tBEAM ANGLE');

 const blank=editOutputView(filled,columns,rows,rows.flatMap(r=>[trim,reflector,body].map(c=>({r,c,value:''}))));
 assert.equal(vendorScheduleGroups(blank,{}).length,1);
 assert.ok(blank.rows.every((row,index)=>row[2]===data.rows[index][2]));
});
