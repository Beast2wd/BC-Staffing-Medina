import { useState } from 'react';
import { Check, X, Undo2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { toast } from 'sonner';

export const STATUS_STYLE = { pending: 'bg-amber-500 text-black', pending_coworker: 'bg-sky-600', approved: 'bg-emerald-600', denied: 'bg-red-600', declined: 'bg-red-600', cancelled: 'bg-zinc-600', reversed: 'bg-zinc-600' };
export const STATUS_LABEL = { pending: 'Awaiting officer', pending_coworker: 'Awaiting coworker', approved: 'Approved', denied: 'Denied', declined: 'Declined by coworker', cancelled: 'Cancelled', reversed: 'Reversed' };
export const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '';
export const fmtOrTbd = (d) => d ? fmtDate(d) : 'TBD';
export const who = (rank, name) => [rank, name].filter(Boolean).join(' ');

export const describe = (r) => r.type === 'leave'
  ? `${r.hours} hrs ${r.leave_type} · ${fmtDate(r.start_date)}${r.end_date !== r.start_date ? ` → ${fmtDate(r.end_date)}` : ''}`
  : `${who(r.partner_rank, r.partner_name)} works ${fmtDate(r.my_date)} · ${who(r.requester_rank, r.requester_name)} works ${fmtOrTbd(r.partner_date)}`;

// Approve / Deny / Reverse controls used in Leave Management tabs (officers).
export const DecisionButtons = ({ r, api, onDone, canDecide }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (verb) => {
    setBusy(true);
    try { await api.post(`/requests/${r.id}/${verb}`, { note }); toast.success(`Request ${verb === 'reverse' ? 'reversed' : verb === 'deny' ? 'denied' : 'approved'}`); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || `Could not ${verb}`); }
    finally { setBusy(false); }
  };
  if (!canDecide) return <span className="text-xs text-muted-foreground" data-testid={`request-locked-${r.id}`}>Approval restricted</span>;
  if (r.status === 'approved') return <Button size="sm" variant="outline" disabled={busy} onClick={() => act('reverse')} data-testid={`request-reverse-${r.id}`}><Undo2 className="mr-1 h-3.5 w-3.5" /> Reverse</Button>;
  if (r.status !== 'pending' && r.status !== 'pending_coworker') return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" className="h-8 w-40 text-xs" data-testid={`request-note-${r.id}`} />
      <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-500" disabled={busy || r.status === 'pending_coworker'} title={r.status === 'pending_coworker' ? 'Coworker has not accepted yet' : ''} onClick={() => act('approve')} data-testid={`request-approve-${r.id}`}><Check className="mr-1 h-3.5 w-3.5" /> Approve</Button>
      <Button size="sm" variant="destructive" className="h-8" disabled={busy} onClick={() => act('deny')} data-testid={`request-deny-${r.id}`}><X className="mr-1 h-3.5 w-3.5" /> Deny</Button>
    </div>
  );
};

export const StatusBadge = ({ status }) => <Badge className={`${STATUS_STYLE[status] || 'bg-zinc-600'} text-[10px] uppercase`} data-testid={`request-status-${status}`}>{STATUS_LABEL[status] || status}</Badge>;
