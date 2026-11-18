import { useEffect, useRef } from 'react';

const ROW = 36;

// iOS-style scroll wheel for PSI: snap rows, the centered value is the selection (only user scrolling changes the value)
export const PsiWheel = ({ value, onChange, min = 2000, max = 5500, step = 50, initial = 4500, testId = 'psi-wheel' }) => {
  const ref = useRef(null);
  const raf = useRef(null);
  const user = useRef(false);
  const values = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);
  useEffect(() => {   // park the wheel on `initial` once the dialog has laid out (height > 0)
    let tries = 0;
    const park = () => { const el = ref.current; if (!el) return; if (el.clientHeight > 0) el.scrollTop = values.indexOf(value ?? initial) * ROW; else if (tries++ < 30) requestAnimationFrame(park); };
    park();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current;
    if (!el || value == null || user.current) return;
    const idx = values.indexOf(value);
    if (idx >= 0 && Math.round(el.scrollTop / ROW) !== idx) el.scrollTo({ top: idx * ROW, behavior: 'smooth' });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const arm = () => { user.current = true; };
  const onScroll = () => {
    if (!user.current) return;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const v = values[Math.min(values.length - 1, Math.max(0, Math.round(ref.current.scrollTop / ROW)))];
      if (v !== value) onChange(v);
      clearTimeout(ref.current._t); ref.current._t = setTimeout(() => { user.current = false; }, 250);
    });
  };
  return (
    <div className="relative h-[108px] w-28 select-none overflow-hidden rounded-lg border bg-background" data-testid={testId}>
      <div className="pointer-events-none absolute inset-x-0 top-[36px] h-[36px] border-y-2 border-sky-500/70 bg-sky-500/10" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[36px] bg-gradient-to-b from-background to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[36px] bg-gradient-to-t from-background to-transparent" />
      <div ref={ref} onScroll={onScroll} onPointerDown={arm} onTouchStart={arm} onWheel={arm} className="h-full snap-y snap-mandatory overflow-y-scroll py-[36px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid={`${testId}-scroll`}>
        {values.map(v => (
          <button key={v} type="button" onClick={() => onChange(v)} className={`flex h-[36px] w-full snap-center items-center justify-center font-mono text-base tabular-nums ${v === value ? 'font-bold text-sky-700 dark:text-sky-300' : 'text-muted-foreground'}`} data-testid={`${testId}-${v}`}>{v}</button>
        ))}
      </div>
    </div>
  );
};
