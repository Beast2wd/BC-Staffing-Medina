import { useEffect, useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { UserPlus, Trash2, Lock, Unlock, Ambulance, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { fmtClock, chime } from './tacticalUtils';

export const ENTRAP_MIN = 20, ENTRAP_WARN = 15;
export const TRIAGE = [['R', 'Red — immediate', 'bg-red-600 text-white border-red-500'], ['Y', 'Yellow — delayed', 'bg-yellow-400 text-black border-yellow-300'], ['G', 'Green — minor', 'bg-emerald-600 text-white border-emerald-500'], ['B', 'Black — deceased', 'bg-zinc-950 text-zinc-200 border-zinc-600']];
export const TRIAGE_CLS = Object.fromEntries(TRIAGE.map(([k, , c]) => [k, c]));
const PLANS = ['', 'Door pop', 'Roof flap / removal', 'B-post rip', 'Dash roll / lift', 'Third door', 'Tunneling (trunk)', 'Side-out', 'Lift & stabilize (under vehicle)', 'Other'];
const useTick = () => { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s(n => n + 1), 10000); return () => clearInterval(t); }, []); };
export const trappedMin = (p) => (Date.now() - new Date(p.entrapped_at || p.at).getTime()) / 60000;

// Board-wide entrapment alarm — amber at 15 min, chime + red "GOLDEN 20" at 20 min for every patient still trapped.
export const EntrapmentAlarm = ({ m }) => {
  useTick();
  const trapped = (m.patients || []).filter(p => p.entrapped && !p.extricated_at);
  const hot = trapped.filter(p => trappedMin(p) >= ENTRAP_WARN);
  const [seen, setSeen] = useState({});
  useEffect(() => {
    hot.forEach(p => { const stage = trappedMin(p) >= ENTRAP_MIN ? 'over' : 'warn'; const k = `${p.id}:${stage}`; if (!seen[k]) { chime(); toast.error(stage === 'over' ? `${p.label} — GOLDEN 20 EXCEEDED. Consider emergency extrication.` : `${p.label} — ${Math.ceil(ENTRAP_MIN - trappedMin(p))} min to the 20-minute mark`, { duration: 15000 }); setSeen(s => ({ ...s, [k]: true })); } });
  }, [hot, seen]);
  if (!hot.length) return null;
  const over = hot.some(p => trappedMin(p) >= ENTRAP_MIN);
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${over ? 'border-red-500 bg-red-950/60 text-red-100 animate-pulse' : 'border-amber-400 bg-amber-950/50 text-amber-100'}`} data-testid="mvc-entrap-alarm" data-stage={over ? 'over' : 'warn'}>
      <AlertTriangle className="h-4 w-4" />
      <span className="font-heading uppercase tracking-wide">{over ? 'Golden 20 exceeded' : 'Entrapment clock'}</span>
      {hot.map(p => <span key={p.id} className="rounded bg-black/30 px-2 py-0.5 text-xs tabular-nums">{p.label}: {Math.floor(trappedMin(p))} min trapped</span>)}
    </div>
  );
};

const Field = ({ p, field, act, closed, placeholder, className, testid }) => {
  const saved = p[field] || '';
  const [v, setV] = useState(saved);
  useEffect(() => { setV(saved); }, [saved]);
  return <Input value={v} disabled={closed} placeholder={placeholder} onChange={e => setV(e.target.value)} onBlur={() => v !== saved && act('patch', `/mvc/patients/${p.id}`, { [field]: v })} className={`h-8 text-sm ${className || ''}`} data-testid={testid} />;
};

const PatientRow = ({ p, vehicles, act, closed }) => {
  useTick();
  const trapped = p.entrapped && !p.extricated_at, mins = trappedMin(p);
  const tone = p.transported_at ? 'border-zinc-800 opacity-75' : p.extricated_at ? 'border-emerald-500/50 bg-emerald-500/5' : trapped ? (mins >= ENTRAP_MIN ? 'border-red-500 bg-red-950/50' : mins >= ENTRAP_WARN ? 'border-amber-400 bg-amber-950/40' : 'border-sky-500/50 bg-sky-500/5') : 'border-zinc-700';
  const [tx, setTx] = useState({ unit: '', destination: '' });
  const [showTx, setShowTx] = useState(false);
  const transport = async () => { if (await act('post', `/mvc/patients/${p.id}/transported`, tx)) { setShowTx(false); setTx({ unit: '', destination: '' }); } };
  const trappedFor = p.extricated_at ? Math.round((new Date(p.extricated_at) - new Date(p.entrapped_at || p.at)) / 60000) : null;
  return (
    <li className={`space-y-1.5 rounded-md border px-2.5 py-2 text-sm ${tone}`} data-testid={`mvc-patient-${p.id}`} data-state={p.transported_at ? 'transported' : p.extricated_at ? 'extricated' : trapped ? (mins >= ENTRAP_MIN ? 'over' : mins >= ENTRAP_WARN ? 'warn' : 'trapped') : 'open'}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-heading text-base uppercase tracking-wide">{p.label}</span>
        <select value={p.vehicle || ''} disabled={closed} onChange={e => act('patch', `/mvc/patients/${p.id}`, { vehicle: e.target.value })} className="h-8 rounded-md border border-input bg-background px-1.5 text-xs" data-testid={`mvc-patient-vehicle-${p.id}`}>
          <option value="">Veh —</option>{vehicles.map(v => <option key={v.id} value={v.label}>{v.label}{v.type ? ` ${v.type}` : ''}</option>)}<option value="Pedestrian">Pedestrian</option>
        </select>
        <div className="flex gap-1" data-testid={`mvc-patient-triage-${p.id}`}>
          {TRIAGE.map(([k, title, cls]) => <button key={k} type="button" disabled={closed} title={title} onClick={() => act('patch', `/mvc/patients/${p.id}`, { triage: p.triage === k ? '' : k })} className={`h-8 w-8 rounded-md border font-heading text-sm ${p.triage === k ? cls : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`mvc-triage-${k}-${p.id}`}>{k}</button>)}
        </div>
        <span className="ml-auto text-xs tabular-nums">
          {trapped ? <span className={mins >= ENTRAP_MIN ? 'font-semibold text-red-300' : mins >= ENTRAP_WARN ? 'text-amber-300' : 'text-sky-200'}>Trapped {fmtClock(p.entrapped_at)} · {Math.floor(mins)} min{mins >= ENTRAP_MIN ? ' · GOLDEN 20 EXCEEDED' : ` · ${Math.ceil(ENTRAP_MIN - mins)} to 20`}</span>
            : p.extricated_at ? <span className="text-emerald-200">Extricated {fmtClock(p.extricated_at)}{p.entrapped ? ` · ${trappedFor} min trapped` : ''}</span> : <span className="text-muted-foreground">Not trapped</span>}
          {p.transported_at && <span className="text-muted-foreground"> · Transported {fmtClock(p.transported_at)}{p.transport_unit ? ` by ${p.transport_unit}` : ''}{p.destination ? ` → ${p.destination}` : ''}</span>}
        </span>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-[1fr_1.4fr_1fr]">
        <Field p={p} field="location" act={act} closed={closed} placeholder="Seat / location (driver, rear left…)" testid={`mvc-patient-location-${p.id}`} />
        <Field p={p} field="condition" act={act} closed={closed} placeholder="Condition (A&O, chest pain, pinned legs…)" testid={`mvc-patient-condition-${p.id}`} />
        <select value={PLANS.includes(p.plan) ? p.plan : (p.plan ? 'Other' : '')} disabled={closed} onChange={e => act('patch', `/mvc/patients/${p.id}`, { plan: e.target.value })} className="h-8 rounded-md border border-input bg-background px-1.5 text-xs" data-testid={`mvc-patient-plan-${p.id}`}>
          {PLANS.map(o => <option key={o} value={o}>{o || 'Extrication plan —'}</option>)}
        </select>
      </div>
      {!closed && (
        <div className="flex flex-wrap items-center gap-1.5">
          {!p.extricated_at && <Button size="sm" variant="outline" className={`h-7 gap-1 px-2 text-xs ${p.entrapped ? 'border-amber-400/60 text-amber-200' : ''}`} onClick={() => act('post', `/mvc/patients/${p.id}/entrapped`)} data-testid={`mvc-patient-entrapped-${p.id}`}>{p.entrapped ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} {p.entrapped ? 'Not trapped' : 'Entrapped — start clock'}</Button>}
          <Button size="sm" className={`h-7 gap-1 px-2 text-xs ${p.extricated_at ? 'bg-zinc-800 hover:bg-zinc-700' : 'bg-emerald-700 hover:bg-emerald-600'}`} onClick={() => act('post', `/mvc/patients/${p.id}/extricated`)} data-testid={`mvc-patient-extricated-${p.id}`}>{p.extricated_at ? 'Undo extricated' : 'Extricated'}</Button>
          {p.transported_at ? <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => act('post', `/mvc/patients/${p.id}/transported`, {})} data-testid={`mvc-patient-untransport-${p.id}`}>Undo transport</Button>
            : showTx ? (<>
              <Input value={tx.unit} onChange={e => setTx({ ...tx, unit: e.target.value })} placeholder="Unit (M12 / Air 1)" className="h-7 w-32 text-xs" data-testid={`mvc-tx-unit-${p.id}`} />
              <Input value={tx.destination} onChange={e => setTx({ ...tx, destination: e.target.value })} placeholder="Destination" className="h-7 w-40 text-xs" data-testid={`mvc-tx-dest-${p.id}`} onKeyDown={e => e.key === 'Enter' && transport()} />
              <Button size="sm" className="h-7 bg-sky-700 px-2 text-xs hover:bg-sky-600" onClick={transport} data-testid={`mvc-tx-go-${p.id}`}>Mark transported</Button>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setShowTx(false)}>Cancel</Button>
            </>) : <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => setShowTx(true)} data-testid={`mvc-patient-transport-${p.id}`}><Ambulance className="h-3.5 w-3.5" /> Transport</Button>}
          <button type="button" onClick={() => act('delete', `/mvc/patients/${p.id}`)} className="ml-auto text-zinc-500 hover:text-red-400" title="Remove patient" data-testid={`mvc-patient-delete-${p.id}`}><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      )}
    </li>
  );
};

export const Patients = ({ m, act, closed }) => {
  const [f, setF] = useState({ vehicle: '', triage: '', entrapped: true });
  const vehicles = m.vehicles || [];
  const add = async () => { if (await act('post', '/mvc/patients', f)) setF({ vehicle: '', triage: '', entrapped: true }); };
  const counts = TRIAGE.map(([k]) => [k, (m.patients || []).filter(p => p.triage === k).length]).filter(([, n]) => n);
  return (
    <div className="space-y-2" data-testid="mvc-patients">
      {!closed && (
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={f.vehicle} onChange={e => setF({ ...f, vehicle: e.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm" data-testid="mvc-new-patient-vehicle">
            <option value="">Vehicle —</option>{vehicles.map(v => <option key={v.id} value={v.label}>{v.label}{v.type ? ` ${v.type}` : ''}</option>)}<option value="Pedestrian">Pedestrian</option>
          </select>
          <div className="flex gap-1">{TRIAGE.map(([k, title, cls]) => <button key={k} type="button" title={title} onClick={() => setF({ ...f, triage: f.triage === k ? '' : k })} className={`h-9 w-9 rounded-md border font-heading ${f.triage === k ? cls : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`mvc-new-triage-${k}`}>{k}</button>)}</div>
          <label className="flex h-9 items-center gap-1.5 rounded-md border border-zinc-700 px-2 text-xs"><input type="checkbox" checked={f.entrapped} onChange={e => setF({ ...f, entrapped: e.target.checked })} data-testid="mvc-new-patient-entrapped" /> Entrapped (start 20-min clock)</label>
          <Button size="sm" className="h-9 bg-red-700 hover:bg-red-600" onClick={add} data-testid="mvc-add-patient"><UserPlus className="mr-1 h-4 w-4" /> Add patient</Button>
          {counts.length > 0 && <span className="ml-auto flex gap-1 text-xs" data-testid="mvc-triage-counts">{counts.map(([k, n]) => <span key={k} className={`rounded px-1.5 py-0.5 font-heading ${TRIAGE_CLS[k]}`}>{k} {n}</span>)}</span>}
        </div>
      )}
      {(m.patients || []).length === 0 ? <p className="text-xs text-muted-foreground">No patients yet. Every entrapped patient gets a clock — disentanglement target is 20 minutes from arrival (30 for heavy / complex).</p> : (
        <ul className="space-y-1.5" data-testid="mvc-patient-list">{(m.patients || []).map(p => <PatientRow key={p.id} p={p} vehicles={vehicles} act={act} closed={closed} />)}</ul>
      )}
    </div>
  );
};
