import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';
import { useTimezone } from '../../context/TimezoneContext';
import { ShiftDayButton, ShiftDayCalendar } from '../requests/ShiftDayPicker';
import { Checkbox } from '../ui/checkbox';
import { fmtDate } from '../requests/RequestBits';
import { useFeatures } from '../../context/FeaturesContext';

export const LEAVE_TYPE_FEATURE = { bereavement: 'bereavement', military: 'military', maternity: 'maternity', training: 'training_leave', vacation: 'leave_vacation', holiday: 'leave_holiday', sick: 'leave_sick' };
import { MilitaryCounter } from './BenefitTime';
import { useDraft } from '../../hooks/useDraft';

export const LEAVE_TYPE_OPTIONS = [
  { value: 'vacation', label: 'Vacation' }, { value: 'holiday', label: 'Holiday' }, { value: 'sick', label: 'Sick' },
  { value: 'bereavement', label: 'Bereavement' }, { value: 'military', label: 'Military' }, { value: 'maternity', label: 'Maternity' }, { value: 'training', label: 'Training' },
];
export const SPECIAL_TYPES = ['bereavement', 'military', 'maternity', 'training'];
export const OVERFLOW_SOURCES = [{ value: 'vacation', label: 'Vacation time' }, { value: 'holiday', label: 'Holiday time' }, { value: 'unpaid', label: 'Unpaid leave' }];
// training hours: departure → return, rounded up to the next 2-hour block (member can still edit)
export const trainingHours = (start, end) => {
  if (!start || !end) return null;
  const [sh, sm] = start.split(':').map(Number); const [eh, em] = end.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  return mins > 0 ? Math.max(2, Math.ceil(mins / 120) * 2) : null;
};
export const PAY_SOURCES = [{ value: 'sick', label: 'Sick time' }, { value: 'vacation', label: 'Vacation time' }, { value: 'holiday', label: 'Holiday time' }, { value: 'unpaid', label: 'Unpaid leave' }];
const FAMILY = ['spouse', 'parent', 'grandparent', 'child', 'grandchild', 'sibling', "spouse's parent", "spouse's grandparent", "spouse's child", "spouse's grandchild", "spouse's sibling"];

// Member requests time off (vacation / holiday / sick / bereavement / military / maternity); goes to Leave Management for a BC to approve.
export const LeaveRequestDialog = ({ open, onClose, api, onDone, balances, myShift, initialType = 'vacation', initial = null }) => {
  const blank = { leave_type: initialType, days: [], hours: 24, notes: '', relationship: '', service_date: '', orders_note: '', pay_source: 'sick', fmla_offered: false, overflow_source: '', training_desc: '', training_start: '', training_end: '' };
  const [f, setF] = useState(blank);
  const { has, bankOptions } = useFeatures();
  const typeOptions = [...bankOptions, ...LEAVE_TYPE_OPTIONS.filter(o => SPECIAL_TYPES.includes(o.value))];
  const special = SPECIAL_TYPES.includes(f.leave_type);
  const fmla = has('fmla') && ['sick', 'maternity'].includes(f.leave_type);
  const [busy, setBusy] = useState(false);
  const [extraDays, setExtraDays] = useState([]);
  const [takenDays, setTakenDays] = useState({});
  const [doc, setDoc] = useState(null);
  const editing = !!initial?.id;
  const remaining = balances?.[f.leave_type]?.remaining;
  // Non-shift days the member is scheduled to work (OT, fill-in, trade coverage) are selectable too; days already off are blocked
  useEffect(() => {
    if (!open) return;
    setDoc(null);
    const own = new Set(initial ? (initial.days?.length ? initial.days : [initial.start_date]) : []);
    setF(initial ? { ...blank, leave_type: initial.leave_type, days: [...own], hours: initial.hours_per_day || initial.hours || 24, notes: initial.notes || '', relationship: initial.relationship || '', service_date: initial.service_date || '', orders_note: initial.orders_note || '', pay_source: initial.pay_source || 'sick', fmla_offered: !!initial.fmla_offered, overflow_source: initial.overflow_source || '', training_desc: initial.training_desc || '', training_start: initial.training_start || '', training_end: initial.training_end || '' } : { ...blank, leave_type: initialType });
    const from = new Date(); const to = new Date(); to.setFullYear(to.getFullYear() + 1);
    api.get('/requests/work-days', { params: { start: from.toISOString().slice(0, 10), end: to.toISOString().slice(0, 10) } }).then(r => {
      setExtraDays(r.data.days || []);
      setTakenDays(Object.fromEntries(Object.entries(r.data.taken || {}).filter(([d]) => !own.has(d))));
    }).catch(() => { setExtraDays([]); setTakenDays({}); });
  }, [open, api, initialType, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = useDraft(open ? `leave-req:${initial?.id || 'new'}:${initialType}` : null, f, setF);
  const total = Number(f.hours) * f.days.length;
  const overCap = f.leave_type === 'military' && balances?.military ? Math.max(0, f.days.length - balances.military.remaining) : 0;
  const setTraining = (patch) => { const n = { ...f, ...patch }; const h = trainingHours(n.training_start, n.training_end); setF(h ? { ...n, hours: h } : n); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      if (editing) { await api.put(`/requests/${initial.id}/leave`, { days: f.days, hours: Number(f.hours), notes: f.notes }); toast.success(`Request updated — ${f.days.length} day${f.days.length > 1 ? 's' : ''}`); }
      else {
        const res = await api.post('/requests/leave', { leave_type: f.leave_type, days: f.days, hours: Number(f.hours), notes: f.notes, relationship: f.relationship || null, service_date: f.service_date || null, orders_note: f.orders_note || null, pay_source: f.leave_type === 'maternity' ? f.pay_source : null, fmla_offered: fmla && f.fmla_offered, overflow_source: f.leave_type === 'military' && f.overflow_source ? f.overflow_source : null, training_desc: f.training_desc || null, training_start: f.training_start || null, training_end: f.training_end || null });
        if (special && doc) {
          const fd = new FormData(); fd.append('file', doc);
          try { await api.post(`/requests/${res.data.id}/documents`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); } catch (e2) { toast.error(e2.response?.data?.detail || 'Request sent, but the document could not be attached — add it from My Requests'); }
        }
        toast.success(`Request for ${f.days.length} day${f.days.length > 1 ? 's' : ''} sent to your Battalion Chief`);
      }
      clearDraft(); onDone(); onClose();
    } catch (err) { toast.error(err.response?.data?.detail || 'Could not send request'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto" data-testid="leave-request-dialog">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle className="font-heading uppercase tracking-wide">{editing ? 'Edit time off request' : 'Request time off'}</DialogTitle><DialogDescription>{editing ? 'Add or remove days — it stays awaiting approval and your Chief is told what changed.' : 'Tap every shift day you want off — one request can cover several days. Your balance is only deducted once a Battalion Chief approves.'}</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Type</Label>
              <Select value={f.leave_type} onValueChange={(v) => setF({ ...f, leave_type: v })} disabled={editing}><SelectTrigger data-testid="leave-request-type"><SelectValue /></SelectTrigger>
                <SelectContent>{typeOptions.filter(o => has(LEAVE_TYPE_FEATURE[o.value])).filter(o => o.value !== 'military' || balances?.military || f.leave_type === 'military').map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent></Select>
              {!special && remaining != null && <p className="text-xs text-muted-foreground" data-testid="leave-request-remaining">{remaining} {f.leave_type} shifts remaining this year</p>}
              {special && <p className="text-xs text-muted-foreground" data-testid="leave-request-special-note">{f.leave_type === 'maternity' ? 'Paid from the bank you choose below (or unpaid) — never counts toward max off per shift.' : f.leave_type === 'training' ? 'Department-paid training while on duty — hours in 2-hour blocks (editable). Approved by your BC, Assistant Chief or Fire Chief.' : 'District-paid leave — no benefit time is deducted.'}</p>}
            </div>
            <div className="space-y-1.5"><Label>Hours per day</Label><Input type="number" min={f.leave_type === 'training' ? 2 : 1} step={f.leave_type === 'training' ? 2 : 1} value={f.hours} onChange={e => setF({ ...f, hours: e.target.value })} data-testid="leave-request-hours" /><p className="text-xs text-muted-foreground">{f.leave_type === 'training' ? 'Auto-filled from your times in 2-hour blocks — adjust if needed.' : '24 = a full shift.'}</p></div>
          </div>
          {f.leave_type === 'maternity' && (
            <div className="space-y-1.5 rounded-lg border border-pink-500/40 bg-pink-500/5 p-3" data-testid="maternity-fields">
              <Label>Paid from</Label>
              <Select value={f.pay_source} onValueChange={(v) => setF({ ...f, pay_source: v })} disabled={editing}><SelectTrigger data-testid="maternity-pay-source"><SelectValue /></SelectTrigger>
                <SelectContent>{PAY_SOURCES.map(o => <SelectItem key={o.value} value={o.value}>{o.label}{balances?.[o.value]?.remaining != null ? ` · ${balances[o.value].remaining} shifts left` : ''}</SelectItem>)}</SelectContent></Select>
              <p className="text-xs text-muted-foreground">{f.pay_source === 'unpaid' ? 'No benefit time is deducted.' : f.pay_source === 'sick' ? 'Sick time cannot go negative — pick another bank or unpaid if it runs short.' : `Your ${f.pay_source} balance is deducted once approved.`} Your Battalion Chief can change this later.</p>
            </div>
          )}
          {f.leave_type === 'bereavement' && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3" data-testid="bereavement-fields">
              <div className="space-y-1.5 col-span-2 text-xs text-muted-foreground">P-021: immediate family only — the District provides the day before, the day of and the day after the service. Bring confirmation of the service date when you return. For anyone else, use holiday or vacation.</div>
              <div className="min-w-0 space-y-1.5"><Label>Relationship</Label>
                <Select value={f.relationship} onValueChange={(v) => setF({ ...f, relationship: v })}><SelectTrigger data-testid="bereavement-relationship"><SelectValue placeholder="Who passed" /></SelectTrigger>
                  <SelectContent>{FAMILY.map(r => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}</SelectContent></Select></div>
              <div className="min-w-0 space-y-1.5"><Label>Date of service</Label><Input type="date" className="w-full min-w-0" value={f.service_date} onChange={e => setF({ ...f, service_date: e.target.value })} data-testid="bereavement-service-date" /></div>
            </div>
          )}
          {f.leave_type === 'military' && (
            <div className="space-y-1.5 rounded-lg border border-blue-500/40 bg-blue-500/5 p-3" data-testid="military-fields">
              <Label>Duty and order dates</Label>
              <Textarea rows={2} placeholder="e.g. Annual training, orders 06/10–06/24" value={f.orders_note} onChange={e => setF({ ...f, orders_note: e.target.value })} data-testid="military-orders-note" />
              <p className="text-xs text-muted-foreground">Paid up to 15 workdays per fiscal year (Oct 1 – Sep 30); present your orders on return.</p>
              {balances?.military && <MilitaryCounter m={balances.military} compact />}
              {overCap > 0 && (
                <div className="mt-2 space-y-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 p-2" data-testid="military-overcap">
                  <Label className="text-amber-200">{overCap} day{overCap > 1 ? 's' : ''} over your paid military allowance — cover with</Label>
                  <Select value={f.overflow_source} onValueChange={(v) => setF({ ...f, overflow_source: v })}><SelectTrigger data-testid="military-overflow-source"><SelectValue placeholder="Choose vacation, holiday or unpaid" /></SelectTrigger>
                    <SelectContent>{OVERFLOW_SOURCES.map(o => <SelectItem key={o.value} value={o.value}>{o.label}{balances?.[o.value]?.remaining != null ? ` · ${balances[o.value].remaining} shifts left` : ''}</SelectItem>)}</SelectContent></Select>
                  <p className="text-xs text-muted-foreground">The first {balances.military.remaining} day{balances.military.remaining === 1 ? '' : 's'} stay paid military leave; the last {overCap} use the bank you pick. One request, one approval.</p>
                </div>
              )}
            </div>
          )}
          {f.leave_type === 'training' && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-teal-500/40 bg-teal-500/5 p-3" data-testid="training-fields">
              <div className="col-span-2 min-w-0 space-y-1.5"><Label>Training / class</Label><Input placeholder="e.g. Fire Officer I, EMS CE, Pump Ops" value={f.training_desc} onChange={e => setF({ ...f, training_desc: e.target.value })} data-testid="training-desc" /></div>
              <div className="min-w-0 space-y-1.5"><Label>Leave station at</Label><Input type="time" className="w-full min-w-0" step="900" value={f.training_start} onChange={e => setTraining({ training_start: e.target.value })} data-testid="training-start" /></div>
              <div className="min-w-0 space-y-1.5"><Label>Back on duty at</Label><Input type="time" className="w-full min-w-0" step="900" value={f.training_end} onChange={e => setTraining({ training_end: e.target.value })} data-testid="training-end" /></div>
              <p className="col-span-2 text-xs text-muted-foreground">You stay on the roster; the worksheet notes your training window under Remarks &amp; Notes and counts you under Scheduled Other while you're out.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Days off {f.days.length > 0 && <span className="text-muted-foreground font-normal">· {f.days.length} day{f.days.length > 1 ? 's' : ''} · {total} hrs total</span>}</Label>
            <div className="flex flex-wrap gap-1.5 min-h-[1.75rem]" data-testid="leave-request-days">
              {f.days.length === 0 && <span className="text-xs text-muted-foreground">No days picked yet</span>}
              {f.days.map(d => <span key={d} className="inline-flex items-center gap-1 rounded-full border border-primary/50 bg-primary/10 px-2 py-0.5 text-xs" data-testid={`leave-day-chip-${d}`}>{fmtDate(d)}<button type="button" aria-label={`Remove ${d}`} className="text-muted-foreground hover:text-foreground" onClick={() => setF({ ...f, days: f.days.filter(x => x !== d) })} data-testid={`leave-day-remove-${d}`}>×</button></span>)}
            </div>
            <ShiftDayCalendar multiple value={f.days} shift={myShift} extraDays={extraDays} takenDays={takenDays} testId="leave-request-calendar" note={myShift ? `Only your ${myShift} Shift days${extraDays.length ? ' and scheduled extra days' : ''} can be picked${Object.keys(takenDays).length ? ' · crossed-out days already have benefit time' : ''}` : null} onChange={(days) => setF({ ...f, days })} />
          </div>
          {special && !editing && (
            <div className="space-y-1.5" data-testid="special-leave-document">
              <Label>Supporting document <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input type="file" accept="application/pdf,image/*" onChange={e => setDoc(e.target.files?.[0] || null)} data-testid="special-leave-document-input" />
              <p className="text-xs text-muted-foreground">Orders or service confirmation — PDF or photo, 10 MB max. Not required: you can also email it to your Battalion Chief if asked.</p>
            </div>
          )}
          <div className="space-y-1.5"><Label>Note to the Chief (optional)</Label><Textarea rows={2} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} data-testid="leave-request-notes" /></div>
          {fmla && (
            <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm" data-testid="fmla-offered-row">
              <Checkbox checked={f.fmla_offered} onCheckedChange={(v) => setF({ ...f, fmla_offered: !!v })} disabled={editing} data-testid="fmla-offered-checkbox" className="mt-0.5" />
              <span><span className="font-medium">FMLA offered to member</span><span className="block text-xs text-muted-foreground">Tick to confirm Family and Medical Leave Act options were offered to you. Your Battalion Chief can also mark this on review.</span></span>
            </label>
          )}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !f.days.length} data-testid="leave-request-submit">{editing ? `Save changes (${f.days.length} day${f.days.length > 1 ? 's' : ''})` : `Send request${f.days.length > 1 ? ` (${f.days.length} days)` : ''}`}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// Member asks a coworker to trade shifts; coworker accepts, then an officer approves.
export const TradeRequestDialog = ({ open, onClose, api, onDone, myShift, initial = null }) => {
  const { getShiftForDate } = useTimezone();
  const [cw, setCw] = useState([]);
  const blank = { partner_personnel_id: '', my_date: '', partner_date: '', notes: '' };
  const [f, setF] = useState(blank);
  const [tbd, setTbd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(null);
  const editing = !!initial?.id;
  useEffect(() => {
    if (!open) return;
    setPicking(null);
    setF(initial ? { partner_personnel_id: initial.partner_personnel_id || '', my_date: initial.my_date || '', partner_date: initial.partner_date || '', notes: initial.notes || '' } : blank);
    setTbd(!!initial && !initial.partner_date);
    api.get('/requests/coworkers').then(r => setCw(r.data)).catch(() => setCw([]));
  }, [open, api, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = useDraft(open ? `trade-req:${initial?.id || 'new'}` : null, f, setF);
  const partner = cw.find(c => c.id === f.partner_personnel_id);
  // Only days that member's shift works can be picked; the hint confirms the shift letter
  const dayHint = (d, shift, who) => d && shift ? <p className="text-xs text-emerald-500" data-testid={`trade-day-hint-${who}`}>{getShiftForDate(d)} Shift day</p> : null;
  const badDay = (d, shift) => !!(d && shift && getShiftForDate(d) !== shift);
  // Clear the partner date if a newly chosen coworker is on a different shift
  const pickPartner = (v) => { const p = cw.find(c => c.id === v); setF({ ...f, partner_personnel_id: v, partner_date: badDay(f.partner_date, p?.shift) ? '' : f.partner_date }); };
  const toggleTbd = (v) => { setTbd(v); if (v) { setF({ ...f, partner_date: '' }); if (picking === 'partner') setPicking(null); } };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const body = { ...f, partner_date: tbd ? null : f.partner_date };
    try {
      if (editing) { await api.put(`/requests/${initial.id}`, body); toast.success('Trade request updated — sent back to your coworker'); }
      else { await api.post('/requests/trade', body); toast.success('Trade request sent to your coworker'); }
      clearDraft(); onDone(); onClose();
    } catch (err) { toast.error(err.response?.data?.detail || 'Could not send request'); } finally { setBusy(false); }
  };
  const ready = f.partner_personnel_id && f.my_date && (tbd || (f.partner_date && f.partner_date !== f.my_date)) && !badDay(f.my_date, myShift) && !badDay(f.partner_date, partner?.shift);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto" data-testid="trade-request-dialog">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle className="font-heading uppercase tracking-wide">{editing ? 'Reopen trade request' : 'Request a shift trade'}</DialogTitle><DialogDescription>Pick someone on a different shift. They accept first, then your station officer (or your Battalion Chief if you are an officer) is notified to approve it in Leave Management › Shift Trade — or with one tap from the email.</DialogDescription></DialogHeader>
          {editing && initial.status === 'approved' && <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-300" data-testid="trade-reopen-warning">This trade is already approved. Saving changes takes it off the roster until your coworker accepts and an officer approves it again.</p>}
          <div className="space-y-1.5"><Label>Coworker</Label>
            <Select value={f.partner_personnel_id} onValueChange={pickPartner}><SelectTrigger data-testid="trade-request-partner"><SelectValue placeholder="Pick a coworker" /></SelectTrigger>
              <SelectContent className="max-h-72">{cw.filter(c => !myShift || !c.shift || c.shift !== myShift).map(c => <SelectItem key={c.id} value={c.id} data-testid={`trade-partner-${c.id}`}>{c.rank ? `${c.rank} ` : ''}{c.name}{c.shift ? ` · ${c.shift} Shift` : ''}{c.station_number ? ` · Sta ${c.station_number}` : ''}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>My shift they'll work</Label><ShiftDayButton value={f.my_date} placeholder="My shift day" active={picking === 'my'} onClick={() => setPicking(picking === 'my' ? null : 'my')} testId="trade-request-my-date" />{dayHint(f.my_date, myShift, 'me')}</div>
            <div className="space-y-1.5"><Label>Their shift I'll work</Label>
              {tbd ? <div className="flex h-9 items-center rounded-md border border-dashed px-3 text-sm text-muted-foreground" data-testid="trade-request-partner-date-tbd">TBD — to be determined</div>
                : <ShiftDayButton value={f.partner_date} placeholder="Their shift day" active={picking === 'partner'} onClick={() => setPicking(picking === 'partner' ? null : 'partner')} testId="trade-request-partner-date" />}
              {!tbd && dayHint(f.partner_date, partner?.shift, 'partner')}
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={tbd} onCheckedChange={toggleTbd} data-testid="trade-request-tbd" /> I don't know the payback day yet (TBD)</label>
            </div>
          </div>
          {picking === 'my' && <ShiftDayCalendar value={f.my_date} shift={myShift} testId="trade-request-my-date-calendar" onChange={(d) => { setF({ ...f, my_date: d }); setPicking(null); }} />}
          {picking === 'partner' && !tbd && <ShiftDayCalendar value={f.partner_date} shift={partner?.shift} needsPartner excludeDate={f.my_date} testId="trade-request-partner-date-calendar" onChange={(d) => { setF({ ...f, partner_date: d }); setPicking(null); }} />}
          <div className="space-y-1.5"><Label>Note (optional)</Label><Textarea rows={2} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} data-testid="trade-request-notes" /></div>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !ready} data-testid="trade-request-submit">{editing ? 'Save & resend to coworker' : 'Send to coworker'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
