import { useState } from 'react';
import { ArrowRightLeft, Hourglass, Check, X, ShieldCheck, Pencil, CalendarClock } from 'lucide-react';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import { StatusBadge, LeaveTypeSwitch, describe, fmtDate, fmtOrTbd, who } from '../requests/RequestBits';
import { ShiftDayCalendar } from '../requests/ShiftDayPicker';
import { RequestDocuments } from '../requests/RequestDocuments';
import { FmlaToggle, PaySourceSwitch } from '../requests/SpecialLeaveControls';

// Trades waiting on me, my own undecided/denied requests (edit, cancel), and TBD payback days to propose/confirm.
// Battalion Chiefs can also approve trades they're part of.
export const MyRequests = ({ profile, api, reload, onEdit, onEditLeave }) => {
  const act = async (id, verb, ok, body = { note: '' }) => { try { await api.post(`/requests/${id}/${verb}`, body); toast.success(ok); reload(); } catch (e) { toast.error(e.response?.data?.detail || 'Failed'); } };
  const incoming = profile.incoming_trades || [];
  const mine = profile.requests || [];
  const tbd = profile.tbd_trades || [];
  const bc = !!profile.can_self_approve_trades;
  if (!incoming.length && !mine.length && !tbd.length) return null;
  return (
    <div className="space-y-3" data-testid="profile-requests">
      {incoming.map(r => (
        <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-sky-500/50 bg-sky-500/10 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`incoming-trade-${r.id}`}>
          <div className="flex items-start gap-2"><ArrowRightLeft className="mt-0.5 h-4 w-4 text-sky-400" /><div><p className="text-sm font-medium">{who(r.requester_rank, r.requester_name)} wants to trade shifts with you{r.reopened_at ? ' (changed)' : ''}</p><p className="text-xs text-muted-foreground">You work {fmtDate(r.my_date)} · {who(r.requester_rank, r.requester_name)} works your {fmtOrTbd(r.partner_date)}{r.notes ? ` — “${r.notes}”` : ''}</p></div></div>
          <div className="flex flex-wrap gap-1.5">
            {bc && <Button size="sm" className="h-8 bg-sky-600 hover:bg-sky-500" onClick={() => act(r.id, 'accept', 'Trade accepted and approved', { note: '', approve: true })} data-testid={`trade-accept-approve-${r.id}`}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Accept &amp; approve</Button>}
            <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" onClick={() => act(r.id, 'accept', 'Accepted — sent to an officer for approval')} data-testid={`trade-accept-${r.id}`}><Check className="mr-1 h-3.5 w-3.5" /> Accept</Button>
            <Button size="sm" variant="destructive" className="h-8" onClick={() => act(r.id, 'decline', 'Declined')} data-testid={`trade-decline-${r.id}`}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button>
          </div>
        </div>
      ))}
      {mine.map(r => (
        <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`my-request-${r.id}`}>
          <div className="flex items-start gap-2"><Hourglass className="mt-0.5 h-4 w-4 text-amber-400" /><div><div className="text-sm font-medium">{r.type === 'leave' ? `${r.leave_type[0].toUpperCase()}${r.leave_type.slice(1)} request` : `Shift trade with ${who(r.partner_rank, r.partner_name)}`} <StatusBadge status={r.status} /></div><p className="text-xs text-muted-foreground">{describe(r)}{r.type === 'trade' && r.status === 'pending_coworker' ? ` · waiting on ${who(r.partner_rank, r.partner_name)}` : ''}{r.notes ? ` · note: “${r.notes}”` : ''}{r.status === 'denied' && r.decision_note ? ` · denied: “${r.decision_note}”` : ''}</p><div className="mt-1.5 flex flex-wrap items-center gap-2"><FmlaToggle r={r} api={api} canEdit={r.status === 'pending'} onDone={reload} /><PaySourceSwitch r={r} api={api} canEdit={r.status === 'pending'} onDone={reload} /><RequestDocuments r={r} api={api} canEdit onDone={reload} /></div></div></div>
          <div className="flex flex-wrap gap-1.5 items-center">
            {r.type === 'leave' && r.status === 'pending' && <LeaveTypeSwitch r={r} api={api} canSwitch onDone={reload} />}
            {r.type === 'leave' && r.status === 'pending' && onEditLeave && <Button size="sm" variant="outline" className="h-8" onClick={() => onEditLeave(r)} data-testid={`leave-edit-${r.id}`}><Pencil className="mr-1 h-3.5 w-3.5" /> Edit days</Button>}
            {bc && r.type === 'trade' && r.status === 'pending' && <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" onClick={() => act(r.id, 'approve', 'Trade approved')} data-testid={`request-self-approve-${r.id}`}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Approve</Button>}
            {r.type === 'trade' && onEdit && <Button size="sm" variant="outline" className="h-8" onClick={() => onEdit(r)} data-testid={`request-edit-${r.id}`}><Pencil className="mr-1 h-3.5 w-3.5" /> {r.status === 'denied' ? 'Reopen & resubmit' : 'Edit'}</Button>}
            {r.status !== 'denied' && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => act(r.id, 'cancel', 'Request cancelled')} data-testid={`request-cancel-${r.id}`}>Cancel request</Button>}
          </div>
        </div>
      ))}
      {tbd.map(t => <TbdPayback key={t.id} t={t} api={api} reload={reload} />)}
    </div>
  );
};

// Approved trade with a TBD payback day: one member proposes a day, the other confirms.
const TbdPayback = ({ t, api, reload }) => {
  const [open, setOpen] = useState(false);
  const prop = t.payback_proposal;
  const other = t.i_requested ? who(t.partner_rank, t.partner_name) : who(t.requester_rank, t.requester_name);
  const byMe = prop && ((t.i_requested && prop.by_personnel_id === t.requester_personnel_id) || (!t.i_requested && prop.by_personnel_id === t.partner_personnel_id));
  const post = async (path, ok, body) => { try { await api.post(`/requests/${t.id}/${path}`, body); toast.success(ok); setOpen(false); reload(); } catch (e) { toast.error(e.response?.data?.detail || 'Failed'); } };
  return (
    <div className="rounded-xl border border-violet-500/40 bg-violet-500/5 p-3 space-y-2" data-testid={`tbd-trade-${t.id}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2"><CalendarClock className="mt-0.5 h-4 w-4 text-violet-400" /><div>
          <p className="text-sm font-medium">Payback day TBD — trade with {other}</p>
          <p className="text-xs text-muted-foreground">{who(t.partner_rank, t.partner_name)} works {fmtDate(t.my_date)} · {who(t.requester_rank, t.requester_name)} still owes a {t.partner_shift ? `${t.partner_shift} Shift ` : ''}day
            {prop ? ` · ${byMe ? 'you' : prop.by_name} proposed ${fmtDate(prop.date)}${byMe ? ` — waiting on ${other}` : ''}` : ''}</p>
        </div></div>
        <div className="flex flex-wrap gap-1.5">
          {prop && !byMe && <>
            <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" onClick={() => post('payback-date/confirm', `Payback day set: ${fmtDate(prop.date)}`)} data-testid={`payback-confirm-${t.id}`}><Check className="mr-1 h-3.5 w-3.5" /> Confirm {fmtDate(prop.date)}</Button>
            <Button size="sm" variant="destructive" className="h-8" onClick={() => post('payback-date/decline', 'Declined — they can propose another day')} data-testid={`payback-decline-${t.id}`}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button>
          </>}
          {!prop && <Button size="sm" variant="outline" className="h-8" onClick={() => setOpen(o => !o)} data-testid={`payback-propose-${t.id}`}><CalendarClock className="mr-1 h-3.5 w-3.5" /> {open ? 'Close' : 'Propose a day'}</Button>}
        </div>
      </div>
      {open && !prop && <ShiftDayCalendar value="" shift={t.partner_shift} excludeDate={t.my_date} testId={`payback-calendar-${t.id}`} onChange={(d) => post('payback-date', `Proposed ${fmtDate(d)} — waiting on ${other}`, { date: d })} />}
    </div>
  );
};
