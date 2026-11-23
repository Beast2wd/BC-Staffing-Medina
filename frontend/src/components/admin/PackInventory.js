import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Textarea } from '../ui/textarea';
import { Link } from 'react-router-dom';
import { TestedDialog } from './TestedDialog';
import { Loader2, Plus, Trash2, ClipboardPaste, RotateCcw, AlertTriangle } from 'lucide-react';
import { ScbaBottle } from '../icons/ScbaBottle';

const UNASSIGNED = '__none__';

// Admin: SCBA pack (harness/regulator) inventory — serial, asset, status, flow-test due, rig assignment; seats pick from this list
export const PackInventory = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [row, setRow] = useState({ serial: '', asset_number: '', rig: UNASSIGNED, flow_test_due: '' });
  const [bulk, setBulk] = useState(null); // null | { text, rig, flow_test_due }
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(null);
  const load = () => api.get('/truck-checks/packs').then(r => setData(r.data)).catch(() => toast.error('Could not load the SCBA pack inventory'));
  useEffect(() => { load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const rigOf = (v) => { if (v === UNASSIGNED) return { station_id: null, apparatus_name: null }; const r = data.rigs.find(x => `${x.station_id}|${x.apparatus_name}` === v); return r ? { station_id: r.station_id, apparatus_name: r.apparatus_name } : {}; };
  const key = (p) => p.apparatus_name ? `${p.station_id}|${p.apparatus_name}` : UNASSIGNED;
  const patch = async (p, body) => { try { await api.put(`/truck-checks/packs/${p.id}`, body); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const add = async () => { if (!row.serial.trim()) { toast.error('Enter the pack serial'); return; } try { await api.post('/truck-checks/packs', { serial: row.serial, asset_number: row.asset_number, flow_test_due: row.flow_test_due || null, ...rigOf(row.rig) }); setRow({ ...row, serial: '', asset_number: '', flow_test_due: '' }); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } };
  const addBulk = async () => {
    const serials = bulk.text.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    if (!serials.length) { toast.error('Paste at least one serial'); return; }
    setBusy(true);
    try { const r = await api.post('/truck-checks/packs/bulk', { serials, flow_test_due: bulk.flow_test_due || null, ...rigOf(bulk.rig) }); toast.success(`Added ${r.data.added.length} pack${r.data.added.length === 1 ? '' : 's'}${r.data.skipped ? ` · ${r.data.skipped} already listed` : ''}`); setBulk(null); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not add'); } finally { setBusy(false); }
  };
  const del = async (p) => { if (!window.confirm(`Remove pack ${p.serial} from the inventory?`)) return; try { await api.delete(`/truck-checks/packs/${p.id}`); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not remove'); } };
  const RigSelect = ({ value, onChange, testId }) => (
    <Select value={value} onValueChange={onChange}><SelectTrigger className="h-8 w-44 text-xs" data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-72"><SelectItem value={UNASSIGNED}>Unassigned</SelectItem>{data.rigs.map(r => <SelectItem key={`${r.station_id}|${r.apparatus_name}`} value={`${r.station_id}|${r.apparatus_name}`}>Sta {r.station_number} · {r.apparatus_name}</SelectItem>)}</SelectContent></Select>
  );
  const inSvc = data.packs.filter(p => p.status === 'in_service').length;
  const flow = data.packs.filter(p => p.flow_flag && p.status === 'in_service').length;
  return (
    <div className="rounded-lg border p-3" data-testid="pack-inventory">
      <div className="flex flex-wrap items-center gap-2">
        <ScbaBottle className="h-5 w-5 text-sky-500" /><span className="text-sm font-semibold">SCBA pack inventory</span>
        <span className="text-xs text-muted-foreground" data-testid="pack-summary">{data.packs.length} pack{data.packs.length === 1 ? '' : 's'} · {inSvc} in service</span>
        {flow > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600 dark:text-red-400" data-testid="pack-flow-count"><AlertTriangle className="h-3 w-3" /> {flow} flow test due within {data.flow_warn_days} days</span>}
        <Button asChild size="sm" variant="ghost" className="ml-auto h-7 text-xs"><Link to="/personnel/truck-checks/test-log?kind=flow" data-testid="pack-test-log-link">Test record</Link></Button>
        <Button size="sm" className="h-8" onClick={() => setOpen(true)} data-testid="pack-open"><ScbaBottle className="mr-1 h-4 w-4" /> Manage pack inventory</Button>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">Seats on each rig (Driver, Officer, Backseat…) pick a pack and a cylinder from inventory; a seated pack appears in the rig's SCBA section with the pack inspection steps.</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto" data-testid="pack-inventory-dialog">
          <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2 pr-8 font-heading uppercase tracking-wider">SCBA pack inventory
            <span className="text-xs font-normal normal-case tracking-normal text-muted-foreground">{data.packs.length} · {inSvc} in service · flow test every {data.flow_test_months} months</span>
          </DialogTitle></DialogHeader>
          <div className="flex justify-end"><Button size="sm" variant="outline" className="h-8" onClick={() => setBulk(bulk ? null : { text: '', rig: UNASSIGNED, flow_test_due: '' })} data-testid="pack-bulk-toggle"><ClipboardPaste className="mr-1 h-3.5 w-3.5" /> Paste a list</Button></div>
          {bulk && (
            <div className="grid gap-2 rounded-md border border-dashed p-2 sm:grid-cols-[1fr_auto]" data-testid="pack-bulk">
              <Textarea rows={4} placeholder={"One pack serial per line\nPK-2001\nPK-2002"} value={bulk.text} onChange={(e) => setBulk({ ...bulk, text: e.target.value })} data-testid="pack-bulk-text" />
              <div className="flex flex-col gap-2"><RigSelect value={bulk.rig} onChange={(v) => setBulk({ ...bulk, rig: v })} testId="pack-bulk-rig" /><Input type="date" value={bulk.flow_test_due} onChange={(e) => setBulk({ ...bulk, flow_test_due: e.target.value })} className="h-8 w-44 text-xs" title="Flow test due (optional, same for all)" data-testid="pack-bulk-flow" /><Button size="sm" onClick={addBulk} disabled={busy} data-testid="pack-bulk-save">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />} Add all</Button></div>
            </div>
          )}
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-2 py-1.5">Serial</th><th className="px-2 py-1.5">Asset</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Flow test due</th><th className="px-2 py-1.5">Rig · seat</th><th></th></tr></thead>
            <tbody className="divide-y">
              {data.packs.map(p => (
                <tr key={p.id} className={p.status !== 'in_service' ? 'opacity-60' : ''} data-testid={`pack-row-${p.id}`}>
                  <td className="px-2 py-1.5 font-mono font-semibold">{p.serial}</td>
                  <td className="px-2 py-1.5"><Input defaultValue={p.asset_number || ''} onBlur={(e) => e.target.value !== (p.asset_number || '') && patch(p, { asset_number: e.target.value })} className="h-8 w-24" data-testid={`pack-asset-${p.id}`} /></td>
                  <td className="px-2 py-1.5"><Select value={p.status} onValueChange={(v) => patch(p, { status: v })}><SelectTrigger className={`h-8 w-36 text-xs ${p.status === 'in_service' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600'}`} data-testid={`pack-status-${p.id}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="in_service">In service</SelectItem><SelectItem value="out_of_service">Out of service</SelectItem></SelectContent></Select></td>
                  <td className="px-2 py-1.5"><div className="flex items-center gap-1"><Input type="date" defaultValue={p.flow_test_due || ''} onBlur={(e) => e.target.value !== (p.flow_test_due || '') && patch(p, e.target.value ? { flow_test_due: e.target.value } : { clear_flow: true })} className={`h-8 w-36 ${p.flow_flag ? 'border-red-500 text-red-600' : ''}`} data-testid={`pack-flow-${p.id}`} />{p.flow_days != null && <span className={`whitespace-nowrap text-[10px] font-bold ${p.flow_flag ? 'text-red-600' : 'text-muted-foreground'}`} data-testid={`pack-flow-days-${p.id}`}>{p.flow_days < 0 ? `${-p.flow_days}d overdue` : `${p.flow_days}d`}</span>}
                    <Button size="sm" variant="outline" className={`h-7 px-2 text-[11px] ${p.flow_flag ? 'border-emerald-500/60 text-emerald-700 dark:text-emerald-300' : ''}`} onClick={() => setTesting({ kind: 'pack', id: p.id, serial: p.serial })} title="Flow test done — log it and reset the due date" data-testid={`pack-tested-${p.id}`}><RotateCcw className="mr-1 h-3 w-3" /> Tested</Button></div>
                    {p.last_flow_test && <div className="text-[10px] text-muted-foreground">last test {p.last_flow_test}</div>}</td>
                  <td className="px-2 py-1.5"><RigSelect value={key(p)} onChange={(v) => patch(p, v === UNASSIGNED ? { unassign: true } : rigOf(v))} testId={`pack-rig-${p.id}`} />{p.seat && <div className="text-[11px] text-sky-700 dark:text-sky-300">{p.seat}</div>}</td>
                  <td className="px-1"><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(p)} data-testid={`pack-delete-${p.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}
              <tr className="bg-muted/30" data-testid="pack-add-row">
                <td className="px-2 py-1.5"><Input placeholder="Serial" value={row.serial} onChange={(e) => setRow({ ...row, serial: e.target.value })} className="h-8 w-32 font-mono" data-testid="pack-new-serial" /></td>
                <td className="px-2 py-1.5"><Input placeholder="Asset (opt.)" value={row.asset_number} onChange={(e) => setRow({ ...row, asset_number: e.target.value })} className="h-8 w-24" data-testid="pack-new-asset" /></td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground">In service</td>
                <td className="px-2 py-1.5"><Input type="date" value={row.flow_test_due} onChange={(e) => setRow({ ...row, flow_test_due: e.target.value })} className="h-8 w-36" data-testid="pack-new-flow" /></td>
                <td className="px-2 py-1.5"><RigSelect value={row.rig} onChange={(v) => setRow({ ...row, rig: v })} testId="pack-new-rig" /></td>
                <td className="px-1"><Button size="sm" className="h-8" onClick={add} data-testid="pack-add"><Plus className="mr-1 h-4 w-4" /> Add</Button></td>
              </tr>
            </tbody>
          </table></div>
          {data.packs.length === 0 && <p className="text-center text-xs text-muted-foreground">No packs yet — add each pack's serial, then assign it to a seat on the rig page.</p>}
          {!data && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
        </DialogContent>
      </Dialog>
      <TestedDialog api={api} target={testing} onClose={() => setTesting(null)} onDone={load} intervalText={`${data.flow_test_months} months`} />
    </div>
  );
};
