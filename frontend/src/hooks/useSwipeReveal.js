import { useRef, useState } from 'react';

// Swipe-left-to-reveal (touch / pen via Pointer Events, with Touch Events fallback) + hover reveal for mouse.
// Axis lock waits for ~6px of real movement so a slightly diagonal finger doesn't cancel the swipe.
export const useSwipeReveal = ({ enabled = true, reveal = 104, onTap }) => {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const t = useRef({ x: 0, y: 0, dragging: false, moved: false, dx: 0, base: 0, touchedAt: 0, byTouch: false, pointer: false });
  const slide = (v) => { t.current.dx = v; setDx(v); };
  const begin = (x, y) => { t.current = { ...t.current, x, y, dragging: true, moved: false, base: t.current.dx, touchedAt: Date.now() }; };
  const track = (x, y) => {
    const s = t.current;
    if (!s.dragging || !enabled) return;
    const ddx = x - s.x, ddy = y - s.y;
    if (!s.moved) {
      if (Math.abs(ddx) < 6 && Math.abs(ddy) < 6) return;
      if (Math.abs(ddy) > Math.abs(ddx) * 1.3) { s.dragging = false; return; }
      s.moved = true; setDragging(true);
    }
    slide(Math.max(-reveal, Math.min(0, s.base + ddx)));
  };
  const finish = () => {
    const s = t.current;
    if (!s.dragging) return;
    s.dragging = false; s.touchedAt = Date.now(); setDragging(false);
    if (!s.moved) return;
    const open = s.dx < -reveal / 2; s.byTouch = open; slide(open ? -reveal : 0);
  };
  const isTouchPointer = (e) => e.pointerType === 'touch' || e.pointerType === 'pen';
  const handlers = {
    onPointerDown: (e) => { if (!isTouchPointer(e)) return; t.current.pointer = true; begin(e.clientX, e.clientY); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* unsupported */ } },
    onPointerMove: (e) => { if (isTouchPointer(e)) track(e.clientX, e.clientY); },
    onPointerUp: (e) => { if (isTouchPointer(e)) finish(); },
    onPointerCancel: (e) => { if (isTouchPointer(e)) finish(); },
    onTouchStart: (e) => { if (t.current.pointer) return; const p = e.touches[0]; begin(p.clientX, p.clientY); },
    onTouchMove: (e) => { if (t.current.pointer) return; const p = e.touches[0]; track(p.clientX, p.clientY); },
    onTouchEnd: () => { if (!t.current.pointer) finish(); },
    onTouchCancel: () => { if (!t.current.pointer) finish(); },
  };
  const click = () => {
    const s = t.current;
    if (s.moved) { s.moved = false; return; }
    if (s.dx !== 0 && s.byTouch) { slide(0); return; }
    onTap?.();
  };
  // Mouse hover (desktop / iPad trackpad) reveals too; ignored right after a touch so taps don't trigger it.
  const mouse = (over) => { if (!enabled || Date.now() - t.current.touchedAt < 800) return; t.current.byTouch = false; slide(over ? -reveal : 0); };
  const style = { transform: `translateX(${dx}px)`, transition: dragging ? 'none' : 'transform 160ms ease-out', touchAction: 'pan-y', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' };
  return { dx, handlers, click, mouse, slide, style };
};
