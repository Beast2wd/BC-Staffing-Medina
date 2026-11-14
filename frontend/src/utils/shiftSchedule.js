// Tenant shift rotation helpers. Mirrors backend/shift_schedule.py. The active schedule is set by TimezoneContext once loaded.
export const DEFAULT_COLORS = { A: '#ef4444', B: '#22c55e', C: '#3b82f6', D: '#daa520', E: '#a855f7', F: '#14b8a6' };
export const SHIFT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const LEGACY = { patterns: [{ effective_from: null, preset: '48_96', cycle: ['C', 'C', 'A', 'A', 'B', 'B'], anchor_date: '2026-03-24' }], colors: {}, paydays: { enabled: false }, carry_over_24hr: false };
let active = LEGACY;

export const setActiveSchedule = (s) => { active = s && s.patterns?.length ? s : LEGACY; applyShiftCssVars(active); };
export const getActiveSchedule = () => active;

const dayNum = (s) => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s);
const mod = (a, n) => ((a % n) + n) % n;

export const patternFor = (dateStr, sch = active) => {
  const pats = [...sch.patterns].sort((a, b) => (a.effective_from || '').localeCompare(b.effective_from || ''));
  let cur = pats[0];
  for (const p of pats) if ((p.effective_from || '') <= dateStr) cur = p;
  return cur;
};

export const shiftForDate = (dateStr, sch = active) => {
  if (!validDate(dateStr)) return undefined;
  const p = patternFor(dateStr, sch);
  return p.cycle[mod(dayNum(dateStr) - dayNum(p.anchor_date), p.cycle.length)];
};

// { shift, day (1-based within tour), length (days in tour) }
export const tourInfo = (dateStr, sch = active) => {
  if (!validDate(dateStr)) return { shift: undefined, day: 1, length: 1 };
  const p = patternFor(dateStr, sch);
  const c = p.cycle, n = c.length;
  const i = mod(dayNum(dateStr) - dayNum(p.anchor_date), n);
  const s = c[i];
  let back = 0, fwd = 0;
  while (back < n - 1 && c[mod(i - back - 1, n)] === s) back++;
  while (fwd < n - 1 && c[mod(i + fwd + 1, n)] === s) fwd++;
  return { shift: s, day: back + 1, length: back + fwd + 1 };
};

export const shiftList = (sch = active) => {
  const newest = [...sch.patterns].sort((a, b) => (a.effective_from || '').localeCompare(b.effective_from || '')).slice(-1)[0];
  return [...new Set(newest.cycle)].sort();
};

export const shiftColor = (shift, sch = active) => (sch.colors || {})[shift] || DEFAULT_COLORS[shift] || '#6b7280';

export const isPayday = (dateStr, sch = active) => {
  const pd = sch.paydays || {};
  if (!pd.enabled || !pd.reference_date || !validDate(dateStr)) return false;
  const freq = pd.frequency || 'biweekly';
  if (freq === 'weekly' || freq === 'biweekly') return mod(dayNum(dateStr) - dayNum(pd.reference_date), freq === 'weekly' ? 7 : 14) === 0;
  const y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7), d = +dateStr.slice(8, 10);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const refDay = +pd.reference_date.slice(8, 10);
  const days = new Set([Math.min(refDay, last)]);
  if (freq === 'semimonthly') days.add(Math.min(refDay <= 15 ? refDay + 15 : refDay - 15, last));
  return days.has(d);
};

// CSS variables (--shift-A …) drive the .shift-badge-X / .shift-soft-X / .shift-day-X classes in index.css
export const applyShiftCssVars = (sch) => {
  if (typeof document === 'undefined') return;
  SHIFT_LETTERS.forEach(l => document.documentElement.style.setProperty(`--shift-${l}`, shiftColor(l, sch)));
};

export const shiftBadgeClass = (shift) => (shift ? `shift-badge-${shift}` : 'bg-muted text-muted-foreground');
export const shiftSoftClass = (shift) => (shift ? `shift-soft-${shift}` : 'bg-muted text-muted-foreground');
