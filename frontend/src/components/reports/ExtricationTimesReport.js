import { useEffect, useState } from 'react';
import { Timer, ChevronDown, ChevronUp, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const STEPS = [['sizeup', 'Size-up'], ['stabilized', 'Stabilized'], ['access', 'Access'], ['disentangle', 'Disentangle'], ['extricated', 'Extricated'], ['control', 'Control']];
const fmt = (v) => v == null ? '—' : `${v} min`;
const tone = (v, target) => v == null || !target ? '' : v > target ? 'text-red-300' : v > target * 0.8 ? 'text-amber-300' : 'text-emerald-300';

const Stat = ({ label, value, sub, tone: t, testid }) => (
  <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2" data-testid={testid}>
    <p className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">{label}</p>
    <p className={`font-heading text-2xl leading-tight ${t || ''}`}>{value}</p>
    {sub && <p className="text-[11px] text-muted-foreground print:text-black">{sub}</p>}
  </div>
);

// Reports › Incident History → "Extrication times" (Golden 20): dispatch → each benchmark per MVC incident, per-patient trapped time, averages & longest.
export const ExtricationTimesReport = ({ startDate, endDate }) => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(true);
  useEffect(() => { api.get('/tactical/reports/extrication', { params: { start: startDate || undefined, end: endDate || undefined } }).then(r => setData(r.data)).catch(() => setData(null)); }, [api, startDate, endDate]);
  if (!data || !data.incidents.length) return null;
  const s = data.steps, p = data.patients;
  const legs = Object.entries(data.longest_leg_counts).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const legLabel = Object.fromEntries(STEPS);
  const pct = (v) => v == null ? '—' : `${Math.round(v)}%`;
  return (
    <section className="rounded-xl border border-sky-500/40 bg-sky-950/10 p-3 space-y-3 break-inside-avoid" data-testid="extrication-times-report">
      <button type="button" onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-2 text-left" data-testid="extrication-times-toggle">
        <Timer className="h-5 w-5 text-sky-400" />
        <h2 className="font-heading text-base uppercase tracking-wide md:text-lg">Extrication times — Golden 20</h2>
        <span className="text-xs text-muted-foreground">{data.incidents.length} MVC incident{data.incidents.length === 1 ? '' : 's'} in range</span>
        <span className="ml-auto print:hidden">{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>
      </button>
      {open && (
        <>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="extrication-stats">
            <Stat label="Disentangle avg" value={fmt(s.disentangle.avg)} sub={`target < 20 · longest ${fmt(s.disentangle.max)}`} tone={tone(s.disentangle.avg, 20)} testid="ext-stat-disentangle" />
            <Stat label="Within 20 min" value={pct(s.disentangle.within_target)} sub={`${s.disentangle.n} incident${s.disentangle.n === 1 ? '' : 's'} stamped`} tone={s.disentangle.within_target == null ? '' : s.disentangle.within_target >= 80 ? 'text-emerald-300' : 'text-amber-300'} testid="ext-stat-within20" />
            <Stat label="Stabilized avg" value={fmt(s.stabilized.avg)} sub={`target < 5 · longest ${fmt(s.stabilized.max)}`} tone={tone(s.stabilized.avg, 5)} testid="ext-stat-stabilized" />
            <Stat label="Access avg" value={fmt(s.access.avg)} sub={`target < 5 · longest ${fmt(s.access.max)}`} tone={tone(s.access.avg, 5)} testid="ext-stat-access" />
            <Stat label="Patients trapped" value={p.n ? fmt(p.avg_trapped) : '—'} sub={p.n ? `${p.n} entrapped · longest ${fmt(p.max_trapped)} · ${pct(p.within_20)} within 20` : 'no entrapment clocks closed'} tone={tone(p.avg_trapped, 20)} testid="ext-stat-patients" />
            <Stat label="Slowest leg" value={legs.length ? legLabel[legs[0][0]] : '—'} sub={legs.length ? `longest in ${legs[0][1]} of ${data.stamped_incidents} stamped · train here` : ''} tone="text-sky-300" testid="ext-stat-slowest" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="extrication-table">
              <thead><tr className="text-left text-muted-foreground print:text-black"><th className="pr-2 font-normal">Incident</th>{STEPS.map(([k, l]) => <th key={k} className="pr-2 font-normal">{l}</th>)}<th className="pr-2 font-normal">Veh</th><th className="pr-2 font-normal">Patients</th><th className="font-normal">Trapped time</th></tr></thead>
              <tbody>
                {data.incidents.map(r => (
                  <tr key={r.id} className="border-t border-zinc-800 print:border-black" data-testid={`ext-row-${r.id}`}>
                    <td className="pr-2 py-1"><span className="font-medium">#{r.number}</span> <span className="text-muted-foreground">{r.date} · {r.address || '—'}</span>{r.override && <span className="ml-1 rounded bg-red-900/60 px-1 text-[10px] uppercase text-red-200">override</span>}</td>
                    {STEPS.map(([k]) => { const tgt = s[k].target; return <td key={k} className={`pr-2 tabular-nums ${tone(r.steps[k], tgt)}`}>{fmt(r.steps[k])}</td>; })}
                    <td className="pr-2">{r.vehicles}{r.ev && <Zap className="ml-0.5 inline h-3 w-3 text-orange-400" />}</td>
                    <td className="pr-2">{r.patients.length}{r.entrapped ? ` (${r.entrapped} trapped)` : ''}</td>
                    <td className="tabular-nums">{r.patients.filter(x => x.trapped_min != null).map(x => <span key={x.label} className={`mr-1.5 ${tone(x.trapped_min, 20)}`}>{x.label} {x.trapped_min}m</span>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-foreground print:text-black">Times are minutes from the incident clock (dispatch / board start) to each benchmark stamp. Trapped time runs from "Entrapped" to "Extricated" per patient. Red = past target, amber = within 20 % of it.</p>
        </>
      )}
    </section>
  );
};
