import { useEffect, useRef, useState } from 'react';

// Whole-column drag for the tactical board: grab a column / division header and drop it where it should sit.
// Mouse: HTML5 drag on the header. Touch (iPad): press-and-hold the header, slide, release over another column.
export const useColumnDrag = (containerRef, enabled, onReorder) => {
  const [dragging, setDragging] = useState(null); // column id
  const [over, setOver] = useState(null);
  const [ghost, setGhost] = useState(null); // { x, y, label }
  const s = useRef({ timer: null, start: null, id: null, label: null, over: null, last: null, scroller: null });
  const cb = useRef(onReorder); cb.current = onReorder;
  const targetAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-col-target]')?.dataset.colTarget || null;

  const headerProps = (id, label) => enabled ? {
    'data-col-drag': id, 'data-col-label': label,
    draggable: true,
    onDragStart: (e) => { if (e.target.closest('button,[role=combobox],input,select,[data-drag-person]')) { e.preventDefault(); return; } e.dataTransfer.setData('text/column-id', id); e.dataTransfer.effectAllowed = 'move'; setDragging(id); },
    onDragEnd: () => { setDragging(null); setOver(null); },
    style: { cursor: 'grab', WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' },
    title: 'Drag to move this column',
  } : {};
  const targetProps = (id) => ({
    'data-col-target': id,
    onDragOver: (e) => { if (e.dataTransfer.types.includes('text/column-id')) { e.preventDefault(); if (over !== id) setOver(id); } },
    onDrop: (e) => { const from = e.dataTransfer.getData('text/column-id'); if (from) { e.preventDefault(); e.stopPropagation(); if (from !== id) cb.current(from, id); } setDragging(null); setOver(null); },
  });
  const isOver = (id) => !!dragging && over === id && dragging !== id;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !enabled) return;
    const st = s.current;
    const reset = () => { clearTimeout(st.timer); clearInterval(st.scroller); st.timer = st.scroller = null; st.start = st.id = st.over = st.last = null; };
    const autoScroll = () => {
      if (!st.id || !st.last) return;
      const sc = el.querySelector('[data-testid="board-columns"]') || el;
      const r = sc.getBoundingClientRect(), edge = 90, x = st.last.x;
      const dx = x < r.left + edge ? -Math.ceil((r.left + edge - x) / 4) : x > r.right - edge ? Math.ceil((x - (r.right - edge)) / 4) : 0;
      if (dx) { sc.scrollLeft += dx; const o = targetAt(st.last.x, st.last.y); if (o !== st.over) { st.over = o; setOver(o); } }
    };
    const onStart = (e) => {
      if (e.touches.length !== 1) return;
      const h = e.target.closest('[data-col-drag]');
      if (!h || e.target.closest('button,[role=combobox],input,select,[data-drag-person]')) return;
      const t = e.touches[0];
      st.start = { x: t.clientX, y: t.clientY };
      st.timer = setTimeout(() => {
        st.timer = null; st.id = h.dataset.colDrag; st.label = h.dataset.colLabel; st.last = { ...st.start }; st.scroller = setInterval(autoScroll, 16);
        setDragging(st.id); setGhost({ ...st.start, label: st.label });
        if (navigator.vibrate) navigator.vibrate(15);
      }, 200);
    };
    const onMove = (e) => {
      const t = e.touches[0]; if (!t) return;
      if (st.timer && st.start && Math.hypot(t.clientX - st.start.x, t.clientY - st.start.y) > 8) { reset(); return; }
      if (!st.id) return;
      e.preventDefault();
      st.last = { x: t.clientX, y: t.clientY }; setGhost({ ...st.last, label: st.label });
      const o = targetAt(t.clientX, t.clientY);
      if (o !== st.over) { st.over = o; setOver(o); }
    };
    const onEnd = () => {
      if (st.id) {
        const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        el.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => el.removeEventListener('click', stop, true), 400);
        if (st.over && st.over !== st.id) cb.current(st.id, st.over);
      }
      setDragging(null); setOver(null); setGhost(null); reset();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd); el.addEventListener('touchcancel', onEnd);
    return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd); reset(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, enabled]);

  return { dragging, ghost, headerProps, targetProps, isOver };
};
