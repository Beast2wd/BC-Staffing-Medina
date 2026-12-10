import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';

const mil = (t) => (t || '').replace(':', '');
const toHHMM = (v) => { const d = (v || '').replace(/\D/g, ''); return d.length === 4 ? `${d.slice(0, 2)}:${d.slice(2)}` : null; };
// "Now" on the department clock, not the device's timezone
const nowMil = (tz) => {
  try { return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz || undefined }).format(new Date()).replace(':', ''); }
  catch { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; }
};
const us = (iso) => { const [y, m, d] = iso.split('-'); return `${m}/${d}/${y}`; };
const valid = (v) => /^([01]\d|2[0-3])[0-5]\d$/.test(v);
const LEAVE = [{ v: 'none', l: 'No benefit time' }, { v: 'holiday', l: 'Holiday' }, { v: 'vacation', l: 'Vacation' }, { v: 'sick', l: 'Sick' }];
const mins = (v, start) => { const m = +v.slice(0, 2) * 60 + +v.slice(2); const s0 = +start.slice(0, 2) * 60 + +start.slice(2); return m < s0 ? m + 1440 : m; };
// Hours off this tour day: late arrival (start → on) + early leave (off → next shift change); whole day when not working
const hoursOff = (d, start) => {
  if (d.notWorking) return 24;
  const s0 = mins(start, start);
  let h = valid(d.on) ? mins(d.on, start) - s0 : 0;
  if (d.off && valid(d.off)) h += s0 + 1440 - mins(d.off, start);
  return Math.max(0, Math.round((h / 60) * 100) / 100);
};

// Duty times for the tour that `date` is in: { shift_start, tour, records }
export const useDutyTimes = (api, date) => {
  const [data, setData] = useState(null);
  const reload = useCallback(() => api.get('/duty-times', { params: { date } }).then(r => setData(r.data)).catch(() => {}), [api, date]);
  useEffect(() => { reload(); }, [reload]);
  const recordFor = (pid, stationId, d = date) => data?.records.find(r => r.personnel_id === pid && r.station_id === stationId && r.date === d);
  return { data, reload, recordFor, setData };
};

// "On shift 0600" under a member's name + clock button (amber when not the shift start or when an off time is set)
export const DutyTimeLine = ({ duty, pid, stationId, canEdit, onOpen, testId }) => {
  if (!duty.data || pid.startsWith('pt-')) return null;
  const start = duty.data.shift_start;
  const rec = duty.recordFor(pid, stationId);
  const on = rec?.on_time || start;
  const off = !!rec?.not_working;
  const leave = rec?.leave_type ? `${rec.leave_type[0].toUpperCase()}${rec.leave_type.slice(1)} ${rec.leave_hours}h` : '';
  const odd = off || on !== start || !!rec?.off_time;
  return (
    <span className="flex items-center gap-1 text-[11px] leading-none" data-testid={testId}>
      {off ? <span className="text-amber-500 font-semibold" data-testid={`${testId}-not-working`}>Not working today</span>
        : <span className={on !== start ? 'text-amber-500 font-semibold' : 'text-foreground/70'} data-testid={`${testId}-on`}>On shift {mil(on)}</span>}
      {rec?.off_time && <span className="text-amber-500 font-semibold" data-testid={`${testId}-off`}>· Off {mil(rec.off_time)}</span>}
      {leave && <span className="text-sky-500 font-semibold" data-testid={`${testId}-leave`}>· {leave}</span>}
      {canEdit && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} title="On-duty times"
          className={`rounded p-0.5 hover:bg-muted ${odd ? 'text-amber-500' : 'text-muted-foreground'}`} data-testid={`${testId}-clock`}>
          <Clock className="h-3 w-3" />
        </button>
      )}
    </span>
  );
};

const TimeField = ({ label, value, onChange, buttons, testId }) => (
  <div className="flex items-center gap-2">
    <span className="w-20 text-xs text-muted-foreground">{label}</span>
    <Input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="HHMM" inputMode="numeric"
      className={`h-8 w-20 font-mono ${value && !valid(value) ? 'border-red-500' : ''}`} data-testid={testId} />
    {buttons.map(b => <Button key={b.label} type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={b.onClick} data-testid={`${testId}-${b.id}`}>{b.label}</Button>)}
  </div>
);

// Pop-up: on/off time per tour day, tour-end note, and the time history (who entered it is never shown)
export const DutyTimeDialog = ({ api, duty, target, onClose }) => {
  const [days, setDays] = useState([]);
  const [saving, setSaving] = useState(false);
  const start = duty.data?.shift_start || '06:00';
  const tour = duty.data?.tour;

  useEffect(() => {
    if (!target || !tour) return;
    setDays(tour.days.map(d => { const r = duty.recordFor(target.pid, target.stationId, d); return { date: d, on: mil(r?.on_time || start), off: mil(r?.off_time || ''), notWorking: !!r?.not_working, leaveType: r?.leave_type || 'none', leaveHours: r?.leave_hours != null ? String(r.leave_hours) : '', history: r?.history || [] }; }));
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  // Time changes re-figure the benefit hours; the hours box can still be overridden
  const set = (i, k, v) => setDays(prev => prev.map((d, j) => {
    if (j !== i) return d;
    const n = { ...d, [k]: v };
    if (['on', 'off', 'notWorking'].includes(k) || (k === 'leaveType' && !d.leaveHours)) n.leaveHours = String(hoursOff(n, mil(start)) || '');
    // Times back to a full normal day: drop the benefit time so it is removed and the hours go back to the member
    if (['on', 'off', 'notWorking'].includes(k) && n.leaveType !== 'none' && !hoursOff(n, mil(start))) n.leaveType = 'none';
    return n;
  }));
  const canLeave = !!duty.data?.can_enter_leave;
  const bad = days.some(d => (!d.notWorking && (!valid(d.on) || (d.off && !valid(d.off)))) || (d.leaveType !== 'none' && !(+d.leaveHours > 0)));
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.put('/duty-times', { personnel_id: target.pid, station_id: target.stationId, days: days.map(d => ({ ...(d.notWorking ? { date: d.date, not_working: true } : { date: d.date, on_time: toHHMM(d.on), off_time: d.off ? toHHMM(d.off) : null }), ...(canLeave ? { leave_type: d.leaveType === 'none' ? null : d.leaveType, leave_hours: d.leaveType === 'none' ? null : +d.leaveHours } : {}) })) });
      duty.setData(r.data);
      toast.success(`Times saved for ${target.name}`);
      onClose();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not save times');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="duty-time-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Clock className="h-5 w-5" /> On-duty times · {target?.name}</DialogTitle>
          <DialogDescription>24-hour times. Leave Off shift blank if they stay through the end of the tour. Use Not working this day for a day they are off duty.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {days.map((d, i) => (
            <div key={d.date} className="space-y-2 rounded-md border p-3" data-testid={`duty-day-${i + 1}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Day {i + 1} <span className="font-normal text-muted-foreground">· {us(d.date)}</span></p>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <span className={d.notWorking ? 'text-amber-500 font-semibold' : 'text-muted-foreground'}>Not working this day</span>
                  <Switch checked={d.notWorking} onCheckedChange={(v) => set(i, 'notWorking', v)} data-testid={`duty-day-${i + 1}-not-working`} />
                </label>
              </div>
              {d.notWorking ? (
                <p className="text-xs text-amber-500" data-testid={`duty-day-${i + 1}-not-working-note`}>Off duty all of Day {i + 1}{i > 0 && days[i - 1].off ? ` (left Day ${i} at ${days[i - 1].off})` : ''}. Turn off to enter times.</p>
              ) : (<>
              <TimeField label="On shift" value={d.on} onChange={(v) => set(i, 'on', v)} testId={`duty-day-${i + 1}-on`}
                buttons={[{ id: 'now', label: 'Now', onClick: () => set(i, 'on', nowMil(duty.data?.timezone)) }, { id: 'start', label: mil(start), onClick: () => set(i, 'on', mil(start)) }]} />
              <TimeField label="Off shift" value={d.off} onChange={(v) => set(i, 'off', v)} testId={`duty-day-${i + 1}-off`}
                buttons={[{ id: 'now', label: 'Now', onClick: () => set(i, 'off', nowMil(duty.data?.timezone)) }, { id: 'clear', label: 'Clear', onClick: () => set(i, 'off', '') }]} />
              </>)}
              {canLeave && (d.notWorking || d.off || (valid(d.on) && d.on !== mil(start)) || d.leaveType !== 'none') && (
                <div className="flex items-center gap-2 border-t pt-2" data-testid={`duty-day-${i + 1}-leave`}>
                  <span className="w-20 text-xs text-muted-foreground">Benefit time</span>
                  <Select value={d.leaveType} onValueChange={(v) => set(i, 'leaveType', v)}>
                    <SelectTrigger className="h-8 w-40" data-testid={`duty-day-${i + 1}-leave-type`}><SelectValue /></SelectTrigger>
                    <SelectContent>{LEAVE.map(o => <SelectItem key={o.v} value={o.v} data-testid={`duty-leave-opt-${o.v}`}>{o.l}</SelectItem>)}</SelectContent>
                  </Select>
                  {d.leaveType !== 'none' && (
                    <>
                      <Input value={d.leaveHours} onChange={(e) => set(i, 'leaveHours', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" className="h-8 w-20 font-mono" data-testid={`duty-day-${i + 1}-leave-hours`} />
                      <span className="text-xs text-muted-foreground">hrs</span>
                    </>
                  )}
                </div>
              )}
              {canLeave && d.leaveType === 'none' && days.length && duty.recordFor(target?.pid, target?.stationId, d.date)?.leave_type && <p className="text-[11px] text-amber-500" data-testid={`duty-day-${i + 1}-leave-removing`}>Saving removes the {duty.recordFor(target?.pid, target?.stationId, d.date).leave_type} time, returns the hours to the member's balance and updates the daily worksheet.</p>}
              {canLeave && d.leaveType !== 'none' && <p className="text-[11px] text-sky-500" data-testid={`duty-day-${i + 1}-leave-note`}>Saves as approved {d.leaveType} on the member's benefit time and adds the note to the daily worksheet.</p>}
              {!d.notWorking && i < days.length - 1 && d.off && valid(d.off) && !days[i + 1].notWorking && (
                <button type="button" className="text-xs text-blue-400 underline" onClick={() => set(i + 1, 'notWorking', true)} data-testid={`duty-day-${i + 1}-skip-next`}>
                  Not returning for Day {i + 2}? Mark Day {i + 2} not working
                </button>
              )}
              {!d.notWorking && valid(d.on) && d.off && valid(d.off) && d.off < d.on && <p className="text-[11px] text-amber-500" data-testid={`duty-day-${i + 1}-overnight`}>Off time is earlier than On — read as after midnight.</p>}
              {d.history.length > 0 && (
                <ul className="space-y-0.5 border-t pt-2 text-[11px] text-muted-foreground" data-testid={`duty-day-${i + 1}-history`}>
                  {d.history.map((h, k) => <li key={k}>{h.time ? `${mil(h.time)} · ` : ''}{h.text}</li>)}
                </ul>
              )}
            </div>
          ))}
          {tour && <p className="text-xs text-muted-foreground" data-testid="duty-tour-end">Tour ends {mil(start)} on {us(tour.ends)}{tour.length > 1 ? `, the morning after Day ${tour.length}` : ''}.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} data-testid="duty-time-cancel">Cancel</Button>
          <Button onClick={save} disabled={saving || bad} data-testid="duty-time-save">{saving ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
