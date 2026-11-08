import { useEffect, useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { AlertTriangle, CheckSquare, Square, CloudSun, Plus, Flame, ChevronDown, ChevronUp, ClipboardList, CloudDownload, Loader2, Map } from 'lucide-react';
import { fmtClock } from './tacticalUtils';
import { PrintWorksheet } from './PrintWorksheet';
import { WildlandMap } from './WildlandMap';

export const BRUSH_CHECKLIST = [
  ['iap', 'IAP communicated'], ['staging', 'Staging area established'], ['preplans', 'Pre-plans / IRPG used'], ['weather', 'Weather updates to all personnel'],
  ['boundaries', 'Division boundaries communicated'], ['lookouts', 'Lookouts / patrol downwind'], ['complexity', 'Incident complexity analysis done'],
  ['origin', 'Protect area of origin'], ['redflag', 'Red-flag tactical pause (1330–1630)'], ['briefings', 'Frequent briefings'], ['logistics', 'Logistical support'], ['projection', '30-minute projection'],
];
const WATCH_OUTS = [
  'Small fires or deceptively quiet areas of large fires',
  'Light fuels — grass, herbs, light brush',
  'Unexpected shift in wind direction or speed',
  'Fire responding to topography and running uphill',
];
// Fire-danger quick reference (NWCG-style thresholds): low → moderate → high → extreme
const DANGER = [
  ['Time of day', '2000–1000', '1000–1200', '1600–2000', '1200–1600'], ['Relative humidity', '>45%', '35–45%', '20–35%', '<20%'], ['Wind', 'Calm', '<10 mph', '10–20 mph', '>20 mph'],
  ['Slope', 'Flat', '<15%', '15–30%', '>30%'], ['Flame length', "<2'", "2–4'", "4–8'", ">8'"], ['Fine dead fuel moisture', '>8%', '6–8%', '4–6%', '<4%'], ['Prob. of ignition', '<50', '50–60', '60–70', '>70'],
];
const DANGER_BG = ['bg-emerald-700/70', 'bg-yellow-500/80 text-black', 'bg-orange-500/80 text-black', 'bg-red-600/80'];
export const BRIEFING = [['situation', 'Situation'], ['mission', 'Mission / Execution'], ['communication', 'Communication'], ['service', 'Service / Support'], ['risk', 'Risk Management'], ['questions', 'Questions / Concerns']];

const Checklist = ({ brush, act, closed }) => (
  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3" data-testid="brush-checklist">
    {BRUSH_CHECKLIST.map(([key, label]) => {
      const c = brush.checklist?.[key];
      return (
        <button key={key} type="button" disabled={closed} onClick={() => act('post', `/brush/checklist/${key}/toggle`)} data-testid={`brush-check-${key}`} data-done={c ? 'true' : 'false'}
          className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm transition-colors ${c ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : key === 'redflag' ? 'border-red-500/50 bg-red-950/30 text-red-200 hover:border-red-400' : 'border-zinc-700 bg-zinc-900/60 hover:border-zinc-500'} disabled:opacity-70`}>
          {c ? <CheckSquare className="h-4 w-4 text-emerald-400 shrink-0" /> : <Square className="h-4 w-4 text-zinc-500 shrink-0" />}
          <span className="flex-1 leading-tight">{label}</span>
          {c && <span className="text-[10px] tabular-nums opacity-80">{fmtClock(c.at)}</span>}
        </button>
      );
    })}
  </div>
);

export const WeatherLog = ({ brush, act, closed, hint }) => {
  const [f, setF] = useState({ temp: '', rh: '', wind: '', change: '' });
  const [auto, setAuto] = useState(false);
  const add = async () => { if (await act('post', `/brush/weather?tz=${-new Date().getTimezoneOffset()}`, f)) setF({ temp: '', rh: '', wind: '', change: '' }); };
  const pull = async () => { setAuto(true); await act('post', `/brush/weather/auto?tz=${-new Date().getTimezoneOffset()}`); setAuto(false); };
  const log = [...(brush.weather_log || [])].reverse();
  return (
    <div className="space-y-2" data-testid="brush-weather">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{hint || 'Base all actions on current and expected fire behavior — log each weather update.'}
          {!closed && <button type="button" onClick={() => act('post', '/reminders', { kind: 'weather', enabled: !!brush.weather_reminders_off })} className={`ml-2 underline-offset-2 hover:underline ${brush.weather_reminders_off ? 'text-amber-300' : 'text-sky-300'}`} data-testid="wx-reminders-toggle">
            {brush.weather_reminders_off ? '30-min weather checks are off — turn on' : '30-min weather checks on — turn off'}
          </button>}
        </p>
        {!closed && <Button size="sm" onClick={pull} disabled={auto} className="h-8 shrink-0 bg-sky-700 hover:bg-sky-600" data-testid="wx-auto">{auto ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <CloudDownload className="h-4 w-4 mr-1" />} Pull current weather</Button>}
      </div>
      {!closed && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          <Input value={f.temp} onChange={e => setF({ ...f, temp: e.target.value })} placeholder="Temp °F" className="h-9" data-testid="wx-temp" />
          <Input value={f.rh} onChange={e => setF({ ...f, rh: e.target.value })} placeholder="RH %" className="h-9" data-testid="wx-rh" />
          <Input value={f.wind} onChange={e => setF({ ...f, wind: e.target.value })} placeholder="Winds (dir / mph)" className="h-9" data-testid="wx-wind" />
          <Input value={f.change} onChange={e => setF({ ...f, change: e.target.value })} placeholder="Upcoming change?" className="h-9" data-testid="wx-change" onKeyDown={e => e.key === 'Enter' && add()} />
          <Button size="sm" variant="outline" className="h-9" onClick={add} disabled={!Object.values(f).some(v => v.trim())} data-testid="wx-add"><Plus className="h-4 w-4 mr-1" /> Log</Button>
        </div>
      )}
      {log.length > 0 && (
        <table className="w-full text-xs" data-testid="wx-table">
          <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-normal">Time</th><th className="pr-2 font-normal">Temp</th><th className="pr-2 font-normal">RH</th><th className="pr-2 font-normal">Winds</th><th className="font-normal">Upcoming change</th></tr></thead>
          <tbody>{log.map(w => <tr key={w.id} className="border-t border-zinc-800" data-testid={`wx-row-${w.id}`}><td className="py-1 pr-2 tabular-nums">{fmtClock(w.at)}{w.source && <span className="ml-1 text-[9px] uppercase text-sky-400" title={w.condition || w.source}>auto</span>}</td><td className="pr-2">{w.temp || '—'}</td><td className="pr-2">{w.rh || '—'}</td><td className="pr-2">{w.wind || '—'}</td><td>{w.change || w.condition || '—'}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
};

const Briefing = ({ brush, act, closed }) => {
  const [v, setV] = useState(brush.briefing || {});
  useEffect(() => { setV(brush.briefing || {}); }, [brush.briefing]);
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="brush-briefing">
      {BRIEFING.map(([key, label]) => (
        <label key={key} className="space-y-1 text-xs">
          <span className="font-heading uppercase tracking-wide text-muted-foreground">{label}</span>
          <Textarea value={v[key] || ''} disabled={closed} rows={2} onChange={e => setV({ ...v, [key]: e.target.value })} onBlur={() => (v[key] || '') !== (brush.briefing?.[key] || '') && act('patch', '/brush/briefing', { field: key, text: v[key] || '' })} className="min-h-[52px] text-sm" data-testid={`briefing-${key}`} />
        </label>
      ))}
    </div>
  );
};

const DangerTable = () => (
  <table className="w-full text-[11px] text-center" data-testid="fire-danger-table">
    <thead><tr><th className="text-left font-normal text-muted-foreground py-1">Fire danger</th>{['Low', 'Moderate', 'High', 'Extreme'].map((h, i) => <th key={h} className={`py-1 font-heading uppercase tracking-wide ${DANGER_BG[i]}`}>{h}</th>)}</tr></thead>
    <tbody>{DANGER.map(([k, ...vals]) => <tr key={k} className="border-t border-zinc-800"><td className="text-left py-1 pr-2 text-muted-foreground">{k}</td>{vals.map((val, i) => <td key={i} className={`py-1 tabular-nums ${DANGER_BG[i]} bg-opacity-30`}>{val}</td>)}</tr>)}</tbody>
  </table>
);

export const Block = ({ title, icon: Icon, children, testid, defaultOpen = true, tone = 'text-orange-400' }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/40" data-testid={testid}>
      <button type="button" onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-2 px-3 py-2 text-left" data-testid={`${testid}-toggle`}>
        <Icon className={`h-4 w-4 ${tone}`} /><span className="font-heading uppercase tracking-wide">{title}</span><span className="ml-auto text-muted-foreground">{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>
      </button>
      {open && <div className="border-t border-zinc-800 p-3">{children}</div>}
    </section>
  );
};

// Brush / grass fire additions under the benchmarks: IC watch-outs, wildland checklist, weather log, fire-danger reference, briefing notes.
export const BrushPanel = ({ incident, act, viewOnly = false }) => {
  const brush = incident.brush || { checklist: {}, weather_log: [], briefing: {} };
  const closed = incident.status !== 'active';
  return (
    <div className="space-y-2" data-testid="brush-panel">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/60 bg-red-950/40 px-3 py-2" data-testid="brush-watch-outs">
        <span className="inline-flex items-center gap-1 font-heading uppercase tracking-wide text-red-300 text-sm"><AlertTriangle className="h-4 w-4" /> IC watch out</span>
        {WATCH_OUTS.map((w, i) => <span key={w} className="rounded-md bg-red-900/50 px-2 py-0.5 text-xs text-red-100"><span className="font-semibold mr-1">{i + 1}.</span>{w}</span>)}
        <span className="ml-auto"><PrintWorksheet incident={incident} kind="brush" /></span>
      </div>
      <Block title="Live map — crews, perimeters, LCES" icon={Map} testid="brush-map-block"><WildlandMap incident={incident} act={act} viewOnly={viewOnly} /></Block>
      <div className="grid gap-2 lg:grid-cols-2">
        <Block title="Wildland checklist" icon={ClipboardList} testid="brush-checklist-block"><Checklist brush={brush} act={act} closed={closed} /></Block>
        <Block title="Weather log" icon={CloudSun} testid="brush-weather-block"><WeatherLog brush={brush} act={act} closed={closed} /></Block>
        <Block title="Briefing notes" icon={Flame} testid="brush-briefing-block"><Briefing brush={brush} act={act} closed={closed} /></Block>
        <Block title="Fire danger reference" icon={Flame} testid="brush-danger-block" defaultOpen={false}><DangerTable /></Block>
      </div>
    </div>
  );
};
