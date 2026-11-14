// Tour helpers driven by the tenant's shift rotation (see utils/shiftSchedule.js and backend shift_schedule.py).
import { tourInfo } from './shiftSchedule';

export const addDays = (dateStr, n) => { const d = new Date(dateStr); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().split('T')[0]; };

export const getTourDay = (dateStr) => tourInfo(dateStr).day;

// Remaining tour from the given date: Day 1 of a 48 → [date, date+1]; last day (or any 24-hr shift) → [date, date]
export const tourRangeFrom = (dateStr) => {
  const { day, length } = tourInfo(dateStr);
  return { day, start: dateStr, end: length > day ? addDays(dateStr, length - day) : dateStr };
};
