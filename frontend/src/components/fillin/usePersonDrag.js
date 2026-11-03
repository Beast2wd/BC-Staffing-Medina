import { useEffect, useRef, useState } from 'react';

// Shared mouse + touch (press-and-hold) drag for person tiles.
// Tiles: data-drag-person, data-drag-from, data-drag-label, optional data-drag-fillin (JSON).
// Targets: data-drop-station, optional data-drop-apparatus.
export const usePersonDrag = (containerRef, enabled, onDrop) => {
  const [dragging, setDragging] = useState(null); // { personnelId, fromStationId, label, fillIn }
  const [over, setOver] = useState(null); // { stationId, apparatus }
  const [ghost, setGhost] = useState(null);
  const t = useRef({ timer: null, start: null, drag: null, over: null, last: null, scroller: null });
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const readTile = (el) => ({ personnelId: el.dataset.dragPerson, fromStationId: el.dataset.dragFrom, label: el.dataset.dragLabel, fillIn: el.dataset.dragFillin ? JSON.parse(el.dataset.dragFillin) : null });
  const targetAt = (x, y) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-drop-station]');
    return el ? { stationId: el.dataset.dropStation, apparatus: el.dataset.dropApparatus || null } : null;
  };
  const sameTarget = (a, b) => (a?.stationId || null) === (b?.stationId || null) && (a?.apparatus || null) === (b?.apparatus || null);
  const finish = (drag, target) => {
    if (drag && target && (target.stationId !== drag.fromStationId || target.apparatus)) onDropRef.current(drag, target);
    setDragging(null); setOver(null); setGhost(null);
  };

  // HTML5 (mouse) handlers to spread on tiles / targets
  const tileProps = (tile) => enabled ? {
    draggable: true,
    onDragStart: (e) => { try { e.dataTransfer.setData('text/plain', String(tile.personnelId)); e.dataTransfer.effectAllowed = 'move'; } catch { /* older browsers */ } setDragging(tile); },
    onDragEnd: () => { setDragging(null); setOver(null); },
    'data-drag-person': tile.personnelId, 'data-drag-from': tile.fromStationId, 'data-drag-label': tile.label,
    'data-drag-fillin': tile.fillIn ? JSON.stringify(tile.fillIn) : undefined,
    style: { WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' },
  } : {};
  const targetProps = (stationId, apparatus = null) => ({
    'data-drop-station': stationId, 'data-drop-apparatus': apparatus || undefined,
    onDragOver: (e) => { if (dragging) { e.preventDefault(); e.stopPropagation(); setOver({ stationId, apparatus }); } },
    onDragLeave: (e) => { e.stopPropagation(); },
    onDrop: (e) => { e.preventDefault(); e.stopPropagation(); finish(dragging, { stationId, apparatus }); },
  });
  const isOver = (stationId, apparatus = null) => sameTarget(over, { stationId, apparatus }) && !!dragging;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !enabled) return;
    const s = t.current;
    const reset = () => { clearTimeout(s.timer); clearInterval(s.scroller); s.timer = s.scroller = null; s.start = s.drag = s.over = s.last = null; if (s.tile) { s.tile.draggable = true; s.tile = null; } };
    const scrollers = (x, y) => {
      // nearest horizontally / vertically scrollable ancestors under the finger (board columns scroll sideways; the page scrolls down)
      let node = document.elementFromPoint(x, y), hx = null, vy = null;
      while (node && node !== document.body && (!hx || !vy)) {
        const cs = getComputedStyle(node);
        if (!hx && /(auto|scroll)/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1) hx = node;
        if (!vy && /(auto|scroll)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1) vy = node;
        node = node.parentElement;
      }
      return { hx, vy };
    };
    const autoScroll = () => {
      if (!s.drag || !s.last) return;
      const edge = 90, { x, y } = s.last;
      const { hx, vy } = scrollers(x, y);
      let moved = false;
      if (hx) {
        const r = hx.getBoundingClientRect(), l = Math.max(r.left, 0), rt = Math.min(r.right, window.innerWidth);
        const dx = x < l + edge ? -Math.ceil((l + edge - x) / 4) : x > rt - edge ? Math.ceil((x - (rt - edge)) / 4) : 0;
        if (dx) { hx.scrollLeft += dx; moved = true; }
      }
      const h = window.innerHeight;
      const dy = y < edge ? -Math.ceil((edge - y) / 5) : y > h - edge ? Math.ceil((y - (h - edge)) / 5) : 0;
      if (dy) { if (vy && vy !== document.documentElement) vy.scrollTop += dy; else window.scrollBy(0, dy); moved = true; }
      if (moved) { const o = targetAt(x, y); if (!sameTarget(o, s.over)) { s.over = o; setOver(o); } }
    };
    const onStart = (e) => {
      if (e.touches.length !== 1) return;
      const tile = e.target.closest('[data-drag-person]');
      if (!tile || e.target.closest('button,select,input,[role=combobox]')) return;
      const touch = e.touches[0];
      const drag = readTile(tile);
      s.tile = tile; tile.draggable = false; // touch is handled here — keep iPadOS' native long-press drag from racing us
      s.start = { x: touch.clientX, y: touch.clientY };
      s.timer = setTimeout(() => {
        s.timer = null; s.drag = drag; s.last = { ...s.start }; s.scroller = setInterval(autoScroll, 16);
        setDragging(drag); setGhost({ ...s.start });
        if (navigator.vibrate) navigator.vibrate(15);
      }, 180);
    };
    const onMove = (e) => {
      const touch = e.touches[0]; if (!touch) return;
      if (s.timer && s.start && Math.hypot(touch.clientX - s.start.x, touch.clientY - s.start.y) > 8) { reset(); return; }
      if (!s.drag) return;
      e.preventDefault();
      s.last = { x: touch.clientX, y: touch.clientY }; setGhost({ ...s.last });
      const o = targetAt(touch.clientX, touch.clientY);
      if (!sameTarget(o, s.over)) { s.over = o; setOver(o); }
    };
    const swallowClick = () => {
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      el.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', stop, true), 400);
    };
    const onEnd = () => { if (s.drag) { swallowClick(); finish(s.drag, s.over); } else { setDragging(null); setGhost(null); } reset(); };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd); el.addEventListener('touchcancel', onEnd);
    return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd); reset(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, enabled]);

  return { dragging, over, ghost, tileProps, targetProps, isOver };
};
