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

test('Dashboard Status removes System Design values banner and uses Technical Table ProjectStatusSelect', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.ok(!app.includes('System Design values'));
  assert.ok(!app.includes('Construction is not a one-day thing.'));
  assert.ok(app.includes('<ProjectStatusSelect projects={allProjects} inlineStatus aria-label="Design dashboard project"'));
});
