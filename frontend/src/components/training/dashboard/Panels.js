import { AlertTriangle, Award, BookOpen, Clock, Flame, HeartPulse, ShieldCheck, Users } from 'lucide-react';
import { formatDisplayDate } from '../../../utils/dateUtils';
import { Panel, Ring } from './Charts';

const Kpi = ({ icon: Icon, label, value, sub, tone = 'red', i }) => (
  <div className="dash-rise rounded-2xl border bg-card/60 p-4" style={{ animationDelay: `${i * 60}ms` }} data-testid={`dash-kpi-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
    <div className="flex items-center justify-between"><p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <Icon className={`h-4 w-4 ${tone === 'sky' ? 'text-sky-400' : tone === 'amber' ? 'text-amber-400' : tone === 'green' ? 'text-emerald-400' : 'text-red-400'}`} /></div>
    <p className="mt-2 font-heading text-3xl font-bold tabular-nums">{value}</p>
    {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
  </div>
);

export const KpiStrip = ({ d, personal }) => {
  const k = d.kpis;
  const items = [
    [Clock, personal ? 'My hours' : 'Total hours', k.total_hours, personal ? `${k.classes} class${k.classes === 1 ? "" : "es"}` : `${k.avg_per_member} h per member`],
    [Flame, 'Fire hours', k.fire_hours, null],
    [HeartPulse, 'EMS hours', k.ems_hours, null, 'sky'],
    [ShieldCheck, personal ? 'ISO on pace' : 'Members on ISO pace', `${k.iso_on_pace_pct}%`, d.pace_enabled ? `Prorated to today` : 'Full-year targets', 'green'],
    [Award, 'Certs expiring', k.certs_expiring, k.certs_expired ? `${k.certs_expired} expired` : 'next 90 days', 'amber'],
    ...(personal ? [] : [[Users, 'Classes logged', k.classes, `${k.members} members`]]),
  ];
  return <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${personal ? 'xl:grid-cols-5' : 'xl:grid-cols-6'}`}>{items.map(([icon, l, v, s, t], i) => <Kpi key={l} icon={icon} label={l} value={v} sub={s} tone={t} i={i} />)}</div>;
};

export const IsoPanel = ({ d, personal }) => (
  <Panel title="ISO compliance" hint={d.pace_enabled ? `On pace = hours expected by today (${Math.round(d.pace_fraction * 100)}% of the year)` : 'Measured against the full-year target'} testId="dash-iso">
    {!d.iso.length ? <p className="py-6 text-center text-xs text-muted-foreground">No ISO targets apply</p> : (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {d.iso.map(r => <Ring key={r.key} pct={personal ? Math.round(Math.min(100, (r.hours / Math.max(r.expected, 0.01)) * 100)) : r.pct} label={r.label.replace(' (drill ground)', '')} testId={`dash-ring-${r.key}`}
          sub={personal ? `${r.hours} / ${d.pace_enabled ? r.expected : r.target} h ${d.pace_enabled ? 'expected by today' : 'yearly target'}` : `${r.on_pace}/${r.members} on pace · avg ${r.avg_hours} h`} />)}
      </div>)}
    {!personal && d.behind.length > 0 && (
      <div className="mt-5 border-t pt-4" data-testid="dash-behind">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400"><AlertTriangle className="h-3.5 w-3.5" />Furthest behind</p>
        <div className="grid gap-1.5 sm:grid-cols-2">{d.behind.map(b => (
          <div key={b.personnel_id} className="flex items-center justify-between rounded-md bg-muted/30 px-3 py-1.5 text-sm" data-testid={`dash-behind-${b.personnel_id}`}>
            <span className="truncate">{b.name}<span className="text-xs text-muted-foreground"> · {b.category.replace(' (drill ground)', '')}</span></span>
            <span className="shrink-0 font-semibold tabular-nums text-amber-400">−{b.behind_hours} h</span></div>))}</div>
      </div>)}
  </Panel>
);

export const ActivityPanel = ({ d }) => (
  <Panel title="Recent activity" hint="Latest classes and most-trained topics" testId="dash-activity">
    {!d.recent.length ? <p className="py-6 text-center text-xs text-muted-foreground">No classes logged this year</p> : (
      <div className="space-y-2">{d.recent.map(s => (
        <div key={s.id} className="flex items-center gap-3" data-testid={`dash-recent-${s.id}`}>
          <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">{formatDisplayDate(s.date).slice(0, 5)}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{s.topic}</span><span className="block truncate text-[11px] text-muted-foreground">{s.category}{s.instructor ? ` · ${s.instructor}` : ''}</span></span>
          <span className="shrink-0 text-xs text-muted-foreground">{s.attendees} × {s.hours} h</span></div>))}</div>)}
    {d.top_topics.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5 border-t pt-4" data-testid="dash-top-topics">
      <BookOpen className="mr-1 h-4 w-4 text-muted-foreground" />{d.top_topics.map(t => <span key={t.topic} className="rounded-full bg-red-500/10 px-2.5 py-0.5 text-xs text-red-300">{t.topic} · {t.member_hours} h</span>)}</div>}
  </Panel>
);

export const ExpiringPanel = ({ d, showName }) => (
  <Panel title="Expiring certifications" hint="Next 90 days, overdue first" testId="dash-certs">
    {!d.certs.length ? <p className="py-6 text-center text-xs text-muted-foreground" data-testid="dash-certs-empty">Nothing expiring in the next 90 days</p> : (
      <div className="space-y-1.5">{d.certs.map(c => (
        <div key={c.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/30 px-3 py-1.5 text-sm" data-testid={`dash-cert-${c.id}`}>
          <span className="min-w-0 truncate">{c.name}{showName && <span className="text-xs text-muted-foreground"> · {c.personnel_name}</span>}</span>
          <span className={`shrink-0 text-xs font-semibold ${c.status === 'expired' ? 'text-red-400' : 'text-amber-400'}`}>{c.days_left < 0 ? `Expired ${-c.days_left} d ago` : c.days_left === 0 ? 'Today' : `${c.days_left} d`}</span></div>))}</div>)}
  </Panel>
);
