import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { Loader2, ShieldCheck, Pencil, Plus, Trash2, Check, X, ListChecks, Wind, Save, ChevronDown, ChevronUp, CheckCheck, CheckCircle2, RotateCcw } from 'lucide-react';
import { ItemRow, stepsFor } from './truckCheckParts';

const NONE = '__none__';
const label = (x) => `${x.serial}${x.asset_number ? ` · #${x.asset_number}` : ''}${x.duration_min ? ` · ${x.duration_min} min` : ''} — ${x.where}`;
const fmtAt = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
const dueText = (days) => days < 0 ? `overdue ${-days}d` : days === 0 ? 'due today' : `${days}d`;

// red flow-test / hydro warning on a seat, with an admin-only reset once the test is done
const TestDue = ({ days, what, onReset, testId }) => days == null || days > 90 ? null : (
  <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase text-red-600 dark:text-red-400" data-testid={testId}>{what} {dueText(days)}
    {onReset && <button type="button" onClick={onReset} title={`${what} test done — reset due date`} className="rounded border border-emerald-500/60 px-1 py-0.5 normal-case text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300" data-testid={`${testId}-reset`}><RotateCcw className="inline h-3 w-3" /> tested</button>}
  </span>
);

const Picker = ({ value, options, onPick, onClear, placeholder, testId, disabled }) => (
  <div className="flex min-w-0 flex-1 items-center gap-1">
    <Select value={value || ''} onValueChange={(v) => v === NONE ? onClear() : onPick(v)} disabled={disabled}>
      <SelectTrigger className="h-9 min-w-0 flex-1 text-sm [&>span]:truncate" data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent className="max-h-72"><SelectItem value={NONE}>— none —</SelectItem>{options.map(o => <SelectItem key={o.id} value={o.id}>{label(o)}</SelectItem>)}</SelectContent>
    </Select>
  </div>
);

// steps answered / total across a group of items (an item without steps counts as one)
const countOf = (items, results, rig) => items.reduce((acc, i) => {
  const steps = stepsFor(i, rig);
  if (!steps.length) return { done: acc.done + (results[i.id]?.status ? 1 : 0), total: acc.total + 1 };
  return { done: acc.done + steps.filter(s => results[i.id]?.steps?.[s.id]?.status).length, total: acc.total + steps.length };
}, { done: 0, total: 0 });

const allPassFor = (items, results, rig, setResult) => items.forEach(i => {
  const steps = stepsFor(i, rig);
  const prev = results[i.id] || {};
  setResult(i.id, steps.length ? { ...prev, status: 'pass', steps: Object.fromEntries(steps.map(s => [s.id, { ...(prev.steps?.[s.id] || {}), status: 'pass' }])) } : { ...prev, status: 'pass' });
});

// Inspect / progress / logged button for one group (a seat, the spares, or leftover template rows)
const InspectButton = ({ open, onToggle, count, logged, disabled, hint, testId }) => (
  <button type="button" onClick={onToggle} disabled={disabled} title={disabled ? hint : undefined}
    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${logged && !count.done ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : count.done && count.done === count.total ? 'border-emerald-500 text-emerald-600' : count.done ? 'border-amber-500 text-amber-600' : 'text-muted-foreground hover:bg-muted'}`} data-testid={testId}>
    {logged && !count.done ? <><CheckCircle2 className="h-4 w-4" /> Logged</> : <><ListChecks className="h-4 w-4" /> Inspect · {count.done}/{count.total}</>}
    {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
  </button>
);

// The opened template rows for a group plus its own Log Check button
const GroupBody = ({ items, check, rig, api, name, testKey }) => {
  const count = countOf(items, check.results, rig);
  const answered = items.filter(i => check.results[i.id]?.status || check.results[i.id]?.value != null).length;
  const saving = check.submitting === testKey;
  return (
    <div className="border-t border-dashed bg-muted/20" data-testid={`scba-group-${testKey}`}>
      <div className="divide-y">{items.map(i => <ItemRow key={i.id} item={i} res={check.results[i.id]} onChange={(r) => check.setResult(i.id, r)} psiBands={check.psiBands} rig={rig} api={api} onFill={check.openFill} forceOpen={1} />)}</div>
      {check.canCheck && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2.5">
          {check.allPass && <Button size="sm" variant="outline" className="border-emerald-500/60 text-emerald-700 dark:text-emerald-300" onClick={() => allPassFor(items, check.results, rig, check.setResult)} data-testid={`scba-all-pass-${testKey}`}><CheckCheck className="mr-1 h-4 w-4" /> All pass</Button>}
          <span className="text-xs text-muted-foreground">{count.done}/{count.total} answered{count.done < count.total ? ' · answer every row, then log' : ''}</span>
          <Button size="sm" className="ml-auto" onClick={() => check.submit(items, testKey)} disabled={saving || answered === 0 || count.done < count.total} data-testid={`scba-log-${testKey}`}>{saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Log Check — {name}</Button>
        </div>
      )}
    </div>
  );
};

// Seat-by-seat SCBA on this rig: pick pack + cylinder, then open that seat's inspection rows and log just that seat
export const RigScbaPanel = ({ api, rig, onChanged, check }) => {
  const [open, setOpen] = useState(null); // seat id | 'spares' | 'other'
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null); // { seats:[{id,name}], spare_count }
  const [busy, setBusy] = useState(false);
  const q = { station_id: rig.station_id, apparatus_name: rig.apparatus_name };
  const load = () => api.get('/truck-checks/rig-scba', { params: q }).then(r => setD(r.data)).catch(() => toast.error('Could not load SCBA seats'));
  useEffect(() => { load(); }, [rig.station_id, rig.apparatus_name]); // eslint-disable-line react-hooks/exhaustive-deps
  const assign = async (body) => { setBusy(true); try { const r = await api.post('/truck-checks/rig-scba/assign', { ...q, ...body }); setD(r.data); onChanged?.(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } finally { setBusy(false); } };
  const tested = async (kind, x) => { if (!window.confirm(`Mark ${kind === 'pack' ? 'pack' : 'cylinder'} ${x.serial} ${kind === 'pack' ? 'flow' : 'hydro'}-tested today?`)) return; try { await api.post(`/truck-checks/${kind === 'pack' ? 'packs' : 'cylinders'}/${x.id}/tested`, {}); toast.success('Test logged — due date reset'); await load(); onChanged?.(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not reset'); } };
  const saveSeats = async () => { setBusy(true); try { await api.put('/truck-checks/rig-scba', { ...q, seats: edit.seats, spare_count: Number(edit.spare_count) }); setEdit(null); await load(); onChanged?.(); toast.success('Seats saved'); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save seats'); } finally { setBusy(false); } };
  if (!d) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  const spareIds = d.spares.map(c => c.id);
  const items = check?.items || [];
  const results = check?.results || {};
  const savedItems = check?.savedItems || {};
  // inventory pack + cylinder rows when both are seated; otherwise the seat's linked template row (e.g. "SCBA Pack 1 + cylinder")
  const seatItems = (s) => { const inv = [s.pack && items.find(i => i.pack_id === s.pack.id), s.cylinder && items.find(i => i.cylinder_id === s.cylinder.id)].filter(Boolean); if (inv.length === 2) return inv; const t = s.template_item_id && items.find(i => i.id === s.template_item_id); return t ? [t] : []; };
  const seatCylIds = new Set(d.seats.map(s => s.cylinder?.id).filter(Boolean));
  const seatTmplIds = new Set(d.seats.map(s => s.template_item_id).filter(Boolean));
  const spareItems = items.filter(i => i.cylinder_id && !seatCylIds.has(i.cylinder_id));
  const otherItems = items.filter(i => !i.cylinder_id && !i.pack_id && !seatTmplIds.has(i.id));
  const cylIds = items.filter(i => i.cylinder_id).map(i => i.cylinder_id);
  const loggedAll = (grp) => grp.length > 0 && grp.every(i => savedItems[i.id]);
  const loggedBy = (grp) => grp.map(i => savedItems[i.id]).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const inspected = items.filter(i => savedItems[i.id] || results[i.id]?.status).length;
  const spareOptions = d.cylinders_available.filter(c => !d.seats.some(s => s.cylinder?.id === c.id));
  const toggle = (k) => setOpen(open === k ? null : k);
  const Logged = ({ grp, testId }) => { const l = loggedBy(grp); return l ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300" data-testid={testId}><Check className="h-3.5 w-3.5" /> Logged {fmtAt(l.at)} · {l.by}</span> : null; };
  return (
    <div className="rounded-xl border bg-card" data-testid="rig-scba-panel">
      <div className="flex flex-wrap items-center gap-2 border-b bg-sky-900/90 px-3 py-2 text-white dark:bg-sky-950">
        <ShieldCheck className="h-4 w-4" /><span className="font-heading text-sm font-bold uppercase tracking-wider">SCBA on {rig.apparatus_name}</span>
        <span className="text-xs text-sky-200">{d.seats.length} seats · {d.spares.length}/{d.spare_count} spares</span>
        {check && items.length > 0 && <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${inspected === items.length ? 'bg-emerald-500 text-white' : 'bg-white/15'}`} data-testid="scba-overall">{inspected}/{items.length} inspected</span>}
        {d.is_admin && !edit && <Button size="sm" variant="ghost" className="ml-auto h-7 text-white hover:bg-white/10" onClick={() => setEdit({ seats: d.seats.map(s => ({ id: s.id, name: s.name, item_id: s.template_item_id || 'none' })), spare_count: d.spare_count })} data-testid="scba-edit-seats"><Pencil className="mr-1 h-3.5 w-3.5" /> Edit seats</Button>}
      </div>
      {edit ? (
        <div className="space-y-2 p-3" data-testid="scba-seats-editor">
          <div className="grid gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem]"><span>Seat</span><span className="hidden sm:block">Checklist item when no pack / cylinder is seated</span></div>
          {edit.seats.map((s, i) => <div key={s.id || i} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem]"><Input value={s.name} onChange={(e) => setEdit({ ...edit, seats: edit.seats.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} className="h-9" placeholder="Seat name" data-testid={`scba-seat-name-${i}`} />
            <Select value={s.item_id || 'none'} onValueChange={(v) => setEdit({ ...edit, seats: edit.seats.map((x, j) => j === i ? { ...x, item_id: v } : x) })}>
              <SelectTrigger className="h-9 min-w-0 text-sm [&>span]:truncate" data-testid={`scba-seat-item-${i}`}><SelectValue placeholder="Checklist item" /></SelectTrigger>
              <SelectContent className="max-h-72"><SelectItem value="none">— none —</SelectItem>{(d.template_options || []).map(o => <SelectItem key={o.id} value={o.id} disabled={edit.seats.some((x, j) => j !== i && x.item_id === o.id)}>{o.name}</SelectItem>)}</SelectContent>
            </Select><Button size="icon" variant="ghost" className="h-8 w-8 text-red-500" onClick={() => setEdit({ ...edit, seats: edit.seats.filter((_, j) => j !== i) })} data-testid={`scba-seat-remove-${i}`}><Trash2 className="h-4 w-4" /></Button></div>)}
          <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={() => setEdit({ ...edit, seats: [...edit.seats, { name: '' }] })} data-testid="scba-seat-add"><Plus className="mr-1 h-4 w-4" /> Add seat</Button>
            <label className="ml-auto flex items-center gap-2 text-sm">Spare cylinders carried <Input type="number" min={0} max={20} value={edit.spare_count} onChange={(e) => setEdit({ ...edit, spare_count: e.target.value })} className="h-9 w-16" data-testid="scba-spare-count" /></label></div>
          <p className="text-[11px] text-muted-foreground">Each seat inspects its linked checklist item (SCBA Pack 1 + cylinder → Driver, Pack 2 → Officer, …) until a real pack and cylinder from the inventory are seated — then those serials are inspected instead. Removing a seat moves its pack and cylinder to this rig's spares.</p>
          <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setEdit(null)}><X className="mr-1 h-4 w-4" /> Cancel</Button><Button size="sm" onClick={saveSeats} disabled={busy} data-testid="scba-seats-save"><Check className="mr-1 h-4 w-4" /> Save seats</Button></div>
        </div>
      ) : (
        <div className="divide-y">
          {d.seats.map(s => {
            const grp = seatItems(s);
            const ready = grp.length > 0;
            const usingTmpl = ready && !grp[0].pack_id && !grp[0].cylinder_id;
            const logged = loggedAll(grp);
            return (
            <div key={s.id} className={logged && open !== s.id ? 'bg-emerald-500/5' : ''} data-testid={`scba-seat-${s.id}`}>
              <div className="grid gap-2 px-3 py-2 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0"><div className="font-semibold">{s.name}</div>{usingTmpl && <div className="truncate text-[11px] text-muted-foreground" data-testid={`scba-seat-template-${s.id}`}>{grp[0].name}</div>}<Logged grp={grp} testId={`scba-seat-logged-${s.id}`} /></div>
                <div className="flex min-w-0 items-center gap-2"><span className="w-14 shrink-0 text-xs text-muted-foreground">Pack</span><Picker value={s.pack?.id} options={d.packs_available} disabled={!d.can_assign || busy} placeholder="Pick a pack" testId={`scba-pack-${s.id}`} onPick={(id) => assign({ seat_id: s.id, pack_id: id })} onClear={() => assign({ seat_id: s.id, clear_pack: true })} />
                  {s.pack && <TestDue days={s.pack.flow_days} what="flow" onReset={d.is_admin ? () => tested('pack', s.pack) : null} testId={`scba-flow-${s.id}`} />}</div>
                <div className="flex min-w-0 items-center gap-2"><span className="w-14 shrink-0 text-xs text-muted-foreground">Cylinder</span><Picker value={s.cylinder?.id} options={d.cylinders_available} disabled={!d.can_assign || busy} placeholder="Pick a cylinder" testId={`scba-cyl-${s.id}`} onPick={(id) => assign({ seat_id: s.id, cylinder_id: id })} onClear={() => assign({ seat_id: s.id, clear_cylinder: true })} />
                  {s.cylinder && <TestDue days={s.cylinder.hydro_days} what="hydro" onReset={d.is_admin ? () => tested('cylinder', s.cylinder) : null} testId={`scba-hydro-${s.id}`} />}</div>
                {check && <InspectButton open={open === s.id} onToggle={() => toggle(s.id)} count={countOf(grp, results, rig)} logged={logged} disabled={!ready} hint={s.pack && s.cylinder ? 'Loading inspection rows…' : 'Pick a pack and a cylinder, or link a checklist item in Edit seats'} testId={`scba-inspect-${s.id}`} />}
              </div>
              {check && open === s.id && ready && <GroupBody items={grp} check={check} rig={rig} api={api} name={s.name} testKey={s.id} />}
            </div>);
          })}
          <div className={loggedAll(spareItems) && open !== 'spares' ? 'bg-emerald-500/5' : ''} data-testid="scba-spares">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
              <div className="min-w-0"><div className="text-sm font-semibold">Spare cylinders on this apparatus <span className={`ml-1 text-xs ${d.spares.length < d.spare_count ? 'font-bold text-orange-600' : 'text-muted-foreground'}`}>{d.spares.length} of {d.spare_count}</span></div><Logged grp={spareItems} testId="scba-spares-logged" /></div>
              {check && spareItems.length > 0 && <div className="ml-auto"><InspectButton open={open === 'spares'} onToggle={() => toggle('spares')} count={countOf(spareItems, results, rig)} logged={loggedAll(spareItems)} testId="scba-inspect-spares" /></div>}
            </div>
            <div className="flex flex-wrap gap-1.5 px-3 pb-2">
              {d.spares.map(c => <span key={c.id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-xs ${c.hydro_days != null && c.hydro_days <= 90 ? 'border-red-500/60 bg-red-500/10' : 'border-sky-500/40 bg-sky-500/10'}`} data-testid={`scba-spare-${c.id}`}>{c.serial}{c.duration_min ? ` · ${c.duration_min}m` : ''}<TestDue days={c.hydro_days} what="hydro" onReset={d.is_admin ? () => tested('cylinder', c) : null} testId={`scba-spare-hydro-${c.id}`} />{d.can_assign && <button type="button" onClick={() => assign({ spare_cylinder_ids: spareIds.filter(x => x !== c.id) })} className="text-muted-foreground hover:text-red-600" data-testid={`scba-spare-remove-${c.id}`}><X className="h-3 w-3" /></button>}</span>)}
              {d.can_assign && <div className="min-w-[14rem]"><Picker value={null} options={spareOptions.filter(c => !spareIds.includes(c.id))} disabled={busy} placeholder={d.spares.length < d.spare_count ? 'Add a spare cylinder…' : 'Add another spare…'} testId="scba-spare-add" onPick={(id) => assign({ spare_cylinder_ids: [...spareIds, id] })} onClear={() => {}} /></div>}
            </div>
            {check && open === 'spares' && spareItems.length > 0 && <GroupBody items={spareItems} check={check} rig={rig} api={api} name="Spares" testKey="spares" />}
          </div>
          {check && otherItems.length > 0 && (
            <div data-testid="scba-other-items">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0"><div className="font-heading text-xs font-bold uppercase tracking-wider">Other SCBA items</div><div className="text-[10px] text-muted-foreground">Template rows — seat real serials above, then remove these in Edit setup</div><Logged grp={otherItems} testId="scba-other-logged" /></div>
                <div className="ml-auto"><InspectButton open={open === 'other'} onToggle={() => toggle('other')} count={countOf(otherItems, results, rig)} logged={loggedAll(otherItems)} testId="scba-inspect-other" /></div>
              </div>
              {open === 'other' && <GroupBody items={otherItems} check={check} rig={rig} api={api} name="Other items" testKey="other" />}
            </div>
          )}
          {check && check.canCheck && cylIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-muted/20 px-3 py-2.5">
              <button type="button" onClick={() => check.openFill(cylIds)} className="inline-flex items-center gap-2 text-sm font-semibold text-sky-700 hover:underline dark:text-sky-300" data-testid="scba-fill-all"><Wind className="h-4 w-4" /> Log air fill — {cylIds.length} cylinder{cylIds.length === 1 ? '' : 's'} (seats + spares)</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
