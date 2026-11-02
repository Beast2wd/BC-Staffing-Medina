import { useState } from 'react';
import { Check, X, Undo2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';

export const STATUS_STYLE = { pending: 'bg-amber-500 text-black', pending_coworker: 'bg-sky-600', approved: 'bg-emerald-600', denied: 'bg-red-600', declined: 'bg-red-600', cancelled: 'bg-zinc-600', reversed: 'bg-zinc-600' };
export const STATUS_LABEL = { pending: 'Awaiting approval', pending_coworker: 'Awaiting coworker', approved: 'Approved', denied: 'Denied', declined: 'Declined by coworker', cancelled: 'Cancelled', reversed: 'Reversed' };
export const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '';
export const fmtOrTbd = (d) => d ? fmtDate(d) : 'TBD';
export const who = (rank, name) => [rank, name].filter(Boolean).join(' ');

// Same shift colors used across the app (A red · B green · C blue)
export const SHIFT_STYLE = {
  A: { head: 'bg-red-500/15 text-red-300 border-red-500/40', dot: 'bg-red-500' },
  B: { head: 'bg-green-500/15 text-green-300 border-green-500/40', dot: 'bg-green-500' },
  C: { head: 'bg-blue-500/15 text-blue-300 border-blue-500/40', dot: 'bg-blue-500' },
  '?': { head: 'bg-muted text-muted-foreground border-border', dot: 'bg-muted-foreground' },
};

// Requests broken out per shift (A · B · C side by side) so officers see who on which shift is off / trading.
export const ShiftGroups = ({ rows, shiftOf = (r) => r.shift || r.requester_shift, render, emptyText = 'None', testid = 'shift-groups' }) => {
  const groups = { A: [], B: [], C: [] };
  rows.forEach(r => { const s = shiftOf(r); (groups[s] || (groups['?'] = groups['?'] || [])).push(r); });
  const keys = Object.keys(groups);
  return (
    <div className={`grid gap-3 ${keys.length > 3 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'}`} data-testid={testid}>
      {keys.map(s => (
        <section key={s} className="rounded-lg border border-border/70 bg-background/40" data-testid={`${testid}-${s === '?' ? 'unassigned' : s}`}>
          <header className={`flex items-center justify-between rounded-t-lg border-b px-3 py-1.5 font-heading text-sm uppercase tracking-wide ${SHIFT_STYLE[s].head}`}>
            <span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${SHIFT_STYLE[s].dot}`} />{s === '?' ? 'No shift assigned' : `${s} Shift`}</span>
            <span className="rounded-full bg-background/60 px-2 text-xs" data-testid={`${testid}-count-${s === '?' ? 'unassigned' : s}`}>{groups[s].length}</span>
          </header>
          <div className="space-y-2 p-2">
            {groups[s].length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">{emptyText}</p>}
            {groups[s].map(render)}
          </div>
        </section>
      ))}
    </div>
  );
};

const shortDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const leaveDays = (r) => r.days?.length ? r.days : [r.start_date];

export const describe = (r) => {
  if (r.type !== 'leave') return `${who(r.partner_rank, r.partner_name)} works ${fmtDate(r.my_date)} · ${who(r.requester_rank, r.requester_name)} works ${fmtOrTbd(r.partner_date)}`;
  const days = leaveDays(r);
  const per = r.hours_per_day || r.hours;
  const extra = r.leave_type === 'training' && r.training_start ? ` · ${r.training_desc || 'training'} ${r.training_start}–${r.training_end}` : r.overflow_source ? ` · ${Object.keys(r.day_pay_sources || {}).length} day(s) over the 15-day cap on ${r.overflow_source}` : '';
  if (days.length === 1) return `${r.hours} hrs ${r.leave_type} · ${fmtDate(days[0])}${extra}`;
  return `${days.length} days ${r.leave_type} · ${days.map(shortDay).join(', ')} · ${per} hrs/day${extra}`;
};

// Approve / Deny / Reverse controls used in Leave Management tabs (officers). `days` = subset of a multi-day leave request to approve.
export const DecisionButtons = ({ r, api, onDone, canDecide, days = null }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (verb) => {
    setBusy(true);
    try { await api.post(`/requests/${r.id}/${verb}`, verb === 'approve' && days ? { note, days } : { note }); toast.success(`Request ${verb === 'reverse' ? 'reversed' : verb === 'deny' ? 'denied' : 'approved'}`); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || `Could not ${verb}`); }
    finally { setBusy(false); }
  };
  if (!canDecide) return <span className="text-xs text-muted-foreground" data-testid={`request-locked-${r.id}`}>Approval restricted</span>;
  if (r.status === 'approved') return <Button size="sm" variant="outline" disabled={busy} onClick={() => act('reverse')} data-testid={`request-reverse-${r.id}`}><Undo2 className="mr-1 h-3.5 w-3.5" /> Reverse</Button>;
  if (r.status !== 'pending' && r.status !== 'pending_coworker') return null;
  const total = r.type === 'leave' ? leaveDays(r).length : 0;
  const n = days ? days.length : total;
  const partial = days && total > 1;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" className="h-8 w-40 text-xs" data-testid={`request-note-${r.id}`} />
      <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" disabled={busy || r.status === 'pending_coworker' || (days && n === 0)} title={r.status === 'pending_coworker' ? 'Coworker has not accepted yet' : ''} onClick={() => act('approve')} data-testid={`request-approve-${r.id}`}><Check className="mr-1 h-3.5 w-3.5" /> {partial ? (n === total ? `Approve all ${total} days` : `Approve ${n} of ${total}`) : 'Approve'}</Button>
      <Button size="sm" variant="destructive" className="h-8" disabled={busy} onClick={() => act('deny')} data-testid={`request-deny-${r.id}`}><X className="mr-1 h-3.5 w-3.5" /> {partial ? 'Deny all' : 'Deny'}</Button>
    </div>
  );
};

export const StatusBadge = ({ status }) => <Badge className={`${STATUS_STYLE[status] || 'bg-zinc-600'} text-[10px] uppercase`} data-testid={`request-status-${status}`}>{STATUS_LABEL[status] || status}</Badge>;

// Switch a benefit-time request between vacation / holiday / sick in place (member while pending, BC also after approval).
export const LeaveTypeSwitch = ({ r, api, onDone, canSwitch }) => {
  const [busy, setBusy] = useState(false);
  if (r.type !== 'leave' || !canSwitch || !['pending', 'approved'].includes(r.status) || !['vacation', 'holiday', 'sick'].includes(r.leave_type)) return null;
  const change = async (v) => {
    if (v === r.leave_type) return;
    setBusy(true);
    try {
      const res = await api.post(`/requests/${r.id}/type`, { leave_type: v });
      toast.success(`Switched to ${v}`);
      if (res.data?.balance_warning) toast.warning(res.data.balance_warning);
      onDone?.();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not switch type'); } finally { setBusy(false); }
  };
  return (
    <Select value={r.leave_type} onValueChange={change} disabled={busy}>
      <SelectTrigger className="h-7 w-[7.5rem] text-xs capitalize" data-testid={`request-type-switch-${r.id}`} aria-label="Change leave type"><SelectValue /></SelectTrigger>
      <SelectContent>{['vacation', 'holiday', 'sick'].map(t => <SelectItem key={t} value={t} className="capitalize" data-testid={`request-type-option-${r.id}-${t}`}>{t}</SelectItem>)}</SelectContent>
    </Select>
  );
};
