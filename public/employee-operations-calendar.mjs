import { eventTimeRange } from './employee-operations-time-range.mjs';

const dayMs = 86400000;
const midnight = day => Date.parse(day + 'T00:00:00+05:30');
const utcDate = day => new Date(day + 'T12:00:00Z');
const dateLabel = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const clockLabel = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
});
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function addCalendarDays(day, amount) {
  return new Date(+utcDate(day) + amount * dayMs).toISOString().slice(0, 10);
}

export function moveCalendarMonth(day, amount) {
  const date = utcDate(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 10);
}

export function calendarRange(day, view) {
  if (view === 'Day') return { start: day, end: day };
  const first = day.slice(0, 8) + '01';
  const start = addCalendarDays(first, -utcDate(first).getUTCDay());
  return { start, end: addCalendarDays(start, 41) };
}

function minuteOfDay(time) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?$/i);
  if (!match || +match[2] > 59 || (match[3] ? +match[1] < 1 || +match[1] > 12 : +match[1] > 23)) return null;
  const hour = match[3] ? +match[1] % 12 + (match[3].toLowerCase() === 'pm' ? 12 : 0) : +match[1];
  return hour * 60 + +match[2];
}

export function calendarEntries(data) {
  const meetings = (data?.meetings || []).map(meeting => {
    const minute = minuteOfDay(meeting.time);
    const endMinute = minuteOfDay(meeting.endTime);
    const base = midnight(meeting.date);
    const start = minute === null ? null : base + minute * 60000;
    const end = endMinute === null ? null : base + endMinute * 60000 + (endMinute < minute ? dayMs : 0);
    return { ...meeting, key: 'meeting:' + meeting.id, kind: 'meeting', start, end };
  });
  const blocks = (data?.blocks || []).map(block => ({
    key: 'block:' + block.id, title: block.title, kind: block.kind === 'task' ? 'task' : 'block',
    ...(block.kind==='task'&&typeof block.version==='string'?{edit:{id:String(block.id),version:block.version}}:{}),
    start: Date.parse(block.startAt), end: Date.parse(block.endAt),
  })).filter(block => Number.isFinite(block.start) && block.end > block.start);
  return [...meetings, ...blocks].sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
}

export function calendarWhen(entry) {
  if (entry.start === null) return 'All day';
  const start = clockLabel.format(entry.start);
  return Number.isFinite(entry.end) && entry.end > entry.start
    ? start + ' – ' + clockLabel.format(entry.end)
    : start;
}

function entriesOn(entries, day) {
  const start = midnight(day);
  return entries.filter(item => item.start === null
    ? item.date === day
    : item.start < start + dayMs && Math.max(item.start + 1, item.end || item.start) > start);
}

export function calendarLanes(entries, day) {
  const start = midnight(day);
  const timed = entriesOn(entries, day).filter(item => item.start !== null).map(item => {
    const from = Math.max(0, (item.start - start) / 60000);
    const finish = item.end > item.start ? item.end : item.start + 30 * 60000;
    return { ...item, from, to: Math.min(1440, Math.max(from + 26, (finish - start) / 60000)) };
  }).sort((a,b) => a.from - b.from || b.to - a.to);

  let lanes = [];
  let cluster = [];
  for (const event of timed) {
    if (lanes.length && event.from >= Math.max(...lanes)) {
      for (const prior of cluster) prior.lanes = lanes.length;
      lanes = [];
      cluster = [];
    }
    const free = lanes.findIndex(end => end <= event.from);
    event.lane = free < 0 ? lanes.length : free;
    lanes[event.lane] = event.to;
    cluster.push(event);
  }
  for (const event of cluster) event.lanes = lanes.length;
  return timed;
}

export function renderEmployeeCalendar({ day, today, view, entries, status, error, canSchedule, canAddTask, escape }) {
  const chip = (item, content, attributes = '') =>
    `<button type="button" class="calendar-event ${item.kind}" data-action="calendar-detail"
      data-event="${escape(item.key)}" title="${escape(item.title)}" aria-label="${escape(item.title + ', ' + calendarWhen(item))}"
      ${attributes}>${content}</button>`;
  const dayButton = (date, label, className = '') =>
    `<button type="button" class="${className}" data-action="calendar-day" data-day="${date}"
      aria-label="${escape(dateLabel.format(utcDate(date)) + (className === 'calendar-more' ? ', ' + label : ''))}"
      ${date === today ? 'aria-current="date"' : ''}>${label}</button>`;

  const month = () => {
    const { start } = calendarRange(day, view);
    const cells = Array.from({ length: 42 }, (_, index) => {
      const date = addCalendarDays(start, index);
      const items = entriesOn(entries, date);
      return `<div class="calendar-cell ${date.slice(0, 7) !== day.slice(0, 7) ? 'adjacent' : ''}">
        ${dayButton(date, Number(date.slice(-2)), 'calendar-date')}
        ${items.slice(0, 3).map(item => chip(item, escape(item.title))).join('')}
        ${items.length > 3 ? dayButton(date, '+' + (items.length - 3) + ' more', 'calendar-more') : ''}
      </div>`;
    });
    return `<div class="calendar-weekdays">${weekdays.map(label => `<span>${label}</span>`).join('')}</div>
      <div class="calendar-month" aria-label="${monthLabel.format(utcDate(day))}">${cells.join('')}</div>`;
  };
  const dayView = () => {
    const items = entriesOn(entries, day);
    const dayEntries = calendarLanes(entries, day);
    const allDay = items.filter(item => item.start === null);
    const firstHour = Math.min(8, Math.floor((dayEntries[0]?.from ?? 480) / 60));
    const editable = (canAddTask || canSchedule) && day >= today && status !== 'loading';
    const canMove = canAddTask && status!=='loading' && dayEntries.some(item=>item.edit&&eventTimeRange(item,day));
    const hasSelection = editable || canMove;
    return `<div class="calendar-allday"><span>All day</span><div>${allDay.map(item => chip(item, escape(item.title))).join('') || '—'}</div></div>
      ${hasSelection ? `<div class="calendar-selection-panel" hidden>
        <div class="calendar-selection-summary"><strong data-selection-title></strong><output aria-label="Selected time"></output></div>
        <div class="calendar-actions" data-selection-actions="add">
          ${canAddTask ? '<button type="button" class="btn primary" data-action="calendar-add-task">Add task</button>' : ''}
          ${canSchedule ? '<button type="button" class="btn" data-action="calendar-add-meeting">Schedule meeting</button>' : ''}
          <button type="button" class="btn" data-action="calendar-clear-slot">Clear</button>
        </div>
        ${canMove ? `<div class="calendar-actions" data-selection-actions="edit">
          <button type="button" class="btn primary" data-action="calendar-save-timing" ${day<today?'disabled':''}>Save time</button>
          <button type="button" class="btn" data-action="calendar-edit-timing">Edit date &amp; time</button>
          <button type="button" class="btn" data-action="calendar-clear-slot">Cancel</button>
        </div>` : ''}
      </div>` : ''}
      <div class="calendar-scroll" aria-label="Hourly schedule" data-first-hour="${firstHour}" tabindex="0"><div class="calendar-hours" data-calendar-day="${day}">
        ${Array.from({ length: 24 }, (_, hour) => {
          const time = hour % 12 || 12;
          const label = time + (hour < 12 ? ' AM' : ' PM');
          return `<div class="calendar-hour"><span>${label}</span>${editable
            ? `<button type="button" data-calendar-slot data-hour="${hour}" aria-label="Select time at ${label}"></button>` : ''}</div>`;
        }).join('')}
        <div class="calendar-appointments">${dayEntries.map(item => chip(item,
          `<strong>${escape(item.title)}</strong><small>${escape(calendarWhen(item))}</small>`,
          `style="--from:${item.from / 60};--duration:${(item.to - item.from) / 60};--lane:${item.lane};--lanes:${item.lanes}"
            ${canMove&&item.edit&&eventTimeRange(item,day)?`data-calendar-edit="${escape(item.key)}"`:''}`)).join('')}</div>
        ${hasSelection ? `<div class="calendar-draft" hidden>
          <button type="button" class="calendar-handle start" data-time-edge="start" role="slider" aria-label="Start time" aria-orientation="vertical"></button>
          ${canMove ? '<button type="button" class="calendar-handle move" data-time-edge="move" role="slider" aria-label="Move time block" aria-orientation="vertical"></button>' : ''}
          <button type="button" class="calendar-handle end" data-time-edge="end" role="slider" aria-label="End time" aria-orientation="vertical"></button>
        </div>` : ''}
      </div></div>`;
  };
  const control = (label, action, attrs = '') =>
    `<button type="button" class="btn" data-action="${action}" ${attrs}>${label}</button>`;

  const title = (view === 'Day' ? dateLabel : monthLabel).format(utcDate(day));
  return `<section class="calendar" aria-label="Employee calendar">
    <header class="calendar-header">
      <div class="calendar-heading"><h1>Calendar</h1><span>IST</span></div>
      <div class="calendar-actions">
        <div class="calendar-switch" role="group" aria-label="Calendar view">
          ${['Month', 'Day'].map(label => control(label, 'calendar-view', `data-view="${label}" aria-pressed="${label === view}"`)).join('')}
        </div>
        ${canSchedule ? '<button type="button" class="btn primary" data-action="schedule-meeting">＋ Schedule meeting</button>' : ''}
      </div>
    </header>
    <div class="calendar-board">
      <div class="calendar-toolbar">
        <div class="calendar-period">${view === 'Day' ? control('‹ Month', 'calendar-view', 'data-view="Month"') : ''}
          <h2>${title}</h2>
        </div>
        <div class="calendar-actions">
          ${control('‹', 'calendar-step', 'data-step="-1" aria-label="Previous ' + view.toLowerCase() + '"')}
          ${control('Today', 'calendar-today')}
          ${control('›', 'calendar-step', 'data-step="1" aria-label="Next ' + view.toLowerCase() + '"')}
        </div>
      </div>
      ${error ? `<div class="calendar-status module-error" role="alert">${escape(error)} ${control('Retry', 'calendar-retry')}</div>`
        : status === 'loading' ? '<p class="calendar-status" role="status">Loading calendar…</p>' : ''}
      ${view === 'Month' ? month() : dayView()}
    </div>
  </section>`;
}
