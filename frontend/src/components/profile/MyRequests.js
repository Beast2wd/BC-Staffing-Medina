import { ArrowRightLeft, Hourglass, Check, X, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import { StatusBadge, describe, fmtDate, who } from '../requests/RequestBits';

// Trades waiting on me (accept / decline) and my own undecided requests (cancel). Battalion Chiefs can also approve trades they're part of.
export const MyRequests = ({ profile, api, reload }) => {
  const act = async (id, verb, ok, body = { note: '' }) => { try { await api.post(`/requests/${id}/${verb}`, body); toast.success(ok); reload(); } catch (e) { toast.error(e.response?.data?.detail || 'Failed'); } };
  const incoming = profile.incoming_trades || [];
  const mine = profile.requests || [];
  const bc = !!profile.can_self_approve_trades;
  if (!incoming.length && !mine.length) return null;
  return (
    <div className="space-y-3" data-testid="profile-requests">
      {incoming.map(r => (
        <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-sky-500/50 bg-sky-500/10 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`incoming-trade-${r.id}`}>
          <div className="flex items-start gap-2"><ArrowRightLeft className="mt-0.5 h-4 w-4 text-sky-400" /><div><p className="text-sm font-medium">{who(r.requester_rank, r.requester_name)} wants to trade shifts with you</p><p className="text-xs text-muted-foreground">You work {fmtDate(r.my_date)} · {who(r.requester_rank, r.requester_name)} works your {fmtDate(r.partner_date)}{r.notes ? ` — “${r.notes}”` : ''}</p></div></div>
          <div className="flex flex-wrap gap-1.5">
            {bc && <Button size="sm" className="h-8 bg-sky-600 hover:bg-sky-500" onClick={() => act(r.id, 'accept', 'Trade accepted and approved', { note: '', approve: true })} data-testid={`trade-accept-approve-${r.id}`}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Accept &amp; approve</Button>}
            <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" onClick={() => act(r.id, 'accept', 'Accepted — sent to an officer for approval')} data-testid={`trade-accept-${r.id}`}><Check className="mr-1 h-3.5 w-3.5" /> Accept</Button>
            <Button size="sm" variant="destructive" className="h-8" onClick={() => act(r.id, 'decline', 'Declined')} data-testid={`trade-decline-${r.id}`}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button>
          </div>
        </div>
      ))}
      {mine.map(r => (
        <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`my-request-${r.id}`}>
          <div className="flex items-start gap-2"><Hourglass className="mt-0.5 h-4 w-4 text-amber-400" /><div><p className="text-sm font-medium">{r.type === 'leave' ? `${r.leave_type[0].toUpperCase()}${r.leave_type.slice(1)} request` : `Shift trade with ${who(r.partner_rank, r.partner_name)}`} <StatusBadge status={r.status} /></p><p className="text-xs text-muted-foreground">{describe(r)}{r.type === 'trade' && r.status === 'pending_coworker' ? ` · waiting on ${who(r.partner_rank, r.partner_name)}` : ''}</p></div></div>
          <div className="flex flex-wrap gap-1.5">
            {bc && r.type === 'trade' && r.status === 'pending' && <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" onClick={() => act(r.id, 'approve', 'Trade approved')} data-testid={`request-self-approve-${r.id}`}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Approve</Button>}
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => act(r.id, 'cancel', 'Request cancelled')} data-testid={`request-cancel-${r.id}`}>Cancel request</Button>
          </div>
        </div>
      ))}
    </div>
  );
};
