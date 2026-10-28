import { useState } from 'react';
import { format } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { useTimezone } from '../../context/TimezoneContext';

const toStr = (d) => format(d, 'yyyy-MM-dd');

// Date picker that only allows future days on which `shift` (A/B/C) is working.
export const ShiftDayPicker = ({ value, onChange, shift, placeholder = 'Pick a day', testId, needsPartner = false }) => {
  const { getShiftForDate, getTodayDate } = useTimezone();
  const [open, setOpen] = useState(false);
  const today = getTodayDate ? getTodayDate() : toStr(new Date());
  // No shift known on the partner picker → nothing selectable until a coworker is chosen
  const disabled = (d) => toStr(d) <= today || (shift ? getShiftForDate(toStr(d)) !== shift : needsPartner);
  const selected = value ? new Date(value + 'T00:00:00') : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={`w-full justify-start font-normal ${value ? '' : 'text-muted-foreground'}`} data-testid={testId}>
          <CalendarDays className="mr-2 h-4 w-4" />{selected ? format(selected, 'EEE, MMM d, yyyy') : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start" data-testid={`${testId}-popover`}>
        <Calendar mode="single" selected={selected} disabled={disabled} defaultMonth={selected} onSelect={(d) => { if (d) { onChange(toStr(d)); setOpen(false); } }} initialFocus />
        <p className="px-3 pb-2 text-xs text-muted-foreground">{shift ? `Only ${shift} Shift days can be picked` : needsPartner ? 'Pick a coworker first to see their shift days' : 'Any future day'}</p>
      </PopoverContent>
    </Popover>
  );
};
