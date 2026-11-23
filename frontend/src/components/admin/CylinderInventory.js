import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { fillLabel } from '../../pages/personnel/AirFillDialog';
import { Plus, Trash2, Loader2, Wind, ClipboardPaste, AlertTriangle, RotateCcw } from 'lucide-react';
import { TestedDialog } from './TestedDialog';
import { ScbaBottle } from '../icons/ScbaBottle';

const UNASSIGNED = '__none__';
const rigKey = (c) => c.station_id && c.apparatus_name ? `${c.station_id}|${c.apparatus_name}` : UNASSIGNED;

// Admin: SCBA cylinder inventory — Equip. Type | Asset | Serial | Status | Assigned to | Last fill
export const CylinderInventory = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [row, setRow] = useState({ serial: '', asset_number: '', rig: UNASSIGNED, hydro_due: '', duration: '' });
  const [bulk, setBulk] = useState(null); // null | { text, rig }
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(null);
  const [open, setOpen] = useState(false);
  const load = () => api.get('/truck-checks/cylinders').then(r => setData(r.data)).catch(() => {});
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const rigOf = (k) => k === UNASSIGNED ? { station_id: null, apparatus_name: null } : { station_id: k.split('|')[0], apparatus_name: k.split('|')[1] };
  const patch = async (c, p) => { try { await api.put(`/truck-checks/cylinders/${c.id}`, p); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const add = async () => {
    if (!row.serial.trim()) { toast.error('Enter the serial number'); return; }
    setBusy(true);
    try { await api.post('/truck-checks/cylinders', { serial: row.serial, asset_number: row.asset_number, hydro_due: row.hydro_due || null, duration_min: row.duration ? Number(row.duration) : null, ...rigOf(row.rig) }); setRow({ ...row, serial: '', asset_number: '', hydro_due: '' }); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setBusy(false); }
  };
  const addBulk = async () => {
    const serials = bulk.text.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    if (!serials.length) return;
    setBusy(true);
    try { const r = await api.post('/truck-checks/cylinders/bulk', { serials, duration_min: bulk.duration ? Number(bulk.duration) : null, ...rigOf(bulk.rig) }); toast.success(`Added ${r.data.added.length}${r.data.skipped ? ` · ${r.data.skipped} already listed` : ''}`); setBulk(null); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setBusy(false); }
  };
  const del = async (c) => { if (!window.confirm(`Remove cylinder ${c.serial} from the inventory?`)) return; await api.delete(`/truck-checks/cylinders/${c.id}`); load(); };
  const RigSelect = ({ value, onChange, testId, small }) => (
    <Select value={value} onValueChange={onChange}><SelectTrigger className={small ? 'h-8 w-48 text-xs' : 'h-9'} data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={UNASSIGNED}>Spare / not on a rig</SelectItem>{data.rigs.map(r => <SelectItem key={`${r.station_id}|${r.apparatus_name}`} value={`${r.station_id}|${r.apparatus_name}`}>Sta {r.station_number} · {r.apparatus_name}</SelectItem>)}</SelectContent></Select>
  );
  const inSvc = data.cylinders.filter(c => c.status === 'in_service').length;
  const durs = data.cylinder_durations || [];
  const NONE = '__none__';
  const SizeSelect = ({ value, onChange, testId }) => (
    <Select value={value ? String(value) : NONE} onValueChange={(v) => onChange(v === NONE ? '' : v)}><SelectTrigger className="h-8 w-24 text-xs" data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={NONE}>—</SelectItem>{durs.map(d => <SelectItem key={d} value={String(d)}>{d} min</SelectItem>)}</SelectContent></Select>
  );
  const hydroLabel = (c) => c.hydro_days == null ? '' : c.hydro_days < 0 ? `overdue ${-c.hydro_days}d` : c.hydro_days === 0 ? 'due today' : `${c.hydro_days}d`;
  const StatusSelect = ({ value, onChange, testId }) => (
    <Select value={value} onValueChange={onChange}><SelectTrigger className={`h-8 w-32 text-xs font-semibold ${value === 'in_service' ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300' : 'border-red-500/40 text-red-600'}`} data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="in_service">In service</SelectItem><SelectItem value="out_of_service">Out of service</SelectItem></SelectContent></Select>
  );
  return (
    <div className="rounded-lg border p-3" data-testid="cylinder-inventory">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-medium"><ScbaBottle className="h-5 w-5 text-sky-500" /> SCBA cylinder inventory</span>
        <span className="text-xs text-muted-foreground">{data.cylinders.length} cylinder{data.cylinders.length === 1 ? '' : 's'} · {inSvc} in service. Crews pick from this list when they log an air fill.</span>
        {data.hydro_due_count > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600 dark:text-red-400" data-testid="cyl-hydro-count"><AlertTriangle className="h-3 w-3" /> {data.hydro_due_count} hydro due within {data.hydro_warn_days} days</span>}
        <Button asChild size="sm" variant="ghost" className="ml-auto h-8 text-xs"><Link to="/personnel/truck-checks/test-log?kind=hydro" data-testid="cyl-test-log-link">Test record</Link></Button>
        <Button size="sm" className="h-8" onClick={() => setOpen(true)} data-testid="cyl-open"><ScbaBottle className="mr-1 h-4 w-4" /> Manage cylinder inventory</Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto" data-testid="cylinder-inventory-dialog">
      <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2 pr-8 font-heading uppercase tracking-wider"><ScbaBottle className="h-5 w-5 text-sky-500" /> SCBA cylinder inventory
        <span className="text-xs font-normal normal-case tracking-normal text-muted-foreground">{data.cylinders.length} · {inSvc} in service</span>
      </DialogTitle></DialogHeader>
      <div className="flex justify-end"><Button size="sm" variant="outline" className="h-8" onClick={() => setBulk(bulk ? null : { text: '', rig: UNASSIGNED, duration: '' })} data-testid="cyl-bulk-toggle"><ClipboardPaste className="mr-1 h-3.5 w-3.5" /> Paste a list</Button></div>
      {bulk && (
        <div className="mt-2 grid gap-2 rounded-md border border-dashed p-2 sm:grid-cols-[1fr_auto]" data-testid="cyl-bulk">
          <Textarea rows={4} placeholder={"One serial per line\nSN-10001\nSN-10002"} value={bulk.text} onChange={(e) => setBulk({ ...bulk, text: e.target.value })} data-testid="cyl-bulk-text" />
          <div className="flex flex-col gap-2"><RigSelect value={bulk.rig} onChange={(v) => setBulk({ ...bulk, rig: v })} testId="cyl-bulk-rig" />{durs.length > 0 && <SizeSelect value={bulk.duration} onChange={(v) => setBulk({ ...bulk, duration: v })} testId="cyl-bulk-size" />}<Button size="sm" onClick={addBulk} disabled={busy} data-testid="cyl-bulk-save">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />} Add all</Button></div>
        </div>
      )}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="whitespace-nowrap text-left text-[11px] uppercase tracking-wider text-muted-foreground"><th className="px-2 py-1.5">Type</th>{durs.length > 0 && <th className="px-2 py-1.5">Size</th>}<th className="px-2 py-1.5">Asset</th><th className="px-2 py-1.5">Serial</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Hydro due</th><th className="px-2 py-1.5">Assigned to</th><th className="px-2 py-1.5">Last fill</th><th /></tr></thead>
          <tbody>
            {data.cylinders.map(c => (
              <tr key={c.id} className={`border-t ${c.status !== 'in_service' ? 'opacity-60' : ''} ${c.hydro_flag && c.status === 'in_service' ? 'bg-red-500/5' : ''}`} data-testid={`cyl-row-${c.id}`}>
                <td className="px-2 py-1.5 text-xs capitalize">{c.equip_type}{!durs.length && c.duration_min ? <span className="ml-1 text-muted-foreground">· {c.duration_min} min</span> : null}</td>
                {durs.length > 0 && <td className="px-2 py-1.5"><SizeSelect value={c.duration_min} onChange={(v) => patch(c, v ? { duration_min: Number(v) } : { clear_duration: true })} testId={`cyl-size-${c.id}`} /></td>}
                <td className="px-2 py-1.5"><Input defaultValue={c.asset_number || ''} placeholder="—" onBlur={(e) => (e.target.value.trim() || null) !== (c.asset_number || null) && patch(c, { asset_number: e.target.value })} className="h-8 w-16 text-xs" data-testid={`cyl-asset-${c.id}`} /></td>
                <td className="px-2 py-1.5"><Input defaultValue={c.serial} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.serial && patch(c, { serial: e.target.value })} className="h-8 w-28 font-mono text-xs font-semibold" data-testid={`cyl-serial-${c.id}`} /></td>
                <td className="px-2 py-1.5"><StatusSelect value={c.status} onChange={(v) => patch(c, { status: v })} testId={`cyl-status-${c.id}`} /></td>
                <td className="px-2 py-1.5"><div className="flex items-center gap-1"><Input type="date" defaultValue={c.hydro_due || ''} onBlur={(e) => (e.target.value || null) !== (c.hydro_due || null) && patch(c, e.target.value ? { hydro_due: e.target.value } : { clear_hydro: true })} className={`h-8 w-36 text-xs ${c.hydro_flag ? 'border-red-500/60 font-semibold text-red-600 dark:text-red-400' : ''}`} data-testid={`cyl-hydro-${c.id}`} />{c.hydro_flag && <span className="whitespace-nowrap text-[10px] font-bold uppercase text-red-600 dark:text-red-400" data-testid={`cyl-hydro-flag-${c.id}`}>{hydroLabel(c)}</span>}
                  <Button size="sm" variant="outline" className={`h-7 px-2 text-[11px] ${c.hydro_flag ? 'border-emerald-500/60 text-emerald-700 dark:text-emerald-300' : ''}`} onClick={() => setTesting({ kind: 'cylinder', id: c.id, serial: c.serial })} title="Hydro test done — log it and reset the due date" data-testid={`cyl-tested-${c.id}`}><RotateCcw className="mr-1 h-3 w-3" /> Tested</Button></div>
                  {c.last_hydro && <div className="text-[10px] text-muted-foreground">last hydro {c.last_hydro}</div>}</td>
                <td className="px-2 py-1.5"><RigSelect small value={rigKey(c)} onChange={(v) => patch(c, v === UNASSIGNED ? { unassign: true } : rigOf(v))} testId={`cyl-rig-${c.id}`} /></td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground" data-testid={`cyl-lastfill-${c.id}`}>{c.last_fill ? <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${c.last_fill.date} ${c.last_fill.time} · ${c.last_fill.by}`}><Wind className="h-3 w-3 text-sky-500" /> {fillLabel(c.last_fill)}<span> · {c.last_fill.date} {c.last_fill.time} · {c.last_fill.by}</span></span> : '—'}
                  <Link to={`/personnel/truck-checks/air-fills?cylinder_id=${c.id}&start=${new Date(Date.now() - 3650 * 86400000).toISOString().slice(0, 10)}`} className="ml-2 whitespace-nowrap text-sky-600 hover:underline dark:text-sky-300" data-testid={`cyl-fill-history-${c.id}`}>fill history →</Link></td>
                <td className="py-1.5 pl-0 pr-1 text-right"><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(c)} data-testid={`cyl-delete-${c.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></td>
              </tr>
            ))}
            <tr className="border-t bg-muted/20" data-testid="cyl-add-row">
              <td className="px-2 py-1.5 text-xs text-muted-foreground">Cylinder</td>
              {durs.length > 0 && <td className="px-2 py-1.5"><SizeSelect value={row.duration} onChange={(v) => setRow({ ...row, duration: v })} testId="cyl-new-size" /></td>}
              <td className="px-2 py-1.5"><Input placeholder="Asset (opt.)" value={row.asset_number} onChange={(e) => setRow({ ...row, asset_number: e.target.value })} className="h-8 w-16 text-xs" data-testid="cyl-new-asset" /></td>
              <td className="px-2 py-1.5"><Input placeholder="Serial number" value={row.serial} onChange={(e) => setRow({ ...row, serial: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && add()} className="h-8 w-28 font-mono text-xs" data-testid="cyl-new-serial" /></td>
              <td className="px-2 py-1.5 whitespace-nowrap text-xs text-muted-foreground">In service</td>
              <td className="px-2 py-1.5"><Input type="date" value={row.hydro_due} onChange={(e) => setRow({ ...row, hydro_due: e.target.value })} className="h-8 w-36 text-xs" data-testid="cyl-new-hydro" /></td>
              <td className="px-2 py-1.5"><RigSelect small value={row.rig} onChange={(v) => setRow({ ...row, rig: v })} testId="cyl-new-rig" /></td>
              <td className="px-2 py-1.5" colSpan={2}><Button size="sm" onClick={add} disabled={busy} data-testid="cyl-new-save"><Plus className="mr-1 h-3.5 w-3.5" /> Add</Button></td>
            </tr>
          </tbody>
        </table>
      </div>
      </DialogContent>
      </Dialog>
      <TestedDialog api={api} target={testing} onClose={() => setTesting(null)} onDone={load} intervalText={`${data.hydro_years} years`} />
    </div>
  );
};
