import { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';

// Finger / stylus / mouse signature box → PNG data URL via onChange (null when empty)
export const SignaturePad = ({ value, onChange, label = 'Sign here', testId = 'signature-pad', height = 140 }) => {
  const ref = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const [empty, setEmpty] = useState(!value);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    c.width = w * dpr; c.height = height * dpr;
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
    if (value) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, w, height); img.src = value; setEmpty(false); } else setEmpty(true);
  }, [height]); // eslint-disable-line react-hooks/exhaustive-deps
  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e) => { e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId); drawing.current = true; last.current = pos(e); };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = ref.current.getContext('2d'); const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p; if (empty) setEmpty(false);
  };
  const up = () => { if (!drawing.current) return; drawing.current = false; onChange?.(ref.current.toDataURL('image/png')); };
  const clear = () => { const c = ref.current; const ctx = c.getContext('2d'); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore(); setEmpty(true); onChange?.(null); };
  return (
    <div className="space-y-1" data-testid={testId}>
      <div className="relative rounded-lg border-2 border-dashed border-slate-400/60 bg-white" style={{ height }}>
        <canvas ref={ref} className="h-full w-full touch-none rounded-lg" style={{ touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} data-testid={`${testId}-canvas`} />
        {empty && <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-400"><PenLine className="h-4 w-4" /> {label}</div>}
        <div className="pointer-events-none absolute inset-x-6 bottom-7 border-b border-slate-300" />
        <button type="button" onClick={clear} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border bg-white/90 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100" data-testid={`${testId}-clear`}><Eraser className="h-3 w-3" /> Clear</button>
      </div>
    </div>
  );
};
