import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { ArrowLeft, Check, X, Minus, AlertTriangle, Loader2, Plus, Trash2, Pencil, Settings2, ClipboardCheck, History } from 'lucide-react';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';

const CADENCES = [{ k: 'shift', l: 'Shift check' }, { k: 'weekly', l: 'Weekly' }, { k: 'monthly', l: 'Monthly' }, { k: 'asneeded', l: 'As-needed (everything)' }];
const KINDS = [{ k: 'check', l: 'Pass / Fail' }, { k: 'number', l: 'Reading (number)' }, { k: 'quantity', l: 'Quantity with minimum' }, { k: 'expiration', l: 'Expiration date' }, { k: 'scba', l: 'SCBA pack + cylinder (PSI)' }];

const Tri = ({ value, onChange, id }) => (
  <div className="flex overflow-hidden rounded-lg border" data-testid={`tri-${id}`}>
    {[['pass', Check, 'bg-emerald-600 text-white', 'Pass'], ['fail', X, 'bg-red-600 text-white', 'Fail'], ['na', Minus, 'bg-muted-foreground text-background', 'N/A']].map(([v, Icon, on, label]) => (
      <button key={v} type="button" onClick={() => onChange(value === v ? undefined : v)} className={`flex h-10 w-12 items-center justify-center transition-colors ${value === v ? on : 'bg-background text-muted-foreground hover:bg-muted'}`} aria-label={label} data-testid={`tri-${id}-${v}`}><Icon className="h-5 w-5" /></button>
    ))}
  </div>
);

// One checklist item while performing a check
const ItemRow = ({ item, res, onChange, psiBands }) => {
  const set = (patch) => onChange({ ...(res || {}), ...patch });
  const failed = res?.status === 'fail';
  return (
    <div className={`flex flex-wrap items-center gap-3 px-3 py-2.5 ${failed ? 'bg-red-500/5' : ''}`} data-testid={`item-${item.id}`}>
      <div className="min-w-[10rem] flex-1">
        <div className="text-sm font-medium">{item.name}{item.asset_number && <span className="ml-2 font-mono text-[11px] text-muted-foreground">#{item.asset_number}</span>}{item.cylinder_asset && <span className="ml-1 font-mono text-[11px] text-muted-foreground">/ cyl #{item.cylinder_asset}</span>}</div>
        {item.hint && <div className="text-xs text-muted-foreground">{item.hint}</div>}
        {item.kind === 'quantity' && <div className="text-xs text-muted-foreground">On hand {item.quantity ?? '—'} · minimum {item.min_quantity ?? '—'} {item.unit || ''}</div>}
        {item.kind === 'expiration' && item.expires_on && <div className="text-xs text-muted-foreground">Expires {item.expires_on}</div>}
        {res?.warning && <div className="text-xs font-medium text-amber-600">{res.warning}</div>}
      </div>
      {item.kind === 'number' && <Input type="number" inputMode="decimal" placeholder={item.unit || 'value'} value={res?.value ?? ''} onChange={(e) => set({ value: e.target.value === '' ? undefined : Number(e.target.value), status: e.target.value === '' ? res?.status : (res?.status || 'pass') })} className="h-10 w-28" data-testid={`num-${item.id}`} />}
      {item.kind === 'quantity' && <Input type="number" inputMode="numeric" placeholder="count" value={res?.value ?? ''} onChange={(e) => { const v = e.target.value === '' ? undefined : Number(e.target.value); set({ value: v, status: v === undefined ? undefined : (item.min_quantity != null && v < item.min_quantity ? 'fail' : 'pass') }); }} className="h-10 w-24" data-testid={`qty-${item.id}`} />}
      {item.kind === 'expiration' && <Input type="date" value={res?.expires_on ?? item.expires_on ?? ''} onChange={(e) => set({ expires_on: e.target.value, status: res?.status || 'pass' })} className="h-10 w-40" data-testid={`exp-${item.id}`} />}
      {item.kind === 'scba' && (
        <div className="flex overflow-hidden rounded-lg border" data-testid={`psi-${item.id}`}>
          {psiBands.map(b => <button key={b} type="button" onClick={() => set({ psi_band: res?.psi_band === b ? undefined : b, status: res?.psi_band === b ? undefined : (b === '<4000' ? 'fail' : 'pass') })} className={`h-10 px-3 text-xs font-semibold ${res?.psi_band === b ? (b === '<4000' ? 'bg-red-600 text-white' : b === '4200-4000' ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white') : 'bg-background text-muted-foreground hover:bg-muted'}`} data-testid={`psi-${item.id}-${b.replace('<', 'lt')}`}>{b} psi</button>)}
        </div>
      )}
      <Tri value={res?.status} onChange={(v) => set({ status: v })} id={item.id} />
      {failed && !(item.kind === 'scba' && res?.psi_band) && !(item.kind === 'quantity' && res?.value != null) && <Input placeholder="What's wrong? (required — goes to the Officer Log)" value={res?.note ?? ''} onChange={(e) => set({ note: e.target.value })} className="h-10 w-full border-red-500/50 sm:w-80" data-testid={`note-${item.id}`} />}
    </div>
  );
};

// Admin: edit compartments & items in place
const ItemEditor = ({ item, cid, api, onDone, onCancel }) => {
  const [f, setF] = useState(item || { name: '', kind: 'check', hint: '', asset_number: '', cylinder_asset: '', quantity: '', min_quantity: '', unit: '', expires_on: '', psi_min: '' });
  const save = async () => {
    if (!f.name.trim()) { toast.error('Name the item'); return; }
    const body = { ...f, quantity: f.quantity === '' || f.quantity == null ? null : Number(f.quantity), min_quantity: f.min_quantity === '' || f.min_quantity == null ? null : Number(f.min_quantity), psi_min: f.psi_min === '' || f.psi_min == null ? null : Number(f.psi_min), expires_on: f.expires_on || null };
    try { item ? await api.put(`/truck-checks/items/${item.id}`, body) : await api.post(`/truck-checks/compartments/${cid}/items`, body); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save item'); }
  };
  return (
    <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-3" data-testid="item-editor">
      <Input placeholder="Item name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="sm:col-span-2" data-testid="item-editor-name" />
      <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v })}><SelectTrigger data-testid="item-editor-kind"><SelectValue /></SelectTrigger><SelectContent>{KINDS.map(k => <SelectItem key={k.k} value={k.k}>{k.l}</SelectItem>)}</SelectContent></Select>
      <Input placeholder="Hint / what to look for" value={f.hint || ''} onChange={(e) => setF({ ...f, hint: e.target.value })} className="sm:col-span-2" />
      <Input placeholder="Asset #" value={f.asset_number || ''} onChange={(e) => setF({ ...f, asset_number: e.target.value })} data-testid="item-editor-asset" />
      {f.kind === 'scba' && <><Input placeholder="Cylinder asset #" value={f.cylinder_asset || ''} onChange={(e) => setF({ ...f, cylinder_asset: e.target.value })} /><Input type="number" placeholder="Dept. minimum PSI (e.g. 4000)" value={f.psi_min ?? ''} onChange={(e) => setF({ ...f, psi_min: e.target.value })} /></>}
      {f.kind === 'quantity' && <><Input type="number" placeholder="On hand" value={f.quantity ?? ''} onChange={(e) => setF({ ...f, quantity: e.target.value })} /><Input type="number" placeholder="Minimum" value={f.min_quantity ?? ''} onChange={(e) => setF({ ...f, min_quantity: e.target.value })} data-testid="item-editor-min" /><Input placeholder="Unit (ea, mg, L)" value={f.unit || ''} onChange={(e) => setF({ ...f, unit: e.target.value })} /></>}
      {f.kind === 'number' && <Input placeholder="Unit (miles, hrs, psi)" value={f.unit || ''} onChange={(e) => setF({ ...f, unit: e.target.value })} />}
      {f.kind === 'expiration' && <Input type="date" value={f.expires_on || ''} onChange={(e) => setF({ ...f, expires_on: e.target.value })} />}
      <div className="flex gap-2 sm:col-span-3 justify-end"><Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button><Button size="sm" onClick={save} data-testid="item-editor-save">Save item</Button></div>
    </div>
  );
};

const CompartmentHeader = ({ c, editing, api, reload }) => {
  const [name, setName] = useState(c.name);
  const [cad, setCad] = useState(c.cadence);
  const [open, setOpen] = useState(false);
  const save = async () => { try { await api.put(`/truck-checks/compartments/${c.id}`, { name, cadence: cad }); setOpen(false); reload(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const del = async () => { if (!window.confirm(`Delete compartment "${c.name}" and its ${c.items.length} items?`)) return; await api.delete(`/truck-checks/compartments/${c.id}`); reload(); };
  return (
    <CardHeader className="bg-muted/40 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {open ? (<>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-56" data-testid={`comp-name-${c.id}`} />
          <Select value={cad} onValueChange={setCad}><SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger><SelectContent>{CADENCES.filter(x => x.k !== 'asneeded').map(x => <SelectItem key={x.k} value={x.k}>{x.l}</SelectItem>)}<SelectItem value="asneeded">As-needed only</SelectItem></SelectContent></Select>
          <Button size="sm" onClick={save} data-testid={`comp-save-${c.id}`}>Save</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </>) : (<>
          <CardTitle className="font-heading text-sm uppercase tracking-wider">{c.name}</CardTitle>
          <span className="rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{CADENCES.find(x => x.k === c.cadence)?.l.replace(' (everything)', '') || c.cadence}</span>
          <span className="text-xs text-muted-foreground">· {c.items.length} item{c.items.length === 1 ? '' : 's'}</span>
          {editing && <span className="ml-auto flex gap-1"><Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setOpen(true)} data-testid={`comp-edit-${c.id}`}><Pencil className="h-3.5 w-3.5" /></Button><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={del} data-testid={`comp-delete-${c.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></span>}
        </>)}
      </div>
    </CardHeader>
  );
};

export default function TruckCheckRigPage() {
  const { stationId, apparatusName } = useParams();
  const { api } = useAuth();
  const { selectedDate } = useStaffing();
  const [rig, setRig] = useState(null);
  const [cadence, setCadence] = useState('shift');
  const [results, setResults] = useState({});
  const [editing, setEditing] = useState(false);
  const [newComp, setNewComp] = useState('');
  const [itemEditor, setItemEditor] = useState(null); // { cid, item? }
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(null);

  const load = useCallback(() => api.get('/truck-checks/rig', { params: { station_id: stationId, apparatus_name: apparatusName, date: selectedDate } }).then(r => setRig(r.data)).catch(e => toast.error(e.response?.data?.detail || 'Could not load rig')), [api, stationId, apparatusName, selectedDate]);
  useEffect(() => { load(); }, [load]);

  const comps = useMemo(() => (rig?.compartments || []).filter(c => editing || cadence === 'asneeded' || c.cadence === cadence), [rig, cadence, editing]);
  const allItems = comps.flatMap(c => c.items);
  const answered = allItems.filter(i => results[i.id]?.status).length;
  const fails = allItems.filter(i => results[i.id]?.status === 'fail');
  const missingNotes = fails.filter(i => !results[i.id]?.note?.trim() && !(i.kind === 'scba' && results[i.id]?.psi_band) && !(i.kind === 'quantity' && results[i.id]?.value != null));

  const submit = async () => {
    if (missingNotes.length) { toast.error(`Add a note for: ${missingNotes.map(i => i.name).join(', ')}`); return; }
    if (!answered) { toast.error('Nothing checked yet'); return; }
    setSubmitting(true);
    try {
      const r = await api.post('/truck-checks/rig/checks', { date: selectedDate, cadence, readings: {}, results }, { params: { station_id: stationId, apparatus_name: apparatusName } });
      setDone(r.data); setResults({}); load();
      toast.success(r.data.fail_count ? `Check saved — ${r.data.fail_count} issue${r.data.fail_count > 1 ? 's' : ''} sent to the Officer Log` : 'Check saved — all good');
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save the check'); } finally { setSubmitting(false); }
  };
  const addComp = async () => { if (!newComp.trim()) return; try { await api.post('/truck-checks/rig/compartments', { name: newComp, cadence: 'shift' }, { params: { station_id: stationId, apparatus_name: apparatusName } }); setNewComp(''); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not add compartment'); } };
  const delItem = async (iid) => { if (!window.confirm('Remove this item?')) return; await api.delete(`/truck-checks/items/${iid}`); load(); };

  return (
    <div className="min-h-screen bg-background pb-28">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-6 space-y-4" data-testid="truck-check-rig-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="rig-back"><ArrowLeft className="h-4 w-4" /> All rigs</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-bold uppercase tracking-wider flex items-center gap-2"><ClipboardCheck className="h-7 w-7 text-red-500" /> {apparatusName}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{formatDisplayDateWithDay(selectedDate)}{rig?.history?.[0] && ` · last check ${rig.history[0].date} by ${rig.history[0].by}`}</p>
          </div>
          {rig?.is_admin && <Button variant={editing ? 'default' : 'outline'} size="sm" onClick={() => setEditing(!editing)} data-testid="rig-edit-toggle"><Settings2 className="mr-2 h-4 w-4" /> {editing ? 'Done editing' : 'Edit setup'}</Button>}
        </div>

        {rig?.open_alerts?.length > 0 && (
          <Card className="border-red-500/40 bg-red-500/5" data-testid="rig-open-alerts">
            <CardHeader className="py-2.5"><CardTitle className="flex items-center gap-2 text-sm font-heading uppercase tracking-wider text-red-600 dark:text-red-300"><AlertTriangle className="h-4 w-4" /> Open issues on this rig ({rig.open_alerts.length})</CardTitle></CardHeader>
            <CardContent className="space-y-1 pb-3 text-sm">{rig.open_alerts.map(a => <div key={a.id} className="flex gap-2"><span className="shrink-0 font-mono text-xs text-muted-foreground">{a.date}</span><span>{a.text.split(' — ').slice(1).join(' — ')}</span></div>)}<p className="pt-1 text-[11px] text-muted-foreground">Officers resolve these from the Daily Officer Log.</p></CardContent>
          </Card>
        )}

        {!editing && (
          <div className="flex flex-wrap gap-2" data-testid="cadence-picker">
            {CADENCES.map(c => <button key={c.k} type="button" onClick={() => { setCadence(c.k); setResults({}); }} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${cadence === c.k ? 'border-red-500 bg-red-500/10 text-red-600 dark:text-red-300' : 'text-muted-foreground hover:bg-muted'}`} data-testid={`cadence-${c.k}`}>{c.l}</button>)}
          </div>
        )}

        {rig && rig.compartments.length === 0 && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No compartments yet.{rig.is_admin ? ' Tap "Edit setup" to add compartments and inventory, or use "Add starter checklists" on the Apparatus Checks page.' : ' Ask an admin to set up this rig.'}</CardContent></Card>}
        {rig && rig.compartments.length > 0 && comps.length === 0 && <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">No {CADENCES.find(c => c.k === cadence)?.l.toLowerCase()} compartments on this rig.</CardContent></Card>}

        {comps.map(c => (
          <Card key={c.id} className="overflow-hidden" data-testid={`compartment-${c.id}`}>
            <CompartmentHeader c={c} editing={editing} api={api} reload={load} />
            <CardContent className="divide-y p-0">
              {c.items.map(i => editing ? (
                itemEditor?.item?.id === i.id ? <div key={i.id} className="p-3"><ItemEditor item={i} cid={c.id} api={api} onDone={() => { setItemEditor(null); load(); }} onCancel={() => setItemEditor(null)} /></div> : (
                  <div key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid={`edit-item-${i.id}`}>
                    <span className="flex-1">{i.name} <span className="text-xs text-muted-foreground">· {KINDS.find(k => k.k === i.kind)?.l}{i.asset_number ? ` · #${i.asset_number}` : ''}{i.kind === 'quantity' ? ` · min ${i.min_quantity ?? '—'}` : ''}</span></span>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setItemEditor({ cid: c.id, item: i })} data-testid={`edit-item-btn-${i.id}`}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => delItem(i.id)} data-testid={`delete-item-btn-${i.id}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                )
              ) : <ItemRow key={i.id} item={i} res={results[i.id]} onChange={(r) => setResults({ ...results, [i.id]: r })} psiBands={rig.psi_bands} />)}
              {editing && (itemEditor?.cid === c.id && !itemEditor.item ? <div className="p-3"><ItemEditor cid={c.id} api={api} onDone={() => { setItemEditor(null); load(); }} onCancel={() => setItemEditor(null)} /></div>
                : <button type="button" onClick={() => setItemEditor({ cid: c.id })} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:bg-muted" data-testid={`add-item-${c.id}`}><Plus className="h-4 w-4" /> Add item / equipment</button>)}
            </CardContent>
          </Card>
        ))}

        {editing && (
          <div className="flex gap-2" data-testid="add-compartment">
            <Input placeholder="New compartment (e.g. Driver side rear, Cab, Pump panel, Med bag)" value={newComp} onChange={(e) => setNewComp(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addComp()} data-testid="add-compartment-name" />
            <Button onClick={addComp} data-testid="add-compartment-btn"><Plus className="mr-1 h-4 w-4" /> Compartment</Button>
          </div>
        )}

        {rig?.history?.length > 0 && !editing && (
          <details className="rounded-lg border p-3 text-sm" data-testid="rig-history">
            <summary className="flex cursor-pointer items-center gap-2 font-medium"><History className="h-4 w-4" /> Recent checks ({rig.history.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{rig.history.map(h => <li key={h.id}><Link to={`/personnel/truck-checks/history?station_id=${encodeURIComponent(stationId)}&apparatus_name=${encodeURIComponent(apparatusName)}&start=${h.date.slice(0, 4)}-01-01&check=${h.id}`} className="hover:text-foreground hover:underline" data-testid={`rig-history-${h.id}`}>{h.date} · {CADENCES.find(c => c.k === h.cadence)?.l || h.cadence} · {h.by} · {h.pass_count} pass / {h.fail_count} fail{h.readings?.mileage ? ` · ${h.readings.mileage} mi` : ''}</Link></li>)}</ul>
            <Link to={`/personnel/truck-checks/history?station_id=${encodeURIComponent(stationId)}&apparatus_name=${encodeURIComponent(apparatusName)}`} className="mt-2 inline-block text-xs font-medium text-red-600 hover:underline" data-testid="rig-history-all">Full history &amp; PDF reports →</Link>
          </details>
        )}
      </main>

      {!editing && rig && comps.length > 0 && rig.can_check && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur" data-testid="submit-bar">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <div className="text-sm"><span className="font-semibold">{answered}</span> / {allItems.length} checked{fails.length > 0 && <span className="ml-2 text-red-600 font-semibold">· {fails.length} failed</span>}</div>
            <Button onClick={submit} disabled={submitting} className="h-11 px-6" data-testid="submit-check">{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Complete {CADENCES.find(c => c.k === cadence)?.l.replace(' (everything)', '').toLowerCase()}</Button>
          </div>
        </div>
      )}
      {rig && !rig.can_check && !editing && <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 text-center text-sm text-muted-foreground" data-testid="cannot-check">Only members assigned to this rig or station today can complete checks.</div>}
      {done && <span className="sr-only" data-testid="last-submitted-check">{done.id}</span>}
    </div>
  );
}
