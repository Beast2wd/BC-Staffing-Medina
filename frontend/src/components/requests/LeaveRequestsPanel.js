import { useEffect, useState, useCallback } from 'react';
import { Inbox, AlertTriangle, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { useAuth } from '../../context/AuthContext';
import { DecisionButtons, StatusBadge, ShiftGroups, LeaveTypeSwitch, describe, fmtDate, leaveDays, who } from './RequestBits';
import { RequestDocuments } from './RequestDocuments';
import { FmlaToggle, FmlaUsedToggle, PaySourceSwitch } from './SpecialLeaveControls';
import { MilitaryCounter } from '../profile/BenefitTime';

const FILTERS = [['pending', 'Pending'], ['approved', 'Approved'], ['denied', 'Denied'], ['all', 'All']];
const shortDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// One day of a leave request: checkbox (pending, officer may untick to approve only some days) + staffing count for that shift day
const DayChip = ({ r, d, checked, onToggle, editable }) => {
  const st = r.day_staffing?.[d];
  const status = r.status === 'reversed' && r.day_status?.[d] === 'approved' ? 'reversed' : r.day_status?.[d];
  const tone = status === 'approved' ? 'border-emerald-500/60 bg-emerald-500/10' : status === 'denied' ? 'border-red-500/60 bg-red-500/10 line-through opacity-70' : status === 'reversed' ? 'border-zinc-500/60 bg-zinc-500/10 opacity-70' : st?.over ? 'border-red-500/60 bg-red-500/10' : 'border-border bg-background/60';
  return (
    <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${tone} ${editable ? 'cursor-pointer' : ''}`} data-testid={`request-day-${r.id}-${d}`} data-day-status={status || (checked ? 'selected' : 'unselected')}>
      {editable && <input type="checkbox" className="h-3.5 w-3.5 rounded" checked={checked} onChange={onToggle} data-testid={`request-day-check-${r.id}-${d}`} />}
      <span className="font-medium">{shortDay(d)}</span>
      {st && <span className={st.over ? 'font-semibold text-red-400' : 'text-muted-foreground'}>{st.over && <AlertTriangle className="mr-0.5 inline h-3 w-3" />}{st.off} off{st.pending ? ` +${st.pending}` : ''}{r.max_off ? `/${r.max_off}` : ''}</span>}
      {status && <span className="uppercase text-[10px]">{status}</span>}
    </label>
  );
};

const RequestRow = ({ r, api, canDecide, onDone }) => {
  const days = leaveDays(r);
  const [picked, setPicked] = useState(days);
  const pending = r.status === 'pending';
  const toggle = (d) => setPicked(p => p.includes(d) ? p.filter(x => x !== d) : [...p, d].sort());
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/60 p-3" data-testid={`request-row-${r.id}`}>
      <div>
        <div className="flex flex-wrap items-center gap-2 font-medium">{who(r.requester_rank, r.requester_name)} <StatusBadge status={r.status} /><span className="text-xs font-normal text-muted-foreground">{r.on_behalf ? <>· <span className="rounded bg-amber-500/15 px-1 text-amber-300" data-testid={`entered-by-${r.id}`}>entered by {r.entered_by}</span> {fmtDate(r.created_at?.slice(0, 10))}</> : `· asked ${fmtDate(r.created_at?.slice(0, 10))}`}{r.decided_by ? ` · ${r.status} by ${r.decided_by}` : ''}</span></div>
        <p className="text-sm text-muted-foreground">{describe(r)}{r.relationship ? ` · ${r.relationship}, service ${r.service_date}` : ''}{r.orders_note ? ` · orders: ${r.orders_note}` : ''}{r.notes ? ` — “${r.notes}”` : ''}{r.decision_note ? ` · officer: “${r.decision_note}”` : ''}</p>
        {r.military_counter && <p className="mt-0.5" data-testid={`request-military-counter-${r.id}`}><MilitaryCounter m={r.military_counter} compact /></p>}
        <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid={`request-days-${r.id}`}>
          {days.map(d => <DayChip key={d} r={r} d={d} checked={picked.includes(d)} onToggle={() => toggle(d)} editable={pending && canDecide} />)}
          <Link to={`/battalion-chief/leave-calendar?month=${days[0].slice(0, 7)}${r.shift ? `&shift=${r.shift}` : ''}`} className="self-center text-xs underline" data-testid={`request-calendar-link-${r.id}`}>calendar</Link>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2"><FmlaUsedToggle r={r} api={api} canEdit={canDecide} onDone={onDone} /><FmlaToggle r={r} api={api} canEdit={canDecide} onDone={onDone} /><PaySourceSwitch r={r} api={api} canEdit={canDecide} onDone={onDone} /><RequestDocuments r={r} api={api} canEdit={canDecide} onDone={onDone} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <DecisionButtons r={r} api={api} canDecide={canDecide} days={pending && days.length > 1 ? picked : null} onDone={onDone} />
        {canDecide && ['pending', 'approved'].includes(r.status) && ['vacation', 'holiday', 'sick'].includes(r.leave_type) && <span className="flex items-center gap-1 text-xs text-muted-foreground">Type <LeaveTypeSwitch r={r} api={api} canSwitch onDone={onDone} /></span>}
        {r.type_changed_from && <span className="text-[11px] text-muted-foreground" data-testid={`request-type-changed-${r.id}`}>switched from {r.type_changed_from} by {r.type_changed_by}</span>}
      </div>
    </div>
  );
};

// Member requests for one leave type, split by shift with Pending · Approved · Denied · All tabs.
export const LeaveRequestsPanel = ({ leaveType, onChanged }) => {
  const { api } = useAuth();
  const [data, setData] = useState({ requests: [], can_approve_leave: false });
  const [filter, setFilter] = useState('pending');
  const load = useCallback(() => api.get('/requests', { params: { type: 'leave' } }).then(r => setData(r.data)).catch(() => {}), [api]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { window.addEventListener('leave-records-changed', load); return () => window.removeEventListener('leave-records-changed', load); }, [load]);
  const types = leaveType === 'other' ? ['bereavement', 'military', 'maternity', 'training'] : [leaveType];
  const rows = data.requests.filter(r => types.includes(r.leave_type));
  const counts = { pending: rows.filter(r => r.status === 'pending').length, approved: rows.filter(r => r.status === 'approved').length, denied: rows.filter(r => r.status === 'denied').length, all: rows.length };
  const shown = (filter === 'all' ? rows : rows.filter(r => r.status === filter)).slice(0, filter === 'pending' ? 500 : 60);
  const done = () => { load(); onChanged?.(); };
  return (
    <Card className="mb-6 border-amber-500/40" data-testid={`leave-requests-${leaveType}`}>
      <CardHeader className="pb-2"><CardTitle className="flex flex-wrap items-center justify-between gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><span className="flex items-center gap-2"><Inbox className="h-5 w-5 text-amber-400" /> {leaveType === 'other' ? 'special leave' : leaveType} requests from members <span className="ml-1 rounded-full bg-amber-500 px-2 text-xs text-black" data-testid={`leave-requests-count-${leaveType}`}>{counts.pending}</span></span>
        <Link to="/battalion-chief/leave-calendar" className="inline-flex items-center gap-1 text-xs normal-case tracking-normal text-primary underline" data-testid="open-request-calendar"><CalendarDays className="h-3.5 w-3.5" /> Request calendar</Link></CardTitle>
        {leaveType === 'other' && <p className="text-xs text-muted-foreground" data-testid="special-leave-hint">Bereavement · Military · Maternity · Training — not counted toward max off. Approved days show under Scheduled Other (−) on the daily worksheet (maternity marked FMLA? moves to FMLA (−)). Training is approved by the BC, Assistant Chief or Fire Chief.</p>}</CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5" data-testid={`leave-filter-${leaveType}`}>
          {FILTERS.map(([k, l]) => <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} className="h-7 text-xs" onClick={() => setFilter(k)} data-testid={`leave-filter-${leaveType}-${k}`}>{l} <span className="ml-1 opacity-70">{counts[k]}</span></Button>)}
        </div>
        {!data.can_approve_leave && <p className="text-xs text-muted-foreground" data-testid="leave-requests-restricted">Benefit-time approval is limited to Battalion Chiefs and officers approved to ride up as BC. You can view requests here.</p>}
        <ShiftGroups rows={shown} testid={`leave-requests-shifts-${leaveType}`} emptyText={`No ${filter === 'all' ? '' : filter} ${leaveType === 'other' ? 'special leave' : leaveType} requests`} render={r => <RequestRow key={`${r.id}-${r.status}`} r={r} api={api} canDecide={data.can_approve_leave} onDone={done} />} />
      </CardContent>
    </Card>
  );
};
