import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useTimezone } from '../../context/TimezoneContext';
import { CalendarClock, Loader2, Save } from 'lucide-react';
import { shiftForDate, tourInfo, isPayday, DEFAULT_COLORS } from '../../utils/shiftSchedule';

const SWATCHES = ['#ef4444', '#f97316', '#daa520', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#78716c', '#0f172a'];
const FREQ_LABELS = { weekly: 'Weekly', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Monthly' };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// 3-week strip showing how the chosen pattern lands on real dates
const PatternPreview = ({ schedule, from, testId }) => {
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(from, i)), [from]);
  return (
    <div className="grid grid-cols-7 gap-1" data-testid={testId}>
      {days.map(d => {
        const t = tourInfo(d, schedule);
        const color = (schedule.colors || {})[t.shift] || DEFAULT_COLORS[t.shift] || '#6b7280';
        return (
          <div key={d} className="rounded-md px-1 py-1 text-center text-[11px] leading-tight text-white" style={{ backgroundColor: color }} title={`${d} · ${t.shift} Shift · Day ${t.day} of ${t.length}`}>
            <div className={`font-semibold ${isPayday(d, schedule) ? 'payday-day' : ''}`}>{+d.slice(8, 10)}</div>
            <div className="opacity-90">{t.shift}{t.length > 1 ? `·${t.day}` : ''}</div>
          </div>
        );
      })}
    </div>
  );
};

const ColorPicker = ({ shift, value, onChange, idPrefix }) => (
  <div className="flex items-center gap-2 rounded-lg border p-2" data-testid={`${idPrefix}-color-${shift}`}>
    <span className="w-14 text-sm font-semibold">{shift} Shift</span>
    <label className="relative h-8 w-8 cursor-pointer overflow-hidden rounded-full border shadow-inner" style={{ backgroundColor: value }} title="Open color wheel">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" data-testid={`${idPrefix}-color-input-${shift}`} />
    </label>
    <div className="flex flex-wrap gap-1">
      {SWATCHES.map(c => <button key={c} type="button" onClick={() => onChange(c)} className={`h-4 w-4 rounded-full border ${value === c ? 'ring-2 ring-offset-1 ring-foreground' : ''}`} style={{ backgroundColor: c }} aria-label={c} />)}
    </div>
    <span className="ml-auto font-mono text-[11px] text-muted-foreground">{value}</span>
  </div>
);

export const ShiftScheduleDialog = ({ tenant, open, onClose }) => {
  const { api } = useAuth();
  const { getTodayDate } = useTimezone();
  const today = getTodayDate;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [presets, setPresets] = useState({});
  const [current, setCurrent] = useState(null);
  const [preset, setPreset] = useState('48_96');
  const [customCycle, setCustomCycle] = useState('');
  const [anchorDate, setAnchorDate] = useState(today());
  const [anchorShift, setAnchorShift] = useState('A');
  const [applyMode, setApplyMode] = useState('now');
  const [effectiveFrom, setEffectiveFrom] = useState(addDays(today(), 1));
  const [changePattern, setChangePattern] = useState(false);
  const [carry24, setCarry24] = useState(false);
  const [colors, setColors] = useState({});
  const [paydays, setPaydays] = useState({ enabled: false, frequency: 'biweekly', reference_date: '' });

  useEffect(() => {
    if (!open || !tenant) return;
    setLoading(true);
    Promise.all([api.get('/tenants/shift-schedule/presets'), api.get(`/tenants/${tenant.id}/shift-schedule`)])
      .then(([p, s]) => {
        setPresets(p.data.presets);
        const sch = s.data.schedule;
        setCurrent(s.data);
        const newest = [...sch.patterns].sort((a, b) => (a.effective_from || '').localeCompare(b.effective_from || '')).slice(-1)[0];
        setPreset(newest.preset || 'custom');
        setCustomCycle(newest.cycle.join(','));
        setAnchorDate(newest.anchor_date);
        setAnchorShift(newest.anchor_shift || newest.cycle[0]);
        setCarry24(!!sch.carry_over_24hr);
        setColors(sch.colors || {});
        setPaydays({ enabled: !!sch.paydays?.enabled, frequency: sch.paydays?.frequency || 'biweekly', reference_date: sch.paydays?.reference_date || '' });
        setChangePattern(false);
        setApplyMode('now');
      })
      .catch(() => toast.error('Could not load the shift schedule'))
      .finally(() => setLoading(false));
  }, [open, tenant, api]);

  const cycle = useMemo(() => {
    const raw = preset === 'custom' ? customCycle.split(/[,\s]+/) : (presets[preset]?.cycle || []);
    return raw.map(x => x.trim().toUpperCase()).filter(Boolean);
  }, [preset, customCycle, presets]);
  const letters = useMemo(() => [...new Set(cycle)].sort(), [cycle]);
  const cycleValid = cycle.length > 0 && cycle.every(x => /^[A-F]$/.test(x));
  const tourLen = useMemo(() => (cycleValid ? Math.max(...cycle.map((_, i) => tourInfo(addDays('2026-01-01', i), { patterns: [{ cycle, anchor_date: '2026-01-01' }] }).length)) : 1), [cycle, cycleValid]);

  // What the department will see after saving
  const draft = useMemo(() => {
    if (!current) return null;
    const base = { ...current.schedule, colors: { ...DEFAULT_COLORS, ...colors }, paydays: { ...paydays, reference_date: paydays.reference_date || null }, carry_over_24hr: carry24 };
    if (!changePattern || !cycleValid) return base;
    const n = cycle.length;
    const start = cycle.findIndex((x, i) => x === anchorShift && cycle[(i - 1 + n) % n] !== anchorShift);
    const rotated = start > 0 ? [...cycle.slice(start), ...cycle.slice(0, start)] : cycle;
    const eff = applyMode === 'from_date' ? effectiveFrom : null;
    const rec = { effective_from: eff, preset, cycle: rotated, anchor_date: anchorDate || eff || today(), anchor_shift: anchorShift };
    const patterns = eff ? [...current.schedule.patterns.filter(q => (q.effective_from || '') < eff), rec] : [rec];
    return { ...base, patterns };
  }, [current, colors, paydays, carry24, changePattern, cycleValid, cycle, anchorShift, applyMode, effectiveFrom, preset, anchorDate]);

  useEffect(() => { if (letters.length && !letters.includes(anchorShift)) setAnchorShift(letters[0]); }, [letters, anchorShift]);

  const save = async () => {
    if (changePattern && !cycleValid) { toast.error('Cycle must only use shift letters A–F, e.g. A,A,B,B,C,C'); return; }
    if (paydays.enabled && !paydays.reference_date) { toast.error('Pick a recent payday as the reference date'); return; }
    setSaving(true);
    try {
      const body = { carry_over_24hr: carry24, colors: Object.fromEntries(letters.map(l => [l, colors[l] || DEFAULT_COLORS[l]])), paydays: { ...paydays, reference_date: paydays.reference_date || null } };
      if (changePattern) body.pattern = { preset, cycle: preset === 'custom' ? cycle : undefined, anchor_date: anchorDate || undefined, anchor_shift: anchorShift, apply_mode: applyMode, effective_from: applyMode === 'from_date' ? effectiveFrom : undefined };
      const r = await api.put(`/tenants/${tenant.id}/shift-schedule`, body);
      setCurrent(r.data);
      setChangePattern(false);
      toast.success(`Shift schedule saved for ${tenant.name}`);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not save the shift schedule');
    } finally {
      setSaving(false);
    }
  };

  const todayInfo = current?.today;
  const sortedPats = useMemo(() => [...(current?.schedule.patterns || [])].sort((a, b) => (a.effective_from || '').localeCompare(b.effective_from || '')), [current]);
  const inForce = useMemo(() => sortedPats.filter(p => (p.effective_from || '') <= today()).slice(-1)[0] || sortedPats[0], [sortedPats, today]);
  const upcoming = useMemo(() => sortedPats.filter(p => (p.effective_from || '') > today()), [sortedPats, today]);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="shift-schedule-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-amber-500" /> Shift schedule — {tenant?.name}</DialogTitle>
          <DialogDescription>Rotation pattern, shift colors and paydays for this department. Only the super admin can change these.</DialogDescription>
        </DialogHeader>
        {loading || !current ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <div className="space-y-6">
            <section className="rounded-lg border bg-muted/30 p-3" data-testid="shift-schedule-current">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-heading text-xs uppercase tracking-wider text-muted-foreground">Today</span>
                <Badge className="shift-badge-placeholder text-white" style={{ backgroundColor: (current.schedule.colors || {})[todayInfo.shift] }} data-testid="shift-schedule-today-shift">{todayInfo.shift} Shift</Badge>
                <span>Day {todayInfo.day} of {todayInfo.length}</span>
                <span className="text-muted-foreground">· {presets[inForce?.preset]?.label || 'Custom'} · cycle {inForce?.cycle.join('')}</span>
                {upcoming.length > 0 && <Badge variant="outline" data-testid="shift-schedule-history-badge">changes to {presets[upcoming[0].preset]?.label || 'Custom'} ({upcoming[0].cycle.join('')}) on {upcoming[0].effective_from}</Badge>}
              </div>
              <div className="mt-3"><PatternPreview schedule={draft || current.schedule} from={today()} testId="shift-schedule-preview" /></div>
              <p className="mt-1 text-[11px] text-muted-foreground">Next 3 weeks{changePattern ? ' as it will look after saving' : ''}. Hover a day for the tour day.</p>
            </section>

            <section className="space-y-3">
              <label className="flex items-center gap-3">
                <Switch checked={changePattern} onCheckedChange={setChangePattern} data-testid="shift-schedule-change-switch" />
                <span className="text-sm font-medium">Change the rotation pattern</span>
              </label>
              {changePattern && (
                <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Label>Pattern</Label>
                    <Select value={preset} onValueChange={setPreset}>
                      <SelectTrigger data-testid="shift-schedule-preset"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(presets).map(([k, p]) => <SelectItem key={k} value={k} data-testid={`shift-schedule-preset-${k}`}>{p.label} — {p.description}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {preset === 'custom' && (
                    <div className="sm:col-span-2">
                      <Label>Cycle, one letter per day (repeats)</Label>
                      <Input value={customCycle} onChange={(e) => setCustomCycle(e.target.value)} placeholder="A,A,B,B,C,C" className="font-mono uppercase" data-testid="shift-schedule-custom-cycle" />
                      <p className="mt-1 text-[11px] text-muted-foreground">Letters A–F. Example 24/48 with a Kelly day: A,B,C,A,B,C,A,B,C,D</p>
                    </div>
                  )}
                  <div>
                    <Label>Shift on duty on the anchor date</Label>
                    <Select value={anchorShift} onValueChange={setAnchorShift}>
                      <SelectTrigger data-testid="shift-schedule-anchor-shift"><SelectValue /></SelectTrigger>
                      <SelectContent>{letters.map(l => <SelectItem key={l} value={l}>{l} Shift</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Anchor date (Day 1 of that shift's tour)</Label>
                    <Input type="date" value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} data-testid="shift-schedule-anchor-date" />
                  </div>
                  <div className="sm:col-span-2 grid gap-2 sm:grid-cols-2">
                    <button type="button" onClick={() => setApplyMode('now')} className={`rounded-lg border p-3 text-left text-sm ${applyMode === 'now' ? 'border-primary bg-primary/5' : ''}`} data-testid="shift-schedule-apply-now">
                      <span className="block font-medium">Apply to all dates now</span>
                      <span className="text-xs text-muted-foreground">Past and future calendars all use the new pattern.</span>
                    </button>
                    <button type="button" onClick={() => { setApplyMode('from_date'); setAnchorDate(effectiveFrom); }} className={`rounded-lg border p-3 text-left text-sm ${applyMode === 'from_date' ? 'border-primary bg-primary/5' : ''}`} data-testid="shift-schedule-apply-from">
                      <span className="block font-medium">Start on a chosen date</span>
                      <span className="text-xs text-muted-foreground">Earlier dates keep the current pattern; the new one begins on the date below.</span>
                    </button>
                    {applyMode === 'from_date' && (
                      <div className="sm:col-span-2">
                        <Label>New pattern starts on</Label>
                        <Input type="date" value={effectiveFrom} onChange={(e) => { setEffectiveFrom(e.target.value); if (anchorDate === effectiveFrom || !anchorDate) setAnchorDate(e.target.value); }} data-testid="shift-schedule-effective-from" />
                      </div>
                    )}
                  </div>
                  <p className="sm:col-span-2 text-[11px] text-muted-foreground">
                    {letters.length} shifts ({letters.join(', ')}) · tours of {tourLen} day{tourLen > 1 ? 's' : ''} · {cycle.length}-day cycle. {letters.length >= 4 && !colors.D ? 'The 4th shift defaults to goldenrod.' : ''}
                  </p>
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h4 className="font-heading text-xs uppercase tracking-wider text-muted-foreground">Shift colors</h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {(changePattern ? letters : current.schedule.shifts).map(l => <ColorPicker key={l} shift={l} value={colors[l] || DEFAULT_COLORS[l]} onChange={(v) => setColors({ ...colors, [l]: v })} idPrefix="shift-schedule" />)}
              </div>
            </section>

            <section className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-3 space-y-2">
                <label className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">Show paydays on calendars</span>
                  <Switch checked={paydays.enabled} onCheckedChange={(v) => setPaydays({ ...paydays, enabled: v })} data-testid="shift-schedule-payday-switch" />
                </label>
                <p className="text-[11px] text-muted-foreground">Paydays get a line struck under the day number.</p>
                {paydays.enabled && (
                  <div className="grid gap-2">
                    <Select value={paydays.frequency} onValueChange={(v) => setPaydays({ ...paydays, frequency: v })}>
                      <SelectTrigger data-testid="shift-schedule-payday-frequency"><SelectValue /></SelectTrigger>
                      <SelectContent>{Object.entries(FREQ_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                    </Select>
                    <div>
                      <Label className="text-xs">A recent payday</Label>
                      <Input type="date" value={paydays.reference_date} onChange={(e) => setPaydays({ ...paydays, reference_date: e.target.value })} data-testid="shift-schedule-payday-reference" />
                    </div>
                  </div>
                )}
              </div>
              <div className="rounded-lg border p-3 space-y-2">
                <label className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">24-hour shifts: carry riders to the next duty day</span>
                  <Switch checked={carry24} onCheckedChange={setCarry24} data-testid="shift-schedule-carry24-switch" />
                </label>
                <p className="text-[11px] text-muted-foreground">Off by default: when a shift works single 24-hour days, apparatus assignments do not carry across the days off. Turn on to carry them to that shift's next working day. Multi-day tours always carry Day 1 → Day 2.</p>
              </div>
            </section>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose} data-testid="shift-schedule-cancel">Close</Button>
              <Button onClick={save} disabled={saving} data-testid="shift-schedule-save">{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save schedule</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
