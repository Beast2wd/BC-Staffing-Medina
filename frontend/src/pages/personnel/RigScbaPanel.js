import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { Loader2, ShieldCheck, Pencil, Plus, Trash2, Check, X, ListChecks, Wind, Save } from 'lucide-react';
import { ItemRow } from './truckCheckParts';

const NONE = '__none__';
const label = (x) => `${x.serial}${x.asset_number ? ` · #${x.asset_number}` : ''}${x.duration_min ? ` · ${x.duration_min} min` : ''} — ${x.where}`;

const Picker = ({ value, options, onPick, onClear, placeholder, testId, disabled }) => (
  <div className="flex min-w-0 flex-1 items-center gap-1">
    <Select value={value || ''} onValueChange={(v) => v === NONE ? onClear() : onPick(v)} disabled={disabled}>
      <SelectTrigger className="h-9 min-w-0 flex-1 text-sm [&>span]:truncate" data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent className="max-h-72"><SelectItem value={NONE}>— none —</SelectItem>{options.map(o => <SelectItem key={o.id} value={o.id}>{label(o)}</SelectItem>)}</SelectContent>
    </Select>
  </div>
);

// Seat-by-seat SCBA on this rig: pack + cylinder pickers from inventory, spares at the bottom; whatever is set stays for the next check
export const RigScbaPanel = ({ api, rig, onChanged, check }) => {
  const [openAll, setOpenAll] = useState(0);
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null); // { seats:[{id,name}], spare_count }
  const [busy, setBusy] = useState(false);
  const q = { station_id: rig.station_id, apparatus_name: rig.apparatus_name };
  const load = () => api.get('/truck-checks/rig-scba', { params: q }).then(r => setD(r.data)).catch(() => toast.error('Could not load SCBA seats'));
  useEffect(() => { load(); }, [rig.station_id, rig.apparatus_name]); // eslint-disable-line react-hooks/exhaustive-deps
  const assign = async (body) => { setBusy(true); try { const r = await api.post('/truck-checks/rig-scba/assign', { ...q, ...body }); setD(r.data); onChanged?.(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } finally { setBusy(false); } };
  const saveSeats = async () => { setBusy(true); try { await api.put('/truck-checks/rig-scba', { ...q, seats: edit.seats, spare_count: Number(edit.spare_count) }); setEdit(null); await load(); onChanged?.(); toast.success('Seats saved'); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save seats'); } finally { setBusy(false); } };
  if (!d) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  const spareIds = d.spares.map(c => c.id);
  const items = check?.items || [];
  const cylItems = items.filter(i => i.cylinder_id);
  const otherItems = items.filter(i => !i.cylinder_id && !i.pack_id);
  const cylIds = cylItems.map(i => i.cylinder_id);
  const answered = items.filter(i => check?.results[i.id]?.status || check?.results[i.id]?.value != null).length;
  const spareOptions = d.cylinders_available.filter(c => !d.seats.some(s => s.cylinder?.id === c.id));
  return (
    <div className="rounded-xl border bg-card" data-testid="rig-scba-panel">
      <div className="flex items-center gap-2 border-b bg-sky-900/90 px-3 py-2 text-white dark:bg-sky-950">
        <ShieldCheck className="h-4 w-4" /><span className="font-heading text-sm font-bold uppercase tracking-wider">SCBA on {rig.apparatus_name}</span>
        <span className="text-xs text-sky-200">{d.seats.length} seats · {d.spares.length}/{d.spare_count} spares</span>
        {d.is_admin && !edit && <Button size="sm" variant="ghost" className="ml-auto h-7 text-white hover:bg-white/10" onClick={() => setEdit({ seats: d.seats.map(s => ({ id: s.id, name: s.name })), spare_count: d.spare_count })} data-testid="scba-edit-seats"><Pencil className="mr-1 h-3.5 w-3.5" /> Edit seats</Button>}
      </div>
      {edit ? (
        <div className="space-y-2 p-3" data-testid="scba-seats-editor">
          {edit.seats.map((s, i) => <div key={s.id || i} className="flex items-center gap-2"><Input value={s.name} onChange={(e) => setEdit({ ...edit, seats: edit.seats.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} className="h-9" data-testid={`scba-seat-name-${i}`} /><Button size="icon" variant="ghost" className="h-8 w-8 text-red-500" onClick={() => setEdit({ ...edit, seats: edit.seats.filter((_, j) => j !== i) })} data-testid={`scba-seat-remove-${i}`}><Trash2 className="h-4 w-4" /></Button></div>)}
          <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={() => setEdit({ ...edit, seats: [...edit.seats, { name: '' }] })} data-testid="scba-seat-add"><Plus className="mr-1 h-4 w-4" /> Add seat</Button>
            <label className="ml-auto flex items-center gap-2 text-sm">Spare cylinders carried <Input type="number" min={0} max={20} value={edit.spare_count} onChange={(e) => setEdit({ ...edit, spare_count: e.target.value })} className="h-9 w-16" data-testid="scba-spare-count" /></label></div>
          <p className="text-[11px] text-muted-foreground">Removing a seat moves its pack and cylinder to this rig's spares. Delete any old "SCBA Pack 1–4" template items from the SCBA section once seats carry real serials.</p>
          <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setEdit(null)}><X className="mr-1 h-4 w-4" /> Cancel</Button><Button size="sm" onClick={saveSeats} disabled={busy} data-testid="scba-seats-save"><Check className="mr-1 h-4 w-4" /> Save seats</Button></div>
        </div>
      ) : (
        <div className="divide-y">
          {d.seats.map(s => {
            const packItem = s.pack && items.find(i => i.pack_id === s.pack.id);
            return (
            <div key={s.id} data-testid={`scba-seat-${s.id}`}>
              <div className="grid gap-2 px-3 py-2 sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
                <div className="font-semibold">{s.name}</div>
                <div className="flex min-w-0 items-center gap-2"><span className="w-14 shrink-0 text-xs text-muted-foreground">Pack</span><Picker value={s.pack?.id} options={d.packs_available} disabled={!d.can_assign || busy} placeholder="Pick a pack" testId={`scba-pack-${s.id}`} onPick={(id) => assign({ seat_id: s.id, pack_id: id })} onClear={() => assign({ seat_id: s.id, clear_pack: true })} /></div>
                <div className="flex min-w-0 items-center gap-2"><span className="w-14 shrink-0 text-xs text-muted-foreground">Cylinder</span><Picker value={s.cylinder?.id} options={d.cylinders_available} disabled={!d.can_assign || busy} placeholder="Pick a cylinder" testId={`scba-cyl-${s.id}`} onPick={(id) => assign({ seat_id: s.id, cylinder_id: id })} onClear={() => assign({ seat_id: s.id, clear_cylinder: true })} />
                  {s.cylinder?.hydro_days != null && s.cylinder.hydro_days <= 90 && <span className="shrink-0 text-[10px] font-bold uppercase text-red-600">hydro {s.cylinder.hydro_days < 0 ? 'overdue' : `${s.cylinder.hydro_days}d`}</span>}</div>
              </div>
              {packItem && check && <div className="border-t border-dashed bg-muted/20 pl-3" data-testid={`scba-seat-pack-item-${s.id}`}><ItemRow item={packItem} res={check.results[packItem.id]} onChange={(r) => check.setResult(packItem.id, r)} psiBands={check.psiBands} rig={rig} api={api} /></div>}
            </div>);
          })}
          <div className="px-3 py-2" data-testid="scba-spares">
            <div className="flex items-center gap-2 text-sm"><span className="font-semibold">Spare cylinders on this apparatus</span><span className={`text-xs ${d.spares.length < d.spare_count ? 'font-bold text-orange-600' : 'text-muted-foreground'}`}>{d.spares.length} of {d.spare_count}</span></div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {d.spares.map(c => <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-mono text-xs" data-testid={`scba-spare-${c.id}`}>{c.serial}{c.duration_min ? ` · ${c.duration_min}m` : ''}{d.can_assign && <button type="button" onClick={() => assign({ spare_cylinder_ids: spareIds.filter(x => x !== c.id) })} className="text-muted-foreground hover:text-red-600" data-testid={`scba-spare-remove-${c.id}`}><X className="h-3 w-3" /></button>}</span>)}
              {d.can_assign && <div className="min-w-[14rem]"><Picker value={null} options={spareOptions.filter(c => !spareIds.includes(c.id))} disabled={busy} placeholder={d.spares.length < d.spare_count ? 'Add a spare cylinder…' : 'Add another spare…'} testId="scba-spare-add" onPick={(id) => assign({ spare_cylinder_ids: [...spareIds, id] })} onClear={() => {}} /></div>}
            </div>
          </div>
          {check && cylItems.length > 0 && (
            <div data-testid="scba-cylinders">
              <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5"><span className="font-heading text-xs font-bold uppercase tracking-wider">Cylinders on this apparatus</span><span className="text-xs text-muted-foreground">{cylItems.length} · {cylItems.filter(i => check.results[i.id]?.status).length} inspected</span>
                <button type="button" onClick={() => setOpenAll(n => n + 1)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-300" data-testid="scba-inspect-all-cyls"><ListChecks className="h-3.5 w-3.5" /> Inspect all cylinders</button></div>
              <div className="divide-y">{cylItems.map(i => <ItemRow key={i.id} item={i} res={check.results[i.id]} onChange={(r) => check.setResult(i.id, r)} psiBands={check.psiBands} rig={rig} api={api} onFill={check.openFill} forceOpen={openAll} />)}</div>
            </div>
          )}
          {check && otherItems.length > 0 && (
            <div data-testid="scba-other-items">
              <div className="bg-muted/40 px-3 py-1.5 font-heading text-xs font-bold uppercase tracking-wider">Other SCBA items <span className="ml-1 font-sans text-[10px] font-normal normal-case text-muted-foreground">(template rows — seat real serials above, then remove these in Edit setup)</span></div>
              <div className="divide-y">{otherItems.map(i => <ItemRow key={i.id} item={i} res={check.results[i.id]} onChange={(r) => check.setResult(i.id, r)} psiBands={check.psiBands} rig={rig} api={api} onFill={check.openFill} />)}</div>
            </div>
          )}
          {check && check.canCheck && (
            <div className="flex flex-wrap items-center gap-2 bg-muted/20 px-3 py-2.5">
              {cylIds.length > 0 && <button type="button" onClick={() => check.openFill(cylIds)} className="inline-flex items-center gap-2 text-sm font-semibold text-sky-700 hover:underline dark:text-sky-300" data-testid="scba-fill-all"><Wind className="h-4 w-4" /> Log air fill — {cylIds.length} cylinder{cylIds.length === 1 ? '' : 's'} (seats + spares)</button>}
              {check.saved.length > 0 && <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-300" data-testid="scba-saved">✓ SCBA saved this {check.cadence === 'shift' ? 'shift' : check.cadence}</span>}
              <Button size="sm" className="ml-auto" onClick={check.onSave} disabled={check.saving || answered === 0} data-testid="scba-save">{check.saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Save SCBA ({answered})</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
