import { useEffect, useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Car, CheckSquare, Square, ShieldAlert, Plane, TrafficCone, Users, Zap, Trash2, Plus, Printer, Loader2, AlertOctagon } from 'lucide-react';
import { toast } from 'sonner';
import { fmtClock } from './tacticalUtils';
import { Block } from './BrushPanel';
import { Patients, EntrapmentAlarm, trappedMin } from './MvcPatients';
import { mvcHazardsMissing } from './BenchmarksBar';
import { VehicleRescueDialog } from './VehicleRescueDialog';
import { useAuth } from '../../context/AuthContext';

export const MVC_HAZARDS = [['blocking', 'Apparatus blocking / traffic control', 'Workspace shielded'], ['line', 'Charged protection line deployed', '1¾" or dry chem'], ['battery', '12V battery disconnected', 'Or isolated'],
  ['hv', 'High-voltage system isolated', 'EV / hybrid — orange cables, service disconnect, wait 5–10 min'], ['stab', 'Vehicle physically stabilized', '4-point crib / chocks / struts'], ['srs', 'SRS / airbag systems checked', '"Peel & peek" trim before cutting'],
  ['glass', 'Glass management completed', 'Soft / hard glass managed'], ['fuel', 'Fuel / fluid leaks controlled', 'Absorbent, dike, foam'], ['tools', 'Tool staging area established', 'Tarp deployed, tools idled']];
export const CRITICAL = ['blocking', 'line', 'battery', 'stab', 'srs'];
export const VEHICLE_TYPES = ['', 'Sedan', 'SUV', 'Pickup', 'Van', 'EV', 'Hybrid', 'Commercial / Truck', 'Bus', 'Motorcycle', 'Other'];
export const POSITIONS = ['', 'On wheels', 'On side', 'On roof', 'Over embankment', 'Into structure / pole', 'Under-ride'];
export const BLOCK_PLANS = [['Block left', 'Apparatus angled to shield the work area from the left lane'], ['Block right', 'Apparatus angled to shield from the right lane'], ['Lane + 1', 'Close the incident lane plus one adjacent lane'], ['Full closure', 'All lanes closed — detour upstream'], ['Shoulder only', 'Work area on the shoulder, taper for the right lane']];

const PrintWorksheet = ({ incident }) => {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    const win = window.open('', '_blank');
    if (win) win.document.write('<title>MVC worksheet</title><p style="font:14px sans-serif;padding:24px">Building the extrication tactical worksheet…</p>');
    setBusy(true);
    try {
      const r = await api.get(`/tactical/incidents/${incident.id}/mvc/worksheet.pdf`, { params: { tz: -new Date().getTimezoneOffset() }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
      if (win && safari) win.location.href = url;
      else if (win) { win.document.open(); win.document.write(`<!doctype html><title>MVC worksheet #${incident.number}</title><body style="margin:0"><iframe src="${url}" style="border:0;width:100vw;height:100vh" title="MVC worksheet"></iframe></body>`); win.document.close(); }
      else { const a = document.createElement('a'); a.href = url; a.download = `mvc-worksheet-${incident.number}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch { if (win) win.close(); toast.error('Could not build the worksheet PDF'); }
    finally { setBusy(false); }
  };
  return <Button size="sm" variant="outline" onClick={open} disabled={busy} className="h-7 gap-1.5 border-sky-500/50 text-xs text-sky-200 hover:bg-sky-500/10" title="One-page extrication tactical worksheet for the command post clipboard" data-testid="mvc-print-worksheet">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />} Print worksheet</Button>;
};

// Text field saved on blur through PATCH /mvc/field.
const F = ({ m, section, field, label, act, closed, placeholder, wide }) => {
  const saved = m[section]?.[field] || '';
  const [v, setV] = useState(saved);
  useEffect(() => { setV(saved); }, [saved]);
  return (
    <label className={`space-y-0.5 text-xs ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="font-heading uppercase tracking-wide text-muted-foreground">{label}</span>
      <Input value={v} disabled={closed} placeholder={placeholder} onChange={e => setV(e.target.value)} onBlur={() => v !== saved && act('patch', '/mvc/field', { section, field, text: v })} className="h-9 text-sm" data-testid={`mvc-${section}-${field}`} />
    </label>
  );
};

const VehicleRow = ({ v, act, closed }) => {
  const [notes, setNotes] = useState(v.notes || ''), [stab, setStab] = useState(v.stabilization || ''), [mm, setMm] = useState(v.make_model || '');
  useEffect(() => { setNotes(v.notes || ''); setStab(v.stabilization || ''); setMm(v.make_model || ''); }, [v.notes, v.stabilization, v.make_model]);
  const [lookup, setLookup] = useState(false);
  const hv = v.type === 'EV' || v.type === 'Hybrid';
  const apply = (sheet) => {
    const pt = (sheet.powertrain || '').toLowerCase();
    const type = pt.includes('electric') || pt.includes('fuel cell') ? 'EV' : pt.includes('hybrid') ? 'Hybrid' : v.type;
    const note = [sheet.hv_cable_routing && `HV: ${sheet.hv_cable_routing}`, sheet.service_disconnect && `Disconnect: ${sheet.service_disconnect}`].filter(Boolean).join(' · ');
    act('patch', `/mvc/vehicles/${v.id}`, { make_model: sheet.vehicle || mm, type, notes: note ? `${note}${v.notes ? ` · ${v.notes}` : ''}`.slice(0, 300) : v.notes });
  };
  return (
    <li className={`space-y-1.5 rounded-md border px-2 py-1.5 text-sm ${hv ? 'border-orange-500/60 bg-orange-950/20' : 'border-zinc-800'}`} data-testid={`mvc-vehicle-${v.id}`} data-hv={hv ? 'true' : 'false'}>
      <div className="grid items-center gap-1.5 sm:grid-cols-[44px_120px_150px_1fr_auto]">
        <span className="font-heading text-base uppercase">{v.label}</span>
        <select value={v.type || ''} disabled={closed} onChange={e => act('patch', `/mvc/vehicles/${v.id}`, { type: e.target.value })} className="h-8 rounded-md border border-input bg-background px-1.5 text-xs" data-testid={`mvc-vehicle-type-${v.id}`}>{VEHICLE_TYPES.map(o => <option key={o} value={o}>{o || 'Type —'}</option>)}</select>
        <select value={v.position || ''} disabled={closed} onChange={e => act('patch', `/mvc/vehicles/${v.id}`, { position: e.target.value })} className="h-8 rounded-md border border-input bg-background px-1.5 text-xs" data-testid={`mvc-vehicle-position-${v.id}`}>{POSITIONS.map(o => <option key={o} value={o}>{o || 'Position —'}</option>)}</select>
        <div className="flex items-center gap-1">
          <Input value={mm} disabled={closed} placeholder="Year make model (2022 Tesla Model Y)" onChange={e => setMm(e.target.value)} onBlur={() => mm !== (v.make_model || '') && act('patch', `/mvc/vehicles/${v.id}`, { make_model: mm })} className="h-8 text-xs" data-testid={`mvc-vehicle-make-${v.id}`} />
          <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1 border-orange-500/60 px-2 text-xs text-orange-200" onClick={() => setLookup(true)} title="Look up HV cables, airbags and no-cut zones for this vehicle" data-testid={`mvc-vehicle-lookup-${v.id}`}><Zap className="h-3.5 w-3.5" /> Hazards</Button>
        </div>
        <span className="flex items-center gap-1.5">{hv && <span className="inline-flex items-center gap-0.5 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white" title="High-voltage: isolate before cutting"><Zap className="h-3 w-3" /> HV</span>}
          {!closed && <button type="button" onClick={() => act('delete', `/mvc/vehicles/${v.id}`)} className="text-zinc-500 hover:text-red-400" title="Remove vehicle" data-testid={`mvc-vehicle-delete-${v.id}`}><Trash2 className="h-3.5 w-3.5" /></button>}</span>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <Input value={stab} disabled={closed} placeholder="Stabilization (cribbing, struts, chocks)" onChange={e => setStab(e.target.value)} onBlur={() => stab !== (v.stabilization || '') && act('patch', `/mvc/vehicles/${v.id}`, { stabilization: stab })} className="h-8 text-xs" data-testid={`mvc-vehicle-stab-${v.id}`} />
        <Input value={notes} disabled={closed} placeholder="Notes / hazards (leaking fuel, undeployed bags…)" onChange={e => setNotes(e.target.value)} onBlur={() => notes !== (v.notes || '') && act('patch', `/mvc/vehicles/${v.id}`, { notes })} className="h-8 text-xs" data-testid={`mvc-vehicle-notes-${v.id}`} />
      </div>
      {lookup && <VehicleRescueDialog open onOpenChange={(o) => !o && setLookup(false)} initial={mm} onApply={closed ? null : apply} />}
    </li>
  );
};

const Vehicles = ({ m, act, closed }) => {
  const [lookup, setLookup] = useState(false);
  return (
    <div className="space-y-1.5" data-testid="mvc-vehicles">
      {(m.vehicles || []).length === 0 ? <p className="text-xs text-muted-foreground">No vehicles logged. Add each vehicle — EV / hybrid flags the high-voltage check red until it is isolated. Use <b>Hazards</b> to look up HV cables, airbags and no-cut zones by year / make / model.</p>
        : <ul className="space-y-1.5" data-testid="mvc-vehicle-list">{m.vehicles.map(v => <VehicleRow key={v.id} v={v} act={act} closed={closed} />)}</ul>}
      <div className="flex flex-wrap gap-1.5">
        {!closed && ['Sedan', 'SUV', 'Pickup', 'EV', 'Commercial / Truck'].map(t => <Button key={t} size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => act('post', '/mvc/vehicles', { type: t })} data-testid={`mvc-add-vehicle-${t.split(' ')[0].toLowerCase()}`}><Plus className="h-3.5 w-3.5" /> {t}</Button>)}
        {!closed && <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => act('post', '/mvc/vehicles', {})} data-testid="mvc-add-vehicle-other"><Plus className="h-3.5 w-3.5" /> Other</Button>}
        <Button size="sm" variant="outline" className="ml-auto h-8 gap-1 border-orange-500/60 text-xs text-orange-200" onClick={() => setLookup(true)} data-testid="mvc-vehicle-lookup"><Zap className="h-3.5 w-3.5" /> Vehicle hazard lookup</Button>
      </div>
      {lookup && <VehicleRescueDialog open onOpenChange={(o) => !o && setLookup(false)} />}
    </div>
  );
};

const Hazards = ({ m, incident, act, closed }) => {
  const hasHv = (m.vehicles || []).some(v => v.type === 'EV' || v.type === 'Hybrid');
  const missing = mvcHazardsMissing(incident);
  const ov = m.hazard_override;
  const [reason, setReason] = useState('');
  const [ask, setAsk] = useState(false);
  const override = async () => { if (await act('post', '/mvc/hazards/override', { reason })) { setAsk(false); setReason(''); } };
  return (
    <div className="space-y-2" data-testid="mvc-hazards">
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {MVC_HAZARDS.map(([k, label, hint]) => { const c = m.hazards?.[k]; const urgent = !c && (CRITICAL.includes(k) || (k === 'hv' && hasHv)); const hvRed = k === 'hv' && hasHv && !c; return (
          <button key={k} type="button" disabled={closed} onClick={() => act('post', `/mvc/hazards/${k}/toggle`)} data-testid={`mvc-hazard-${k}`} data-done={c ? 'true' : 'false'} data-urgent={urgent ? 'true' : 'false'}
            className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm ${c ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : hvRed ? 'border-red-500 bg-red-950/50 text-red-100 animate-pulse' : urgent ? 'border-amber-500/50 bg-zinc-900/60 hover:border-amber-400' : 'border-zinc-700 bg-zinc-900/60 hover:border-zinc-500'} disabled:opacity-70`}>
            {c ? <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> : hvRed ? <Zap className="mt-0.5 h-4 w-4 shrink-0 text-red-300" /> : <Square className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />}
            <span className="flex-1 leading-tight"><span className="block">{label}{hvRed && <span className="ml-1 text-[10px] font-semibold uppercase">— EV on scene</span>}</span><span className="block text-[10px] text-muted-foreground">{hint}</span></span>
            {c && <span className="text-[10px] tabular-nums opacity-80">{fmtClock(c.at)}</span>}
          </button>); })}
      </div>
      <div className={`flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${ov ? 'border-red-500 bg-red-950/40 text-red-100' : missing.length ? 'border-amber-500/40 bg-amber-950/20 text-amber-100' : 'border-emerald-500/40 bg-emerald-500/5 text-emerald-200'}`} data-testid="mvc-cut-status" data-ok={ov || !missing.length ? 'true' : 'false'}>
        <ShieldAlert className="h-4 w-4 shrink-0" />
        {ov ? <span className="flex-1"><span className="font-heading uppercase tracking-wide">Emergency extrication override</span> — {ov.by} at {fmtClock(ov.at)}{ov.reason ? ` · ${ov.reason}` : ''}{ov.unverified?.length ? ` · unverified: ${ov.unverified.join(', ')}` : ''}</span>
          : missing.length ? <span className="flex-1"><span className="font-heading uppercase tracking-wide">Not clear to cut</span> — verify {missing.join(', ')}</span>
            : <span className="flex-1"><span className="font-heading uppercase tracking-wide">Clear to cut</span> — critical hazards verified</span>}
        {!closed && (ov ? <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={override} data-testid="mvc-override-withdraw">Withdraw override</Button>
          : missing.length > 0 && !ask && <Button size="sm" className="h-7 gap-1 bg-red-700 px-2 text-xs hover:bg-red-600" onClick={() => setAsk(true)} data-testid="mvc-override-btn"><AlertOctagon className="h-3.5 w-3.5" /> Emergency extrication override</Button>)}
      </div>
      {ask && !ov && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-red-500/60 bg-red-950/30 p-2" data-testid="mvc-override-form">
          <span className="text-xs text-red-100">Rapid extrication — IC accepts the risk. Reason (patient status, fire, etc.):</span>
          <Input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. patient unresponsive, fire impinging" className="h-8 flex-1 text-xs" data-testid="mvc-override-reason" onKeyDown={e => e.key === 'Enter' && override()} />
          <Button size="sm" className="h-8 bg-red-700 text-xs hover:bg-red-600" onClick={override} data-testid="mvc-override-confirm">Override & log</Button>
          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setAsk(false)} data-testid="mvc-override-cancel">Cancel</Button>
        </div>
      )}
    </div>
  );
};

const Blocking = ({ m, act, closed }) => (
  <div className="space-y-2" data-testid="mvc-blocking">
    <div className="flex flex-wrap gap-1.5" data-testid="mvc-block-plans">
      {BLOCK_PLANS.map(([k, hint]) => <button key={k} type="button" disabled={closed} title={hint} onClick={() => act('patch', '/mvc/field', { section: 'blocking', field: 'plan', text: m.blocking?.plan === k ? '' : k })} data-testid={`mvc-block-${k.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
        className={`rounded-md border px-2.5 py-1 text-xs font-heading uppercase tracking-wide ${m.blocking?.plan === k ? 'border-amber-400 bg-amber-500 text-black' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`}>{k}</button>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <F m={m} section="blocking" field="apparatus" label="Blocking apparatus" placeholder="E10 block left, T12 upstream" act={act} closed={closed} />
      <F m={m} section="blocking" field="upstream" label="Upstream warning / taper" placeholder="Arrow board 500 ft, cones 100 ft taper, PD at ramp" act={act} closed={closed} />
      <F m={m} section="blocking" field="notes" label="Traffic / DOT / PD notes" placeholder="Highway closed both directions, DOT notified" act={act} closed={closed} wide />
    </div>
  </div>
);

const Lz = ({ m, act, closed }) => (
  <div className="space-y-2" data-testid="mvc-lz">
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-heading uppercase tracking-wide text-muted-foreground">Air medical requested</span>
      {[['Y', 'Yes — LZ'], ['N', 'No']].map(([k, l]) => <button key={k} type="button" disabled={closed} onClick={() => act('patch', '/mvc/field', { section: 'lz', field: 'requested', text: m.lz?.requested === k ? '' : k })} data-testid={`mvc-lz-${k}`}
        className={`rounded-md border px-3 py-1 text-xs font-heading uppercase tracking-wide ${m.lz?.requested === k ? (k === 'Y' ? 'border-sky-400 bg-sky-600 text-white' : 'border-zinc-500 bg-zinc-700 text-white') : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`}>{l}</button>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <F m={m} section="lz" field="location" label="LZ location" placeholder="Church lot NE corner, 100×100, wires on the south side" act={act} closed={closed} />
      <F m={m} section="lz" field="contact" label="LZ officer / contact channel" placeholder="E15 LZ — Tac 3 / air-to-ground" act={act} closed={closed} />
      <F m={m} section="lz" field="unit" label="Aircraft" placeholder="Air 1 / PHI 7" act={act} closed={closed} />
      <F m={m} section="lz" field="eta" label="ETA" placeholder="12 min" act={act} closed={closed} />
    </div>
  </div>
);

// MVC / extrication additions under the benchmarks: patient tracker + 20-min clock, vehicles & hazard checklist with emergency override, blocking plan, LZ.
export const MvcPanel = ({ incident, act }) => {
  const m = incident.mvc || { vehicles: [], patients: [], hazards: {}, blocking: {}, lz: {} };
  const closed = incident.status !== 'active';
  const trapped = (m.patients || []).filter(p => p.entrapped && !p.extricated_at);
  const worst = trapped.length ? Math.max(...trapped.map(trappedMin)) : null;
  return (
    <div className="space-y-2" data-testid="mvc-panel">
      <EntrapmentAlarm m={m} />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/60 bg-sky-950/30 px-3 py-2 text-xs" data-testid="mvc-summary">
        <span className="inline-flex items-center gap-1 font-heading uppercase tracking-wide text-sky-300 text-sm"><Car className="h-4 w-4" /> MVC / Extrication</span>
        <span className="rounded bg-zinc-800 px-2 py-0.5" data-testid="mvc-summary-vehicles">{(m.vehicles || []).length} vehicle{(m.vehicles || []).length === 1 ? '' : 's'}</span>
        <span className="rounded bg-zinc-800 px-2 py-0.5" data-testid="mvc-summary-patients">{(m.patients || []).length} patient{(m.patients || []).length === 1 ? '' : 's'}</span>
        {trapped.length > 0 && <span className={`rounded px-2 py-0.5 font-heading uppercase tracking-wide ${worst >= 20 ? 'bg-red-600 text-white' : worst >= 15 ? 'bg-amber-500 text-black' : 'bg-sky-700 text-white'}`} data-testid="mvc-summary-trapped">{trapped.length} entrapped · {Math.floor(worst)} min</span>}
        {m.lz?.requested === 'Y' && <span className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-0.5 text-white"><Plane className="h-3 w-3" /> Air medical{m.lz.eta ? ` · ETA ${m.lz.eta}` : ''}</span>}
        {m.blocking?.plan && <span className="inline-flex items-center gap-1 rounded bg-amber-500/80 px-2 py-0.5 text-black"><TrafficCone className="h-3 w-3" /> {m.blocking.plan}</span>}
        <span className="ml-auto text-muted-foreground">Block → protect → stabilize → isolate power → peel & peek → glass → cut</span>
        <PrintWorksheet incident={incident} />
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <Block title="Patient tracker & entrapment clock" icon={Users} tone="text-sky-400" testid="mvc-patients-block"><Patients m={m} act={act} closed={closed} /></Block>
        <Block title="Safety & hazard checklist — verify before cutting" icon={ShieldAlert} tone="text-sky-400" testid="mvc-hazards-block"><Hazards m={m} incident={incident} act={act} closed={closed} /></Block>
        <Block title="Vehicles" icon={Car} tone="text-sky-400" testid="mvc-vehicles-block"><Vehicles m={m} act={act} closed={closed} /></Block>
        <Block title="Blocking plan & traffic control" icon={TrafficCone} tone="text-sky-400" testid="mvc-blocking-block"><Blocking m={m} act={act} closed={closed} /></Block>
        <Block title="Air medical / landing zone" icon={Plane} tone="text-sky-400" testid="mvc-lz-block"><Lz m={m} act={act} closed={closed} /></Block>
      </div>
    </div>
  );
};
