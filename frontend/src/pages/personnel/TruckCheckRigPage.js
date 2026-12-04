import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { Pill, ArrowLeft, Check, AlertTriangle, Loader2, Plus, Trash2, Pencil, Settings2, ClipboardCheck, History, Wrench, CalendarClock, Save, GripVertical, ChevronUp, ChevronDown } from 'lucide-react';
import { ScbaBottle } from '../../components/icons/ScbaBottle';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';
import { CADENCES, KINDS, ItemRow, missingStepNotes } from './truckCheckParts';
import { AuthImage } from '../../components/AuthImage';
import { AirFillDialog, fillLabel } from './AirFillDialog';
import { RigScbaPanel } from './RigScbaPanel';
import { NarcoticPanel } from './NarcoticPanel';
import { useTimezone } from '../../context/TimezoneContext';
import { useDraft } from '../../hooks/useDraft';

const fmtTime = (iso, tz) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }) : '';

// Admin: edit compartments & items in place
const ItemEditor = ({ item, cid, api, onDone, onCancel, inspections, defaults }) => {
  const [f, setF] = useState(item || { name: '', kind: 'check', hint: '', asset_number: '', cylinder_asset: '', quantity: '', min_quantity: '', unit: '', expires_on: '', psi_min: '', inspection_template_id: null, cylinder_template_id: null });
  const save = async () => {
    if (!f.name.trim()) { toast.error('Name the item'); return; }
    const body = { ...f, quantity: f.quantity === '' || f.quantity == null ? null : Number(f.quantity), min_quantity: f.min_quantity === '' || f.min_quantity == null ? null : Number(f.min_quantity), psi_min: f.psi_min === '' || f.psi_min == null ? null : Number(f.psi_min), expires_on: f.expires_on || null };
    try { item ? await api.put(`/truck-checks/items/${item.id}`, body) : await api.post(`/truck-checks/compartments/${cid}/items`, body); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save item'); }
  };
  const TmplSelect = ({ field, label, applies, testId }) => {
    const def = defaults?.[applies];
    const defName = inspections.find(t => t.id === def)?.name;
    return (
      <Select value={f[field] || 'default'} onValueChange={(v) => setF({ ...f, [field]: v === 'default' ? null : v })}>
        <SelectTrigger data-testid={testId}><SelectValue placeholder={label} /></SelectTrigger>
        <SelectContent>
          <SelectItem value="default">{label}: {f.kind === 'scba' && defName ? `Default (${defName})` : 'none'}</SelectItem>
          <SelectItem value="none">{label}: no steps</SelectItem>
          {inspections.map(t => <SelectItem key={t.id} value={t.id}>{label}: {t.name}</SelectItem>)}
        </SelectContent>
      </Select>
    );
  };
  return (
    <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-3" data-testid="item-editor">
      <Input placeholder="Item name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="sm:col-span-2" data-testid="item-editor-name" />
      <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v })}><SelectTrigger data-testid="item-editor-kind"><SelectValue /></SelectTrigger><SelectContent>{KINDS.map(k => <SelectItem key={k.k} value={k.k}>{k.l}</SelectItem>)}</SelectContent></Select>
      <div className="sm:col-span-3"><Textarea rows={2} placeholder="What to inspect — e.g. Open fully, check for cracks or heat damage, confirm the gauge reads full, verify the strap buckles hold…" value={f.hint || ''} onChange={(e) => setF({ ...f, hint: e.target.value })} className="text-sm" data-testid="item-editor-description" /><div className="mt-0.5 text-[11px] text-muted-foreground">Shown to the crew under the item name while they check it.</div></div>
      <Input placeholder="Asset #" value={f.asset_number || ''} onChange={(e) => setF({ ...f, asset_number: e.target.value })} data-testid="item-editor-asset" />
      {f.kind === 'scba' && <><Input placeholder="Cylinder asset #" value={f.cylinder_asset || ''} onChange={(e) => setF({ ...f, cylinder_asset: e.target.value })} /><Input type="number" placeholder="Dept. minimum PSI (e.g. 4000)" value={f.psi_min ?? ''} onChange={(e) => setF({ ...f, psi_min: e.target.value })} /></>}
      {f.kind === 'quantity' && <><Input type="number" placeholder="On hand" value={f.quantity ?? ''} onChange={(e) => setF({ ...f, quantity: e.target.value })} /><Input type="number" placeholder="Minimum" value={f.min_quantity ?? ''} onChange={(e) => setF({ ...f, min_quantity: e.target.value })} data-testid="item-editor-min" /><Input placeholder="Unit (ea, mg, L)" value={f.unit || ''} onChange={(e) => setF({ ...f, unit: e.target.value })} /></>}
      {f.kind === 'number' && <Input placeholder="Unit (miles, hrs, psi)" value={f.unit || ''} onChange={(e) => setF({ ...f, unit: e.target.value })} />}
      {f.kind === 'expiration' && <Input type="date" value={f.expires_on || ''} onChange={(e) => setF({ ...f, expires_on: e.target.value })} />}
      {(f.kind === 'check' || f.kind === 'scba') && <TmplSelect field="inspection_template_id" label={f.kind === 'scba' ? 'Pack steps' : 'Inspection steps'} applies="pack" testId="item-editor-steps" />}
      {f.kind === 'scba' && <TmplSelect field="cylinder_template_id" label="Cylinder steps" applies="cylinder" testId="item-editor-cyl-steps" />}
      <div className="flex gap-2 sm:col-span-3 justify-end"><Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button><Button size="sm" onClick={save} data-testid="item-editor-save">Save item</Button></div>
    </div>
  );
};

const CompartmentHeader = ({ c, editing, api, reload, saved, onSave, saving, answeredHere, canCheck, drag }) => {
  const { effectiveTimezone } = useTimezone();
  const [name, setName] = useState(c.name);
  const [cad, setCad] = useState(c.cadence);
  const [open, setOpen] = useState(false);
  const save = async () => { try { await api.put(`/truck-checks/compartments/${c.id}`, { name, cadence: cad }); setOpen(false); reload(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const del = async () => { if (!window.confirm(`Delete compartment "${c.name}" and its ${c.items.length} items?`)) return; await api.delete(`/truck-checks/compartments/${c.id}`); reload(); };
  return (
    <CardHeader className={`py-2.5 ${saved && !editing ? 'bg-emerald-500/10' : 'bg-muted/40'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {open ? (<>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-56" data-testid={`comp-name-${c.id}`} />
          <Select value={cad} onValueChange={setCad}><SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger><SelectContent>{CADENCES.filter(x => x.k !== 'asneeded').map(x => <SelectItem key={x.k} value={x.k}>{x.l}</SelectItem>)}<SelectItem value="asneeded">As-needed only</SelectItem></SelectContent></Select>
          <Button size="sm" onClick={save} data-testid={`comp-save-${c.id}`}>Save</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </>) : (<>
          {editing && drag && <span className="flex items-center gap-0.5">
            <button type="button" onPointerDown={(e) => drag.start(c.id, e)} className={`-ml-1 flex h-9 w-8 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing ${drag.active === c.id ? 'bg-red-500/20 text-red-600' : ''}`} title="Press and hold to drag" aria-label="Drag to reorder" data-testid={`comp-drag-${c.id}`}><GripVertical className="h-5 w-5" /></button>
            <span className="flex flex-col"><button type="button" onClick={() => drag.move(c.id, -1)} disabled={drag.first === c.id} className="h-4 text-muted-foreground disabled:opacity-30" aria-label="Move up" data-testid={`comp-up-${c.id}`}><ChevronUp className="h-4 w-4" /></button><button type="button" onClick={() => drag.move(c.id, 1)} disabled={drag.last === c.id} className="h-4 text-muted-foreground disabled:opacity-30" aria-label="Move down" data-testid={`comp-down-${c.id}`}><ChevronDown className="h-4 w-4" /></button></span>
          </span>}
          <CardTitle className="font-heading text-sm uppercase tracking-wider">{c.name}</CardTitle>
          <span className="rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{CADENCES.find(x => x.k === c.cadence)?.l.replace(' (everything)', '') || c.cadence}</span>
          <span className="text-xs text-muted-foreground">· {c.items.length} item{c.items.length === 1 ? '' : 's'}</span>
          {editing && !c.managed && <span className="ml-auto flex gap-1"><Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setOpen(true)} data-testid={`comp-edit-${c.id}`}><Pencil className="h-3.5 w-3.5" /></Button><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={del} data-testid={`comp-delete-${c.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></span>}
          {editing && c.managed && <span className="ml-auto text-[11px] text-sky-600 dark:text-sky-300">managed by the SCBA inventory</span>}
          {!editing && saved && <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-300" data-testid={`comp-saved-${c.id}`}><Check className="h-3.5 w-3.5" /> Saved {fmtTime(saved.at, effectiveTimezone)} · {saved.by}</span>}
          {!editing && canCheck && answeredHere > 0 && <Button size="sm" variant={saved ? 'outline' : 'default'} className={saved ? '' : 'ml-auto'} onClick={onSave} disabled={saving} data-testid={`comp-submit-${c.id}`}>{saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Save {saved ? 'again' : 'compartment'} ({answeredHere})</Button>}
        </>)}
      </div>
    </CardHeader>
  );
};

const OpenAlerts = ({ rig, api, reload }) => {
  const [fixing, setFixing] = useState(null);
  const fix = async (a) => {
    const note = window.prompt(`Mark fixed: ${a.text.split(' — ').slice(1).join(' — ')}\n\nWhat was done? (optional)`);
    if (note === null) return;
    setFixing(a.id);
    try { await api.post(`/truck-checks/alerts/${a.id}/fix`, { note }); toast.success('Marked fixed — Officer Log item closed'); reload(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not mark fixed'); } finally { setFixing(null); }
  };
  return (
    <Card className="border-red-500/40 bg-red-500/5" data-testid="rig-open-alerts">
      <CardHeader className="py-2.5"><CardTitle className="flex items-center gap-2 text-sm font-heading uppercase tracking-wider text-red-600 dark:text-red-300"><AlertTriangle className="h-4 w-4" /> Open issues on this rig ({rig.open_alerts.length})</CardTitle></CardHeader>
      <CardContent className="space-y-1.5 pb-3 text-sm">
        {rig.open_alerts.map(a => (
          <div key={a.id} className="flex flex-wrap items-center gap-2" data-testid={`alert-${a.id}`}>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">{a.date}</span><span className="flex-1">{a.text.split(' — ').slice(1).join(' — ')}{a.photos?.length > 0 && <span className="ml-2 inline-flex gap-1 align-middle">{a.photos.map(pid => <AuthImage key={pid} src={`/truck-checks/photos/${pid}`} className="h-10 w-10 rounded border" testId={`alert-photo-${pid}`} />)}</span>}</span>
            {rig.can_check && <Button size="sm" variant="outline" className="h-7 border-emerald-500/50 text-emerald-700 dark:text-emerald-300" onClick={() => fix(a)} disabled={fixing === a.id} data-testid={`alert-fix-${a.id}`}>{fixing === a.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Wrench className="mr-1 h-3 w-3" />} Mark fixed</Button>}
          </div>
        ))}
        <p className="pt-1 text-[11px] text-muted-foreground">Marking an item fixed closes it in the Daily Officer Log.</p>
      </CardContent>
    </Card>
  );
};

const ExpiringDialog = ({ rig, open, onClose }) => (
  <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
    <DialogContent className="max-w-lg" data-testid="expiring-dialog">
      <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><CalendarClock className="h-5 w-5 text-red-500" /> Expiring on {rig.apparatus_name}</DialogTitle></DialogHeader>
      {rig.expiring.length === 0 ? <p className="text-sm text-muted-foreground">Nothing expires in the next 30 days.</p> : (
        <ul className="divide-y text-sm">{rig.expiring.map(e => (
          <li key={e.item_id} className="flex items-center gap-3 py-2" data-testid={`expiring-${e.item_id}`}>
            <span className={`w-20 shrink-0 text-xs font-bold ${e.days < 0 ? 'text-red-600' : 'text-red-500'}`}>{e.days < 0 ? `EXPIRED` : e.days === 0 ? 'TODAY' : `${e.days} day${e.days === 1 ? '' : 's'}`}</span>
            <span className="flex-1 font-medium text-red-600 dark:text-red-400">{e.name}{e.asset_number && <span className="ml-1 font-mono text-[11px]">#{e.asset_number}</span>}<div className="text-xs font-normal text-muted-foreground">{e.compartment}</div></span>
            <span className="font-mono text-xs text-red-600 dark:text-red-400">{e.expires_on}</span>
          </li>
        ))}</ul>
      )}
    </DialogContent>
  </Dialog>
);

export default function TruckCheckRigPage() {
  const { stationId, apparatusName } = useParams();
  const { api } = useAuth();
  const { selectedDate } = useStaffing();
  const [rig, setRig] = useState(null);
  const [cadence, setCadence] = useState('shift');
  const [results, setResults] = useState({});
  useDraft(`truck-check:${stationId}:${apparatusName}:${selectedDate}:${cadence}`, results, setResults);
  const [editing, setEditing] = useState(false);
  const [newComp, setNewComp] = useState('');
  const [itemEditor, setItemEditor] = useState(null); // { cid, item? }
  const [submitting, setSubmitting] = useState(null); // 'all' | compartment id
  const [done, setDone] = useState(null);
  const [showExpiring, setShowExpiring] = useState(false);
  const [showFill, setShowFill] = useState(false);
  const [fillPreselect, setFillPreselect] = useState(null);
  const openFill = (ids) => { setFillPreselect(ids || null); setShowFill(true); };

  const load = useCallback(() => api.get('/truck-checks/rig', { params: { station_id: stationId, apparatus_name: apparatusName, date: selectedDate } }).then(r => setRig(r.data)).catch(e => toast.error(e.response?.data?.detail || 'Could not load rig')), [api, stationId, apparatusName, selectedDate]);
  useEffect(() => { load(); }, [load]);

  const [order, setOrder] = useState(null);        // local id order while editing
  const [dragId, setDragId] = useState(null);
  const holdRef = useRef(null);
  const cardRefs = useRef({});
  const baseComps = useMemo(() => (rig?.compartments || []).filter(c => (editing || cadence === 'asneeded' || c.cadence === cadence) && (editing || rig?.scba_enabled || !/^(scba|spare cylinders)$/i.test(c.name))), [rig, cadence, editing]);
  const comps = useMemo(() => order ? order.map(id => baseComps.find(c => c.id === id)).filter(Boolean) : baseComps, [baseComps, order]);
  useEffect(() => { setOrder(null); }, [rig, editing]);
  const saveOrder = async (ids) => { try { await api.put('/truck-checks/rig/compartments/order', { ids }, { params: { station_id: stationId, apparatus_name: apparatusName } }); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save the order'); setOrder(null); } };
  const moveComp = (id, dir) => { const ids = comps.map(c => c.id); const i = ids.indexOf(id); const j = i + dir; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; setOrder(ids); saveOrder(ids); };
  const startDrag = (id, e) => {
    e.preventDefault();
    clearTimeout(holdRef.current);
    holdRef.current = setTimeout(() => { setDragId(id); if (navigator.vibrate) navigator.vibrate(10); }, 250);   // press and hold
    const cancel = () => { clearTimeout(holdRef.current); window.removeEventListener('pointerup', cancel); };
    window.addEventListener('pointerup', cancel, { once: true });
  };
  useEffect(() => {
    if (!dragId) return;
    const onMove = (e) => {
      const ids = comps.map(c => c.id);
      const from = ids.indexOf(dragId);
      const over = ids.findIndex(id => { const r = cardRefs.current[id]?.getBoundingClientRect(); return r && e.clientY >= r.top && e.clientY <= r.bottom; });
      if (over >= 0 && over !== from) { const next = [...ids]; next.splice(from, 1); next.splice(over, 0, dragId); setOrder(next); }
    };
    const onUp = () => { setDragId(null); saveOrder(comps.map(c => c.id)); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp, { once: true });
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [dragId, comps]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = { start: startDrag, move: moveComp, active: dragId, first: comps[0]?.id, last: comps[comps.length - 1]?.id };
  const allItems = comps.flatMap(c => c.items);
  const answered = allItems.filter(i => results[i.id]?.status).length;
  const fails = allItems.filter(i => results[i.id]?.status === 'fail');
  const progress = rig?.progress?.[cadence] || {};
  const savedCount = comps.filter(c => progress[c.id]).length;

  const submitItems = async (items, key) => {
    const subset = Object.fromEntries(items.filter(i => results[i.id]?.status || results[i.id]?.value != null).map(i => [i.id, results[i.id]]));
    if (!Object.keys(subset).length) { toast.error('Nothing checked yet'); return; }
    const missing = items.filter(i => subset[i.id]?.status === 'fail' && !subset[i.id]?.note?.trim() && !(i.kind === 'scba' && subset[i.id]?.psi_band) && !(i.kind === 'quantity' && subset[i.id]?.value != null) && !(subset[i.id]?.steps && Object.values(subset[i.id].steps).some(s => s.status === 'fail')));
    const missingSteps = items.flatMap(i => missingStepNotes(i, subset[i.id], rig).map(s => `${i.name} › ${s.text}`));
    if (missing.length || missingSteps.length) { toast.error(`Add a note for: ${[...missing.map(i => i.name), ...missingSteps].join(', ')}`); return; }
    setSubmitting(key);
    try {
      const r = await api.post('/truck-checks/rig/checks', { date: selectedDate, cadence, readings: {}, results: subset }, { params: { station_id: stationId, apparatus_name: apparatusName } });
      setDone(r.data);
      setResults(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !subset[id])));
      load();
      const a = r.data.alert;
      toast.success(r.data.fail_count ? `Saved — ${r.data.fail_count} issue${r.data.fail_count > 1 ? 's' : ''} sent to the Officer Log${a?.recipients?.length ? ` · alert sent to ${a.recipients.length} ${a.recipients.length === 1 ? 'person' : 'people'}` : ''}` : 'Saved — all good');
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save the check'); } finally { setSubmitting(null); }
  };
  const addComp = async () => { if (!newComp.trim()) return; try { await api.post('/truck-checks/rig/compartments', { name: newComp, cadence: 'shift' }, { params: { station_id: stationId, apparatus_name: apparatusName } }); setNewComp(''); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not add compartment'); } };
  const delItem = async (iid) => { if (!window.confirm('Remove this item?')) return; await api.delete(`/truck-checks/items/${iid}`); load(); };
  const editorProps = { api, inspections: rig?.inspections || [], defaults: rig?.inspection_defaults, onDone: () => { setItemEditor(null); load(); }, onCancel: () => setItemEditor(null) };

  return (
    <div className="min-h-screen bg-background pb-28">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-6 space-y-4" data-testid="truck-check-rig-page">
        {rig?.ems_supply && (rig.ems_supply.expired + rig.ems_supply.d30 + rig.ems_supply.low + (rig.ems_supply.station?.low?.length || 0)) > 0 && (
          <Link to="/personnel/ems-supply" className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/50 bg-red-500/5 px-4 py-2.5 text-sm text-red-700 transition-colors hover:bg-red-500/10 dark:text-red-300" data-testid="rig-ems-supply-banner">
            <Pill className="h-4 w-4" /><b>EMS supplies:</b>
            {rig.ems_supply.expired > 0 && <span>{rig.ems_supply.expired} expired</span>}{rig.ems_supply.d30 > 0 && <span>{rig.ems_supply.d30} expiring ≤ 30 days</span>}{rig.ems_supply.low > 0 && <span>{rig.ems_supply.low} below par</span>}{rig.ems_supply.station?.low?.length > 0 && <span data-testid="rig-ems-station-low">· this station: {rig.ems_supply.station.low.slice(0, 3).map(l => `${l.item_name} ${l.on_hand}/${l.par}`).join(', ')}{rig.ems_supply.station.low.length > 3 ? ` +${rig.ems_supply.station.low.length - 3}` : ''}</span>}
            <span className="ml-auto text-xs underline">Open board →</span>
          </Link>
        )}
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="rig-back"><ArrowLeft className="h-4 w-4" /> All rigs</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-bold uppercase tracking-wider flex items-center gap-2"><ClipboardCheck className="h-7 w-7 text-red-500" /> {apparatusName}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{formatDisplayDateWithDay(selectedDate)}{rig?.history?.[0] && ` · last check ${rig.history[0].date} by ${rig.history[0].by}`}</p>
          </div>
          <div className="flex items-center gap-2">
            {rig && <Button variant="outline" size="sm" className="border-sky-500/50 text-sky-700 dark:text-sky-300" onClick={() => setShowFill(true)} data-testid="rig-air-fill-btn"><ScbaBottle className="mr-2 h-4 w-4" /> Air fill</Button>}
            {rig && <Button variant="outline" size="sm" className={rig.expiring.length ? 'border-red-500/60 text-red-600 dark:text-red-400' : ''} onClick={() => setShowExpiring(true)} data-testid="rig-expiring-btn"><CalendarClock className="mr-2 h-4 w-4" /> Expiring {rig.expiring.length ? `(${rig.expiring.length})` : ''}</Button>}
            {rig?.is_admin && <Button variant={editing ? 'default' : 'outline'} size="sm" onClick={() => setEditing(!editing)} data-testid="rig-edit-toggle"><Settings2 className="mr-2 h-4 w-4" /> {editing ? 'Done editing' : 'Edit setup'}</Button>}
          </div>
        </div>

        {rig?.open_alerts?.length > 0 && <OpenAlerts rig={rig} api={api} reload={load} />}

        {!editing && (
          <div className="flex flex-wrap items-center gap-2" data-testid="cadence-picker">
            {CADENCES.map(c => <button key={c.k} type="button" onClick={() => { setCadence(c.k); setResults({}); }} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${cadence === c.k ? 'border-red-500 bg-red-500/10 text-red-600 dark:text-red-300' : 'text-muted-foreground hover:bg-muted'}`} data-testid={`cadence-${c.k}`}>{c.l}</button>)}
            {cadence !== 'asneeded' && comps.length > 0 && <span className={`ml-auto text-xs font-semibold ${savedCount === comps.length ? 'text-emerald-600' : savedCount ? 'text-amber-600' : 'text-muted-foreground'}`} data-testid="rig-progress">{savedCount === comps.length ? 'All compartments saved' : savedCount ? `In progress · ${savedCount} of ${comps.length} compartments saved` : `${comps.length} compartments to check`}</span>}
          </div>
        )}

        {rig && rig.compartments.length === 0 && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No compartments yet.{rig.is_admin ? ' Tap "Edit setup" to add compartments and inventory, or use "Add starter checklists" on the Apparatus Checks page.' : ' Ask an admin to set up this rig.'}</CardContent></Card>}
        {rig && rig.compartments.length > 0 && comps.length === 0 && <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">No {CADENCES.find(c => c.k === cadence)?.l.toLowerCase()} compartments on this rig.</CardContent></Card>}

        {rig && !editing && rig.narcotic?.enabled && <NarcoticPanel api={api} rig={rig} onLogged={load} />}
        {rig && !editing && rig.scba_enabled && (() => {
          const scbaComps = comps.filter(c => /^(scba|spare cylinders)$/i.test(c.name));
          const items = scbaComps.flatMap(c => c.items);
          return <RigScbaPanel api={api} rig={rig} onChanged={load} check={{ items, results, setResult: (id, r) => setResults(prev => ({ ...prev, [id]: r })), submit: submitItems, submitting,
            savedItems: cadence !== 'asneeded' ? (rig.saved_items?.[cadence] || {}) : {}, canCheck: rig?.can_check, openFill, psiBands: rig.psi_bands, cadence, allPass: !!rig.config?.scba_all_pass }} />;
        })()}

        {comps.filter(c => editing || !/^(scba|spare cylinders)$/i.test(c.name)).map(c => (
          <Card key={c.id} ref={(el) => { cardRefs.current[c.id] = el; }} className={`overflow-hidden transition-shadow ${dragId === c.id ? 'ring-2 ring-red-500 shadow-xl' : ''} ${dragId && dragId !== c.id ? 'opacity-80' : ''}`} data-testid={`compartment-${c.id}`}>
            <CompartmentHeader c={c} editing={editing} api={api} reload={load} drag={drag} saved={cadence !== 'asneeded' ? progress[c.id] : null} canCheck={rig?.can_check}
              answeredHere={c.items.filter(i => results[i.id]?.status || results[i.id]?.value != null).length} saving={submitting === c.id} onSave={() => submitItems(c.items, c.id)} />
            <CardContent className="divide-y p-0">
              {c.items.map(i => editing ? (
                itemEditor?.item?.id === i.id ? <div key={i.id} className="p-3"><ItemEditor item={i} cid={c.id} {...editorProps} /></div> : (
                  <div key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid={`edit-item-${i.id}`}>
                    <span className="flex-1">{i.name} <span className="text-xs text-muted-foreground">· {KINDS.find(k => k.k === i.kind)?.l}{i.asset_number ? ` · #${i.asset_number}` : ''}{i.kind === 'quantity' ? ` · min ${i.min_quantity ?? '—'}` : ''}</span>{i.hint && <div className="line-clamp-2 whitespace-pre-wrap text-xs text-muted-foreground" data-testid={`edit-item-desc-${i.id}`}>{i.hint}</div>}</span>
                    {i.cylinder_id ? <Link to="/settings" className="text-[11px] text-sky-600 hover:underline dark:text-sky-300" data-testid={`inventory-item-${i.id}`}>from SCBA inventory →</Link> : <>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setItemEditor({ cid: c.id, item: i })} data-testid={`edit-item-btn-${i.id}`}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => delItem(i.id)} data-testid={`delete-item-btn-${i.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></>}
                  </div>
                )
              ) : <ItemRow key={i.id} item={i} res={results[i.id]} onChange={(r) => setResults(prev => ({ ...prev, [i.id]: r }))} psiBands={rig.psi_bands} rig={rig} api={api} onFill={openFill} />)}
              {!editing && rig?.can_check && c.items.some(i => i.cylinder_id || i.kind === 'scba') && (
                <button type="button" onClick={() => openFill(c.items.filter(i => i.cylinder_id).map(i => i.cylinder_id))} className="flex w-full items-center justify-center gap-2 border-t px-3 py-2.5 text-sm font-semibold text-sky-700 transition-colors hover:bg-sky-500/10 dark:text-sky-300" data-testid={`fill-section-${c.id}`}>
                  <ScbaBottle className="h-4 w-4" /> Log air fill — {c.items.filter(i => i.cylinder_id).length > 0 ? `${c.items.filter(i => i.cylinder_id).length} inventory cylinder${c.items.filter(i => i.cylinder_id).length === 1 ? '' : 's'} in ${c.name}` : `cylinders in ${c.name}`}
                </button>
              )}
              {editing && (itemEditor?.cid === c.id && !itemEditor.item ? <div className="p-3"><ItemEditor cid={c.id} {...editorProps} /></div>
                : <button type="button" onClick={() => setItemEditor({ cid: c.id })} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:bg-muted" data-testid={`add-item-${c.id}`}><Plus className="h-4 w-4" /> Add item / equipment</button>)}
            </CardContent>
          </Card>
        ))}

        {editing && comps.length > 1 && <p className="text-[11px] text-muted-foreground" data-testid="reorder-hint">Press and hold <GripVertical className="inline h-3 w-3" /> on a section to drag it into a new order, or use the arrows.</p>}
        {editing && (
          <div className="flex gap-2" data-testid="add-compartment">
            <Input placeholder="New compartment (e.g. Driver side rear, Cab, Pump panel, Med bag)" value={newComp} onChange={(e) => setNewComp(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addComp()} data-testid="add-compartment-name" />
            <Button onClick={addComp} data-testid="add-compartment-btn"><Plus className="mr-1 h-4 w-4" /> Compartment</Button>
          </div>
        )}

        {(rig?.history?.length > 0 || rig?.air_fills?.length > 0) && !editing && (
          <details className="rounded-lg border p-3 text-sm" data-testid="rig-history">
            <summary className="flex cursor-pointer items-center gap-2 font-medium"><History className="h-4 w-4" /> Recent checks &amp; air fills ({(rig.history?.length || 0) + (rig.air_fills?.length || 0)})</summary>
            {rig.air_fills?.length > 0 && <ul className="mt-2 space-y-1 text-xs" data-testid="rig-air-fills">{rig.air_fills.map(f => <li key={f.id} className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300" data-testid={`rig-air-fill-${f.id}`}><ScbaBottle className="h-3 w-3" /> {f.date} {f.time} · Air fill · cyl <span className="font-mono font-semibold">{f.serial}</span> → {fillLabel(f)} · {f.by}{f.note ? ` · ${f.note}` : ''}</li>)}</ul>}
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{rig.history.map(h => <li key={h.id}><Link to={`/personnel/truck-checks/history?station_id=${encodeURIComponent(stationId)}&apparatus_name=${encodeURIComponent(apparatusName)}&start=${h.date.slice(0, 4)}-01-01&check=${h.id}`} className="hover:text-foreground hover:underline" data-testid={`rig-history-${h.id}`}>{h.date} · {CADENCES.find(c => c.k === h.cadence)?.l || h.cadence} · {h.by} · {h.pass_count} pass / {h.fail_count} fail{h.readings?.mileage ? ` · ${h.readings.mileage} mi` : ''}</Link></li>)}</ul>
            <Link to={`/personnel/truck-checks/history?station_id=${encodeURIComponent(stationId)}&apparatus_name=${encodeURIComponent(apparatusName)}`} className="mt-2 inline-block text-xs font-medium text-red-600 hover:underline" data-testid="rig-history-all">Full history &amp; PDF reports →</Link>
          </details>
        )}
      </main>

      {!editing && rig && comps.length > 0 && rig.can_check && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur" data-testid="submit-bar">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <div className="text-sm"><span className="font-semibold">{answered}</span> / {allItems.length} checked{fails.length > 0 && <span className="ml-2 text-red-600 font-semibold">· {fails.length} failed</span>}<div className="text-[11px] text-muted-foreground">Save each compartment as you go, or everything answered at once</div></div>
            <Button onClick={() => submitItems(allItems, 'all')} disabled={!!submitting || !answered} className="h-11 px-6" data-testid="submit-check">{submitting === 'all' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Save all answered</Button>
          </div>
        </div>
      )}
      {rig && !rig.can_check && !editing && <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 text-center text-sm text-muted-foreground" data-testid="cannot-check">Only members assigned to this rig or station today can complete checks.</div>}
      {done && <span className="sr-only" data-testid="last-submitted-check">{done.id}</span>}
      {rig && <ExpiringDialog rig={rig} open={showExpiring} onClose={() => setShowExpiring(false)} />}
      {rig && <AirFillDialog api={api} rig={rig} open={showFill} preselect={fillPreselect} onClose={() => { setShowFill(false); setFillPreselect(null); }} onDone={load} />}
    </div>
  );
}
