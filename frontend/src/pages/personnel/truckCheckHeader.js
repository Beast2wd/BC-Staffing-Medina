import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { Calendar } from '../../components/ui/calendar';
import { toast } from 'sonner';
import { shiftForDate, shiftColor, tourInfo } from '../../utils/shiftSchedule';
import { useTimezone } from '../../context/TimezoneContext';
import { CheckCircle2, Clock, Wrench, CalendarClock, CalendarDays, Loader2, Plus, Repeat, Users } from 'lucide-react';

// timezone-safe day arithmetic on YYYY-MM-DD strings (UTC noon avoids DST / offset drift)
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isoToLocal = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const localToIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// first day of the tour that contains `iso`
export const tourStart = (iso) => addDays(iso, -(tourInfo(iso).day - 1));

// most recent duty day (on or before `from`) for a shift letter; in tour mode, the tour's first day
export const lastDutyDay = (shift, from, tourMode) => {
  for (let i = 0; i < 40; i++) { const d = addDays(from, -i); if (shiftForDate(d) === shift) return tourMode ? tourStart(d) : d; }
  return from;
};

const fmtPick = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// calendar day modifiers: tinted circle in the shift's colour (same classes as the Daily Worksheet); in tour mode later tour days are faded
const shiftModifiers = (shifts, tourMode) => {
  const mods = {}, names = {};
  shifts.forEach(s => { mods[`shift${s}`] = (d) => shiftForDate(localToIso(d)) === s; names[`shift${s}`] = `shift-day-${s} !rounded-full`; });
  mods.laterTourDay = (d) => tourMode && tourInfo(localToIso(d)).day !== 1;
  names.laterTourDay = 'later-tour-day';
  return { mods, names };
};

export const ShiftTabs = ({ data, selectedDate, onPickDate }) => {
  const { getTodayDate } = useTimezone();
  const [dateOpen, setDateOpen] = useState(false);
  const today = () => getTodayDate();   // tenant-local date, same as the Daily Worksheet
  const shifts = data?.shifts || [];
  const tourMode = data?.config?.shift_cadence === 'tour';
  const info = tourInfo(selectedDate);
  const pick = (iso) => onPickDate(tourMode ? tourStart(iso) : iso);
  const todayPick = tourMode ? tourStart(today()) : today();
  const { mods, names } = shiftModifiers(shifts, tourMode);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="shift-tabs">
      {shifts.map(s => {
        const active = data?.shift === s;
        const color = shiftColor(s);
        return (
          <button key={s} type="button" onClick={() => onPickDate(lastDutyDay(s, selectedDate > today() ? selectedDate : today(), tourMode))}
            className={`relative h-12 min-w-[4.5rem] rounded-xl border-2 px-4 font-heading text-xl font-bold uppercase tracking-wider transition-transform active:scale-95 ${active ? 'text-white shadow-md' : 'bg-card text-foreground hover:bg-muted'}`}
            style={active ? { backgroundColor: color, borderColor: color } : { borderColor: color }} data-testid={`shift-tab-${s}`}>
            {s}
            {active && !tourMode && info.length > 1 && <span className="ml-1 align-middle text-[10px] font-semibold opacity-90">Day {info.day}/{info.length}</span>}
          </button>
        );
      })}
      <Popover open={dateOpen} onOpenChange={setDateOpen}>
        <PopoverTrigger asChild>
          <button type="button" className="flex h-12 min-w-[12rem] cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-border bg-card px-4 font-heading text-base font-semibold tracking-wide hover:bg-muted" aria-label="Pick a date" data-testid="shift-date-display">
            <CalendarDays className="h-4 w-4 text-muted-foreground" />{fmtPick(selectedDate)}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0" data-testid="shift-date-picker">
          <Calendar mode="single" selected={isoToLocal(selectedDate)} defaultMonth={isoToLocal(selectedDate)}
            onSelect={(d) => { if (d) { pick(localToIso(d)); setDateOpen(false); } }}
            modifiers={mods} modifiersClassNames={names}
            classNames={{ head_row: 'flex gap-1.5', head_cell: 'text-muted-foreground w-10 font-normal text-xs', row: 'flex w-full mt-2 gap-1.5',
              cell: 'relative p-0 text-center text-base [&:has([aria-selected])]:rounded-full',
              day: 'h-10 w-10 p-0 font-medium rounded-full inline-flex items-center justify-center hover:bg-accent aria-selected:opacity-100',
              day_selected: 'shift-pick-selected !text-white ring-2 ring-offset-2 ring-offset-background' }} className="shift-pick-cal" />
          <div className="flex flex-wrap items-center justify-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground" data-testid="shift-date-legend">
            {shifts.map(s => <span key={s} className="flex items-center gap-1"><span className="h-3.5 w-3.5 rounded-full border" style={{ backgroundColor: `color-mix(in srgb, ${shiftColor(s)} 30%, transparent)`, borderColor: shiftColor(s) }} />{s} Shift</span>)}
            {tourMode && <span className="flex items-center gap-1"><span className="h-3.5 w-3.5 rounded-full border border-dashed border-muted-foreground/50" />later tour day (checks on day 1)</span>}
          </div>
        </PopoverContent>
      </Popover>
      {selectedDate !== todayPick && <Button variant="ghost" size="sm" onClick={() => onPickDate(todayPick)} data-testid="shift-today">{tourMode ? 'This tour' : 'Today'}</Button>}
      {tourMode && <span className="text-xs text-muted-foreground" data-testid="tour-mode-hint">Checks run on tour day 1 — admins can switch to every shift day in Settings</span>}
    </div>
  );
};

export const ShiftSummary = ({ data }) => {
  if (!data) return null;
  const rigs = data.stations.flatMap(s => s.rigs).filter(r => r.configured);
  const by = (st) => rigs.filter(r => r.due.shift?.state === st).length;
  const alerts = rigs.reduce((n, r) => n + r.alerts, 0), expiring = rigs.reduce((n, r) => n + r.expiring, 0);
  const crew = [...new Set(rigs.flatMap(r => r.contributors))];
  const Stat = ({ icon: Icon, n, label, cls, testId }) => <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${cls}`} data-testid={testId}><Icon className="h-4 w-4" /><b>{n}</b> {label}</span>;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="shift-summary">
      <Stat icon={CheckCircle2} n={by('done')} label="done" cls="border-emerald-500/40 text-emerald-700 dark:text-emerald-300" testId="summary-done" />
      <Stat icon={Clock} n={by('partial')} label="in progress" cls="border-amber-500/40 text-amber-700 dark:text-amber-300" testId="summary-partial" />
      <Stat icon={Clock} n={by('due')} label="due" cls="border-red-500/40 text-red-600 dark:text-red-300" testId="summary-due" />
      <Stat icon={Wrench} n={alerts} label={`open issue${alerts === 1 ? '' : 's'}`} cls="border-amber-500/40" testId="summary-alerts" />
      <Stat icon={CalendarClock} n={expiring} label="expiring" cls={expiring ? 'border-red-500/40 text-red-600 dark:text-red-400' : ''} testId="summary-expiring" />
      {crew.length > 0 && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="summary-crew"><Users className="h-3.5 w-3.5" /> Checked by {crew.join(', ')}</span>}
    </div>
  );
};

const TYPES = ['engine', 'ladder', 'quint', 'truck', 'medic', 'ambulance', 'brush', 'tender', 'tanker', 'rescue', 'squad', 'battalion', 'boat', 'utility', 'other'];

// Admin: add a weekly / monthly (or shift) checklist section to many rigs at once
const BulkCheckDialog = ({ api, data, open, onClose, onDone }) => {
  const [f, setF] = useState({ name: '', cadence: 'weekly', items: '', target: 'all', types: [], rigs: [] });
  const [saving, setSaving] = useState(false);
  const allRigs = data.stations.flatMap(s => s.rigs.map(r => ({ station_id: s.id, apparatus_name: r.apparatus_name, label: `Sta ${s.station_number} · ${r.apparatus_name}`, type: r.type })));
  const presentTypes = TYPES.filter(t => allRigs.some(r => r.type === t));
  const toggle = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter(x => x !== v) : [...f[k], v] });
  const save = async () => {
    const items = f.items.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [name, kind] = l.split('|').map(x => x.trim()); return { name, kind: ['check', 'number', 'quantity', 'expiration', 'scba'].includes(kind) ? kind : 'check' }; });
    if (!f.name.trim()) { toast.error('Name the checklist section'); return; }
    if (f.target === 'types' && !f.types.length) { toast.error('Pick at least one rig type'); return; }
    if (f.target === 'rigs' && !f.rigs.length) { toast.error('Pick at least one rig'); return; }
    setSaving(true);
    try {
      const r = await api.post('/truck-checks/bulk-compartment', { name: f.name, cadence: f.cadence, items, all_rigs: f.target === 'all', types: f.target === 'types' ? f.types : [], rigs: f.target === 'rigs' ? f.rigs.map(k => allRigs.find(r => `${r.station_id}|${r.apparatus_name}` === k)).map(r => ({ station_id: r.station_id, apparatus_name: r.apparatus_name })) : [] });
      toast.success(`Added to ${r.data.created.length} rig${r.data.created.length === 1 ? '' : 's'}${r.data.skipped ? ` · ${r.data.skipped} already had it` : ''}`);
      setF({ name: '', cadence: 'weekly', items: '', target: 'all', types: [], rigs: [] }); onDone(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto" data-testid="bulk-check-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><Repeat className="h-5 w-5 text-red-500" /> Add a recurring check</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <div><Label className="text-xs">Section name</Label><Input placeholder="e.g. Weekly pump test, Monthly ladder inspection" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="bulk-name" /></div>
            <div><Label className="text-xs">How often</Label>
              <Select value={f.cadence} onValueChange={(v) => setF({ ...f, cadence: v })}><SelectTrigger data-testid="bulk-cadence"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="weekly">Weekly</SelectItem><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="shift">Every shift check</SelectItem></SelectContent></Select></div>
          </div>
          <div><Label className="text-xs">Items — one per line (optionally add <code>| number</code>, <code>| quantity</code>, <code>| expiration</code> after the name; default is pass / fail)</Label>
            <Textarea rows={5} placeholder={"Pump primes and holds vacuum\nRelief valve / governor set\nPump hours | number\nFoam level | quantity"} value={f.items} onChange={(e) => setF({ ...f, items: e.target.value })} data-testid="bulk-items" /></div>
          <div>
            <Label className="text-xs">Which rigs</Label>
            <div className="mt-1 flex flex-wrap gap-2">{[['all', 'All rigs'], ['types', 'By rig type'], ['rigs', 'Pick rigs']].map(([k, l]) => <button key={k} type="button" onClick={() => setF({ ...f, target: k })} className={`rounded-full border px-3 py-1 text-xs font-medium ${f.target === k ? 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-300' : 'hover:bg-muted'}`} data-testid={`bulk-target-${k}`}>{l}</button>)}</div>
            {f.target === 'types' && <div className="mt-2 flex flex-wrap gap-1.5">{presentTypes.map(t => <button key={t} type="button" onClick={() => toggle('types', t)} className={`rounded-md border px-2 py-1 text-xs capitalize ${f.types.includes(t) ? 'border-red-500 bg-red-500/10' : ''}`} data-testid={`bulk-type-${t}`}>{t}</button>)}</div>}
            {f.target === 'rigs' && <div className="mt-2 grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">{allRigs.map(r => { const k = `${r.station_id}|${r.apparatus_name}`; return <label key={k} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.rigs.includes(k)} onChange={() => toggle('rigs', k)} data-testid={`bulk-rig-${r.apparatus_name.replace(/\s+/g, '-')}`} /> {r.label}</label>; })}</div>}
          </div>
          <p className="text-[11px] text-muted-foreground">Each rig gets its own copy as a new section, so officers can fine-tune items per rig in Edit setup. Rigs that already have a section with this name and frequency are skipped.</p>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving} data-testid="bulk-save">{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Add to rigs</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// Weekly & monthly strip: department-wide recurring sections with done / total rigs, admin can add more
export const RecurringStrip = ({ api, data, reload }) => {
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card/60 px-3 py-2" data-testid="recurring-strip">
      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"><Repeat className="h-3.5 w-3.5" /> Weekly &amp; monthly</span>
      {data.recurring.length === 0 && <span className="text-xs text-muted-foreground">None set up yet{data.is_admin ? ' — add one for every rig at once' : ''}.</span>}
      {data.recurring.map(r => (
        <span key={`${r.cadence}-${r.name}`} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${r.done === r.rigs ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/40'}`} data-testid={`recurring-${r.cadence}-${r.name.replace(/\s+/g, '-')}`}>
          <span className="rounded bg-muted px-1 text-[10px] font-semibold uppercase">{r.cadence}</span>{r.name} <b>{r.done}/{r.rigs}</b> rigs
        </span>
      ))}
      {data.is_admin && <Button size="sm" variant="outline" className="ml-auto h-8" onClick={() => setOpen(true)} data-testid="recurring-add"><Plus className="mr-1 h-3.5 w-3.5" /> Add weekly / monthly check</Button>}
      {data.is_admin && <BulkCheckDialog api={api} data={data} open={open} onClose={() => setOpen(false)} onDone={reload} />}
    </div>
  );
};
