import test from 'node:test';
import assert from 'node:assert/strict';
import {project} from '../src/client/project.mjs';
import {addVendorSubmission, clientInviteItems, clientVendorOptions, createClientVendorInvitation, seedClientVendorInvitations, selectClientOption, selectionMatchesIssuedBoq, vendorInvitationEmail} from '../src/client/vendor-selection.mjs';

const details = {
  vendor:'Sample Vendor',vendorEmail:'vendor@example.com',clientEmail:'buyer@example.com',studioEmail:'studio@example.com',
  productIds:['DL-01'],links:{'DL-01':'https://example.com/downlight'},
};
const decisions = {'DL-01':{status:'Approved'}};
const create = () => createClientVendorInvitation(project,decisions,details,'demo-token','2026-12-03T08:00:00Z');

test('client invitations include only selected eligible products and address the client-sent draft', () => {
  assert.deepEqual(clientInviteItems(project,{}).map(row=>row.id),['LL-02']);
  assert.throws(()=>createClientVendorInvitation(project,{},details,'demo-token','2026-12-03'),/eligible/);
  const invitation=create();
  assert.equal(invitation.items[0].id,'DL-01');
  assert.equal(invitation.items[0].manufacturerLink,'https://example.com/downlight');
  const href='https://example.com/client/#vendor-response/demo-token';
  const email=new URL(vendorInvitationEmail(project,invitation,href));
  assert.equal(email.pathname,'vendor@example.com');
  assert.equal(email.searchParams.get('cc'),'buyer@example.com,studio@example.com');
  assert.ok(email.searchParams.get('body').includes(href));
  assert.ok(email.searchParams.get('body').includes('DL-01'));
  assert.match(new URL(vendorInvitationEmail(project,invitation,'')).searchParams.get('body'),/Paste the hosted vendor invitation/);
});

test('a vendor can submit options only against the products in their invitation', () => {
  const invitation=create();
  const offer={productId:'DL-01',brand:'Sample Brand',model:'DL-X',price:'4000'};
  assert.throws(()=>addVendorSubmission(invitation,{...offer,productId:'LL-02'},'offer','2026-12-03'),/included/);
  const submitted=addVendorSubmission(invitation,offer,'offer','2026-12-03');
  assert.equal(submitted.offers[0].model,'DL-X');
  assert.equal(clientVendorOptions([submitted])[0].vendorEmail,'vendor@example.com');
});

test('the client can select only a submitted option for that item and PO matching uses the exact vendor, model and price', () => {
  const options=clientVendorOptions(seedClientVendorInvitations(project));
  const seed=options[0];
  assert.throws(()=>selectClientOption({},options,'LL-02',seed.id),/submitted/);
  assert.deepEqual(selectClientOption({},options,seed.productId,seed.id),{[seed.productId]:seed.id});
  assert.equal(selectionMatchesIssuedBoq(project.boq.items[0],seed),true);
  assert.equal(selectionMatchesIssuedBoq(project.boq.items[0],{...seed,model:'Other'}),false);
  assert.equal(selectionMatchesIssuedBoq(project.boq.items[0],{...seed,price:1}),false);
});
