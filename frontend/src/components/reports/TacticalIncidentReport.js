import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Printer, Flame, Clock, Users, ClipboardCheck, Siren, CheckCircle2, Radio, FileText } from 'lucide-react';
import { fmtClock, fmtClockSec, elapsedSec, fmtElapsed } from '../tactical/tacticalUtils';
import { BRUSH_CHECKLIST, BRIEFING } from '../tactical/BrushPanel';
import { HazmatReport } from './HazmatReport';
import { MvcReport } from './MvcReport';
import { ExtricationTimesReport } from './ExtricationTimesReport';

// ICS forms filled on this incident (+ shared forms tagged to it) — each opens the filled FEMA / NIMS PDF
const IcsFormsList = ({ incidentId }) => {
  const { api } = useAuth();
  const [forms, setForms] = useState([]);
  const [shared, setShared] = useState([]);
  useEffect(() => {
    api.get(`/tactical/incidents/${incidentId}/ics-forms`).then(r => setForms(r.data)).catch(() => setForms([]));
    api.get(`/tactical/incidents/${incidentId}/shared-ics-forms`).then(r => setShared(r.data)).catch(() => setShared([]));
  }, [api, incidentId]);
  const open = async (path) => {
    const r = await api.get(path, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  if (!forms.length && !shared.length) return null;
  return (
    <Section title="ICS Forms" icon={FileText} testid="aar-ics-forms">
      <ul className="grid sm:grid-cols-2 gap-1 text-sm">
        {forms.map(f => <li key={f.code}><button type="button" onClick={() => open(`/tactical/incidents/${incidentId}/ics-forms/${f.code}/filled.pdf`)} className="text-left hover:underline print:no-underline" data-testid={`aar-ics-${f.code}`}>ICS {f.code}</button> <span className="text-muted-foreground print:text-black">— {f.filled} fields · {f.updated_by} · {fmtClock(f.updated_at)}</span></li>)}
        {shared.map(d => <li key={d.id}><button type="button" onClick={() => open(`/tactical/shared-ics-forms/${d.id}/filled.pdf`)} className="text-left hover:underline print:no-underline" data-testid={`aar-ics-shared-${d.id}`}>ICS {d.code}</button> <span className="text-muted-foreground print:text-black">— shared by {d.created_by} · {d.filled} fields · {d.updated_by} · {fmtClock(d.updated_at)}{d.locked ? ' · locked' : ''}</span></li>)}
      </ul>
    </Section>
  );
};

const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }) : '';
const inRange = (i, start, end) => (!start || i.created_at.slice(0, 10) >= start) && (!end || i.created_at.slice(0, 10) <= end);

const Section = ({ title, icon: Icon, children, testid }) => (
  <section className="space-y-2 break-inside-avoid" data-testid={testid}>
    <h3 className="font-heading text-xl uppercase tracking-wide flex items-center gap-2 border-b border-zinc-700 pb-1 print:border-black"><Icon className="h-5 w-5 print:hidden" /> {title}</h3>
    {children}
  </section>
);

// After-action record for one closed (or active) incident — printable.
const AfterActionReport = ({ inc }) => {
  const total = inc.started_at ? elapsedSec(inc.started_at, inc.ended_at || undefined) : 0;
  const gname = Object.fromEntries((inc.groups || []).map(g => [g.id, g.name]));
  const onScene = (inc.units || []).filter(u => u.status !== 'available');
  const channels = [...(inc.tactical_channel ? [['Tactical', inc.tactical_channel]] : []), ...(inc.groups || []).filter(g => g.channel).map(g => [g.name, g.channel])];
  return (
    <div className="space-y-6 print:text-black" id="aar-print" data-testid="aar-report">
      <header className="space-y-1">
        <p className="text-[11px] uppercase tracking-[0.2em] text-red-500 font-semibold">After-Action Report · Incident #{inc.number}</p>
        <h2 className="font-heading text-3xl md:text-4xl uppercase tracking-wide">{inc.address || 'Unnamed incident'}</h2>
        <p className="text-sm text-muted-foreground print:text-black">{inc.incident_type} · Alarm {inc.alarm_level} · {fmtDate(inc.created_at)} · {inc.shift} shift · IC {inc.ic_name}{inc.command_unit ? ` · ${inc.command_unit.name} in command` : ''}{inc.latitude != null ? ` · ${inc.latitude.toFixed(5)}, ${inc.longitude.toFixed(5)}` : ''}</p>
        {channels.length > 0 && (
          <p className="text-sm print:text-black" data-testid="aar-channels">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black mr-2">Radio</span>
            {channels.map(([label, ch]) => <span key={label} className="mr-3 inline-flex items-center gap-1"><Radio className="h-3.5 w-3.5 text-sky-400 print:text-black" /><span className="text-muted-foreground print:text-black">{label}:</span> <span className="font-semibold">{ch}</span></span>)}
          </p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
          {[['Board opened', fmtClock(inc.created_at)], ['Timer started', fmtClock(inc.started_at)], ['Tapped out', inc.tapped_out_at ? fmtClock(inc.tapped_out_at) : '—'], ['Command terminated', inc.ended_at ? fmtClock(inc.ended_at) : 'active'], ['Total time', inc.started_at ? fmtElapsed(total) : '—']].map(([k, v]) => (
            <div key={k} className="rounded-md border border-zinc-700 px-3 py-2 print:border-black"><p className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">{k}</p><p className="font-heading text-xl tabular-nums">{v}</p></div>
          ))}
        </div>
        {inc.strategy_history?.length > 0 && <p className="text-sm">Strategy: {inc.strategy_history.map(h => `${h.to.toUpperCase()} @ ${fmtClock(h.at)}`).join(' → ')}</p>}
      </header>

      <Section title="Benchmarks" icon={CheckCircle2} testid="aar-benchmarks">
        {inc.benchmarks?.length ? <ul className="grid sm:grid-cols-2 gap-1 text-sm">{[...inc.benchmarks].sort((a, b) => a.at.localeCompare(b.at)).map(b => <li key={b.key} className="tabular-nums">{fmtClock(b.at)} — {b.label} <span className="text-muted-foreground print:text-black">({b.by})</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No benchmarks stamped.</p>}
      </Section>

      {inc.hazmat && <HazmatReport inc={inc} Section={Section} />}
      {inc.mvc && <MvcReport inc={inc} Section={Section} />}

      {inc.weather?.weather_log?.length > 0 && (
        <Section title="Weather on scene" icon={Flame} testid="aar-weather">
          <table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground print:text-black"><th className="font-normal pr-2">Time</th><th className="font-normal pr-2">Temp</th><th className="font-normal pr-2">RH</th><th className="font-normal pr-2">Winds</th><th className="font-normal">Conditions / change</th></tr></thead>
            <tbody>{inc.weather.weather_log.map(w => <tr key={w.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2 tabular-nums">{fmtClock(w.at)}</td><td className="pr-2">{w.temp || '—'}</td><td className="pr-2">{w.rh || '—'}</td><td className="pr-2">{w.wind || '—'}</td><td>{w.change || w.condition || '—'}</td></tr>)}</tbody></table>
        </Section>
      )}

      {inc.brush && (
        <Section title="Wildland checklist, weather & briefing" icon={Flame} testid="aar-brush">
          <ul className="grid sm:grid-cols-2 gap-1 text-sm">{BRUSH_CHECKLIST.map(([k, label]) => { const c = inc.brush.checklist?.[k]; return <li key={k} className={c ? '' : 'text-muted-foreground print:text-black'}>{c ? '☑' : '☐'} {label}{c ? <span className="tabular-nums text-muted-foreground print:text-black"> — {fmtClock(c.at)} ({c.by})</span> : ''}</li>; })}</ul>
          {inc.brush.weather_log?.length > 0 && (
            <table className="w-full text-sm mt-2"><thead><tr className="text-left text-muted-foreground print:text-black"><th className="font-normal pr-2">Time</th><th className="font-normal pr-2">Temp</th><th className="font-normal pr-2">RH</th><th className="font-normal pr-2">Winds</th><th className="font-normal">Upcoming change</th></tr></thead>
              <tbody>{inc.brush.weather_log.map(w => <tr key={w.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2 tabular-nums">{fmtClock(w.at)}</td><td className="pr-2">{w.temp || '—'}</td><td className="pr-2">{w.rh || '—'}</td><td className="pr-2">{w.wind || '—'}</td><td>{w.change || '—'}</td></tr>)}</tbody></table>
          )}
          {BRIEFING.some(([k]) => inc.brush.briefing?.[k]) && (
            <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-sm mt-2">{BRIEFING.filter(([k]) => inc.brush.briefing?.[k]).map(([k, label]) => <div key={k}><dt className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">{label}</dt><dd className="whitespace-pre-wrap">{inc.brush.briefing[k]}</dd></div>)}</dl>
          )}
        </Section>
      )}

      <IcsFormsList incidentId={inc.id} />

      <Section title="Units & Crews" icon={Users} testid="aar-units">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground print:text-black"><th className="py-1">Unit</th><th>Crew</th><th>Last assignment</th><th>Arrived</th><th>Status</th></tr></thead>
          <tbody>{onScene.map(u => <tr key={u.id} className="border-t border-zinc-800 print:border-gray-300"><td className="py-1 font-heading uppercase">{u.agency ? `${u.agency} ` : ''}{u.name}{inc.command_unit?.unit_id === u.id ? ' ★' : ''}</td><td>{u.crew?.length ? u.crew.map(c => `${c.rank ? c.rank + ' ' : ''}${c.name}`).join(', ') : `${u.crew_count} crew`}</td><td>{gname[u.group_id] || (u.status === 'released' ? '—' : 'on scene')}</td><td className="tabular-nums">{fmtClock(u.arrived_at)}</td><td className="capitalize">{u.status}</td></tr>)}</tbody>
        </table>
        {onScene.length === 0 && <p className="text-sm text-muted-foreground">No units were placed on the board.</p>}
      </Section>

      <Section title="PAR History" icon={ClipboardCheck} testid="aar-par">
        {inc.par_runs?.filter(r => r.completed_at).length ? inc.par_runs.filter(r => r.completed_at).map(r => (
          <p key={r.id} className={`text-sm ${r.result === 'missed' ? 'text-red-400 print:text-black font-semibold' : ''}`}>{fmtClock(r.completed_at)} — {r.units.length - (r.missed || []).length}/{r.units.length} accounted{r.missed?.length ? ` · MISSING: ${r.missed.join(', ')}` : ''} · {r.started_by}</p>
        )) : <p className="text-sm text-muted-foreground">No PAR completed.</p>}
      </Section>

      {(inc.mayday_history?.length > 0 || inc.mayday?.active) && (
        <Section title="Mayday" icon={Siren} testid="aar-mayday">
          {[...(inc.mayday_history || []), ...(inc.mayday?.active ? [inc.mayday] : [])].map((m, i) => (
            <p key={i} className="text-sm">{fmtClock(m.declared_at)} — {m.unit_name || 'unit not identified'}{m.member ? ` (${m.member})` : ''}{m.last_group ? ` · last assignment ${m.last_group}` : ''}{m.notes ? ` · ${m.notes}` : ''} → {m.cleared_at ? `cleared ${fmtClock(m.cleared_at)}${m.resolution ? ` — ${m.resolution}` : ''}` : 'ACTIVE'}</p>
          ))}
        </Section>
      )}

      <Section title="Timeline" icon={Clock} testid="aar-timeline">
        <ol className="space-y-0.5 text-sm">{(inc.timeline || []).map(e => <li key={e.id} className="grid grid-cols-[90px_1fr] gap-2"><span className="tabular-nums text-muted-foreground print:text-black">{fmtClockSec(e.at)}</span><span className={e.type === 'mayday' || e.type === 'tapout' ? 'font-semibold' : ''}>{e.text} <span className="text-muted-foreground print:text-black">— {e.by}</span></span></li>)}</ol>
      </Section>
    </div>
  );
};

// Reports → Incident History: closed tactical worksheets in the date range, with printable AAR.
export const TacticalIncidentReport = ({ startDate, endDate }) => {
  const { api } = useAuth();
  const [list, setList] = useState([]);
  const [sel, setSel] = useState(null);
  const [inc, setInc] = useState(null);
  useEffect(() => { api.get('/tactical/incidents', { params: { limit: 200 } }).then(r => setList(r.data.filter(i => inRange(i, startDate, endDate)))).catch(() => setList([])); }, [api, startDate, endDate]);
  useEffect(() => { if (!sel) { setInc(null); return; } api.get(`/tactical/incidents/${sel}`).then(r => setInc(r.data)).catch(() => setInc(null)); }, [api, sel]);
  return (
    <div className="space-y-4" data-testid="tactical-incident-report">
      <ExtricationTimesReport startDate={startDate} endDate={endDate} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <aside className="space-y-2 print:hidden">
        <p className="text-xs text-muted-foreground">{list.length} incident{list.length === 1 ? '' : 's'} in range</p>
        {list.map(i => (
          <button key={i.id} type="button" onClick={() => setSel(i.id)} data-testid={`history-row-${i.id}`}
            className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${sel === i.id ? 'border-red-500 bg-red-500/10' : 'border-zinc-800 hover:border-zinc-600'}`}>
            <p className="font-heading uppercase tracking-wide truncate flex items-center gap-2"><Flame className="h-3.5 w-3.5 text-red-500" /> {i.address || 'Unnamed incident'}</p>
            <p className="text-[11px] text-muted-foreground">#{i.number} · {fmtDate(i.created_at)} · {fmtClock(i.created_at)}{i.ended_at ? `–${fmtClock(i.ended_at)}` : ' · active'} · {i.units_on_scene} units</p>
          </button>
        ))}
        {list.length === 0 && <p className="text-sm text-muted-foreground">No tactical worksheets in this date range.</p>}
      </aside>
      <div>
        {inc ? (
          <>
            <div className="flex justify-end mb-3 print:hidden"><Button onClick={() => window.print()} data-testid="aar-print-btn"><Printer className="h-4 w-4 mr-2" /> Print / Save PDF</Button></div>
            <AfterActionReport inc={inc} />
          </>
        ) : <p className="text-sm text-muted-foreground py-12 text-center">Select an incident to view its after-action report.</p>}
      </div>
      </div>
    </div>
  );
};
