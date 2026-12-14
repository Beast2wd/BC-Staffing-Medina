import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { usePersonnel } from '../common/PersonPicker';

const SEP = '; ';
const label = (p) => (p.rank ? `${p.rank} ${p.name}` : p.name);

// Several instructors: type-ahead over members, or type an outside name and press Enter
export const InstructorInput = ({ value, onChange }) => {
  const people = usePersonnel();
  const [chips, setChips] = useState(() => (value ? value.split(SEP).filter(Boolean) : []));
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  useEffect(() => { if (!value) { setChips([]); setText(''); } }, [value]);
  const emit = (c, t) => onChange([...c, t.trim()].filter(Boolean).join(SEP));
  const matches = useMemo(() => {
    const s = text.trim().toLowerCase();
    if (!s) return [];
    return people.filter(p => !chips.includes(label(p)) && [p.name, p.payroll_number, p.rank].some(x => (x || '').toString().toLowerCase().includes(s))).slice(0, 8);
  }, [people, text, chips]);
  const add = (name) => { const n = name.trim(); if (!n || chips.includes(n)) { setText(''); emit(chips, ''); return; } const c = [...chips, n]; setChips(c); setText(''); emit(c, ''); setOpen(false); };
  const remove = (n) => { const c = chips.filter(x => x !== n); setChips(c); emit(c, text); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' && matches.length) { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp' && matches.length) { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' || e.key === ',') { if (text.trim()) { e.preventDefault(); add(open && matches[hi] ? label(matches[hi]) : text); } }
    else if (e.key === 'Backspace' && !text && chips.length) remove(chips[chips.length - 1]);
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="relative">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-3 py-1 shadow-sm focus-within:ring-1 focus-within:ring-ring" data-testid="training-instructors">
        {chips.map(n => (
          <span key={n} className="flex items-center gap-1 rounded-full bg-red-600/15 px-2 py-0.5 text-xs text-red-300" data-testid={`instructor-chip-${n}`}>{n}
            <button type="button" onClick={() => remove(n)} aria-label={`Remove ${n}`} data-testid={`instructor-chip-remove-${n}`}><X className="h-3 w-3" /></button></span>))}
        <input value={text} autoComplete="off" placeholder={chips.length ? 'Add another' : 'Start typing a name'}
          onChange={e => { setText(e.target.value); emit(chips, e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey}
          className="min-w-[8rem] flex-1 bg-transparent py-0.5 text-base md:text-sm outline-none placeholder:text-muted-foreground" data-testid="training-instructor" />
      </div>
      {open && matches.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover shadow-lg" data-testid="instructor-suggestions">
          {matches.map((p, i) => (
            <button key={p.id} type="button" onMouseDown={e => { e.preventDefault(); add(label(p)); }} onMouseEnter={() => setHi(i)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${i === hi ? 'bg-muted' : ''}`} data-testid={`instructor-option-${p.id}`}>
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{[p.rank, p.payroll_number && `#${p.payroll_number}`].filter(Boolean).join(' · ')}</span>
            </button>))}
        </div>)}
    </div>
  );
};
