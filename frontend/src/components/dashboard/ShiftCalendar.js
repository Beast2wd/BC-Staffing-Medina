import { useState, useMemo, useEffect } from 'react';
import { Calendar } from '../ui/calendar';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useStaffing } from '../../context/StaffingContext';
import { useTimezone } from '../../context/TimezoneContext';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';

export const ShiftCalendar = () => {
  const { selectedDate, setSelectedDate, getShiftForDate, currentShift } = useStaffing();
  const { shifts, shiftColor, isPayday } = useTimezone();
  const [displayMonth, setDisplayMonth] = useState(new Date(selectedDate + 'T00:00:00'));

  // Follow the selected date (Today button, other pages) so the calendar shows the right month
  useEffect(() => {
    const d = new Date(selectedDate + 'T00:00:00');
    setDisplayMonth(prev => (prev.getFullYear() === d.getFullYear() && prev.getMonth() === d.getMonth()) ? prev : d);
  }, [selectedDate]);

  const selectedDateObj = new Date(selectedDate + 'T00:00:00');

  const handleDateSelect = (date) => {
    if (date) {
      const dateStr = date.toISOString().split('T')[0];
      setSelectedDate(dateStr);
    }
  };

  const handleMonthChange = (month) => {
    setDisplayMonth(month);
  };

  const handleYearChange = (year) => {
    const newDate = new Date(displayMonth);
    newDate.setFullYear(parseInt(year));
    setDisplayMonth(newDate);
  };

  const handleMonthSelect = (month) => {
    const newDate = new Date(displayMonth);
    newDate.setMonth(parseInt(month));
    setDisplayMonth(newDate);
  };

  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: 10 }, (_, i) => currentYear - 2 + i);
  }, []);

  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Day modifiers: one per shift letter in the department's rotation, plus paydays (underlined day number)
  const modifiers = useMemo(() => {
    const out = { payday: [] };
    shifts.forEach(s => { out[`shift${s}`] = []; });
    const startDate = new Date(displayMonth.getFullYear(), displayMonth.getMonth() - 1, 1);
    const endDate = new Date(displayMonth.getFullYear(), displayMonth.getMonth() + 2, 0);
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().split('T')[0];
      const shift = getShiftForDate(dateStr);
      if (out[`shift${shift}`]) out[`shift${shift}`].push(new Date(d));
      if (isPayday(dateStr)) out.payday.push(new Date(d));
    }
    return out;
  }, [displayMonth, getShiftForDate, isPayday, shifts]);

  const modifiersClassNames = useMemo(() => {
    const out = { payday: 'payday-day' };
    shifts.forEach(s => { out[`shift${s}`] = `shift-day-${s} !rounded-full`; });
    return out;
  }, [shifts]);

  return (
    <Card className="h-full w-fit" data-testid="shift-calendar">
      <CardHeader className="pb-2 px-4">
        <CardTitle className="font-heading text-lg uppercase tracking-wider flex items-center justify-between">
          <span>Select A Day</span>
          <span className={`text-sm px-3 py-1 rounded-full ${shiftBadgeClass(currentShift)}`} data-testid="calendar-current-shift">
            {currentShift} Shift
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-4">
        {/* Month/Year Selectors */}
        <div className="flex gap-2">
          <Select value={displayMonth.getMonth().toString()} onValueChange={handleMonthSelect}>
            <SelectTrigger className="flex-1" data-testid="month-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((month, idx) => (
                <SelectItem key={idx} value={idx.toString()}>{month}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          <Select value={displayMonth.getFullYear().toString()} onValueChange={handleYearChange}>
            <SelectTrigger className="w-24" data-testid="year-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((year) => (
                <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Navigation */}
        <div className="flex items-center justify-between">
          <Button 
            variant="ghost" 
            size="icon"
            onClick={() => handleMonthChange(new Date(displayMonth.setMonth(displayMonth.getMonth() - 1)))}
            data-testid="prev-month"
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <span className="font-heading font-semibold">
            {months[displayMonth.getMonth()]} {displayMonth.getFullYear()}
          </span>
          <Button 
            variant="ghost" 
            size="icon"
            onClick={() => handleMonthChange(new Date(displayMonth.setMonth(displayMonth.getMonth() + 1)))}
            data-testid="next-month"
          >
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>

        {/* Calendar */}
        <Calendar
          mode="single"
          selected={selectedDateObj}
          onSelect={handleDateSelect}
          month={displayMonth}
          onMonthChange={handleMonthChange}
          modifiers={modifiers}
          modifiersClassNames={modifiersClassNames}
          className="shift-pick-cal rounded-md border p-3"
          classNames={{
            head_row: 'flex gap-1.5',
            head_cell: 'text-muted-foreground w-10 font-normal text-xs',
            row: 'flex w-full mt-2 gap-1.5',
            cell: 'relative p-0 text-center text-base focus-within:relative focus-within:z-20 [&:has([aria-selected])]:rounded-full',
            day: 'h-10 w-10 p-0 font-medium rounded-full inline-flex items-center justify-center touch-manipulation hover:bg-accent aria-selected:opacity-100',
            day_selected: 'shift-pick-selected !bg-primary !text-white ring-2 ring-offset-2 ring-offset-background ring-primary',
          }}
          data-testid="calendar"
        />

        {/* Legend */}
        <div className="flex flex-wrap justify-center gap-4 pt-2" data-testid="calendar-legend">
          {shifts.map(s => (
            <div key={s} className="flex items-center gap-2">
              <div className="w-4 h-4 rounded-full border" style={{ backgroundColor: `color-mix(in srgb, ${shiftColor(s)} 30%, transparent)`, borderColor: shiftColor(s) }} />
              <span className="text-xs text-muted-foreground">{s} Shift</span>
            </div>
          ))}
        </div>

        {/* Selected Date Info */}
        <div className="text-center p-3 bg-muted rounded-lg">
          <p className="text-sm text-muted-foreground">Selected Date</p>
          <p className="font-heading text-lg font-semibold">
            {formatDisplayDateWithDay(selectedDate)}
          </p>
        </div>
      </CardContent>
    </Card>
  );
};
