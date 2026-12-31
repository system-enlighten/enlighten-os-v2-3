const step = 5;
const lastMinute = 1439;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const snap = minute => Math.round(minute / step) * step;
const floorSlot = minute => Math.floor(minute / step) * step;

export function timeField(minute) {
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
}

export function initialTimeRange(minute) {
  const start = clamp(floorSlot(minute), 0, floorSlot(lastMinute - step));
  return { start, end: Math.min(start + 60, lastMinute) };
}

export function resizeTimeRange(range, edge, minute) {
  const minimum = Math.min(step, range.end - range.start);
  return edge === 'start'
    ? { ...range, start: clamp(snap(minute), 0, floorSlot(range.end - minimum)) }
    : { ...range, end: clamp(snap(minute), range.start + minimum, lastMinute) };
}

export function moveTimeRange(range, minute) {
  const duration = range.end - range.start;
  const start = clamp(snap(minute), 0, lastMinute - duration);
  return { ...range, start, end: start + duration };
}

export function eventTimeRange(entry, day) {
  const dayStart = Date.parse(day + 'T00:00:00+05:30');
  if (!Number.isFinite(entry?.start)) return null;
  const start = Math.floor((entry.start - dayStart) / 60000);
  const end = entry.end > entry.start
    ? Math.floor((entry.end - dayStart) / 60000)
    : Math.min(start + 60, lastMinute);
  return start >= 0 && end > start && end <= lastMinute ? { start, end } : null;
}

export function installDaySelection(root, getEvent) {
  let selection;
  let press;
  let resize;
  let ignoreClickFor;

  const toMinute = (grid, clientY) => {
    const rect = grid.getBoundingClientRect();
    return (clientY - rect.top) * 1440 / rect.height;
  };

  function paint() {
    const panel = root.querySelector('.calendar-selection-panel');
    const draft = root.querySelector('.calendar-draft');
    if (!panel || !draft) return;
    const visible = selection?.day === draft.closest('.calendar-hours').dataset.calendarDay;
    panel.hidden = draft.hidden = !visible;
    if (!visible) return;
    const { start, end } = selection;
    panel.dataset.selection = draft.dataset.selection = selection.entry ? 'edit' : 'add';
    panel.querySelector('[data-selection-title]').textContent = selection.entry?.title || '';
    panel.querySelector('output').textContent = timeField(start) + ' – ' + timeField(end) + ' IST';
    draft.style.setProperty('--from', start / 60);
    draft.style.setProperty('--duration', (end - start) / 60);
    for (const handle of draft.querySelectorAll('[data-time-edge]')) {
      const isStart = handle.dataset.timeEdge === 'start';
      const isMove = handle.dataset.timeEdge === 'move';
      const minute = isStart || isMove ? start : end;
      const minimum = Math.min(step, end - start);
      handle.setAttribute('aria-valuemin', isStart || isMove ? 0 : start + minimum);
      handle.setAttribute('aria-valuemax', isMove ? lastMinute - (end - start) : isStart ? end - minimum : lastMinute);
      handle.setAttribute('aria-valuenow', minute);
      handle.setAttribute('aria-valuetext', timeField(minute) + ' IST');
    }
  }

  function selectEvent(target) {
    const grid = target.closest('.calendar-hours');
    const day = grid.dataset.calendarDay;
    const entry = getEvent(target.dataset.calendarEdit);
    const range = eventTimeRange(entry, day);
    if (!entry?.edit || !range) return;
    selection = { day, entry, ...range };
    paint();
  }

  function selectSlot(slot, clientY, keyboard = false) {
    const grid = slot.closest('.calendar-hours');
    const minute = keyboard ? Number(slot.dataset.hour) * 60 : toMinute(grid, clientY);
    selection = { day: grid.dataset.calendarDay, ...initialTimeRange(minute) };
    paint();
    if (keyboard) root.querySelector('[data-time-edge="start"]').focus({ preventScroll: true });
  }

  function stopPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = undefined;
  }

  function paintResize() {
    const { grid, edge, y, offset } = resize;
    const minute = toMinute(grid, y) + offset;
    selection = edge === 'move' ? moveTimeRange(selection, minute) : resizeTimeRange(selection, edge, minute);
    paint();
  }

  function scrollWhileDragging() {
    if (!resize || !resize.grid.isConnected) return;
    const scroller = resize.grid.closest('.calendar-scroll');
    const { top, bottom } = scroller.getBoundingClientRect();
    const delta = resize.y < top + 30 ? -6 : resize.y > bottom - 30 ? 6 : 0;
    if (delta) {
      const before = scroller.scrollTop;
      scroller.scrollTop += delta;
      if (before !== scroller.scrollTop) paintResize();
    }
    resize.frame = requestAnimationFrame(scrollWhileDragging);
  }

  function stopResize() {
    if (!resize) return;
    cancelAnimationFrame(resize.frame);
    resize = undefined;
  }

  root.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const handle = event.target.closest('[data-time-edge],.calendar-draft[data-selection="edit"]');
    if (handle && selection) {
      const grid = handle.closest('.calendar-hours');
      const edge = handle.dataset.timeEdge || 'move';
      handle.setPointerCapture(event.pointerId);
      resize = { id: event.pointerId, grid, edge, y: event.clientY,
        offset: selection[edge === 'move' ? 'start' : edge] - toMinute(grid, event.clientY) };
      resize.frame = requestAnimationFrame(scrollWhileDragging);
      return;
    }
    const target = event.target.closest('[data-calendar-slot],[data-calendar-edit]');
    if (!target) return;

    ignoreClickFor = undefined;
    const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
    point.timer = setTimeout(() => {
      if (!target.isConnected) return;
      if(target.hasAttribute('data-calendar-edit'))selectEvent(target);
      else selectSlot(target, point.y);
      ignoreClickFor = target;
    }, 430);
    press = point;
  });

  document.addEventListener('pointermove', event => {
    if (event.pointerId === press?.id && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
      stopPress();
    }
    if (event.pointerId === resize?.id && resize.grid.isConnected) {
      resize.y = event.clientY;
      paintResize();
    }
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    document.addEventListener(type, event => {
      if (event.pointerId === press?.id) stopPress();
      if (event.pointerId === resize?.id) stopResize();
    });
  }

  root.addEventListener('contextmenu', event => {
    if (event.target.closest('[data-calendar-slot],[data-time-edge],[data-calendar-edit]')) event.preventDefault();
  });

  root.addEventListener('click', event => {
    const target = event.target.closest('[data-calendar-slot],[data-calendar-edit]');
    if (!target) return;
    if (ignoreClickFor === target && event.detail !== 0) {
      event.preventDefault();
      event.stopPropagation();
    } else if(target.hasAttribute('data-calendar-slot')) {
      selectSlot(target, event.clientY, event.detail === 0);
    }
    ignoreClickFor = undefined;
  });

  root.addEventListener('keydown', event => {
    const handle = event.target.closest('[data-time-edge]');
    if (!handle || !selection) return;
    const edge = handle.dataset.timeEdge;
    const current = selection[edge === 'move' ? 'start' : edge];
    const minute = {
      ArrowUp: current - step,
      ArrowLeft: current - step,
      ArrowDown: current + step,
      ArrowRight: current + step,
      Home: 0,
      End: 1440,
    }[event.key];
    if (minute === undefined) return;
    event.preventDefault();
    selection = edge === 'move' ? moveTimeRange(selection, minute) : resizeTimeRange(selection, edge, minute);
    paint();
  });

  return {
    paint,
    get: () => selection,
    clear() {
      stopPress();
      stopResize();
      selection = undefined;
      ignoreClickFor = undefined;
      paint();
    },
  };
}
