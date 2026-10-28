import { format } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { useTimezone } from '../../context/TimezoneContext';

const toStr = (d) => format(d, 'yyyy-MM-dd');

const SHIFT_CLS = {
  shiftA: 'bg-red-500/20 text-red-700 dark:text-red-300 hover:bg-red-500/30 aria-disabled:opacity-35',
  shiftB: 'bg-green-500/20 text-green-700 dark:text-green-300 hover:bg-green-500/30 aria-disabled:opacity-35',
  shiftC: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 hover:bg-blue-500/30 aria-disabled:opacity-35',
};

// Field button that shows the chosen day and opens the calendar panel below the fields
export const ShiftDayButton = ({ value, placeholder, active, onClick, testId }) => {
  const selected = value ? new Date(value + 'T00:00:00') : null;
  return (
    <Button type="button" variant="outline" onClick={onClick} className={`w-full justify-start font-normal ${active ? 'ring-2 ring-primary' : ''} ${value ? '' : 'text-muted-foreground'}`} data-testid={testId}>
      <CalendarDays className="mr-2 h-4 w-4" />{selected ? format(selected, 'EEE, MMM d, yyyy') : placeholder}
    </Button>
  );
};

// Large inline calendar, color-coded by shift; only future days where `shift` works are selectable.
export const ShiftDayCalendar = ({ value, onChange, shift, needsPartner = false, excludeDate = null, testId }) => {
  const { getShiftForDate, getTodayDate } = useTimezone();
  const today = getTodayDate ? getTodayDate() : toStr(new Date());
  const shiftOf = (d) => getShiftForDate(toStr(d));
  const disabled = (d) => toStr(d) <= today || toStr(d) === excludeDate || (shift ? shiftOf(d) !== shift : needsPartner);
  const selected = value ? new Date(value + 'T00:00:00') : undefined;
  return (
    <div className="rounded-lg border bg-card/60 p-2" data-testid={testId}>
      <Calendar mode="single" selected={selected} disabled={disabled} defaultMonth={selected}
        modifiers={{ shiftA: (d) => shiftOf(d) === 'A', shiftB: (d) => shiftOf(d) === 'B', shiftC: (d) => shiftOf(d) === 'C' }}
        modifiersClassNames={SHIFT_CLS}
        className="p-2 w-full"
        classNames={{
          months: 'flex flex-col', month: 'space-y-3 w-full', table: 'w-full border-collapse', head_row: 'flex w-full', row: 'flex w-full mt-1.5',
          caption_label: 'text-base font-semibold', head_cell: 'text-muted-foreground flex-1 font-normal text-xs uppercase',
          cell: 'relative flex-1 p-0.5 text-center text-base',
          day: 'h-12 w-full p-0 font-medium rounded-md inline-flex items-center justify-center touch-manipulation hover:bg-accent aria-selected:opacity-100',
          day_selected: 'ring-2 ring-primary bg-primary text-primary-foreground',
          day_disabled: 'text-muted-foreground opacity-35 cursor-not-allowed',
        }}
        onSelect={(d) => { if (d) onChange(toStr(d)); }} />
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-xs">
        <div className="flex items-center gap-3" data-testid={`${testId}-legend`}>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-red-500/70" />A Shift</span>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-green-500/70" />B Shift</span>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm bg-blue-500/70" />C Shift</span>
        </div>
        <span className="text-muted-foreground">{shift ? `Only ${shift} Shift days can be picked` : needsPartner ? 'Pick a coworker first to see their shift days' : 'Any future day'}</span>
      </div>
    </div>
  );
};
