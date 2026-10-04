// 48-hour tour helpers (2 days on / 4 off). Mirrors StaffingContext.getShiftDay and backend auth.get_shift_for_date.
export const addDays = (dateStr, n) => { const d = new Date(dateStr); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().split('T')[0]; };

export const getTourDay = (dateStr) => {
  const daysDiff = Math.floor((new Date(dateStr) - new Date('2026-03-24')) / 86400000);
  return ((((daysDiff % 6) + 6) % 6) % 2) + 1; // 1 = Day 1 of tour, 2 = Day 2
};

// Remaining tour from the given date: Day 1 → [date, date+1]; Day 2 → [date, date]
export const tourRangeFrom = (dateStr) => {
  const day = getTourDay(dateStr);
  return { day, start: dateStr, end: day === 1 ? addDays(dateStr, 1) : dateStr };
};
