import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Timeline renders Attendance controls inside StudioHeading above DayTimeline', () => {
  const jsx = fs.readFileSync(new URL('../src/PerformanceAttendance.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/Attendance.css', import.meta.url), 'utf8');
  const headingStart = jsx.indexOf('<StudioHeading title="Timeline"');
  const headingEnd = jsx.indexOf('</StudioHeading>', headingStart);
  const timelinePos = jsx.indexOf('<DayTimeline ', headingEnd);
  assert.ok(headingStart > 0 && headingEnd > headingStart);
  assert.ok(jsx.slice(headingStart, headingEnd).includes('{attendanceControls}'));
  assert.ok(timelinePos > headingEnd);
  assert.ok(css.includes('.attendance .studio-desk-heading:has(.attendance-controls)'));
});

test('Project & Scope removes top heading and Edit Selected Project while moving Ongoing Projects count and action buttons inline', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('<h1 className="studio-page-heading">Projects & Scope of Work</h1>'));
  assert.ok(!app.includes('Edit Selected Project'));
  assert.ok(app.includes('Ongoing Projects ({ongoingProjects.length})'));
  const countPos = app.indexOf('Ongoing Projects ({ongoingProjects.length})');
  const actionsPos = app.indexOf('Existing Projects', countPos);
  assert.ok(countPos > 0 && actionsPos > countPos && actionsPos - countPos < 400);
});

test('all departments expose the Accounts-style PerformanceAttendance Timeline inside WorkspaceShell', () => {
  const departments = fs.readFileSync(new URL('../src/Departments.jsx', import.meta.url), 'utf8');
  const marketing = fs.readFileSync(new URL('../src/Marketing.jsx', import.meta.url), 'utf8');
  const sales = fs.readFileSync(new URL('../src/SalesCRM.jsx', import.meta.url), 'utf8');
  assert.ok(marketing.includes("{id:'Timeline',label:'Timeline'"));
  assert.ok(sales.includes("{id:'Timeline',label:'Timeline'"));
  assert.ok(departments.includes('department="Sales"') && departments.includes('department="Marketing"'));
  assert.ok(departments.includes("department={isAccounts?'Accounts':name}"));
  assert.ok(departments.includes('items={departmentNavigation}') && !departments.includes('flex:\'1 1 420px\''));
});

test('Site Execution Sheet matches Technical Table header and single-line toolbar', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const site = fs.readFileSync(new URL('../src/SiteExecutionView.jsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('<h1 className="studio-page-heading">Site Execution Sheet</h1>'));
  assert.ok(app.includes('<ProjectStatusSelect projects={projects} inlineStatus aria-label="Site Execution project"'));
  const colPos = site.indexOf('Show / hide Technical Table columns');
  const toolbarPos = site.indexOf('technical-themed-toolbar');
  const sheetPos = site.indexOf('technical-screen-table site-execution-sheet');
  assert.ok(colPos > 0 && toolbarPos > colPos && sheetPos > toolbarPos);
});

test('Dashboard tab renames Status to Dashboard, adds Tasks-style heading, and uses Technical Table ProjectStatusSelect', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/StudioTheme.css', import.meta.url), 'utf8');
  assert.ok(app.includes("[['dashboard','Dashboard'],['line','Line of Work'],['site-execution','Site Execution Sheet']]"));
  assert.ok(!app.includes('System Design values'));
  assert.ok(!app.includes('Construction is not a one-day thing.'));
  const headingPos = app.indexOf('<header className="wih-register-head studio-dashboard-heading"><h1 className="studio-page-heading">Dashboard</h1></header>');
  const selectPos = app.indexOf('<ProjectStatusSelect projects={allProjects} inlineStatus aria-label="Design dashboard project"');
  assert.ok(headingPos > 0 && selectPos > headingPos);
  assert.ok(css.includes('.studio-app-content .studio-dashboard-heading'));
});

test('Dashboard Line of Work matches Dashboard heading and inline ProjectStatusSelect', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const start = app.indexOf('return <div data-design-line-of-work="true">');
  const end = app.indexOf('<ProjectOnboardingChecklist', start);
  const block = app.slice(start, end);
  assert.ok(block.includes('<header className="wih-register-head studio-dashboard-heading"><h1 className="studio-page-heading">Line of Work</h1></header>'));
  assert.ok(block.includes('<ProjectStatusSelect projects={projects} inlineStatus resetOnStatusChange aria-label="Line of Work assigned project"'));
  assert.ok(!block.includes('Tasks and subtasks'));
});

test('Quantities summary uses structured 3-column metrics strip and integrated guidance bar', () => {
  const jsx = fs.readFileSync(new URL('../src/ProjectProductDocuments.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/ProjectProductDocuments.css', import.meta.url), 'utf8');
  assert.ok(jsx.includes('className="project-quantity-summary"'));
  assert.ok(jsx.includes('<dt>Product types</dt>') && jsx.includes('<dt>Fixture count</dt>') && jsx.includes('<dt>Linear length</dt>'));
  assert.ok(jsx.includes('className="project-quantity-note"'));
  assert.ok(css.includes('.project-quantity-totals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))'));
});

test('Diary cards compose pictures with figcaption captions alongside metadata and notes', () => {
  const jsx = fs.readFileSync(new URL('../src/ProjectDiaryTimeline.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/ProjectDiaryTimeline.css', import.meta.url), 'utf8');
  assert.ok(jsx.includes('className="diary-composition"'));
  assert.ok(jsx.includes('className="diary-photo-caption"') && jsx.includes('<figcaption'));
  assert.ok(jsx.includes('className="diary-composition-data"'));
  assert.ok(jsx.includes('diaryNarrativeSections'));
  assert.ok(css.includes('.diary-composition{display:grid;grid-template-columns:minmax(260px,1.05fr) minmax(300px,1fr)'));
});

test('Trial Balance uses Tally/Busy Particulars-Type-Debit-Credit columns and alerts negative balances', () => {
  const accounts = fs.readFileSync(new URL('../src/Accounts.jsx', import.meta.url), 'utf8');
  assert.ok(accounts.includes("columns={['Particulars','Type','Debit','Credit']}"));
  assert.ok(!accounts.includes("columns={['Head','Type','Opening balance','Closing debit balance','Closing credit balance']}"));
  assert.ok(accounts.includes('trial-negative-alert') && accounts.includes('trial-negative-amount'));
  assert.ok(accounts.includes("key:'__total__',status:'report-total'"));
});

test('Application Database orders tabs Nomenclature-Index-References at 12px and hides matrix product photos by default with an icon toggle', () => {
  const ws = fs.readFileSync(new URL('../src/ProductDatabaseWorkspace.jsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const cat = fs.readFileSync(new URL('../src/ProductTypeCatalogue.jsx', import.meta.url), 'utf8');
  assert.ok(ws.includes("[['nomenclature','Nomenclature'],['products','Application Index'],['references','Application References']]"));
  assert.ok(ws.includes('fontSize:12'));
  assert.ok(app.includes('[showMatrixPhotos,setShowMatrixPhotos]=useState(false)'));
  assert.ok(app.includes("showMatrixPhotos?'Hide product photos':'Show product photos'"));
  assert.ok(app.includes('<ProductTypeCatalogue showPhotos={showMatrixPhotos}'));
  assert.ok(cat.includes('showPhotos=false') && cat.includes('carriedCol0'));
});

test('PartnerWorkspace omits All invitations link when viewing a schedule invitation', () => {
  const pw = fs.readFileSync(new URL('../src/PartnerWorkspace.jsx', import.meta.url), 'utf8');
  assert.ok(!pw.includes('All invitations'));
});

test('VendorSchedule portal shows partner, response progress and status in the current toolbar and enriches customization', () => {
  const vs = fs.readFileSync(new URL('../src/VendorSchedule.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/VendorSchedule.css', import.meta.url), 'utf8');
  const srv = fs.readFileSync(new URL('../server/vendor-schedule.js', import.meta.url), 'utf8');
  assert.ok(!vs.includes('Luminaire Schedule | Design</h1>'));
  assert.ok(vs.includes('className="vendor-response-toolbar"'));
  assert.ok(css.includes('.vendor-portal .vendor-response-toolbar'));
  for(const value of ['vendor-response-identity','vendor-response-status','aria-label="Fittings responded"'])assert.ok(vs.includes(value));
  assert.ok(srv.includes('customCols') && srv.includes('detail?.customizations.size'));
});

test('CatalogueSpecEditor matches Cancel to the file selector and lets users choose from complete option sheets', () => {
  const jsx = fs.readFileSync(new URL('../src/CatalogueSpecEditor.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/CatalogueSpecEditor.css', import.meta.url), 'utf8');
  assert.ok(!jsx.includes('Choose a model and check the imported fields before saving.'));
  assert.ok(!jsx.includes('Fill spec sheet'));
  assert.ok(!jsx.includes('result.warnings.map'));
  assert.ok(jsx.includes('catalogue-spec-cancel-btn') && css.includes('button.catalogue-spec-cancel-btn'));
  assert.ok(jsx.includes('catalogue-spec-option-sheets') && jsx.includes('Choose this option'));
});
