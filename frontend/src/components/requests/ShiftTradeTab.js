import { useEffect, useState, useCallback } from 'react';
import { ArrowRightLeft, ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Switch } from '../ui/switch';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { DecisionButtons, StatusBadge, ShiftGroups, describe, fmtDate, who } from './RequestBits';
import { PaybackTable } from './Payback';

// Shift Trade tab: every trade request (awaiting coworker / officer, approved, denied) with decisions for Lieutenants and above.
export const ShiftTradeTab = () => {
  const { api, user } = useAuth();
  const [data, setData] = useState({ requests: [], can_approve_trades: false });
  const [filter, setFilter] = useState('open');
  const load = useCallback(() => api.get('/requests', { params: { type: 'trade' } }).then(r => setData(r.data)).catch(() => {}), [api]);
  useEffect(() => { load(); }, [load]);
  const rows = data.requests.filter(r => filter === 'all' || (filter === 'open' ? ['pending', 'pending_coworker'].includes(r.status) : r.status === filter));
  return (
    <div className="space-y-6" data-testid="shift-trade-tab">
      <div>
        <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">Shift Trade</h1>
        <p className="text-muted-foreground mt-1">Members request a trade under Personnel › Shift Trade (or from their profile); the coworker accepts, then a Lieutenant or above approves here.</p>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="flex flex-wrap items-center justify-between gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><span className="flex items-center gap-2"><ArrowRightLeft className="h-5 w-5 text-sky-400" /> Trade requests</span>
          <span className="flex gap-1 text-xs">{[['open', 'Open'], ['approved', 'Approved'], ['denied', 'Denied'], ['all', 'All']].map(([k, l]) => <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full px-2.5 py-0.5 uppercase tracking-wide ${filter === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`} data-testid={`trade-filter-${k}`}>{l}</button>)}</span></CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">Grouped by the shift of the member who is off (the work day being covered).</p>
          <ShiftGroups rows={rows} shiftOf={(r) => r.requester_shift} testid={`trade-shifts-${filter}`} emptyText={`No ${filter === 'all' ? '' : filter} trade requests`} render={r => (
            <div key={r.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background/60 p-3" data-testid={`request-row-${r.id}`}>
              <div>
                <div className="font-medium">{who(r.requester_rank, r.requester_name)} ⇄ {who(r.partner_rank, r.partner_name)}{r.partner_shift && r.partner_shift !== r.requester_shift ? <span className="ml-1 text-xs text-muted-foreground">({r.partner_shift} Shift)</span> : null} <StatusBadge status={r.status} /></div>
                <p className="text-sm text-muted-foreground">{describe(r)}{r.notes ? ` — “${r.notes}”` : ''}</p>
                <p className="text-xs text-muted-foreground">Requested {fmtDate(r.created_at?.slice(0, 10))}{r.partner_accepted_at ? ` · accepted by ${r.partner_name} ${fmtDate(r.partner_accepted_at.slice(0, 10))}` : ''}{r.decided_by ? ` · ${r.status} by ${r.decided_by}` : ''}{r.decision_note ? ` — “${r.decision_note}”` : ''}</p>
              </div>
              <DecisionButtons r={r} api={api} canDecide={data.can_approve_trades} onDone={load} />
            </div>
          )} />
        </CardContent>
      </Card>
      <PaybackTable />
      {['admin', 'battalion_chief'].includes(user?.role) && <ApproversPanel />}
    </div>
  );
};

// BC/Admin: which lieutenants & captains may approve benefit time (approved to ride up as BC).
const ApproversPanel = () => {
  const { api } = useAuth();
  const [rows, setRows] = useState([]);
  const load = useCallback(() => api.get('/requests/approvers').then(r => setRows(r.data)).catch(() => {}), [api]);
  useEffect(() => { load(); }, [load]);
  const toggle = async (u, v) => { try { await api.put(`/requests/approvers/${u.id}`, { can_approve_leave: v }); toast.success(`${u.name} ${v ? 'may now' : 'can no longer'} approve benefit time`); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } };
  return (
    <Card data-testid="approvers-panel">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><ShieldCheck className="h-5 w-5 text-emerald-400" /> Benefit-time approvers (ride-up officers)</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">Battalion Chiefs always approve vacation, holiday and sick requests. Turn on any Lieutenant or Captain approved to ride up as BC so they can approve too. All officers can approve shift trades.</p>
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No lieutenant or captain logins yet.</p>}
        <ul className="divide-y divide-border/60">{rows.map(u => <li key={u.id} className="flex items-center justify-between py-2 text-sm"><span>{u.name} <span className="text-xs text-muted-foreground">· {u.rank}</span></span><Switch checked={u.can_approve_leave} onCheckedChange={(v) => toggle(u, v)} data-testid={`approver-switch-${u.id}`} /></li>)}</ul>
      </CardContent>
    </Card>
  );
};
