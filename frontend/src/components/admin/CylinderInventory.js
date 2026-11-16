import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Cylinder, Plus, Trash2, Loader2, Wind, ClipboardPaste } from 'lucide-react';

const UNASSIGNED = '__none__';
const rigKey = (c) => c.station_id && c.apparatus_name ? `${c.station_id}|${c.apparatus_name}` : UNASSIGNED;

// Admin: SCBA cylinder inventory — Equip. Type | Asset | Serial | Status | Assigned to | Last fill
export const CylinderInventory = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [row, setRow] = useState({ serial: '', asset_number: '', rig: UNASSIGNED });
  const [bulk, setBulk] = useState(null); // null | { text, rig }
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/truck-checks/cylinders').then(r => setData(r.data)).catch(() => {});
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const rigOf = (k) => k === UNASSIGNED ? { station_id: null, apparatus_name: null } : { station_id: k.split('|')[0], apparatus_name: k.split('|')[1] };
  const patch = async (c, p) => { try { await api.put(`/truck-checks/cylinders/${c.id}`, p); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const add = async () => {
    if (!row.serial.trim()) { toast.error('Enter the serial number'); return; }
    setBusy(true);
    try { await api.post('/truck-checks/cylinders', { serial: row.serial, asset_number: row.asset_number, ...rigOf(row.rig) }); setRow({ ...row, serial: '', asset_number: '' }); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setBusy(false); }
  };
  const addBulk = async () => {
    const serials = bulk.text.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    if (!serials.length) return;
    setBusy(true);
    try { const r = await api.post('/truck-checks/cylinders/bulk', { serials, ...rigOf(bulk.rig) }); toast.success(`Added ${r.data.added.length}${r.data.skipped ? ` · ${r.data.skipped} already listed` : ''}`); setBulk(null); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setBusy(false); }
  };
  const del = async (c) => { if (!window.confirm(`Remove cylinder ${c.serial} from the inventory?`)) return; await api.delete(`/truck-checks/cylinders/${c.id}`); load(); };
  const RigSelect = ({ value, onChange, testId, small }) => (
    <Select value={value} onValueChange={onChange}><SelectTrigger className={small ? 'h-8 w-36 text-xs' : 'h-9'} data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={UNASSIGNED}>Spare / not on a rig</SelectItem>{data.rigs.map(r => <SelectItem key={`${r.station_id}|${r.apparatus_name}`} value={`${r.station_id}|${r.apparatus_name}`}>Sta {r.station_number} · {r.apparatus_name}</SelectItem>)}</SelectContent></Select>
  );
  const inSvc = data.cylinders.filter(c => c.status === 'in_service').length;
  return (
    <div className="rounded-lg border p-3" data-testid="cylinder-inventory">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-medium"><Cylinder className="h-4 w-4 text-sky-500" /> SCBA cylinder inventory</span>
        <span className="text-xs text-muted-foreground">{data.cylinders.length} cylinder{data.cylinders.length === 1 ? '' : 's'} · {inSvc} in service. Crews pick from this list when they log an air fill.</span>
        <Button size="sm" variant="outline" className="ml-auto h-8" onClick={() => setBulk(bulk ? null : { text: '', rig: UNASSIGNED })} data-testid="cyl-bulk-toggle"><ClipboardPaste className="mr-1 h-3.5 w-3.5" /> Paste a list</Button>
      </div>
      {bulk && (
        <div className="mt-2 grid gap-2 rounded-md border border-dashed p-2 sm:grid-cols-[1fr_auto]" data-testid="cyl-bulk">
          <Textarea rows={4} placeholder={"One serial per line\nSN-10001\nSN-10002"} value={bulk.text} onChange={(e) => setBulk({ ...bulk, text: e.target.value })} data-testid="cyl-bulk-text" />
          <div className="flex flex-col gap-2"><RigSelect value={bulk.rig} onChange={(v) => setBulk({ ...bulk, rig: v })} testId="cyl-bulk-rig" /><Button size="sm" onClick={addBulk} disabled={busy} data-testid="cyl-bulk-save">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />} Add all</Button></div>
        </div>
      )}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="whitespace-nowrap text-left text-[11px] uppercase tracking-wider text-muted-foreground"><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Asset</th><th className="px-2 py-1.5">Serial</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Assigned to</th><th className="px-2 py-1.5">Last fill</th><th /></tr></thead>
          <tbody>
            {data.cylinders.map(c => (
              <tr key={c.id} className={`border-t ${c.status !== 'in_service' ? 'opacity-60' : ''}`} data-testid={`cyl-row-${c.id}`}>
                <td className="px-2 py-1.5 text-xs capitalize">{c.equip_type}</td>
                <td className="px-2 py-1.5"><Input defaultValue={c.asset_number || ''} placeholder="—" onBlur={(e) => (e.target.value.trim() || null) !== (c.asset_number || null) && patch(c, { asset_number: e.target.value })} className="h-8 w-16 text-xs" data-testid={`cyl-asset-${c.id}`} /></td>
                <td className="px-2 py-1.5"><Input defaultValue={c.serial} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.serial && patch(c, { serial: e.target.value })} className="h-8 w-28 font-mono text-xs font-semibold" data-testid={`cyl-serial-${c.id}`} /></td>
                <td className="px-2 py-1.5"><button type="button" onClick={() => patch(c, { status: c.status === 'in_service' ? 'out_of_service' : 'in_service' })} className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${c.status === 'in_service' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-600'}`} data-testid={`cyl-status-${c.id}`}>{c.status === 'in_service' ? 'In svc' : 'Out of svc'}</button></td>
                <td className="px-2 py-1.5"><RigSelect small value={rigKey(c)} onChange={(v) => patch(c, v === UNASSIGNED ? { unassign: true } : rigOf(v))} testId={`cyl-rig-${c.id}`} /></td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground" data-testid={`cyl-lastfill-${c.id}`}>{c.last_fill ? <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${c.last_fill.date} ${c.last_fill.time} · ${c.last_fill.by}`}><Wind className="h-3 w-3 text-sky-500" /> {c.last_fill.psi_band}<span className="hidden xl:inline"> · {c.last_fill.date}</span></span> : '—'}</td>
                <td className="py-1.5 pl-0 pr-1 text-right"><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(c)} data-testid={`cyl-delete-${c.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></td>
              </tr>
            ))}
            <tr className="border-t bg-muted/20" data-testid="cyl-add-row">
              <td className="px-2 py-1.5 text-xs text-muted-foreground">Cylinder</td>
              <td className="px-2 py-1.5"><Input placeholder="Asset (opt.)" value={row.asset_number} onChange={(e) => setRow({ ...row, asset_number: e.target.value })} className="h-8 w-16 text-xs" data-testid="cyl-new-asset" /></td>
              <td className="px-2 py-1.5"><Input placeholder="Serial number" value={row.serial} onChange={(e) => setRow({ ...row, serial: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && add()} className="h-8 w-28 font-mono text-xs" data-testid="cyl-new-serial" /></td>
              <td className="px-2 py-1.5 whitespace-nowrap text-xs text-muted-foreground">In svc</td>
              <td className="px-2 py-1.5"><RigSelect small value={row.rig} onChange={(v) => setRow({ ...row, rig: v })} testId="cyl-new-rig" /></td>
              <td className="px-2 py-1.5" colSpan={2}><Button size="sm" onClick={add} disabled={busy} data-testid="cyl-new-save"><Plus className="mr-1 h-3.5 w-3.5" /> Add</Button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
