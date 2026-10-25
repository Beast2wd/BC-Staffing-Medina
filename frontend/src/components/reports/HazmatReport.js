import { Biohazard } from 'lucide-react';
import { fmtClock } from '../tactical/tacticalUtils';
import { HAZMAT_ZONES, HAZMAT_LEVELS, HAZMAT_PPE, HAZMAT_TACTICS, HAZMAT_NOTIFY } from '../tactical/HazmatPanel';

const Row = ({ label, value }) => value ? <div><dt className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd></div> : null;
const Stamp = ({ s }) => s ? <span className="tabular-nums text-muted-foreground print:text-black"> — {fmtClock(s.at)} ({s.by})</span> : null;

// After-Action Report section for hazmat boards: material, zones, PPE, tactics, notifications, entry log, weather.
export const HazmatReport = ({ inc, Section }) => {
  const h = inc.hazmat;
  const m = h.material || {}, z = h.zones || {}, c = h.comms || {};
  const lvl = HAZMAT_LEVELS.find(([k]) => k === m.level);
  return (
    <Section title="Hazmat — material, zones, PPE, tactics & entries" icon={Biohazard} testid="aar-hazmat">
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        <Row label="Severity" value={lvl?.[1]} /><Row label="Product / UN #" value={m.product} /><Row label="ERG guide" value={m.guide} /><Row label="Placards / labels" value={m.placards} />
        <Row label="Container" value={m.container} /><Row label="Physical state" value={m.state} /><Row label="Quantity / release" value={m.quantity} />
        <Row label="Source of info" value={m.source} /><Row label="Wind / plume" value={z.wind} /><Row label="Initial isolation" value={z.isolation} />
        <Row label="Protective action distance" value={z.protective} /><Row label="Command post" value={z.cp} /><Row label="Nearest medical facility" value={c.hospital} />
        <Row label="Command / tactical / entry channels" value={[c.command, c.tactical, c.entry].filter(Boolean).join(' / ')} /><Row label="Evacuation signal" value={c.evac_signal} />
      </dl>
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-3">{HAZMAT_ZONES.map(([k, label]) => <li key={k} className={z[k] ? '' : 'text-muted-foreground print:text-black'}>{z[k] ? '☑' : '☐'} {label}<Stamp s={z[k]} /></li>)}</ul>
      {HAZMAT_PPE.some(([k]) => h.ppe?.[k]?.team) && <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">{HAZMAT_PPE.filter(([k]) => h.ppe?.[k]?.team).map(([k, label]) => <Row key={k} label={label} value={h.ppe[k].team} />)}</dl>}
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">{HAZMAT_TACTICS.map(([k, label, mode]) => { const t = h.tactics?.checks?.[k]; return <li key={k} className={t ? '' : 'text-muted-foreground print:text-black'}>{t ? '☑' : '☐'} {label} <span className="text-[10px] uppercase">({mode})</span><Stamp s={t} /></li>; })}</ul>
      {h.tactics?.objectives && <p className="mt-2 whitespace-pre-line text-sm" data-testid="aar-hazmat-objectives"><span className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">Response objectives — </span>{h.tactics.objectives}</p>}
      {h.tactics?.decon_plan && <p className="mt-2 text-sm"><span className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">Decon plan — </span>{h.tactics.decon_plan}</p>}
      <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">{HAZMAT_NOTIFY.map(([k, label]) => { const n = c.notifications?.[k]; return <li key={k} className={n ? '' : 'text-muted-foreground print:text-black'}>{n ? '☑' : '☐'} {label}<Stamp s={n} /></li>; })}</ul>
      {h.rehab_holds?.length > 0 && <p className="mt-2 text-sm" data-testid="aar-hazmat-holds"><span className="text-[10px] uppercase tracking-wider text-muted-foreground print:text-black">Rehab holds — </span>{h.rehab_holds.map(r => `${r.name} (${r.reason || 'IC hold'}; held ${fmtClock(r.at)}${r.released_at ? `, released ${fmtClock(r.released_at)}` : ', not released'})`).join('; ')}</p>}

      {h.entries?.length > 0 && (
        <table className="mt-2 w-full text-xs" data-testid="aar-hazmat-entries">
          <thead><tr className="text-left text-muted-foreground print:text-black"><th className="pr-2 font-normal">Entry team</th><th className="pr-2 font-normal">PPE</th><th className="pr-2 font-normal">Task</th><th className="pr-2 font-normal">In</th><th className="pr-2 font-normal">Out</th><th className="pr-2 font-normal">Hot zone</th><th className="pr-2 font-normal">Decon done</th><th className="pr-2 font-normal">Total in suit</th><th className="pr-2 font-normal">Air</th><th className="font-normal">Vitals</th></tr></thead>
          <tbody>{h.entries.map(e => { const hot = e.exited_at ? Math.round((new Date(e.exited_at) - new Date(e.entered_at)) / 60000) : null; const tot = e.decon_at ? Math.round((new Date(e.decon_at) - new Date(e.entered_at)) / 60000) : null; return (
            <tr key={e.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2">{e.team}</td><td className="pr-2">Level {e.ppe}</td><td className="pr-2">{e.task || '—'}</td><td className="pr-2 tabular-nums">{fmtClock(e.entered_at)}</td><td className="pr-2 tabular-nums">{e.exited_at ? fmtClock(e.exited_at) : 'still in'}</td><td className="pr-2 tabular-nums">{hot !== null ? `${hot} min` : '—'}</td><td className="pr-2 tabular-nums">{e.decon_at ? fmtClock(e.decon_at) : '—'}</td><td className="pr-2 tabular-nums">{tot !== null ? `${tot} min` : '—'}</td><td className="pr-2">{e.air_min} min</td><td>{['pre', 'post'].map(ph => { const v = e[`${ph}_vitals`]; const fl = (v?.members || []).filter(m => m.flags?.length); return `${ph} ${v ? `✓ ${v.members?.length || ''}` : '—'}${fl.length ? ` (${fl.map(m => `${m.name || 'member'}: ${m.flags.join(', ')}`).join('; ')})` : ''}`; }).join(' · ')}</td></tr>); })}</tbody>
        </table>
      )}
      {h.weather_log?.length > 0 && (
        <table className="mt-2 w-full text-xs" data-testid="aar-hazmat-weather">
          <thead><tr className="text-left text-muted-foreground print:text-black"><th className="pr-2 font-normal">Time</th><th className="pr-2 font-normal">Temp</th><th className="pr-2 font-normal">RH</th><th className="pr-2 font-normal">Winds</th><th className="font-normal">Change</th></tr></thead>
          <tbody>{h.weather_log.map(w => <tr key={w.id} className="border-t border-zinc-700 print:border-black"><td className="pr-2 tabular-nums">{fmtClock(w.at)}</td><td className="pr-2">{w.temp || '—'}</td><td className="pr-2">{w.rh || '—'}</td><td className="pr-2">{w.wind || '—'}</td><td>{w.change || w.condition || '—'}</td></tr>)}</tbody>
        </table>
      )}
    </Section>
  );
};
