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
