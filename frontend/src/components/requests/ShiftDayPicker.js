import { format } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { useTimezone } from '../../context/TimezoneContext';

const toStr = (d) => format(d, 'yyyy-MM-dd');

export const SHIFT_CLS = {
  shiftA: 'bg-red-500/20 text-red-700 dark:text-red-300 hover:bg-red-500/30 aria-disabled:opacity-35',
  shiftB: 'bg-green-500/20 text-green-700 dark:text-green-300 hover:bg-green-500/30 aria-disabled:opacity-35',
  shiftC: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 hover:bg-blue-500/30 aria-disabled:opacity-35',
  extraDay: 'ring-2 ring-inset ring-amber-400/80',
  takenDay: '!line-through !text-muted-foreground !opacity-50 !bg-muted',
};

// Shift-color modifiers for any react-day-picker Calendar (A red · B green · C blue)
export const useShiftModifiers = (extraDays = []) => {
  const { getShiftForDate } = useTimezone();
  const shiftOf = (d) => getShiftForDate(toStr(d));
  const extra = new Set(extraDays);
  return {
    shiftOf,
    modifiers: { shiftA: (d) => shiftOf(d) === 'A', shiftB: (d) => shiftOf(d) === 'B', shiftC: (d) => shiftOf(d) === 'C', extraDay: (d) => extra.has(toStr(d)) },
    modifiersClassNames: SHIFT_CLS,
  };
};

export const ShiftLegend = ({ extraLabel, takenLabel, testId }) => (
  <div className="flex flex-wrap items-center gap-3 text-xs" data-testid={testId}>
    <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-red-500/70" />A Shift</span>
    <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-green-500/70" />B Shift</span>
    <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-blue-500/70" />C Shift</span>
    {extraLabel && <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm ring-2 ring-inset ring-amber-400/80" />{extraLabel}</span>}
    {takenLabel && <span className="flex items-center gap-1 line-through text-muted-foreground" data-testid={`${testId}-taken`}>{takenLabel}</span>}
  </div>
);

// Field button that shows the chosen day and opens the calendar panel below the fields
export const ShiftDayButton = ({ value, placeholder, active, onClick, testId, disabled = false }) => {
  const selected = value ? new Date(value + 'T00:00:00') : null;
  return (
    <Button type="button" variant="outline" disabled={disabled} onClick={onClick} className={`w-full justify-start font-normal ${active ? 'ring-2 ring-primary' : ''} ${value ? '' : 'text-muted-foreground'}`} data-testid={testId}>
      <CalendarDays className="mr-2 h-4 w-4" />{selected ? format(selected, 'EEE, MMM d, yyyy') : placeholder}
    </Button>
  );
};

// Large inline calendar, color-coded by shift; only future days where `shift` works (or listed extraDays) are selectable.
// `multiple`: value is an array of ISO dates and onChange receives the full (sorted) array.
export const ShiftDayCalendar = ({ value, onChange, shift, needsPartner = false, excludeDate = null, extraDays = [], takenDays = {}, minDate = null, multiple = false, testId, note, allowPast = false }) => {
  const { getTodayDate } = useTimezone();
  const { shiftOf, modifiers, modifiersClassNames } = useShiftModifiers(extraDays);
  const today = getTodayDate ? getTodayDate() : toStr(new Date());
  const extra = new Set(extraDays);
  const takenCount = Object.keys(takenDays).length;
  const disabled = (d) => {
    const s = toStr(d);
    if ((!allowPast && s <= today) || s === excludeDate || (minDate && s < minDate) || takenDays[s]) return true;
    if (extra.has(s)) return false;
    return shift ? shiftOf(d) !== shift : needsPartner;
  };
  const toDate = (s) => new Date(s + 'T00:00:00');
  const selected = multiple ? (value || []).map(toDate) : value ? toDate(value) : undefined;
  const first = multiple ? (value || [])[0] : value;
  return (
    <div className="rounded-lg border bg-card/60 p-2" data-testid={testId}>
      <Calendar mode={multiple ? 'multiple' : 'single'} selected={selected} disabled={disabled} defaultMonth={first ? toDate(first) : undefined}
        modifiers={{ ...modifiers, takenDay: (d) => !!takenDays[toStr(d)] }} modifiersClassNames={{ ...modifiersClassNames, takenDay: SHIFT_CLS.takenDay }}
        className="p-2 w-full"
        classNames={{
          months: 'flex flex-col', month: 'space-y-3 w-full', table: 'w-full border-collapse', head_row: 'flex w-full', row: 'flex w-full mt-1.5',
          caption_label: 'text-base font-semibold', head_cell: 'text-muted-foreground flex-1 font-normal text-xs uppercase',
          cell: 'relative flex-1 p-0.5 text-center text-base',
          day: 'h-12 w-full p-0 font-medium rounded-md inline-flex items-center justify-center touch-manipulation hover:bg-accent aria-selected:opacity-100',
          day_selected: 'ring-2 ring-offset-2 ring-offset-background ring-primary !bg-primary !text-primary-foreground shadow-md scale-105',
          day_disabled: 'text-muted-foreground opacity-35 cursor-not-allowed',
        }}
        onSelect={(d) => { if (multiple) onChange((d || []).map(toStr).sort()); else if (d) onChange(toStr(d)); }} />
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-xs">
        <ShiftLegend extraLabel={extraDays.length ? 'Scheduled extra day' : null} takenLabel={takenCount ? 'Already off (benefit time)' : null} testId={`${testId}-legend`} />
        <span className="text-muted-foreground">{note || (shift ? `Only ${shift} Shift days can be picked` : needsPartner ? 'Pick a coworker first to see their shift days' : 'Any future day')}</span>
      </div>
    </div>
  );
};
