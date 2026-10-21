import { useEffect, useRef, useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { Biohazard, Radar, Shield, Wrench, Radio, DoorOpen, CloudSun, ListOrdered, CheckSquare, Square, Phone, LogOut, Trash2, HeartPulse, AlertTriangle, Wind, Droplets, Printer, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { fmtClock, chime } from './tacticalUtils';
import { WeatherLog, Block } from './BrushPanel';
import { ErgLookup, ErgCard } from './ErgLookup';
import { useAuth } from '../../context/AuthContext';

// One-page worksheet PDF for the CP clipboard — opens in a new tab (Safari: native viewer with print / share / save).
const PrintWorksheet = ({ incident }) => {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    const win = window.open('', '_blank');
    if (win) win.document.write('<title>Hazmat worksheet</title><p style="font:14px sans-serif;padding:24px">Building the hazmat tactical worksheet…</p>');
    setBusy(true);
    try {
      const r = await api.get(`/tactical/incidents/${incident.id}/hazmat/worksheet.pdf`, { params: { tz: -new Date().getTimezoneOffset() }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
      if (win && safari) win.location.href = url;
      else if (win) { win.document.open(); win.document.write(`<!doctype html><title>Hazmat worksheet #${incident.number}</title><body style="margin:0"><iframe src="${url}" style="border:0;width:100vw;height:100vh" title="Hazmat worksheet"></iframe></body>`); win.document.close(); }
      else { const a = document.createElement('a'); a.href = url; a.download = `hazmat-worksheet-${incident.number}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch { if (win) win.close(); toast.error('Could not build the worksheet PDF'); }
    finally { setBusy(false); }
  };
  return <Button size="sm" variant="outline" onClick={open} disabled={busy} className="h-7 gap-1.5 border-yellow-500/50 text-xs text-yellow-200 hover:bg-yellow-500/10" title="One-page hazmat tactical worksheet for the command post clipboard" data-testid="hz-print-worksheet">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />} Print worksheet</Button>;
};

const useMinuteTick = () => { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s(n => n + 1), 15000); return () => clearInterval(t); }, []); };

export const HAZMAT_ZONES = [['hot', 'Hot zone (exclusion)', 'border-red-500/70 bg-red-950/40 text-red-100', 'bg-red-600'], ['warm', 'Warm zone (decon corridor)', 'border-amber-400/70 bg-amber-950/40 text-amber-100', 'bg-amber-500'], ['cold', 'Cold zone (support)', 'border-emerald-500/70 bg-emerald-950/40 text-emerald-100', 'bg-emerald-600']];
export const HAZMAT_LEVELS = [['I', 'Level I — Minor', 'Small spill / leak of a known product; handled by operations-level crews with the ERG'], ['II', 'Level II — Moderate', 'Moderate release or unknown product beyond initial capability; hazmat team, command post, hot / warm / cold zones'], ['III', 'Level III — Severe', 'Major release, wide toxic threat or multi-jurisdiction evacuation; Unified Command, state / federal support']];
export const HAZMAT_PPE = [['A', 'Level A', 'Vapor-protective suit (NFPA 1991) + SCBA'], ['B', 'Level B', 'Liquid splash-protective suit (NFPA 1992) + SCBA'], ['C', 'Level C', 'Splash protection + air-purifying respirator (APR)'], ['D', 'Level D', 'Work uniform / structural turnout gear']];
export const HAZMAT_TACTICS = [['dike', 'Diking / damming / diversion', 'defensive'], ['vapor', 'Vapor suppression (foam / fog)', 'defensive'], ['remote', 'Remote valve shut-off', 'defensive'], ['absorb', 'Absorption / containment', 'defensive'],
  ['plug', 'Plugging / patching / overpacking', 'offensive'], ['transfer', 'Product transfer', 'offensive'], ['valve', 'Direct valve / flange manipulation', 'offensive'], ['neutral', 'Neutralization', 'offensive']];
export const HAZMAT_NOTIFY = [['chemtrec', 'CHEMTREC', '1-800-424-9300'], ['nrc', 'National Response Center', '1-800-424-8802'], ['state', 'State / local environmental', ''], ['epa', 'EPA', ''], ['facility', 'Shipper / carrier / facility rep', ''], ['le', 'Law enforcement (perimeter)', ''], ['hospital', 'Receiving hospital', ''], ['poison', 'Poison control', '1-800-222-1222']];
const CONTAINERS = ['', 'DOT 406 (non-pressure cargo tank)', 'DOT 407 (low-pressure chemical)', 'DOT 412 (corrosive)', 'MC 331 (high-pressure)', 'MC 338 (cryogenic)', 'DOT 111 rail (non-pressure)', 'DOT 117 rail (flammable liquid)', 'Pressure rail tank car', 'Intermodal / tote', 'Drum', 'Cylinder', 'Piping system / process', 'Silo / fixed tank', 'Other'];
const STATES = ['', 'Gas / vapor', 'Liquid', 'Solid', 'Cryogenic', 'Mixed / unknown'];
export const EIGHT_STEPS = ['Site management & control — isolate, zones, upwind CP', 'Identify the problem — placards, UN #, papers, ERG', 'Hazard & risk assessment — properties, weather, exposures', 'Select PPE — Level A / B / C / D', 'Information & resource coordination — mutual aid, agencies', 'Implement response objectives — defensive / offensive', 'Decontamination — gross & technical corridors', 'Termination — turnover, debrief, documentation'];
const WARM_MIN = 5;
// Decon timer: minutes out of the hot zone without "decon complete" before the board warns (amber) and then alerts (red). Set per board.
export const deconLimits = (h) => { const w = Number(h?.tactics?.decon_warn) || 10, a = Number(h?.tactics?.decon_alert) || 15; return { warn: w, alert: Math.max(a, w) }; };
const deconMins = (e) => (e.exited_at && !e.decon_at ? (Date.now() - new Date(e.exited_at).getTime()) / 60000 : null);

// Text field that saves on blur through PATCH /hazmat/field.
const F = ({ h, section, field, label, act, closed, placeholder, wide, testid }) => {
  const saved = h[section]?.[field] || '';
  const [v, setV] = useState(saved);
  useEffect(() => { setV(saved); }, [saved]);
  return (
    <label className={`space-y-0.5 text-xs ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="font-heading uppercase tracking-wide text-muted-foreground">{label}</span>
      <Input value={v} disabled={closed} placeholder={placeholder} onChange={e => setV(e.target.value)} onBlur={() => v !== saved && act('patch', '/hazmat/field', { section, field, text: v })} className="h-9 text-sm" data-testid={testid || `hz-${section}-${field}`} />
    </label>
  );
};

const Sel = ({ h, section, field, label, act, closed, options, testid }) => (
  <label className="space-y-0.5 text-xs">
    <span className="font-heading uppercase tracking-wide text-muted-foreground">{label}</span>
    <select value={h[section]?.[field] || ''} disabled={closed} onChange={e => act('patch', '/hazmat/field', { section, field, text: e.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" data-testid={testid || `hz-${section}-${field}`}>
      {options.map(o => <option key={o} value={o}>{o || '—'}</option>)}
    </select>
  </label>
);

const Material = ({ h, act, closed }) => (
  <div className="space-y-2" data-testid="hz-material">
    <div className="flex flex-wrap gap-1.5" data-testid="hz-level-picker">
      {HAZMAT_LEVELS.map(([k, label, hint]) => (
        <button key={k} type="button" disabled={closed} title={hint} onClick={() => act('patch', '/hazmat/field', { section: 'material', field: 'level', text: h.material?.level === k ? '' : k })} data-testid={`hz-level-${k}`}
          className={`rounded-md border px-2.5 py-1 text-xs font-heading uppercase tracking-wide ${h.material?.level === k ? (k === 'III' ? 'border-red-500 bg-red-600 text-white' : k === 'II' ? 'border-amber-400 bg-amber-500 text-black' : 'border-emerald-500 bg-emerald-600 text-white') : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`}>{label}</button>
      ))}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <ErgLookup h={h} act={act} closed={closed} />
      <F h={h} section="material" field="guide" label="ERG guide" placeholder="Fills from the lookup — or type Guide #" act={act} closed={closed} />
      <F h={h} section="material" field="placards" label="Placards / labels / NFPA 704" placeholder="2.3 Poison gas · 704: 3-1-0" act={act} closed={closed} />
      <Sel h={h} section="material" field="container" label="Container type" options={CONTAINERS} act={act} closed={closed} />
      <Sel h={h} section="material" field="state" label="Physical state" options={STATES} act={act} closed={closed} />
      <F h={h} section="material" field="quantity" label="Quantity / release" placeholder="e.g. 500 gal, active leak at dome" act={act} closed={closed} />
      <F h={h} section="material" field="source" label="Source of info" placeholder="ERG guide #, SDS, waybill, manifest, driver" act={act} closed={closed} />
    </div>
    <ErgCard un={h.material?.un} />
  </div>
);

const Zones = ({ h, act, closed }) => (
  <div className="space-y-2" data-testid="hz-zones">
    <div className="grid gap-1.5 sm:grid-cols-3">
      {HAZMAT_ZONES.map(([k, label, cls, dot]) => { const z = h.zones?.[k]; return (
        <button key={k} type="button" disabled={closed} onClick={() => act('post', `/hazmat/zones/${k}/toggle`)} data-testid={`hz-zone-${k}`} data-done={z ? 'true' : 'false'}
          className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm ${z ? cls : 'border-zinc-700 bg-zinc-900/60 text-muted-foreground hover:border-zinc-500'} disabled:opacity-70`}>
          <span className={`h-3 w-3 shrink-0 rounded-full ${z ? dot : 'bg-zinc-600'}`} /><span className="flex-1 leading-tight">{label}</span>
          <span className="text-[10px] tabular-nums opacity-80">{z ? `Est. ${fmtClock(z.at)}` : 'Not set'}</span>
        </button>); })}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <F h={h} section="zones" field="wind" label="Wind / plume direction" placeholder="From SW 8 mph — plume toward NE" act={act} closed={closed} />
      <F h={h} section="zones" field="isolation" label="Initial isolation distance" placeholder="ERG: 100 m / 330 ft all directions" act={act} closed={closed} />
      <F h={h} section="zones" field="protective" label="Protective action distance" placeholder="ERG: 0.5 mi day / 1.5 mi night downwind" act={act} closed={closed} />
      <F h={h} section="zones" field="cp" label="Command post (upwind / uphill)" placeholder="Location" act={act} closed={closed} />
    </div>
  </div>
);

const Ppe = ({ h, act, closed }) => {
  const [v, setV] = useState({});
  useEffect(() => { setV(Object.fromEntries(HAZMAT_PPE.map(([k]) => [k, h.ppe?.[k]?.team || '']))); }, [h.ppe]);
  return (
    <div className="space-y-1.5" data-testid="hz-ppe">
      <p className="text-[11px] text-muted-foreground">Only the IC or Hazmat Safety Officer changes PPE level once set. Match the ensemble to the hazard.</p>
      {HAZMAT_PPE.map(([k, label, crit]) => (
        <div key={k} className={`grid items-center gap-2 rounded-md border px-2 py-1.5 sm:grid-cols-[88px_1fr_1fr] ${h.ppe?.[k]?.team ? 'border-sky-500/50 bg-sky-500/5' : 'border-zinc-800'}`} data-testid={`hz-ppe-${k}`}>
          <span className="font-heading uppercase tracking-wide">{label}</span>
          <span className="text-[11px] text-muted-foreground">{crit}</span>
          <Input value={v[k] || ''} disabled={closed} placeholder="Assigned team / task" onChange={e => setV({ ...v, [k]: e.target.value })} onBlur={() => (v[k] || '') !== (h.ppe?.[k]?.team || '') && act('patch', '/hazmat/ppe', { level: k, team: v[k] || '' })} className="h-8 text-sm" data-testid={`hz-ppe-team-${k}`} />
        </div>
      ))}
    </div>
  );
};

const Tactics = ({ h, act, closed }) => (
  <div className="space-y-2" data-testid="hz-tactics">
    {['defensive', 'offensive'].map(mode => (
      <div key={mode}>
        <p className={`mb-1 text-[11px] font-heading uppercase tracking-wide ${mode === 'offensive' ? 'text-red-300' : 'text-sky-300'}`}>{mode} {mode === 'offensive' ? '— technicians only' : '— operations level'}</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {HAZMAT_TACTICS.filter(t => t[2] === mode).map(([k, label]) => { const c = h.tactics?.checks?.[k]; return (
            <button key={k} type="button" disabled={closed} onClick={() => act('post', `/hazmat/tactics/${k}/toggle`)} data-testid={`hz-tactic-${k}`} data-done={c ? 'true' : 'false'}
              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm ${c ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : 'border-zinc-700 bg-zinc-900/60 hover:border-zinc-500'} disabled:opacity-70`}>
              {c ? <CheckSquare className="h-4 w-4 shrink-0 text-emerald-400" /> : <Square className="h-4 w-4 shrink-0 text-zinc-500" />}<span className="flex-1 leading-tight">{label}</span>{c && <span className="text-[10px] tabular-nums opacity-80">{fmtClock(c.at)}</span>}
            </button>); })}
        </div>
      </div>
    ))}
    <DeconPlan h={h} act={act} closed={closed} />
  </div>
);

const DeconPlan = ({ h, act, closed }) => {
  const saved = h.tactics?.decon_plan || '';
  const [v, setV] = useState(saved);
  useEffect(() => { setV(saved); }, [saved]);
  const lim = deconLimits(h);
  return (
    <div className="space-y-1.5">
      <label className="block space-y-0.5 text-xs">
        <span className="font-heading uppercase tracking-wide text-muted-foreground">Decon plan / setup</span>
        <Textarea value={v} disabled={closed} rows={2} placeholder="Gross decon at warm-zone line, technical decon corridor, solution, runoff control, emergency decon…" onChange={e => setV(e.target.value)} onBlur={() => v !== saved && act('patch', '/hazmat/field', { section: 'tactics', field: 'decon_plan', text: v })} className="min-h-[56px] text-sm" data-testid="hz-decon-plan" />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="hz-decon-limits">
        <Droplets className="h-3.5 w-3.5 text-amber-300" /><span className="font-heading uppercase tracking-wide text-muted-foreground">Decon timer</span>
        <label className="inline-flex items-center gap-1">warn at <Input type="number" min={1} max={120} disabled={closed} defaultValue={lim.warn} key={`w${lim.warn}`} onBlur={e => Number(e.target.value) !== lim.warn && act('patch', '/hazmat/field', { section: 'tactics', field: 'decon_warn', text: e.target.value })} className="h-7 w-16 text-sm" data-testid="hz-decon-warn-min" /> min</label>
        <label className="inline-flex items-center gap-1">overdue at <Input type="number" min={1} max={180} disabled={closed} defaultValue={lim.alert} key={`a${lim.alert}`} onBlur={e => Number(e.target.value) !== lim.alert && act('patch', '/hazmat/field', { section: 'tactics', field: 'decon_alert', text: e.target.value })} className="h-7 w-16 text-sm" data-testid="hz-decon-alert-min" /> min</label>
        <span className="text-[10px] text-muted-foreground">out of the hot zone without decon complete</span>
      </div>
    </div>
  );
};

const Comms = ({ h, act, closed }) => (
  <div className="space-y-2" data-testid="hz-comms">
    <div className="grid gap-2 sm:grid-cols-2">
      <F h={h} section="comms" field="command" label="Command channel" act={act} closed={closed} />
      <F h={h} section="comms" field="tactical" label="Tactical channel" act={act} closed={closed} />
      <F h={h} section="comms" field="entry" label="Entry team channel" act={act} closed={closed} />
      <F h={h} section="comms" field="evac_signal" label="Emergency evacuation signal" placeholder="3 long air horns / radio tone" act={act} closed={closed} />
      <F h={h} section="comms" field="hospital" label="Nearest medical facility" act={act} closed={closed} wide />
    </div>
    <p className="text-[11px] font-heading uppercase tracking-wide text-muted-foreground">Agency & facility notifications</p>
    <div className="grid gap-1.5 sm:grid-cols-2">
      {HAZMAT_NOTIFY.map(([k, label, phone]) => { const n = h.comms?.notifications?.[k]; return (
        <button key={k} type="button" disabled={closed} onClick={() => act('post', `/hazmat/notify/${k}/toggle`)} data-testid={`hz-notify-${k}`} data-done={n ? 'true' : 'false'}
          className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm ${n ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : 'border-zinc-700 bg-zinc-900/60 hover:border-zinc-500'} disabled:opacity-70`}>
          <Phone className={`h-4 w-4 shrink-0 ${n ? 'text-emerald-400' : 'text-zinc-500'}`} /><span className="flex-1 leading-tight">{label}{phone && <span className="ml-1 text-[10px] text-muted-foreground tabular-nums">{phone}</span>}</span>{n && <span className="text-[10px] tabular-nums opacity-80">{fmtClock(n.at)}</span>}
        </button>); })}
    </div>
  </div>
);

const remaining = (e) => e.air_min - (Date.now() - new Date(e.entered_at).getTime()) / 60000;

const EntryLog = ({ h, act, closed }) => {
  useMinuteTick();
  const [f, setF] = useState({ team: '', ppe: 'A', air_min: 30, task: '' });
  const start = async () => { if (await act('post', '/hazmat/entry', f)) setF({ team: '', ppe: 'A', air_min: 30, task: '' }); };
  const entries = [...(h.entries || [])].reverse();
  return (
    <div className="space-y-2" data-testid="hz-entry">
      {!closed && (
        <div className="grid gap-1.5 sm:grid-cols-[1fr_90px_110px_1fr_auto]">
          <Input value={f.team} onChange={e => setF({ ...f, team: e.target.value })} placeholder="Entry team (e.g. E10 Entry 1 — Smith / Lee)" className="h-9" data-testid="hz-entry-team" />
          <select value={f.ppe} onChange={e => setF({ ...f, ppe: e.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm" data-testid="hz-entry-ppe">{HAZMAT_PPE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select value={f.air_min} onChange={e => setF({ ...f, air_min: Number(e.target.value) })} className="h-9 rounded-md border border-input bg-background px-2 text-sm" data-testid="hz-entry-air">{[15, 20, 30, 45, 60].map(m => <option key={m} value={m}>{m}-min air</option>)}</select>
          <Input value={f.task} onChange={e => setF({ ...f, task: e.target.value })} placeholder="Task (recon, plug, sample…)" className="h-9" data-testid="hz-entry-task" onKeyDown={e => e.key === 'Enter' && start()} />
          <Button size="sm" className="h-9 bg-red-700 hover:bg-red-600" onClick={start} disabled={!f.team.trim()} data-testid="hz-entry-start"><DoorOpen className="mr-1 h-4 w-4" /> Make entry</Button>
        </div>
      )}
      {!h.zones?.hot && !closed && <p className="text-[11px] text-amber-300" data-testid="hz-entry-needs-hot">Establish the hot zone above before an entry can be logged.</p>}
      {entries.length === 0 ? <p className="text-xs text-muted-foreground">No entries yet. Buddy system + backup team on every entry; pre-entry vitals before, post-entry vitals after.</p> : (
        <ul className="space-y-1.5" data-testid="hz-entry-list">
          {entries.map(e => <EntryRow key={e.id} e={e} act={act} closed={closed} lim={deconLimits(h)} />)}
        </ul>
      )}
    </div>
  );
};

const EntryRow = ({ e, act, closed, lim }) => {
  const out = !!e.exited_at, deconned = !!e.decon_at;
  const left = out ? null : remaining(e);
  const dm = deconMins(e);
  const deconStage = dm === null ? null : dm >= lim.alert ? 'alert' : dm >= lim.warn ? 'warn' : null;
  const tone = deconned ? 'border-zinc-800 opacity-80' : out ? (deconStage === 'alert' ? 'border-red-500 bg-red-950/50 animate-pulse' : deconStage === 'warn' ? 'border-amber-400 bg-amber-950/50 animate-pulse' : 'border-amber-400/60 bg-amber-950/20') : left <= 0 ? 'border-red-500 bg-red-950/50 animate-pulse' : left <= WARM_MIN ? 'border-amber-400 bg-amber-950/40' : 'border-sky-500/50 bg-sky-500/5';
  const mins = out ? Math.round((new Date(e.exited_at) - new Date(e.entered_at)) / 60000) : null;
  const inDecon = dm === null ? null : Math.round(dm);
  const total = deconned ? Math.round((new Date(e.decon_at) - new Date(e.entered_at)) / 60000) : null;
  return (
    <li className={`flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${tone}`} data-testid={`hz-entry-row-${e.id}`} data-state={deconned ? 'decon' : out ? (deconStage === 'alert' ? 'decon-overdue' : deconStage === 'warn' ? 'decon-warn' : 'out') : left <= 0 ? 'overdue' : left <= WARM_MIN ? 'low' : 'in'}>
      <span className="font-heading uppercase tracking-wide">{e.team}</span>
      <span className="rounded bg-zinc-800 px-1.5 text-[10px] uppercase">Level {e.ppe}</span>
      {e.task && <span className="text-xs text-muted-foreground">{e.task}</span>}
      <span className="ml-auto tabular-nums text-xs">
        In {fmtClock(e.entered_at)}{out ? ` · Out ${fmtClock(e.exited_at)} · ${mins} min hot zone` : left <= 0 ? ` · AIR TIME EXCEEDED by ${Math.ceil(-left)} min` : ` · ${Math.ceil(left)} of ${e.air_min} min air left`}
        {deconned ? ` · Decon ${fmtClock(e.decon_at)} · ${total} min in suit` : inDecon !== null ? ` · in decon ${inDecon} min${deconStage === 'alert' ? ' — DECON OVERDUE' : deconStage === 'warn' ? ' — decon not complete' : ''}` : ''}
      </span>
      <button type="button" disabled={closed} onClick={() => act('post', `/hazmat/entry/${e.id}/vitals/pre`)} title="Pre-entry vitals" className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${e.pre_vitals ? 'bg-emerald-700 text-white' : 'bg-zinc-800 text-muted-foreground'}`} data-testid={`hz-entry-pre-${e.id}`}><HeartPulse className="mr-0.5 inline h-3 w-3" />Pre</button>
      <button type="button" disabled={closed} onClick={() => act('post', `/hazmat/entry/${e.id}/vitals/post`)} title="Post-entry vitals" className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${e.post_vitals ? 'bg-emerald-700 text-white' : 'bg-zinc-800 text-muted-foreground'}`} data-testid={`hz-entry-post-${e.id}`}><HeartPulse className="mr-0.5 inline h-3 w-3" />Post</button>
      {!out && !closed && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => act('post', `/hazmat/entry/${e.id}/exit`)} data-testid={`hz-entry-exit-${e.id}`}><LogOut className="mr-1 h-3.5 w-3.5" /> Out to decon</Button>}
      {out && !deconned && !closed && <Button size="sm" className="h-7 bg-amber-600 px-2 text-xs text-black hover:bg-amber-500" onClick={() => act('post', `/hazmat/entry/${e.id}/decon`)} data-testid={`hz-entry-decon-${e.id}`}><Droplets className="mr-1 h-3.5 w-3.5" /> Decon complete</Button>}
      {deconned && !closed && <button type="button" onClick={() => act('post', `/hazmat/entry/${e.id}/decon`)} className="rounded bg-emerald-800 px-1.5 py-0.5 text-[10px] uppercase text-white" title="Tap to undo decon stamp" data-testid={`hz-entry-decon-undo-${e.id}`}>Decon ✓</button>}
      {!closed && <button type="button" onClick={() => act('delete', `/hazmat/entry/${e.id}`)} className="text-zinc-500 hover:text-red-400" title="Remove entry" data-testid={`hz-entry-delete-${e.id}`}><Trash2 className="h-3.5 w-3.5" /></button>}
    </li>
  );
};

// Board-wide air alarm: chimes + toast when an entry team is inside 5 minutes of its air time (and again when exceeded).
const AirAlarm = ({ h }) => {
  useMinuteTick();
  const inside = (h.entries || []).filter(e => !e.exited_at);
  const low = inside.filter(e => remaining(e) <= WARM_MIN);
  const [seen, setSeen] = useState({});
  useEffect(() => {
    low.forEach(e => { const stage = remaining(e) <= 0 ? 'over' : 'low'; const k = `${e.id}:${stage}`; if (!seen[k]) { chime(); toast.error(stage === 'over' ? `${e.team} — AIR TIME EXCEEDED. Get them out to decon.` : `${e.team} — ${Math.ceil(remaining(e))} min of air left`, { duration: 15000 }); setSeen(s => ({ ...s, [k]: true })); } });
  }, [low, seen]);
  if (!low.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500 bg-red-950/60 px-3 py-2 text-sm text-red-100" data-testid="hz-air-alarm">
      <AlertTriangle className="h-4 w-4 text-red-300" />
      <span className="font-heading uppercase tracking-wide">Air alarm</span>
      {low.map(e => <span key={e.id} className="rounded bg-red-900/70 px-2 py-0.5 text-xs">{e.team}: {remaining(e) <= 0 ? `exceeded by ${Math.ceil(-remaining(e))} min` : `${Math.ceil(remaining(e))} min left`}</span>)}
    </div>
  );
};

// Decon timer: entry teams out of the hot zone past the warn / overdue limits without "decon complete" — chime, toast, banner chip, timeline log (once per stage).
const DeconAlarm = ({ h, act, closed }) => {
  useMinuteTick();
  const lim = deconLimits(h);
  const waiting = (h.entries || []).filter(e => e.exited_at && !e.decon_at).map(e => ({ e, m: deconMins(e) })).filter(x => x.m >= lim.warn);
  const seen = useRef({});
  useEffect(() => {
    waiting.forEach(({ e, m }) => {
      const stage = m >= lim.alert ? 'alert' : 'warn'; const k = `${e.id}:${stage}`;
      if (seen.current[k]) return;
      seen.current[k] = true;
      if (e[`decon_${stage}_at`]) return; // already alarmed (logged) before this page loaded — no repeat chime
      chime();
      toast[stage === 'alert' ? 'error' : 'warning'](stage === 'alert' ? `${e.team} — DECON OVERDUE: out of the hot zone ${Math.round(m)} min, decon not complete` : `${e.team} — out of the hot zone ${Math.round(m)} min without decon complete`, { duration: 15000 });
      if (!closed && !e[`decon_${stage}_at`]) act('post', `/hazmat/entry/${e.id}/decon-alert`, { stage });
    });
  }, [waiting, lim.alert, closed, act]);
  if (!waiting.length) return null;
  const overdue = waiting.some(x => x.m >= lim.alert);
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${overdue ? 'border-red-500 bg-red-950/60 text-red-100' : 'border-amber-400 bg-amber-950/50 text-amber-100'}`} data-testid="hz-decon-alarm" data-stage={overdue ? 'alert' : 'warn'}>
      <Droplets className={`h-4 w-4 ${overdue ? 'text-red-300' : 'text-amber-300'}`} />
      <span className="font-heading uppercase tracking-wide">{overdue ? 'Decon overdue' : 'Decon warning'}</span>
      {waiting.map(({ e, m }) => <span key={e.id} className={`rounded px-2 py-0.5 text-xs ${m >= lim.alert ? 'bg-red-900/70' : 'bg-amber-900/70'}`} data-testid={`hz-decon-chip-${e.id}`}>{e.team}: out {Math.round(m)} min, no decon</span>)}
      <span className="ml-auto text-[10px] opacity-80">warn {lim.warn} · overdue {lim.alert} min</span>
    </div>
  );
};

// Hazmat additions under the benchmarks: material & risk, zones, PPE, tactics/decon, comms & notifications, entry log w/ air clock, weather/wind, Eight-Step reference.
export const HazmatPanel = ({ incident, act }) => {
  const h = incident.hazmat || { material: {}, zones: {}, ppe: {}, tactics: { checks: {} }, comms: { notifications: {} }, entries: [], weather_log: [] };
  const closed = incident.status !== 'active';
  const lvl = HAZMAT_LEVELS.find(([k]) => k === h.material?.level);
  return (
    <div className="space-y-2" data-testid="hazmat-panel">
      <AirAlarm h={h} />
      <DeconAlarm h={h} act={act} closed={closed} />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-yellow-500/60 bg-yellow-950/30 px-3 py-2 text-xs" data-testid="hz-summary">
        <span className="inline-flex items-center gap-1 font-heading uppercase tracking-wide text-yellow-300 text-sm"><Biohazard className="h-4 w-4" /> Hazmat</span>
        {lvl && <span className={`rounded px-2 py-0.5 font-heading uppercase tracking-wide ${lvl[0] === 'III' ? 'bg-red-600 text-white' : lvl[0] === 'II' ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'}`} data-testid="hz-summary-level">{lvl[1]}</span>}
        <span className="text-yellow-100">{h.material?.product || 'Product not yet identified'}</span>
        {h.zones?.wind && <span className="inline-flex items-center gap-1 text-sky-200"><Wind className="h-3.5 w-3.5" /> {h.zones.wind}</span>}
        <span className="ml-auto text-muted-foreground">Approach upwind / uphill · isolate & deny entry · identify before committing</span>
        <PrintWorksheet incident={incident} />
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <Block title="Material ID & risk" icon={Biohazard} tone="text-yellow-400" testid="hz-material-block"><Material h={h} act={act} closed={closed} /></Block>
        <Block title="Control zones & protective actions" icon={Radar} tone="text-yellow-400" testid="hz-zones-block"><Zones h={h} act={act} closed={closed} /></Block>
        <Block title="Entry log & air clock" icon={DoorOpen} tone="text-yellow-400" testid="hz-entry-block"><EntryLog h={h} act={act} closed={closed} /></Block>
        <Block title="PPE selection" icon={Shield} tone="text-yellow-400" testid="hz-ppe-block"><Ppe h={h} act={act} closed={closed} /></Block>
        <Block title="Tactics & decon" icon={Wrench} tone="text-yellow-400" testid="hz-tactics-block"><Tactics h={h} act={act} closed={closed} /></Block>
        <Block title="Comms & notifications" icon={Radio} tone="text-yellow-400" testid="hz-comms-block"><Comms h={h} act={act} closed={closed} /></Block>
        <Block title="Weather / wind log" icon={CloudSun} tone="text-yellow-400" testid="hz-weather-block"><WeatherLog brush={h} act={act} closed={closed} hint="Wind drives the plume — log every shift and re-check zones and the CP." /></Block>
        <Block title="Eight-Step Process reference" icon={ListOrdered} tone="text-yellow-400" testid="hz-steps-block" defaultOpen={false}>
          <ol className="grid gap-1 text-sm sm:grid-cols-2">{EIGHT_STEPS.map((s, i) => <li key={s} className="flex gap-2"><span className="font-heading text-yellow-400">{i + 1}.</span><span>{s}</span></li>)}</ol>
        </Block>
      </div>
    </div>
  );
};
