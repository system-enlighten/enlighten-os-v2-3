import test from 'node:test';
import assert from 'node:assert/strict';
import {clientPageAvailable, getClientDrawingReleases, maintenanceVisits, previewWorkspace, project, purchaseOrderDraft, serviceDraft} from '../src/client/project.mjs';

test('clients see the issued PDF and CAD revisions returned by their drawing grant', () => {
  const release = project.releases.find(item => item.id === 'L-101');
  const data = {...project,releases:[...project.releases,{...release,format:'CAD'},{...release,date:''}]};
  const visible = getClientDrawingReleases(data);
  assert.deepEqual(visible.filter(item => item.id === release.id).map(item => item.rev),[2,2,1]);
  assert.equal(visible.length,project.releases.length+1);
  assert.equal(visible.filter(item=>item.format==='CAD').length,1);
});

test('legacy site execution URLs are unavailable and maintenance requires completed status', () => {
  assert.equal(clientPageAvailable('site',{},project),false);
  assert.equal(clientPageAvailable('site',{siteExecution:true},project),false);
  assert.equal(clientPageAvailable('maintenance',{siteExecution:true},project),false);
  assert.equal(clientPageAvailable('maintenance',{},previewWorkspace('?preview=completed').project),true);
  assert.deepEqual(maintenanceVisits('2026-08-31','2026-12-03'),{cleaning:'2027-02-28',review:'2027-08-31'});
});

test('purchase order draft uses the selected BOQ vendor and billing details', () => {
  const item = project.boq.items[0];
  const draft = new URL(purchaseOrderDraft(project,item,{name:'Example Client',address:'Line 1\nPune',email:'client@example.com'}));
  assert.equal(draft.protocol,'mailto:');
  assert.equal(draft.pathname,item.vendorEmail);
  assert.equal(draft.searchParams.get('cc'),'client@example.com');
  assert.match(draft.searchParams.get('body'),/DL-01[\s\S]+8 pcs[\s\S]+27,200[\s\S]+Example Client[\s\S]+Line 1\nPune/);
});

test('mockup and service drafts go to the studio contact', () => {
  const item = project.boq.items[1];
  const mockup = new URL(serviceDraft(project,{kind:'mockup',item,name:'A client',email:'client@example.com'}));
  assert.equal(mockup.pathname,project.serviceEmail);
  assert.match(mockup.searchParams.get('body'),/LL-02/);
  const service = new URL(serviceDraft(project,{area:'Living room',detail:'Check dimming',name:'A client',email:'client@example.com'}));
  assert.equal(service.pathname,project.serviceEmail);
  assert.match(service.searchParams.get('body'),/Living room[\s\S]+Check dimming/);
});

import {createPreviewOrder, purchaseOrderBlockers, purchaseOrderDocument, recordVendorLeadTime} from '../src/client/purchase-orders.mjs';

test('a PO needs completed assessment and all three issued documents', () => {
  const item = project.boq.items[0];
  const billing = {name:'Sample Client', email:'client@example.com', address:'Sample Street'};
  const incomplete = {...project,productAssessment:{status:'Pending'},specification:null};
  assert.deepEqual(purchaseOrderBlockers(incomplete),['Complete Product Assessment','Issue the Specification Sheet']);
  assert.throws(() => createPreviewOrder(incomplete,item,billing,[],'2026-12-03T08:00:00Z'),/requirements/);
  assert.deepEqual(purchaseOrderBlockers(project),[]);
  const record = createPreviewOrder(project,item,billing,[],'2026-12-03T08:00:00Z');
  assert.equal(record.number,'CP-01-PO-001');
  assert.equal(createPreviewOrder(project,item,billing,[record],'2026-12-03T10:00:00Z'),record);
  assert.match(purchaseOrderDocument(record),/CP-01-PO-001[\s\S]+Sample Street[\s\S]+27,200/);
});

test('lead time can only be recorded against a released order with both maintenance commitments', () => {
  const order = createPreviewOrder(project,project.boq.items[0],{name:'Client',email:'client@example.com',address:'Sample Street'},[],'2026-12-03T08:00:00Z');
  const response = {days:28,halfYearly:true,yearly:true};
  assert.throws(() => recordVendorLeadTime({},response,'2026-12-03'),/released PO/);
  assert.throws(() => recordVendorLeadTime(order,{...response,yearly:false},'2026-12-03'),/maintenance/);
  assert.equal(recordVendorLeadTime(order,response,'2026-12-03').response.days,28);
  assert.equal(clientPageAvailable('as-built',{},project),false);
  assert.equal(clientPageAvailable('as-built',{},previewWorkspace('?preview=completed').project),true);
});
