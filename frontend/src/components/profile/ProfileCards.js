import { Truck, MapPin, Building2, Award, CalendarClock, Clock, ArrowRightLeft } from 'lucide-react';
import { seatText } from '../../utils/ridingPositions';

const Row = ({ label, value, testid }) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
    <span className="text-muted-foreground">{label}</span><span className="text-right font-medium" data-testid={testid}>{value ?? '—'}</span>
  </div>
);

export const AssignmentCard = ({ assignment }) => {
  const { station, battalion, shift, today } = assignment;
  return (
    <div data-testid="profile-assignment">
      {today ? (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3" data-testid="profile-today">
          <Truck className="h-6 w-6 text-emerald-400" />
          <div><p className="font-heading text-lg uppercase tracking-wide">{today.apparatus}{today.position ? ` · ${seatText(today.position)}` : ''}</p><p className="text-xs text-muted-foreground">Riding today · Station {today.station_number} · {today.shift} Shift</p></div>
        </div>
      ) : <p className="mb-3 rounded-xl border border-border bg-background/60 p-3 text-sm text-muted-foreground" data-testid="profile-today-none">Not on an apparatus today.</p>}
      <Row label="Station" value={station ? `Station ${station.station_number}${station.name && station.name !== `Station ${station.station_number}` ? ` — ${station.name}` : ''}` : null} testid="profile-station" />
      <Row label="Address" value={station?.address} />
      <Row label="Shift" value={shift ? `${shift} Shift` : null} testid="profile-shift" />
      <Row label="Battalion" value={battalion ? (battalion.name || `Battalion ${battalion.battalion_number}`) : null} testid="profile-battalion" />
    </div>
  );
};

export const ServiceCard = ({ service }) => (
  <div data-testid="profile-service">
    <Row label="Hire date" value={service.hire_date} testid="profile-hire-date" />
    <Row label="Years of service" value={service.years_of_service != null ? `${service.years_of_service} yrs` : null} testid="profile-yos" />
    <Row label="Personnel type" value={service.personnel_type ? service.personnel_type[0].toUpperCase() + service.personnel_type.slice(1) : null} />
    <div className="pt-2">
      <p className="mb-1.5 text-xs uppercase tracking-wide text-muted-foreground">Certifications</p>
      {service.certifications.length ? <div className="flex flex-wrap gap-1.5" data-testid="profile-certs">{service.certifications.map(c => <span key={c} className="inline-flex items-center gap-1 rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-xs"><Award className="h-3 w-3 text-amber-400" />{c}</span>)}</div> : <p className="text-sm text-muted-foreground">None on file.</p>}
    </div>
  </div>
);

const fmt = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '';

export const UpcomingCard = ({ upcoming, onReopenTrade }) => {
  const items = [
    ...upcoming.leave.map(l => ({ id: l.id, when: l.start_date, icon: CalendarClock, color: 'text-emerald-400', title: `${l.leave_type?.[0]?.toUpperCase()}${l.leave_type?.slice(1)} leave`, sub: `${fmt(l.start_date)}${l.end_date !== l.start_date ? ` → ${fmt(l.end_date)}` : ''} · ${l.hours} hrs${l.status === 'pending' ? ' · PENDING' : ''}` })),
    ...upcoming.overtime.map(o => ({ id: o.id, when: o.date, icon: Clock, color: 'text-amber-400', title: `Overtime · ${o.hours} hrs`, sub: `${fmt(o.date)}${o.station_number ? ` · Station ${o.station_number}` : ''}` })),
    ...upcoming.fill_ins.map(f => ({ id: f.id, when: f.start_date, icon: MapPin, color: 'text-sky-400', title: `Fill-in at Station ${f.to_station_number}`, sub: `${fmt(f.start_date)}${f.end_date !== f.start_date ? ` → ${fmt(f.end_date)}` : ''} · ${f.reason}` })),
    ...(upcoming.trades || []).map(t => ({ id: t.id, when: t.date || '9999', icon: ArrowRightLeft, color: 'text-violet-400', title: t.i_work ? `Shift trade · you work for ${t.other}` : `Shift trade · ${t.other} works for you`, sub: `${t.date ? fmt(t.date) : 'Payback day TBD'}${t.approved_by ? ` · approved by ${t.approved_by}` : ''}`, edit: t.edit })),
  ].sort((a, b) => a.when.localeCompare(b.when));
  if (!items.length) return <p className="text-sm text-muted-foreground" data-testid="profile-upcoming-none">Nothing scheduled — no approved leave, overtime, fill-ins or shift trades coming up.</p>;
  return (
    <ul className="space-y-2" data-testid="profile-upcoming">
      {items.map(i => <li key={i.id} className="flex items-start gap-3 rounded-lg border border-border bg-background/60 p-2.5"><i.icon className={`mt-0.5 h-4 w-4 ${i.color}`} /><div className="flex-1"><p className="text-sm font-medium">{i.title}</p><p className="text-xs text-muted-foreground">{i.sub}</p></div>
        {i.edit && onReopenTrade && <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => onReopenTrade(i.edit)} data-testid={`reopen-trade-${i.edit.id}`}>Reopen</button>}</li>)}
    </ul>
  );
};

export const OvertimeCard = ({ overtime }) => (
  <div data-testid="profile-overtime">
    <div className="grid grid-cols-3 gap-2">
      {[['Hours this year', overtime.hours_this_year, 'profile-ot-hours'], ['OT shifts this year', overtime.shifts_this_year, 'profile-ot-shifts'], ['Lifetime hours', overtime.lifetime_hours, 'profile-ot-lifetime']].map(([l, v, t]) => (
        <div key={l} className="rounded-xl border border-border bg-background/60 p-3"><p className="font-heading text-3xl tabular-nums" data-testid={t}>{v}</p><p className="text-[11px] uppercase tracking-wide text-muted-foreground">{l}</p></div>
      ))}
    </div>
    <p className="mt-3 mb-1 text-xs uppercase tracking-wide text-muted-foreground">Recent overtime</p>
    {overtime.recent?.length ? (
      <ul className="divide-y divide-border/60 text-sm">{overtime.recent.map(o => <li key={o.id} className="flex items-center justify-between py-1.5"><span>{fmt(o.date)}{o.station_number ? ` · Station ${o.station_number}` : ''}</span><span className="tabular-nums font-medium">{o.hours} hrs</span></li>)}</ul>
    ) : <p className="text-sm text-muted-foreground">No overtime worked yet.</p>}
  </div>
);

export { Building2 };
