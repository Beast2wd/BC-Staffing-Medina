import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardPlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { useFeatures } from '../../context/FeaturesContext';
import { LEAVE_TYPE_FEATURE } from '../profile/RequestDialogs';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { ShiftDayCalendar } from './ShiftDayPicker';
import { fmtDate } from './RequestBits';
import { PAY_SOURCES, OVERFLOW_SOURCES, trainingHours } from '../profile/RequestDialogs';

const TYPES = [['bereavement', 'Bereavement'], ['military', 'Military'], ['maternity', 'Maternity'], ['training', 'Training']];
const FAMILY = ['spouse', 'parent', 'grandparent', 'child', 'grandchild', 'sibling', "spouse's parent", "spouse's grandparent", "spouse's child", "spouse's grandchild", "spouse's sibling"];
const BLANK = { personnel_id: '', leave_type: 'bereavement', days: [], hours: 24, notes: '', relationship: '', service_date: '', orders_note: '', overflow_source: '', pay_source: 'unpaid', fmla: false, training_desc: '', training_start: '', training_end: '' };
const SHIFT_CLS = { A: 'bg-red-500/20 text-red-400', B: 'bg-green-500/20 text-green-400', C: 'bg-blue-500/20 text-blue-400' };

// Special Leave Management: the BC / Admin enters bereavement, military, maternity or training leave for a member (approved on entry).
export const SpecialLeaveManagement = ({ onChanged }) => {
  const { api, user } = useAuth();
  const { has } = useFeatures();
  const types = TYPES.filter(([k]) => has(LEAVE_TYPE_FEATURE[k]));
  const { personnel, stations, fetchPersonnel, fetchStations, fetchLeaveRecords: refreshGlobal } = useStaffing();
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [records, setRecords] = useState([]);
  const canTraining = ['admin', 'battalion_chief'].includes(user?.role);
  const member = personnel.find(p => p.id === f.personnel_id);
  const stationNo = (id) => stations.find(s => s.id === id)?.station_number;
  const people = useMemo(() => [...personnel].filter(p => p.is_active !== false).sort((a, b) => a.name.localeCompare(b.name)), [personnel]);
  const load = useCallback(() => api.get('/leave-records').then(r => setRecords(r.data.filter(x => TYPES.some(([t]) => t === x.leave_type)).sort((a, b) => b.start_date.localeCompare(a.start_date)))).catch(() => {}), [api]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!personnel.length) fetchPersonnel?.(); if (!stations.length) fetchStations?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch) => { const n = { ...f, ...patch }; if (n.leave_type === 'training') { const h = trainingHours(n.training_start, n.training_end); if (h) n.hours = h; } setF(n); };
  const submit = async (e) => {
    e.preventDefault();
    if (!f.personnel_id) return toast.error('Pick a member');
    if (!f.days.length) return toast.error('Pick at least one day');
    setBusy(true);
    try {
      await api.post('/requests/leave/on-behalf', { ...f, hours: Number(f.hours), relationship: f.relationship || null, service_date: f.service_date || null, orders_note: f.orders_note || null, overflow_source: f.overflow_source || null, pay_source: f.leave_type === 'maternity' ? f.pay_source : null, training_desc: f.training_desc || null, training_start: f.training_start || null, training_end: f.training_end || null });
      toast.success(`${f.leave_type[0].toUpperCase()}${f.leave_type.slice(1)} leave entered for ${member?.name} — ${f.days.length} day${f.days.length > 1 ? 's' : ''}`);
      setF({ ...BLANK, leave_type: f.leave_type }); load(); refreshGlobal?.(); onChanged?.();
    } catch (err) { toast.error(err.response?.data?.detail || 'Could not enter leave'); } finally { setBusy(false); }
  };
  const remove = async (rec) => {
    if (!window.confirm('Remove this leave record? Any balance used is credited back.')) return;
    try { await api.delete(`/leave-records/${rec.id}`); toast.success('Leave record removed'); load(); refreshGlobal?.(); onChanged?.(); } catch (err) { toast.error(err.response?.data?.detail || 'Could not remove'); }
  };
  const fmla = async (rec, v) => {
    try { await api.put(`/leave-records/${rec.id}/fmla`, { fmla: !!v }); toast.success(v ? 'Designated FMLA — worksheet updated' : 'FMLA designation removed'); load(); refreshGlobal?.(); onChanged?.(); } catch (err) { toast.error(err.response?.data?.detail || 'Could not update'); }
  };
  return (
    <Card className="mb-6" data-testid="special-leave-management">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><ClipboardPlus className="h-5 w-5 text-amber-400" /> Special Leave Management</CardTitle>
        <p className="text-xs text-muted-foreground">Enter bereavement, military, maternity or training leave for a member who didn't submit a request. It is approved on entry, shows on the worksheet and in projections, and never counts toward max off. Past dates are allowed.</p></CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={submit} className="grid gap-3 lg:grid-cols-2" data-testid="special-leave-form">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 min-w-0 space-y-1.5"><Label>Member</Label>
                <Select value={f.personnel_id} onValueChange={(v) => set({ personnel_id: v, days: [] })}><SelectTrigger data-testid="special-leave-member"><SelectValue placeholder="Pick a member" /></SelectTrigger>
                  <SelectContent className="max-h-72">{people.map(p => <SelectItem key={p.id} value={p.id} data-testid={`special-leave-member-${p.id}`}>{p.rank ? `${p.rank} ` : ''}{p.name}{p.shift ? ` · ${p.shift} Shift` : ''}{stationNo(p.station_id) ? ` · Sta ${stationNo(p.station_id)}` : ''}{p.is_military ? ' · Military' : ''}</SelectItem>)}</SelectContent></Select></div>
              <div className="min-w-0 space-y-1.5"><Label>Type</Label>
                <Select value={f.leave_type} onValueChange={(v) => set({ leave_type: v, hours: 24, pay_source: 'unpaid' })}><SelectTrigger data-testid="special-leave-type"><SelectValue /></SelectTrigger>
                  <SelectContent>{types.filter(([t]) => t !== 'training' || canTraining).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></div>
              <div className="min-w-0 space-y-1.5"><Label>Hours per day</Label><Input type="number" min={f.leave_type === 'training' ? 2 : 1} step={f.leave_type === 'training' ? 2 : 1} value={f.hours} onChange={e => set({ hours: e.target.value })} data-testid="special-leave-hours" /></div>
            </div>
            {f.leave_type === 'bereavement' && <div className="grid grid-cols-2 gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3" data-testid="special-bereavement-fields">
              <div className="min-w-0 space-y-1.5"><Label>Relationship</Label><Select value={f.relationship} onValueChange={(v) => set({ relationship: v })}><SelectTrigger data-testid="special-relationship"><SelectValue placeholder="Who passed" /></SelectTrigger><SelectContent>{FAMILY.map(r => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}</SelectContent></Select></div>
              <div className="min-w-0 space-y-1.5"><Label>Date of service</Label><Input type="date" className="w-full min-w-0" value={f.service_date} onChange={e => set({ service_date: e.target.value })} data-testid="special-service-date" /></div>
            </div>}
            {f.leave_type === 'military' && <div className="space-y-2 rounded-lg border border-blue-500/40 bg-blue-500/5 p-3" data-testid="special-military-fields">
              <Label>Duty and order dates</Label><Textarea rows={2} value={f.orders_note} onChange={e => set({ orders_note: e.target.value })} data-testid="special-orders-note" />
              {member && !member.is_military && <p className="text-xs text-amber-300">This member isn't flagged Military — turn it on under Tools › Personnel Management first.</p>}
              <Label className="text-xs">If over the 15-day cap, cover extra days with</Label>
              <Select value={f.overflow_source} onValueChange={(v) => set({ overflow_source: v })}><SelectTrigger data-testid="special-overflow-source"><SelectValue placeholder="Only needed when over the cap" /></SelectTrigger><SelectContent>{OVERFLOW_SOURCES.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select>
            </div>}
            {f.leave_type === 'maternity' && <div className="space-y-2 rounded-lg border border-pink-500/40 bg-pink-500/5 p-3" data-testid="special-maternity-fields">
              <Label>Paid from</Label><Select value={f.pay_source} onValueChange={(v) => set({ pay_source: v })}><SelectTrigger data-testid="special-pay-source"><SelectValue /></SelectTrigger><SelectContent>{PAY_SOURCES.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select>
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.fmla} onCheckedChange={(v) => set({ fmla: !!v })} data-testid="special-fmla-checkbox" /> FMLA? <span className="text-xs text-muted-foreground">— counts under FMLA (−) instead of Scheduled Other</span></label>
            </div>}
            {f.leave_type === 'training' && <div className="grid grid-cols-2 gap-3 rounded-lg border border-teal-500/40 bg-teal-500/5 p-3" data-testid="special-training-fields">
              <div className="col-span-2 min-w-0 space-y-1.5"><Label>Training / class</Label><Input value={f.training_desc} onChange={e => set({ training_desc: e.target.value })} data-testid="special-training-desc" /></div>
              <div className="min-w-0 space-y-1.5"><Label>Left station at</Label><Input type="time" step="900" className="w-full min-w-0" value={f.training_start} onChange={e => set({ training_start: e.target.value })} data-testid="special-training-start" /></div>
              <div className="min-w-0 space-y-1.5"><Label>Back on duty at</Label><Input type="time" step="900" className="w-full min-w-0" value={f.training_end} onChange={e => set({ training_end: e.target.value })} data-testid="special-training-end" /></div>
            </div>}
            <div className="space-y-1.5"><Label>Note (optional)</Label><Textarea rows={2} value={f.notes} onChange={e => set({ notes: e.target.value })} data-testid="special-leave-notes" /></div>
            <Button type="submit" disabled={busy || !f.personnel_id || !f.days.length} data-testid="special-leave-submit">Enter {f.leave_type} leave{f.days.length ? ` · ${f.days.length} day${f.days.length > 1 ? 's' : ''}` : ''}</Button>
          </div>
          <div className="space-y-1.5">
            <Label>Days {member ? <span className="font-normal text-muted-foreground">· {member.name}'s {member.shift ? `${member.shift} Shift` : ''} work days</span> : <span className="font-normal text-muted-foreground">· pick a member first</span>}</Label>
            <div className="flex min-h-[1.75rem] flex-wrap gap-1.5" data-testid="special-leave-days">{f.days.map(d => <span key={d} className="inline-flex items-center gap-1 rounded-full border border-primary/50 bg-primary/10 px-2 py-0.5 text-xs">{fmtDate(d)}<button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => set({ days: f.days.filter(x => x !== d) })}>×</button></span>)}</div>
            {member && <ShiftDayCalendar multiple allowPast value={f.days} shift={member.shift} testId="special-leave-calendar" note={`${member.shift ? `${member.shift} Shift days` : 'Any day'} · past dates allowed for catch-up entries`} onChange={(days) => set({ days })} />}
          </div>
        </form>
        <div data-testid="special-leave-records">
          <div className="mb-2 font-heading text-sm uppercase tracking-wide text-muted-foreground">Special leave on the books <span className="ml-1 rounded-full bg-muted px-2 text-xs" data-testid="special-leave-records-count">{records.length}</span></div>
          {records.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="special-leave-records-empty">No bereavement, military, maternity or training leave recorded.</p> : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {records.slice(0, 80).map(rec => { const p = personnel.find(x => x.id === rec.personnel_id); return (
                <div key={rec.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm" data-testid={`special-record-${rec.id}`}>
                  <span className="font-medium">{p ? `${p.rank ? `${p.rank} ` : ''}${p.name}` : 'Unknown member'}</span>
                  {p?.shift && <span className={`rounded px-1.5 py-0.5 text-[10px] ${SHIFT_CLS[p.shift] || 'bg-muted'}`}>{p.shift}</span>}
                  <span className="capitalize text-muted-foreground">{rec.leave_type}{rec.pay_source && rec.pay_source !== 'military' ? ` (${rec.pay_source})` : ''}</span>
                  <span>{fmtDate(rec.start_date)}</span><span className="text-muted-foreground">{rec.hours} hrs</span>
                  {rec.fmla && <span className="rounded-md border border-violet-500/60 bg-violet-500/10 px-1.5 text-xs">FMLA</span>}
                  <span className="ml-auto flex items-center gap-2">
                    {rec.leave_type === 'maternity' && <label className="inline-flex items-center gap-1 text-xs"><Checkbox checked={!!rec.fmla} onCheckedChange={(v) => fmla(rec, v)} className="h-3.5 w-3.5" data-testid={`special-record-fmla-${rec.id}`} /> FMLA?</label>}
                    <Button type="button" variant="ghost" size="sm" className="h-7 text-red-400" onClick={() => remove(rec)} data-testid={`special-record-delete-${rec.id}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </span>
                </div>); })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
