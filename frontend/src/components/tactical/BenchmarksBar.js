import { CheckCircle2, Circle } from 'lucide-react';
import { fmtClock } from './tacticalUtils';

export const BENCHMARKS = [
  ['360', '360° Complete'], ['water', 'Water on Fire'], ['primary', 'Primary All Clear'], ['secondary', 'Secondary All Clear'],
  ['control', 'Under Control'], ['utilities', 'Utilities Secured'], ['loss', 'Loss Stopped'],
];

// Tap to stamp a tactical benchmark (time + who); tap again to clear.
export const BenchmarksBar = ({ incident, act }) => {
  const done = Object.fromEntries((incident.benchmarks || []).map(b => [b.key, b]));
  const closed = incident.status !== 'active';
  return (
    <div className="flex flex-wrap gap-2" data-testid="benchmarks-bar">
      {BENCHMARKS.map(([key, label]) => {
        const b = done[key];
        return (
          <button key={key} type="button" disabled={closed} onClick={() => act('post', `/benchmarks/${key}/toggle`)} data-testid={`benchmark-${key}`} data-done={b ? 'true' : 'false'}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${b ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200' : 'border-zinc-700 bg-zinc-900/60 text-zinc-300 hover:border-zinc-500'} disabled:opacity-70`}>
            {b ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <Circle className="h-5 w-5 text-zinc-500" />}
            <span className="leading-tight">
              <span className="block font-heading uppercase tracking-wide text-sm">{label}</span>
              <span className="block text-[11px] tabular-nums opacity-80">{b ? `${fmtClock(b.at)} · ${b.by}` : 'tap to stamp'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
