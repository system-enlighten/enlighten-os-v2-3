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
  return edge === 'start'
    ? { ...range, start: clamp(snap(minute), 0, floorSlot(range.end - step)) }
    : { ...range, end: clamp(snap(minute), range.start + step, lastMinute) };
}

export function installDaySelection(root) {
  let selection;
  let press;
  let resize;
  let ignoreSlotClick = false;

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
    panel.querySelector('output').textContent = timeField(start) + ' – ' + timeField(end) + ' IST';
    draft.style.setProperty('--from', start / 60);
    draft.style.setProperty('--duration', (end - start) / 60);
    for (const handle of draft.querySelectorAll('[data-time-edge]')) {
      const isStart = handle.dataset.timeEdge === 'start';
      const minute = isStart ? start : end;
      handle.setAttribute('aria-valuemin', isStart ? 0 : start + step);
      handle.setAttribute('aria-valuemax', isStart ? end - step : lastMinute);
      handle.setAttribute('aria-valuenow', minute);
      handle.setAttribute('aria-valuetext', timeField(minute) + ' IST');
    }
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
    selection = resizeTimeRange(selection, edge, toMinute(grid, y) + offset);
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
    const handle = event.target.closest('[data-time-edge]');
    if (handle && selection) {
      const grid = handle.closest('.calendar-hours');
      const edge = handle.dataset.timeEdge;
      handle.setPointerCapture(event.pointerId);
      resize = { id: event.pointerId, grid, edge, y: event.clientY,
        offset: selection[edge] - toMinute(grid, event.clientY) };
      resize.frame = requestAnimationFrame(scrollWhileDragging);
      return;
    }
    const slot = event.target.closest('[data-calendar-slot]');
    if (!slot) return;

    ignoreSlotClick = false;
    const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
    point.timer = setTimeout(() => {
      if (!slot.isConnected) return;
      selectSlot(slot, point.y);
      ignoreSlotClick = true;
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
    if (event.target.closest('[data-calendar-slot],[data-time-edge]')) event.preventDefault();
  });

  root.addEventListener('click', event => {
    const slot = event.target.closest('[data-calendar-slot]');
    if (!slot) return;
    if (!ignoreSlotClick || event.detail === 0) selectSlot(slot, event.clientY, event.detail === 0);
    ignoreSlotClick = false;
  });

  root.addEventListener('keydown', event => {
    const handle = event.target.closest('[data-time-edge]');
    if (!handle || !selection) return;
    const edge = handle.dataset.timeEdge;
    const minute = {
      ArrowUp: selection[edge] - step,
      ArrowLeft: selection[edge] - step,
      ArrowDown: selection[edge] + step,
      ArrowRight: selection[edge] + step,
      Home: 0,
      End: 1440,
    }[event.key];
    if (minute === undefined) return;
    event.preventDefault();
    selection = resizeTimeRange(selection, edge, minute);
    paint();
  });

  return {
    paint,
    get: () => selection,
    clear() {
      stopPress();
      stopResize();
      selection = undefined;
      ignoreSlotClick = false;
      paint();
    },
  };
}
