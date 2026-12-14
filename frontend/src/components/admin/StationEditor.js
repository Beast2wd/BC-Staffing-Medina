import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, Truck, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const msg = (e, f) => { const d = e?.response?.data?.detail; return Array.isArray(d) ? d[0]?.msg : d || f; };
const BLANK = { station_number: '', name: '', battalion_id: '', address: '', minimum_staffing: 3, apparatus: [] };

const RigChips = ({ value, onChange, testId }) => {
  const [t, setT] = useState('');
  const add = () => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setT(''); };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input px-2 py-1" data-testid={testId}>
      {value.map(a => <span key={a} className="flex items-center gap-1 rounded-full bg-red-600/15 px-2 py-0.5 text-xs text-red-300"><Truck className="h-3 w-3" />{a}
        <button type="button" onClick={() => onChange(value.filter(x => x !== a))} aria-label={`Remove ${a}`} data-testid={`${testId}-remove-${a}`}><X className="h-3 w-3" /></button></span>)}
      <input value={t} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add}
        placeholder={value.length ? 'Add another' : 'e.g. Engine 10, then Enter'} className="min-w-[9rem] flex-1 bg-transparent py-0.5 text-sm outline-none" data-testid={`${testId}-input`} />
    </div>
  );
};

const StationForm = ({ value, battalions, onSave, onCancel }) => {
  const [f, setF] = useState({ ...BLANK, battalion_id: battalions[0]?.id || '', ...value });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <div className="grid gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3 sm:grid-cols-4" data-testid="station-form">
      <div className="space-y-1"><Label className="text-xs">Station #</Label><Input value={f.station_number} onChange={e => set('station_number', e.target.value)} data-testid="station-form-number" /></div>
      <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Name (optional)</Label><Input value={f.name} onChange={e => set('name', e.target.value)} placeholder={f.station_number ? `Station ${f.station_number}` : ''} data-testid="station-form-name" /></div>
      <div className="space-y-1"><Label className="text-xs">Minimum staffing</Label><Input type="number" min="0" max="50" value={f.minimum_staffing} onChange={e => set('minimum_staffing', +e.target.value)} data-testid="station-form-min" /></div>
      <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Battalion</Label>
        <Select value={f.battalion_id} onValueChange={v => set('battalion_id', v)}><SelectTrigger data-testid="station-form-battalion"><SelectValue placeholder="Pick a battalion" /></SelectTrigger>
          <SelectContent>{battalions.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Address (optional)</Label><Input value={f.address} onChange={e => set('address', e.target.value)} data-testid="station-form-address" /></div>
      <div className="space-y-1 sm:col-span-4"><Label className="text-xs">Apparatus</Label><RigChips value={f.apparatus} onChange={v => set('apparatus', v)} testId="station-form-apparatus" /></div>
      <div className="flex justify-end gap-2 sm:col-span-4"><Button variant="outline" size="sm" onClick={onCancel} data-testid="station-form-cancel">Cancel</Button>
        <Button size="sm" onClick={() => onSave(f)} disabled={!f.station_number.trim() || !f.battalion_id} data-testid="station-form-save">Save station</Button></div>
    </div>
  );
};

// Super Admin: add and edit a department's battalions, stations and apparatus inside the setup wizard
export const StationEditor = ({ tenantId, onChanged }) => {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [bat, setBat] = useState(null);
  const base = `/platform/tenants/${tenantId}`;
  const load = useCallback(() => api.get(`${base}/structure`).then(r => setD(r.data)).catch(() => toast.error('Could not load stations')), [api, base]);
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); onChanged?.(); };

  const saveStation = async (f) => {
    try { if (f.id) await api.put(`${base}/stations/${f.id}`, f); else await api.post(`${base}/stations`, f); toast.success('Station saved'); setEdit(null); done(); }
    catch (e) { toast.error(msg(e, 'Could not save station')); }
  };
  const removeStation = async (s) => {
    if (!window.confirm(`Delete ${s.name}?`)) return;
    try { await api.delete(`${base}/stations/${s.id}`); toast.success('Station deleted'); done(); } catch (e) { toast.error(msg(e, 'Could not delete')); }
  };
  const saveBat = async () => {
    try { await api.post(`${base}/battalions`, bat); toast.success('Battalion added'); setBat(null); done(); } catch (e) { toast.error(msg(e, 'Could not add battalion')); }
  };
  if (!d) return <p className="text-sm text-muted-foreground">Loading stations…</p>;

  return (
    <div className="space-y-4" data-testid="station-editor">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setEdit({})} disabled={!d.battalions.length} data-testid="station-add-btn"><Plus className="mr-1.5 h-4 w-4" />Add station</Button>
        <Button size="sm" variant="outline" onClick={() => setBat({ battalion_number: '', name: '' })} data-testid="battalion-add-btn"><Plus className="mr-1.5 h-4 w-4" />Add battalion</Button>
      </div>
      {bat && <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3" data-testid="battalion-form">
        <div className="space-y-1"><Label className="text-xs">Battalion #</Label><Input value={bat.battalion_number} onChange={e => setBat({ ...bat, battalion_number: e.target.value })} className="w-28" data-testid="battalion-form-number" /></div>
        <div className="flex-1 space-y-1"><Label className="text-xs">Name</Label><Input value={bat.name} onChange={e => setBat({ ...bat, name: e.target.value })} placeholder="e.g. North Battalion" data-testid="battalion-form-name" /></div>
        <Button variant="outline" size="sm" onClick={() => setBat(null)} data-testid="battalion-form-cancel">Cancel</Button><Button size="sm" onClick={saveBat} disabled={!bat.battalion_number.trim() || !bat.name.trim()} data-testid="battalion-form-save">Add</Button></div>}
      {!d.battalions.length && <p className="text-sm text-amber-400">Add a battalion first, then its stations.</p>}
      {edit && !edit.id && <StationForm value={edit} battalions={d.battalions} onSave={saveStation} onCancel={() => setEdit(null)} />}
      {d.battalions.map(b => { const list = d.stations.filter(s => s.battalion_id === b.id); return (
        <div key={b.id} className="space-y-2" data-testid={`battalion-${b.id}`}>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{b.name} · {list.length} station{list.length !== 1 ? 's' : ''}</p>
          {list.map(s => edit?.id === s.id ? <StationForm key={s.id} value={s} battalions={d.battalions} onSave={saveStation} onCancel={() => setEdit(null)} /> : (
            <div key={s.id} className="flex items-center gap-3 rounded-lg border p-3" data-testid={`station-row-${s.station_number}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-600/15 font-heading text-lg font-bold text-red-400">{s.station_number}</span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{s.name}<span className="text-xs text-slate-400"> · min {s.minimum_staffing} · {s.personnel} member{s.personnel !== 1 ? 's' : ''}</span></p>
                <div className="mt-1 flex flex-wrap gap-1">{(s.apparatus || []).length ? s.apparatus.map(a => <span key={a} className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{a}</span>) : <span className="text-[11px] text-amber-400">No apparatus yet</span>}</div></div>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEdit(s)} data-testid={`station-edit-${s.station_number}`}><Pencil className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-400" onClick={() => removeStation(s)} data-testid={`station-delete-${s.station_number}`}><Trash2 className="h-4 w-4" /></Button>
            </div>))}
        </div>); })}
    </div>
  );
};
