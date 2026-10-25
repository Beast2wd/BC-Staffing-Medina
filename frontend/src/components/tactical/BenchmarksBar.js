import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Lock, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { fmtClock } from './tacticalUtils';
import { TurnoverDialog } from './TurnoverDialog';

export const RIT_KEYS = ['rit', 'ric', 'fast', 'backup'];
export const BENCHMARKS = [
  ['360', '360° Complete', []], ['rit', 'RIT Established', RIT_KEYS], ['supply', 'Water Supply Established', ['water supply', 'supply']], ['utilities', 'Utilities Secured', ['utilit']],
  ['water', 'Water on Fire', ['fire attack', 'attack']], ['primary', 'Primary All Clear', ['search']], ['secondary', 'Secondary All Clear', ['search']],
  ['control', 'Under Control', ['fire attack', 'attack']], ['loss', 'Loss Stopped', ['salvage', 'loss', 'overhaul']],
];

export const BRUSH_BENCHMARKS = [
  ['recon', 'Recon Done', []], ['life', 'Life Safety Addressed', []], ['anchor', 'Anchor Point Established', []],
  ['flanks', 'All Flanks Contained', []], ['mopup', 'Mop-Up Done', []], ['customer', 'Customer OK', []],
];
// Hazmat: the NIMS / OSHA Eight-Step Process as benchmarks (+ RIT after risk assessment, Scene Turned Over after Termination)
export const HAZMAT_BENCHMARKS = [
  ['isolate', 'Site Management & Control', []], ['identify', 'Identify the Problem', []], ['assess', 'Hazard & Risk Assessment', []], ['rit', 'RIT Established', RIT_KEYS], ['ppe', 'Select PPE', []],
  ['notify', 'Information & Resource Coordination', []], ['control', 'Implement Response Objectives', []], ['decon', 'Decontamination', []], ['terminate', 'Termination', []], ['turnover', 'Scene Turned Over', []],
];
export const isBrush = (inc) => /brush|grass|wildland|vegetation/i.test(inc?.incident_type || '');
export const isHazmat = (inc) => /hazmat|hazardous|chemical|spill|leak|release/i.test(inc?.incident_type || '');
export const isMvc = (inc) => /mvc|mva|extrication|rollover|pin-in|pin in|collision|crash|accident/i.test(inc?.incident_type || '') && !isHazmat(inc) && !isBrush(inc);
// MVC / extrication: [key, label, requiredGroups, targetMinutesFromDispatch]
export const MVC_BENCHMARKS = [
  ['sizeup', 'Size-Up Complete', [], 2], ['stabilized', 'Vehicle Stabilized', [], 5], ['access', 'Patient Access', [], 5],
  ['disentangle', 'Disentanglement Done', [], 20], ['extricated', 'All Patients Extricated', [], null], ['control', 'Under Control / Terminated', [], null],
];
export const MVC_CUTTING = ['disentangle', 'extricated'];
export const MVC_CRITICAL = ['blocking', 'line', 'battery', 'stab', 'srs'];
export const MVC_HAZARD_SHORT = { blocking: 'Blocking', line: 'Protection line', battery: '12V battery', hv: 'High-voltage', stab: 'Stabilization', srs: 'SRS / airbags', glass: 'Glass', fuel: 'Fuel / leaks', tools: 'Tool staging' };
export const mvcHazardsMissing = (inc) => {
  const m = inc?.mvc; if (!m || m.hazard_override) return [];
  const need = [...MVC_CRITICAL, ...((m.vehicles || []).some(v => v.type === 'EV' || v.type === 'Hybrid') ? ['hv'] : [])];
  return need.filter(k => !m.hazards?.[k]).map(k => MVC_HAZARD_SHORT[k]);
};
export const hasWeather = (inc) => !!inc;
// Weather log lives on the hazmat / brush state for those boards; every other board (structure fire, MVC) keeps it under incident.weather (reminders default off).
export const wxOf = (inc) => (isHazmat(inc) ? inc?.hazmat : isBrush(inc) ? inc?.brush : inc?.weather || { weather_log: [], weather_reminders_off: true }) || { weather_log: [] };
export const boardKind = (inc) => (isBrush(inc) ? 'brush' : isHazmat(inc) ? 'hazmat' : isMvc(inc) ? 'mvc' : 'structure');
export const BENCH_BY_KIND = { structure: BENCHMARKS, hazmat: HAZMAT_BENCHMARKS, brush: BRUSH_BENCHMARKS, mvc: MVC_BENCHMARKS };
// Department order (saved keys) applies only while it still covers the same benchmark set; a stale order falls back to the default.
const sameSet = (a, b) => a.length === b.length && a.every(k => b.includes(k));
export const orderBench = (list, order) => (order?.length && sameSet(order, list.map(b => b[0])) ? order.map(k => list.find(b => b[0] === k)) : list);
export const benchmarksFor = (inc, settings) => orderBench(BENCH_BY_KIND[boardKind(inc)], settings?.benchmark_order?.[boardKind(inc)]);

const isRitGroup = (name = '') => { const up = name.toUpperCase(); return ['RIT', 'RIC', 'FAST'].includes(up) || up.startsWith('RIT ') || up.startsWith('RIT/') || up.includes('RIT /') || up.includes('BACKUP'); };
export const ritStaffed = (inc) => { const ids = new Set((inc.groups || []).filter(g => isRitGroup(g.name)).map(g => g.id)); return (inc.units || []).some(u => u.status === 'assigned' && ids.has(u.group_id)); };

// Mirrors the server rule: a benchmark needs a company working the matching task ([] = any assigned company).
export const benchmarkBlocker = (incident, keys, key) => {
  const groups = incident.groups || [];
  const working = (incident.units || []).filter(u => u.status === 'assigned');
  if (!working.length) return 'Assign a company first';
  if (key === 'rit') return ritStaffed(incident) ? null : 'Assign a company to RIT — stamps automatically';
  if (isMvc(incident)) { const miss = MVC_CUTTING.includes(key) ? mvcHazardsMissing(incident) : []; return miss.length ? `Verify before cutting: ${miss.join(', ')}` : null; }
  if (!keys.length || isBrush(incident) || isHazmat(incident)) return null;
  if (working.some(u => keys.some(k => (u.task || '').toLowerCase().includes(k)))) return null;
  const match = groups.filter(g => keys.some(k => g.name.toLowerCase().includes(k)));
  if (!match.length) return null;
  return working.some(u => match.some(g => g.id === u.group_id)) ? null : `Needs a company in ${match[0].name}`;
};

// Minutes from the incident clock to a benchmark target: 'ok' | 'warn' (≥80 %) | 'over' — MVC boards only.
const targetState = (incident, target) => {
  if (!target || !incident.started_at) return null;
  const mins = (Date.now() - new Date(incident.started_at)) / 60000;
  return mins > target ? 'over' : mins > target * 0.8 ? 'warn' : 'ok';
};

// Tap to stamp a tactical benchmark (time + who); tap again to clear.
export const BenchmarksBar = ({ incident, act, settings }) => {
  const done = Object.fromEntries((incident.benchmarks || []).map(b => [b.key, b]));
  const closed = incident.status !== 'active';
  const mvc = isMvc(incident);
  const ritVacant = !closed && !!done.rit && !ritStaffed(incident);
  const [turnover, setTurnover] = useState(false);
  useEffect(() => { if (ritVacant) toast.warning('RIT is vacant', { description: 'Assign another company to RIT.', id: 'rit-vacant' }); }, [ritVacant]);
  const stamp = (key, blocker) => {
    if (blocker) return;
    if (key === 'turnover' && isHazmat(incident) && !done.turnover) { setTurnover(true); return; }
    act('post', `/benchmarks/${key}/toggle`);
  };
  return (
    <div className="flex flex-wrap gap-2" data-testid="benchmarks-bar" data-brush={isBrush(incident) ? 'true' : 'false'} data-hazmat={isHazmat(incident) ? 'true' : 'false'} data-mvc={mvc ? 'true' : 'false'}>
      <TurnoverDialog open={turnover} onClose={() => setTurnover(false)} onConfirm={async (agency) => { setTurnover(false); await act('post', '/benchmarks/turnover/toggle', { agency }); }} />
      {benchmarksFor(incident, settings).map(([key, label, keys, target]) => {
        const b = done[key];
        const blocker = !b && !closed ? benchmarkBlocker(incident, keys, key) : null;
        const tgt = !b && !closed ? targetState(incident, target) : null;
        const cutting = blocker && mvc && MVC_CUTTING.includes(key) && blocker.startsWith('Verify');
        const vacant = key === 'rit' && ritVacant;
        const sub = vacant ? 'RIT VACANT — assign another company' : b ? [`${fmtClock(b.at)} · ${b.by}`, b.agency ? `to ${b.agency}` : ''].filter(Boolean).join(' · ') : [blocker, target ? `target < ${target} min${tgt === 'over' ? ' · OVER' : ''}` : (blocker ? '' : 'tap to stamp')].filter(Boolean).join(' · ');
        return (
          <button key={key} type="button" disabled={closed} title={blocker || (target ? `Target < ${target} min from dispatch` : '')} data-blocked={blocker ? 'true' : 'false'} data-target={tgt || ''}
            onClick={() => blocker ? toast.warning(blocker, { description: cutting ? 'Finish the hazard checklist in the MVC panel, or tap "Emergency extrication override" there to cut now.' : 'Benchmarks are stamped only when a company is assigned to that task.' }) : stamp(key, blocker)} data-testid={`benchmark-${key}`} data-done={b ? 'true' : 'false'} data-vacant={vacant ? 'true' : 'false'}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${vacant ? 'border-amber-400/80 bg-amber-950/40 text-amber-100 animate-pulse' : b ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200' : cutting ? 'border-red-500/60 bg-red-950/30 text-red-200' : blocker ? 'border-zinc-800 bg-zinc-950/40 text-zinc-500' : tgt === 'over' ? 'border-red-500/70 bg-red-950/40 text-red-100' : tgt === 'warn' ? 'border-amber-400/70 bg-amber-950/30 text-amber-100' : 'border-zinc-700 bg-zinc-900/60 text-zinc-300 hover:border-zinc-500'} disabled:opacity-70`}>
            {vacant ? <AlertTriangle className="h-5 w-5 text-amber-400" /> : b ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : cutting ? <AlertTriangle className="h-5 w-5 text-red-400" /> : blocker ? <Lock className="h-4 w-4 text-zinc-600" /> : <Circle className={`h-5 w-5 ${tgt === 'over' ? 'text-red-400' : tgt === 'warn' ? 'text-amber-400' : 'text-zinc-500'}`} />}
            <span className="leading-tight">
              <span className="block font-heading uppercase tracking-wide text-sm">{label}</span>
              <span className="block text-[11px] tabular-nums opacity-80">{sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
