import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Calendar } from '../ui/calendar';
import { Button } from '../ui/button';
import { CalendarDays, ChevronDown } from 'lucide-react';

const toStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (s, withYear = true) => toDate(s).toLocaleDateString([], { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });

// Styled date-range picker (replaces native date inputs, which overflow on iPad Safari).
export const DateRangePicker = ({ value, onChange, presets = [], testId = 'date-range' }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const from = toDate(value.start_date), to = toDate(value.end_date);
  const sameYear = from.getFullYear() === to.getFullYear();
  const label = value.start_date === value.end_date ? fmt(value.start_date) : `${fmt(value.start_date, !sameYear)} – ${fmt(value.end_date)}`;
  const selected = draft || { from, to };

  const handleSelect = (range) => {
    if (!range?.from) { setDraft(null); return; }
    if (range.from && range.to) {
      onChange({ start_date: toStr(range.from), end_date: toStr(range.to) });
      setDraft(null); setOpen(false);
    } else {
      setDraft({ from: range.from, to: undefined });
    }
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setDraft(null); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-left transition-colors hover:border-teal-500/60 hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          data-testid={`${testId}-trigger`}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-teal-500/15 text-teal-600 dark:text-teal-400"><CalendarDays className="h-5 w-5" /></span>
          <span>
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Date range</span>
            <span className="block text-sm font-semibold whitespace-nowrap" data-testid={`${testId}-label`}>{label}</span>
          </span>
          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0" data-testid={`${testId}-popover`}>
        <div className="flex flex-col sm:flex-row">
          {presets.length > 0 && (
            <div className="flex flex-row flex-wrap sm:flex-col gap-1 border-b sm:border-b-0 sm:border-r p-2">
              {presets.map(p => (
                <Button key={p.label} variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => { onChange(p.range()); setDraft(null); setOpen(false); }} data-testid={`${testId}-preset-${p.label.toLowerCase().replace(/\s+/g, '-')}`}>
                  {p.label}
                </Button>
              ))}
            </div>
          )}
          <div>
            <Calendar mode="range" selected={selected} onSelect={handleSelect} defaultMonth={from} numberOfMonths={1} />
            <p className="px-3 pb-2 text-[11px] text-muted-foreground">{draft ? 'Now pick the end date' : 'Tap a start date, then an end date'}</p>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
