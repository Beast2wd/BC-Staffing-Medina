import { useEffect, useState, useCallback } from 'react';
import { Inbox, AlertTriangle, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { useAuth } from '../../context/AuthContext';
import { DecisionButtons, StatusBadge, ShiftGroups, SHIFT_STYLE, describe, fmtDate, who } from './RequestBits';

// Pending (and recently decided) member requests for one leave type — shown above the officer's records table.
export const LeaveRequestsPanel = ({ leaveType, onChanged }) => {
  const { api } = useAuth();
  const [data, setData] = useState({ requests: [], can_approve_leave: false });
  const load = useCallback(() => api.get('/requests', { params: { type: 'leave' } }).then(r => setData(r.data)).catch(() => {}), [api]);
  useEffect(() => { load(); }, [load]);
  const rows = data.requests.filter(r => r.leave_type === leaveType);
  const pending = rows.filter(r => r.status === 'pending');
  const recent = rows.filter(r => r.status !== 'pending').slice(0, 8);
  return (
    <Card className="mb-6 border-amber-500/40" data-testid={`leave-requests-${leaveType}`}>
      <CardHeader className="pb-2"><CardTitle className="flex flex-wrap items-center justify-between gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><span className="flex items-center gap-2"><Inbox className="h-5 w-5 text-amber-400" /> {leaveType} requests from members <span className="ml-1 rounded-full bg-amber-500 px-2 text-xs text-black" data-testid={`leave-requests-count-${leaveType}`}>{pending.length}</span></span>
        <Link to="/battalion-chief/leave-calendar" className="inline-flex items-center gap-1 text-xs normal-case tracking-normal text-primary underline" data-testid="open-request-calendar"><CalendarDays className="h-3.5 w-3.5" /> Request calendar</Link></CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {!data.can_approve_leave && <p className="text-xs text-muted-foreground" data-testid="leave-requests-restricted">Benefit-time approval is limited to Battalion Chiefs and officers approved to ride up as BC. You can view requests here.</p>}
        <ShiftGroups rows={pending} testid={`leave-requests-shifts-${leaveType}`} emptyText={`No pending ${leaveType} requests`} render={r => (
          <div key={r.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background/60 p-3" data-testid={`request-row-${r.id}`}>
            <div><p className="font-medium">{who(r.requester_rank, r.requester_name)} <span className="text-xs text-muted-foreground">· asked {fmtDate(r.created_at?.slice(0, 10))}</span></p><p className="text-sm text-muted-foreground">{describe(r)}{r.notes ? ` — “${r.notes}”` : ''}</p>
              <p className={`mt-1 inline-flex flex-wrap items-center gap-1 text-xs ${r.over_max ? 'font-semibold text-red-400' : 'text-muted-foreground'}`} data-testid={`request-staffing-${r.id}`} data-over-max={r.over_max ? 'true' : 'false'}>
                {r.over_max && <AlertTriangle className="h-3.5 w-3.5" />}{fmtDate(r.start_date)}: {r.off_count} already off{r.pending_count ? ` · ${r.pending_count} more pending` : ''}{r.max_off ? ` · max ${r.max_off}` : ''}{r.over_max ? ' — AT / OVER MAX' : ''}
                <Link to={`/battalion-chief/leave-calendar?month=${r.start_date.slice(0, 7)}${r.shift ? `&shift=${r.shift}` : ''}`} className="ml-1 underline" data-testid={`request-calendar-link-${r.id}`}>calendar</Link>
              </p>
            </div>
            <DecisionButtons r={r} api={api} canDecide={data.can_approve_leave} onDone={() => { load(); onChanged?.(); }} />
          </div>
        )} />
        {recent.length > 0 && (
          <details className="pt-1 text-sm"><summary className="cursor-pointer text-xs uppercase tracking-wide text-muted-foreground">Recently decided ({recent.length})</summary>
            <ul className="mt-2 space-y-1.5">{recent.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 px-2 py-1.5" data-testid={`request-row-${r.id}`}><span><span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${(SHIFT_STYLE[r.shift] || SHIFT_STYLE['?']).dot}`} />{r.shift ? `${r.shift} · ` : ''}{who(r.requester_rank, r.requester_name)} · {describe(r)}</span><span className="flex items-center gap-2"><StatusBadge status={r.status} />{r.decided_by && <span className="text-xs text-muted-foreground">by {r.decided_by}</span>}<DecisionButtons r={r} api={api} canDecide={data.can_approve_leave} onDone={() => { load(); onChanged?.(); }} /></span></li>)}</ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
};
