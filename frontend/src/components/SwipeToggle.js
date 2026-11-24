import { useRef } from 'react';
import { Check, X } from 'lucide-react';

// Swipe left → green (accounted for), swipe right → red (not accounted for); tap also toggles
export const SwipeToggle = ({ value, onChange, testId }) => {
  const start = useRef(null);
  const moved = useRef(false);
  const down = (e) => { start.current = e.clientX; moved.current = false; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    if (start.current == null) return;
    const dx = e.clientX - start.current;
    if (dx < -18 && value !== true) { onChange(true); moved.current = true; }
    if (dx > 18 && value !== false) { onChange(false); moved.current = true; }
  };
  const up = () => { if (start.current != null && !moved.current) onChange(value === true ? false : true); start.current = null; };
  const state = value === true ? 'green' : value === false ? 'red' : 'none';
  return (
    <button type="button" role="switch" aria-checked={value === true} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; }}
      className={`relative inline-flex h-9 w-[7.5rem] shrink-0 touch-none select-none items-center rounded-full border-2 text-[10px] font-bold uppercase tracking-wider transition-colors ${state === 'green' ? 'border-emerald-600 bg-emerald-500 text-white' : state === 'red' ? 'border-red-600 bg-red-500 text-white' : 'border-slate-400 bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}
      data-testid={testId} data-state={state} title="Swipe left = accounted for · swipe right = not accounted for">
      <span className={`absolute left-3 transition-opacity ${state === 'green' ? 'opacity-0' : 'opacity-100'}`}>{state === 'red' ? 'Missing' : '← OK'}</span>
      <span className={`absolute right-3 transition-opacity ${state === 'red' ? 'opacity-0' : 'opacity-100'}`}>{state === 'green' ? 'Accounted' : 'No →'}</span>
      <span className={`absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white shadow transition-[left] duration-200 ${state === 'green' ? 'left-0.5' : state === 'red' ? 'left-[calc(100%-1.9rem)]' : 'left-[calc(50%-0.875rem)]'}`}>
        {state === 'green' ? <Check className="h-4 w-4 text-emerald-600" /> : state === 'red' ? <X className="h-4 w-4 text-red-600" /> : null}
      </span>
    </button>
  );
};
