import { Car } from 'lucide-react';
import { fmtClock } from '../tactical/tacticalUtils';
import { MVC_HAZARDS } from '../tactical/MvcPanel';

const Row = ({ label, value }) => value ? <div><dt className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd></div> : null;
const Stamp = ({ s }) => s ? <span className="tabular-nums text-muted-foreground print:text-black"> — {fmtClock(s.at)} ({s.by})</span> : null;
const mins = (a, b) => a && b ? `${Math.round((new Date(b) - new Date(a)) / 60000)} min` : '—';

// After-Action Report section for MVC / extrication boards: vehicles, hazard checklist (+ override), patients & clocks, blocking, LZ.
export const MvcReport = ({ inc, Section }) => {
  const m = inc.mvc;
  const bl = m.blocking || {}, lz = m.lz || {}, ov = m.hazard_override;
  return (
    <Section title="MVC / Extrication — vehicles, hazards, patients, blocking & LZ" icon={Car} testid="aar-mvc">
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        <Row label="Blocking plan" value={bl.plan} /><Row label="Blocking apparatus" value={bl.apparatus} /><Row label="Upstream warning / taper" value={bl.upstream} /><Row label="Traffic notes" value={bl.notes} />
        <Row label="Air medical" value={lz.requested === 'Y' ? 'Requested' : lz.requested === 'N' ? 'Not requested' : null} /><Row label="LZ location" value={lz.location} /><Row label="LZ contact" value={lz.contact} /><Row label="Aircraft / ETA" value={[lz.unit, lz.eta].filter(Boolean).join(' · ')} />
      </dl>
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-3">{MVC_HAZARDS.map(([k, label]) => { const c = m.hazards?.[k]; return <li key={k} className={c ? '' : 'text-muted-foreground print:text-black'}>{c ? '☑' : '☐'} {label}<Stamp s={c} /></li>; })}</ul>
      {ov && <p className="mt-2 text-sm text-red-300 print:text-black" data-testid="aar-mvc-override"><span className="font-semibold uppercase">Emergency extrication override</span> — {ov.by} at {fmtClock(ov.at)}{ov.reason ? ` · ${ov.reason}` : ''}{ov.unverified?.length ? ` · unverified at the time: ${ov.unverified.join(', ')}` : ''}</p>}
      {(m.override_log || []).map((o, i) => <p key={i} className="mt-1 text-sm text-red-300 print:text-black" data-testid="aar-mvc-override-past"><span className="font-semibold uppercase">Emergency extrication override</span> — {o.by} {fmtClock(o.at)} → withdrawn {fmtClock(o.withdrawn_at)}{o.reason ? ` · ${o.reason}` : ''}{o.unverified?.length ? ` · unverified at the time: ${o.unverified.join(', ')}` : ''}</p>)}
      {m.vehicles?.length > 0 && (
        <table className="mt-2 w-full text-xs" data-testid="aar-mvc-vehicles">
          <thead><tr className="text-left text-muted-foreground print:text-black"><th className="pr-2 font-normal">Vehicle</th><th className="pr-2 font-normal">Type</th><th className="pr-2 font-normal">Position</th><th className="pr-2 font-normal">Stabilization</th><th className="font-normal">Notes</th></tr></thead>
          <tbody>{m.vehicles.map(v => <tr key={v.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2">{v.label}</td><td className="pr-2">{v.type || '—'}{(v.type === 'EV' || v.type === 'Hybrid') ? ' (HV)' : ''}{v.make_model ? ` · ${v.make_model}` : ''}</td><td className="pr-2">{v.position || '—'}</td><td className="pr-2">{v.stabilization || '—'}</td><td>{v.notes || '—'}</td></tr>)}</tbody>
        </table>
      )}
      {m.patients?.length > 0 && (
        <table className="mt-2 w-full text-xs" data-testid="aar-mvc-patients">
          <thead><tr className="text-left text-muted-foreground print:text-black"><th className="pr-2 font-normal">Pt</th><th className="pr-2 font-normal">Veh</th><th className="pr-2 font-normal">Location</th><th className="pr-2 font-normal">Condition</th><th className="pr-2 font-normal">Tag</th><th className="pr-2 font-normal">Plan</th><th className="pr-2 font-normal">Entrapped</th><th className="pr-2 font-normal">Extricated</th><th className="pr-2 font-normal">Trapped time</th><th className="font-normal">Transport</th></tr></thead>
          <tbody>{m.patients.map(p => <tr key={p.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2">{p.label}</td><td className="pr-2">{p.vehicle || '—'}</td><td className="pr-2">{p.location || '—'}</td><td className="pr-2">{p.condition || '—'}</td><td className="pr-2 font-semibold">{p.triage || '—'}</td><td className="pr-2">{p.plan || '—'}</td>
            <td className="pr-2 tabular-nums">{p.entrapped ? fmtClock(p.entrapped_at) : 'no'}</td><td className="pr-2 tabular-nums">{p.extricated_at ? fmtClock(p.extricated_at) : '—'}</td><td className="pr-2 tabular-nums">{p.entrapped ? mins(p.entrapped_at, p.extricated_at) : '—'}</td><td>{p.transported_at ? `${fmtClock(p.transported_at)}${p.transport_unit ? ` ${p.transport_unit}` : ''}${p.destination ? ` → ${p.destination}` : ''}` : '—'}</td></tr>)}</tbody>
        </table>
      )}
    </Section>
  );
};
