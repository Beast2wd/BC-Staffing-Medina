import { useMemo, useState } from 'react';
import { Input } from '../ui/input';
import { usePersonnel } from '../common/PersonPicker';

// Type-ahead over department members; outside instructors can still be typed freely
export const InstructorInput = ({ value, onChange }) => {
  const people = usePersonnel();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const matches = useMemo(() => {
    const s = value.trim().toLowerCase();
    if (!s) return [];
    return people.filter(p => [p.name, p.payroll_number, p.rank].some(x => (x || '').toString().toLowerCase().includes(s)) && p.name !== value).slice(0, 8);
  }, [people, value]);
  const pick = (p) => { onChange(p.rank ? `${p.rank} ${p.name}` : p.name); setOpen(false); };
  const onKey = (e) => {
    if (!open || !matches.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(matches[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="relative">
      <Input value={value} autoComplete="off" placeholder="Start typing a name"
        onChange={e => { onChange(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey}
        data-testid="training-instructor" />
      {open && matches.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover shadow-lg" data-testid="instructor-suggestions">
          {matches.map((p, i) => (
            <button key={p.id} type="button" onMouseDown={e => { e.preventDefault(); pick(p); }} onMouseEnter={() => setHi(i)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${i === hi ? 'bg-muted' : ''}`} data-testid={`instructor-option-${p.id}`}>
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{[p.rank, p.payroll_number && `#${p.payroll_number}`].filter(Boolean).join(' · ')}</span>
            </button>))}
        </div>)}
    </div>
  );
};
