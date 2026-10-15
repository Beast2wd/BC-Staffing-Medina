import { CheckCircle2, Circle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { fmtClock } from './tacticalUtils';

export const BENCHMARKS = [
  ['360', '360° Complete', []], ['supply', 'Water Supply Established', ['water supply', 'supply']], ['water', 'Water on Fire', ['fire attack', 'attack']],
  ['primary', 'Primary All Clear', ['search']], ['secondary', 'Secondary All Clear', ['search']], ['control', 'Under Control', ['fire attack', 'attack']],
  ['utilities', 'Utilities Secured', ['utilit']], ['loss', 'Loss Stopped', ['salvage', 'loss', 'overhaul']],
];

export const BRUSH_BENCHMARKS = [
  ['recon', 'Recon Done', []], ['life', 'Life Safety Addressed', []], ['anchor', 'Anchor Point Established', []],
  ['flanks', 'All Flanks Contained', []], ['mopup', 'Mop-Up Done', []], ['customer', 'Customer OK', []],
];
// Hazmat: the Eight-Step Process as benchmarks
export const HAZMAT_BENCHMARKS = [
  ['isolate', 'Site Isolated & Zones Set', []], ['identify', 'Product Identified', []], ['assess', 'Hazard / Risk Assessed', []], ['ppe', 'PPE Level Selected', []],
  ['notify', 'Notifications Made', []], ['control', 'Release Controlled', []], ['decon', 'Decon Operational', []], ['turnover', 'Scene Turned Over', []],
];
export const isBrush = (inc) => /brush|grass|wildland|vegetation/i.test(inc?.incident_type || '');
export const isHazmat = (inc) => /hazmat|hazardous|chemical|spill|leak|release/i.test(inc?.incident_type || '');
export const hasWeather = (inc) => isBrush(inc) || isHazmat(inc);
export const wxOf = (inc) => (isHazmat(inc) ? inc?.hazmat : inc?.brush) || { weather_log: [] };
export const benchmarksFor = (inc) => (isBrush(inc) ? BRUSH_BENCHMARKS : isHazmat(inc) ? HAZMAT_BENCHMARKS : BENCHMARKS);

// Mirrors the server rule: a benchmark needs a company working the matching task ([] = any assigned company).
export const benchmarkBlocker = (incident, keys) => {
  const groups = incident.groups || [];
  const working = (incident.units || []).filter(u => u.status === 'assigned');
  if (!working.length) return 'Assign a company first';
  if (!keys.length || isBrush(incident) || isHazmat(incident)) return null;
  if (working.some(u => keys.some(k => (u.task || '').toLowerCase().includes(k)))) return null;
  const match = groups.filter(g => keys.some(k => g.name.toLowerCase().includes(k)));
  if (!match.length) return null;
  return working.some(u => match.some(g => g.id === u.group_id)) ? null : `Needs a company in ${match[0].name}`;
};

// Tap to stamp a tactical benchmark (time + who); tap again to clear.
export const BenchmarksBar = ({ incident, act }) => {
  const done = Object.fromEntries((incident.benchmarks || []).map(b => [b.key, b]));
  const closed = incident.status !== 'active';
  return (
    <div className="flex flex-wrap gap-2" data-testid="benchmarks-bar" data-brush={isBrush(incident) ? 'true' : 'false'} data-hazmat={isHazmat(incident) ? 'true' : 'false'}>
      {benchmarksFor(incident).map(([key, label, keys]) => {
        const b = done[key];
        const blocker = !b && !closed ? benchmarkBlocker(incident, keys) : null;
        return (
          <button key={key} type="button" disabled={closed} title={blocker || ''} data-blocked={blocker ? 'true' : 'false'}
            onClick={() => blocker ? toast.warning(blocker, { description: 'Benchmarks are stamped only when a company is assigned to that task.' }) : act('post', `/benchmarks/${key}/toggle`)} data-testid={`benchmark-${key}`} data-done={b ? 'true' : 'false'}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${b ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200' : blocker ? 'border-zinc-800 bg-zinc-950/40 text-zinc-500' : 'border-zinc-700 bg-zinc-900/60 text-zinc-300 hover:border-zinc-500'} disabled:opacity-70`}>
            {b ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : blocker ? <Lock className="h-4 w-4 text-zinc-600" /> : <Circle className="h-5 w-5 text-zinc-500" />}
            <span className="leading-tight">
              <span className="block font-heading uppercase tracking-wide text-sm">{label}</span>
              <span className="block text-[11px] tabular-nums opacity-80">{b ? `${fmtClock(b.at)} · ${b.by}` : blocker || 'tap to stamp'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
