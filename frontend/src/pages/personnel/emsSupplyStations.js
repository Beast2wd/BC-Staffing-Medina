import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { Loader2, Plus, Trash2, Truck, Inbox, Check, X, PackageMinus, Lock } from 'lucide-react';
import { SignaturePad } from '../../components/SignaturePad';
import { useAuth } from '../../context/AuthContext';
import { useDraft } from '../../hooks/useDraft';

const NONE = '__none__';
const CUSTOM = '__custom__';

// Witness picker: on-duty personnel first (from today's apparatus assignments), then everyone else; "Type a name" fallback
export const WitnessPicker = ({ api, value, onChange, exclude, testId = 'ems-witness' }) => {
  const [people, setPeople] = useState(null);
  const [custom, setCustom] = useState(false);
  useEffect(() => { api.get('/ems-supply/witnesses').then(r => setPeople(r.data.people)).catch(() => setPeople([])); }, [api]);
  const names = (people || []).filter(p => p.name !== exclude);
  const known = names.some(p => p.name === value);
  if (custom || (people && people.length === 0)) return <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Type the witness's name" className={`h-9 ${!value.trim() ? 'border-red-500' : ''}`} data-testid={`${testId}-input`} />;
  return (
    <Select value={known ? value : (value ? CUSTOM : '')} onValueChange={(v) => { if (v === CUSTOM) { setCustom(true); onChange(''); } else onChange(v); }}>
      <SelectTrigger className={`h-9 ${!value.trim() ? 'border-red-500' : ''}`} data-testid={testId}><SelectValue placeholder={people ? 'Pick the witness' : 'Loading personnel…'} /></SelectTrigger>
      <SelectContent className="max-h-72">
        {names.some(p => p.on_duty) && <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-600">On duty today</div>}
        {names.filter(p => p.on_duty).map(p => <SelectItem key={p.id} value={p.name} data-testid={`${testId}-opt-${p.id}`}>{p.name}{p.apparatus ? ` · ${p.apparatus}` : ''}</SelectItem>)}
        {names.some(p => !p.on_duty) && <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">All personnel</div>}
        {names.filter(p => !p.on_duty).map(p => <SelectItem key={p.id} value={p.name}>{p.name}{p.rank ? ` · ${p.rank}` : ''}</SelectItem>)}
        <SelectItem value={CUSTOM} data-testid={`${testId}-custom`}>Type a name…</SelectItem>
      </SelectContent>
    </Select>
  );
};
const PICK = undefined;

// Shared "lines" editor: pick an item + qty, several rows
const LinesEditor = ({ items, lines, setLines, showAvail, testId }) => {
  const [pick, setPick] = useState(PICK);
  const [qty, setQty] = useState(1);
  const add = () => { const it = items.find(i => i.id === pick); if (!it) return; if (!(Number(qty) >= 1)) { toast.error('Quantity must be at least 1'); return; } setLines([...lines.filter(l => l.item_id !== it.id), { item_id: it.id, item_name: it.name, unit: it.unit, qty: Number(qty), avail: it.on_hand }]); setPick(PICK); setQty(1); };
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem] flex-1"><Label className="text-xs">Item</Label>
          <Select value={pick ?? ''} onValueChange={setPick}><SelectTrigger className="mt-1 h-9" data-testid={`${testId}-item`}><SelectValue placeholder="Pick an item" /></SelectTrigger>
            <SelectContent className="max-h-72">{items.map(i => <SelectItem key={i.id} value={i.id}>{i.name}{i.controlled ? ' · CONTROLLED' : ''}{i.controlled && i.expiration && i.expiration < new Date().toISOString().slice(0, 10) ? ' · EXPIRED' : ''}{showAvail ? ` — ${i.on_hand} on board` : ''}</SelectItem>)}</SelectContent></Select></div>
        <div><Label className="text-xs">Qty</Label><Input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className="mt-1 h-9 w-20 font-mono" data-testid={`${testId}-qty`} /></div>
        <Button type="button" variant="outline" className="h-9" onClick={add} disabled={!pick} data-testid={`${testId}-add`}><Plus className="mr-1 h-4 w-4" /> Add</Button>
      </div>
      {lines.length > 0 && <ul className="divide-y rounded-lg border text-sm">{lines.map(l => (
        <li key={l.item_id} className="flex items-center gap-2 px-3 py-1.5" data-testid={`${testId}-line-${l.item_id}`}>
          <span className="flex-1">{l.item_name}</span>
          <Input type="number" min={1} value={l.qty} onChange={(e) => setLines(lines.map(x => x.item_id === l.item_id ? { ...x, qty: Number(e.target.value) } : x))} className={`h-8 w-20 font-mono ${(showAvail && l.qty > l.avail) || l.qty < 1 ? 'border-red-500 text-red-600' : ''}`} data-testid={`${testId}-qty-${l.item_id}`} />
          <span className="w-16 text-xs text-muted-foreground">{l.unit || ''}{showAvail ? ` / ${l.avail}` : ''}</span>
          <button type="button" onClick={() => setLines(lines.filter(x => x.item_id !== l.item_id))} className="text-muted-foreground hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
        </li>))}</ul>}
    </div>
  );
};

// Officers/admins: issue several items to one station; the board deducts
export const IssueDialog = ({ api, open, onClose, items, stations, prefill, onDone }) => {
  const [station, setStation] = useState(NONE);
  const [lines, setLines] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const [custody, setCustody] = useState({ name: '', witness: '', signature: null, witness_signature: null });
  const [rig, setRig] = useState(NONE);
  const rigs = stations.find(s => s.station_id === station)?.apparatus || [];
  useEffect(() => { if (open) { setStation(prefill?.station_id || NONE); setLines((prefill?.lines || []).map(l => ({ ...l, avail: items.find(i => i.id === l.item_id)?.on_hand ?? 0 }))); setNote(prefill?.note || ''); setCustody({ name: user?.name || '', witness: '', signature: null, witness_signature: null }); setRig(NONE); } }, [open, prefill]); // eslint-disable-line react-hooks/exhaustive-deps
  const issueDraft = useMemo(() => ({ station, lines, note, custody, rig }), [station, lines, note, custody, rig]);
  const setIssueDraft = useCallback((fn) => { const v = fn(issueDraft); setStation(v.station); setLines(v.lines); setNote(v.note); setCustody(v.custody); setRig(v.rig); }, [issueDraft]);
  const clearDraft = useDraft(open ? `ems-issue:${prefill?.id || 'new'}` : null, issueDraft, setIssueDraft);
  const over = lines.some(l => l.qty > l.avail || l.qty < 1);
  const hasControlled = lines.some(l => items.find(i => i.id === l.item_id)?.controlled);
  const custodyMissing = hasControlled && (!custody.name.trim() || !custody.witness.trim() || !custody.signature || !custody.witness_signature);
  const blocker = station === NONE ? 'Pick a station' : lines.length === 0 ? 'Add at least one item' : over ? 'A quantity is more than the board has on hand' : !custodyMissing ? null
    : [!custody.name.trim() && 'issuer printed name', !custody.signature && 'issuer signature', !custody.witness.trim() && 'witness printed name', !custody.witness_signature && 'witness signature'].filter(Boolean).join(', ');
  const save = async () => {
    setBusy(true);
    try { const r = await api.post('/ems-supply/issues', { station_id: station, lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty, control_number: l.control_number || null, asset_number: l.asset_number || null, lot_number: l.lot_number || null })), note, request_id: prefill?.request_id || null, apparatus_name: rig === NONE ? null : rig, issued_by_name: hasControlled ? custody.name.trim() : null, witness: hasControlled ? custody.witness.trim() : null, signature: hasControlled ? custody.signature : null, witness_signature: hasControlled ? custody.witness_signature : null }); toast.success(`Issued ${r.data.lines.length} item${r.data.lines.length === 1 ? '' : 's'} to Station ${r.data.station_number}${r.data.apparatus_name ? ` · ${r.data.apparatus_name}` : ''}`); clearDraft(); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not issue'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-issue-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><Truck className="h-5 w-5 text-sky-500" /> Issue to apparatus &amp; station</DialogTitle></DialogHeader>
        <div><Label className="text-xs">Station</Label>
          <Select value={station} onValueChange={setStation}><SelectTrigger className="mt-1 h-9" data-testid="ems-issue-station"><SelectValue placeholder="Pick the receiving station" /></SelectTrigger>
            <SelectContent>{stations.map(s => <SelectItem key={s.station_id} value={s.station_id}>Station {s.station_number}</SelectItem>)}</SelectContent></Select></div>
        {station !== NONE && rigs.length > 0 && <div><Label className="text-xs">Deliver to apparatus <span className="text-muted-foreground">(optional — controlled drugs land on that unit's custody check-off)</span></Label>
          <Select value={rig} onValueChange={setRig}><SelectTrigger className="mt-1 h-9" data-testid="ems-issue-rig"><SelectValue placeholder="Station stock only" /></SelectTrigger>
            <SelectContent><SelectItem value={NONE}>Station stock only</SelectItem>{rigs.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>}
        <LinesEditor items={items.filter(i => i.on_hand > 0)} lines={lines} setLines={setLines} showAvail testId="ems-issue-lines" />
        {rig !== NONE && lines.some(l => items.find(i => i.id === l.item_id)?.controlled) && <div className="space-y-1 rounded-lg border p-2" data-testid="ems-issue-unit-numbers">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Numbers fixed on {rig} for each controlled drug</div>
          {lines.filter(l => items.find(i => i.id === l.item_id)?.controlled).map(l => <div key={l.item_id} className="grid items-center gap-2 sm:grid-cols-[1fr_7rem_7rem_7rem] text-sm"><span>{l.item_name} × {l.qty}</span>
            <Input value={l.control_number || ''} onChange={(e) => setLines(lines.map(x => x.item_id === l.item_id ? { ...x, control_number: e.target.value } : x))} placeholder={items.find(i => i.id === l.item_id)?.control_number ? `Control # ${items.find(i => i.id === l.item_id).control_number}` : 'Control #'} className="h-8 text-xs" data-testid={`ems-issue-control-${l.item_id}`} />
            <Input value={l.asset_number || ''} onChange={(e) => setLines(lines.map(x => x.item_id === l.item_id ? { ...x, asset_number: e.target.value } : x))} placeholder="Asset #" className="h-8 text-xs" data-testid={`ems-issue-asset-${l.item_id}`} />
            <Input value={l.lot_number || ''} onChange={(e) => setLines(lines.map(x => x.item_id === l.item_id ? { ...x, lot_number: e.target.value } : x))} placeholder={items.find(i => i.id === l.item_id)?.lot_number ? `Lot # ${items.find(i => i.id === l.item_id).lot_number}` : 'Lot #'} className="h-8 text-xs" data-testid={`ems-issue-lot-${l.item_id}`} /></div>)}
        </div>}
        <div><Label className="text-xs">Note</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — e.g. monthly restock, request from Medic 10" className="mt-1 h-9" data-testid="ems-issue-note" /></div>
        {hasControlled && <div className="space-y-2 rounded-lg border border-purple-500/40 bg-purple-500/5 p-3" data-testid="ems-issue-custody">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">Controlled substance on this slip — chain of custody</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label className="text-xs">Issued by — printed name</Label><Input value={custody.name} onChange={(e) => setCustody({ ...custody, name: e.target.value })} placeholder="Type the issuer's name" className={`h-9 ${!custody.name.trim() ? 'border-red-500' : ''}`} data-testid="ems-issue-issued-by" />
              <SignaturePad value={custody.signature} onChange={(v) => setCustody({ ...custody, signature: v })} label="Signature of the person issuing" testId="ems-issue-signature" height={120} /></div>
            <div className="space-y-2"><Label className="text-xs">Witness — printed name</Label><WitnessPicker api={api} value={custody.witness} onChange={(v) => setCustody({ ...custody, witness: v })} exclude={custody.name.trim()} testId="ems-issue-witness" />
              <SignaturePad value={custody.witness_signature} onChange={(v) => setCustody({ ...custody, witness_signature: v })} label="Witness signature" testId="ems-issue-witness-signature" height={120} /></div>
          </div>
        </div>}
        <div className="flex flex-wrap items-center justify-end gap-2">{blocker && <span className="mr-auto text-xs font-medium text-red-600" data-testid="ems-issue-blocker">{custodyMissing && !over && station !== NONE && lines.length ? `Still needed: ${blocker}` : blocker}</span>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !!blocker} data-testid="ems-issue-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Issue {lines.length ? `${lines.reduce((a, l) => a + l.qty, 0)} units` : ''}</Button></div>
      </DialogContent>
    </Dialog>
  );
};

// Any member: ask the board for supplies for a station
export const RequestDialog = ({ api, open, onClose, items, stations, defaultStation, onDone }) => {
  const [station, setStation] = useState(NONE);
  const [lines, setLines] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setStation(defaultStation || NONE); setLines([]); setNote(''); } }, [open, defaultStation]);
  const reqDraft = useMemo(() => ({ station, lines, note }), [station, lines, note]);
  const setReqDraft = useCallback((fn) => { const v = fn(reqDraft); setStation(v.station); setLines(v.lines); setNote(v.note); }, [reqDraft]);
  const clearDraft = useDraft(open ? 'ems-request' : null, reqDraft, setReqDraft);
  const save = async () => {
    setBusy(true);
    try { await api.post('/ems-supply/requests', { station_id: station, lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty })), note }); toast.success('Request sent to the supply board'); clearDraft(); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not send the request'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-request-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><Inbox className="h-5 w-5 text-amber-500" /> Request supplies</DialogTitle></DialogHeader>
        <div><Label className="text-xs">For station</Label>
          <Select value={station} onValueChange={setStation}><SelectTrigger className="mt-1 h-9" data-testid="ems-request-station"><SelectValue placeholder="Pick your station" /></SelectTrigger>
            <SelectContent>{stations.map(s => <SelectItem key={s.station_id} value={s.station_id}>Station {s.station_number}</SelectItem>)}</SelectContent></Select></div>
        <LinesEditor items={items} lines={lines} setLines={setLines} testId="ems-request-lines" />
        <div><Label className="text-xs">Note</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional — what it's for, urgency" className="mt-1 h-9" data-testid="ems-request-note" /></div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || station === NONE || lines.length === 0 || lines.some(l => l.qty < 1)} data-testid="ems-request-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Send request</Button></div>
      </DialogContent>
    </Dialog>
  );
};

// Open requests; officers fill (opens a prefilled issue slip) or decline
export const RequestsPanel = ({ api, onFill, refreshKey, onChanged }) => {
  const [data, setData] = useState(null);
  const load = () => api.get('/ems-supply/requests', { params: { status: 'open' } }).then(r => setData(r.data)).catch(() => toast.error('Could not load requests'));
  useEffect(() => { load(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const decline = async (r) => { try { await api.put(`/ems-supply/requests/${r.id}/decline`); toast.success('Request declined'); load(); onChanged?.(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not decline'); } };
  if (!data) return <Loader2 className="mx-auto h-6 w-6 animate-spin" />;
  if (data.requests.length === 0) return <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="ems-requests-empty">No open requests.</div>;
  return (
    <ul className="grid gap-3 md:grid-cols-2" data-testid="ems-requests-list">
      {data.requests.map(r => (
        <li key={r.id} className="rounded-xl border bg-card p-3" data-testid={`ems-request-${r.id}`}>
          <div className="flex items-center justify-between"><div className="font-heading text-base font-bold uppercase tracking-wider">Station {r.station_number}</div><div className="text-xs text-muted-foreground">{r.date} {r.time} · {r.by}</div></div>
          <ul className="mt-2 space-y-0.5 text-sm">{r.lines.map(l => <li key={l.item_id} className="flex justify-between"><span>{l.item_name}</span><span className="font-mono">{l.qty}{l.unit ? ` ${l.unit}` : ''}</span></li>)}</ul>
          {r.note && <p className="mt-1 text-xs text-muted-foreground">{r.note}</p>}
          {data.can_fill && <div className="mt-3 flex gap-2"><Button size="sm" onClick={() => onFill(r)} data-testid={`ems-request-fill-${r.id}`}><Check className="mr-1 h-4 w-4" /> Fill as issue slip</Button><Button size="sm" variant="ghost" onClick={() => decline(r)} data-testid={`ems-request-decline-${r.id}`}><X className="mr-1 h-4 w-4" /> Decline</Button></div>}
        </li>
      ))}
    </ul>
  );
};

// Station stock: what each station has on hand; crews mark used; officers set par / correct counts; issue history
export const StationsPanel = ({ api, canEdit: boardEdit, refreshKey, onIssue, onRequest, initialStation = null }) => {
  const [ov, setOv] = useState(null);
  const [sel, setSel] = useState(initialStation);
  const [stock, setStock] = useState(null);
  const canEdit = stock?.can_edit ?? boardEdit;
  const loadOv = () => api.get('/ems-supply/stations').then(r => { setOv(r.data); if (!sel) setSel(r.data.my_station_id && r.data.stations.some(s => s.station_id === r.data.my_station_id) ? r.data.my_station_id : r.data.stations[0]?.station_id || null); }).catch(() => toast.error('Could not load stations'));
  const loadStock = () => sel && api.get(`/ems-supply/stations/${sel}/stock`).then(r => setStock(r.data)).catch(() => toast.error('Could not load station stock'));
  useEffect(() => { loadOv(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setStock(null); loadStock(); }, [sel, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const use = async (row) => { const q = window.prompt(`How many ${row.item_name} were used at Station ${stock.station.station_number}? (${row.on_hand} on hand)`, '1'); if (q == null) return; try { await api.post(`/ems-supply/stations/${sel}/use`, { item_id: row.item_id, qty: Number(q) }); toast.success('Logged'); loadStock(); loadOv(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not log'); } };
  const patch = async (row, body) => { try { await api.put(`/ems-supply/stations/${sel}/stock/${row.item_id}`, body); loadStock(); loadOv(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const cur = useMemo(() => ov?.stations.find(s => s.station_id === sel), [ov, sel]);
  if (!ov) return <Loader2 className="mx-auto h-6 w-6 animate-spin" />;
  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]" data-testid="ems-stations-panel">
      <ul className="space-y-1" data-testid="ems-station-list">
        {ov.stations.map(s => (
          <li key={s.station_id}><button type="button" onClick={() => setSel(s.station_id)} className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${sel === s.station_id ? 'border-sky-500 bg-sky-500/10' : 'hover:bg-muted/50'}`} data-testid={`ems-station-${s.station_id}`}>
            <span className="font-heading font-bold uppercase tracking-wider">Station {s.station_number}</span>
            <span className="flex items-center gap-1 text-xs">{s.low > 0 && <span className="rounded-full bg-orange-500/15 px-1.5 py-0.5 font-bold text-orange-600">{s.low} low</span>}{s.open_requests > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-600">{s.open_requests} req</span>}<span className="text-muted-foreground">{s.items} item{s.items === 1 ? '' : 's'}</span></span>
          </button></li>
        ))}
      </ul>
      <div className="space-y-3">
        {cur && <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-heading text-xl font-bold uppercase tracking-wider">Station {cur.station_number} stock</h2>
          <span className="text-sm text-muted-foreground">{cur.items} item{cur.items === 1 ? '' : 's'}{cur.low ? ` · ${cur.low} below station par` : ''}</span>
          <div className="ml-auto flex gap-2">{stock?.station?.narcotic_mode === 'station' && <Button asChild size="sm" variant="outline" className="border-purple-500/50 text-purple-700 dark:text-purple-300"><Link to={`/personnel/truck-checks/station/${sel}/supply`} data-testid="ems-station-safe-link"><Lock className="mr-1 h-4 w-4" /> EMS station safe</Link></Button>}<Button size="sm" variant="outline" onClick={() => onRequest(sel)} data-testid="ems-station-request"><Inbox className="mr-1 h-4 w-4" /> Request supplies</Button>{(stock?.can_issue ?? boardEdit) && <Button size="sm" onClick={() => onIssue(sel)} data-testid="ems-station-issue"><Truck className="mr-1 h-4 w-4" /> Issue to this station</Button>}</div>
        </div>}
        {!stock ? <Loader2 className="mx-auto h-6 w-6 animate-spin" /> : stock.rows.length === 0 ? <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="ems-station-empty">Nothing currently on hand at this station.</div> : (
          <div className="overflow-x-auto rounded-xl border" data-testid="ems-station-table">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2">Item</th><th className="px-3 py-2">On hand</th><th className="px-3 py-2">Station par</th><th className="px-2 py-2"></th></tr></thead>
              <tbody className="divide-y">{stock.rows.map(r => (
                <tr key={r.id} className={r.out ? 'bg-red-500/5' : ''} data-testid={`ems-station-row-${r.item_id}`}>
                  <td className="px-3 py-2">{r.item_name}{r.controlled && <span className="ml-2 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">Controlled</span>}{r.template_only && <span className="ml-2 rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-700 dark:text-teal-300" data-testid={`ems-station-template-${r.item_id}`}>not stocked yet</span>}
                    {r.controlled && <div className="mt-1 flex flex-wrap gap-1" data-testid={`ems-station-rigs-${r.item_id}`}>
                      {(r.apparatus || []).length === 0 ? <span className="text-[11px] text-muted-foreground">{stock.station?.narcotic_mode === 'station' ? 'Kept in the station safe' : 'Not assigned to an apparatus'}</span> : r.apparatus.map(a => (
                        <span key={a.apparatus_name} className="inline-flex items-center gap-1 rounded-md border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 text-[11px]" data-testid={`ems-station-rig-${r.item_id}-${a.apparatus_name}`}>
                          <Truck className="h-3 w-3 text-purple-600 dark:text-purple-300" /><span className="font-semibold">{a.apparatus_name}</span><span className="font-mono">{a.assigned} assigned</span>
                          {a.control_number && <span className="text-muted-foreground">· Control # {a.control_number}</span>}{a.lot && <span className="text-muted-foreground">· Lot # {a.lot}</span>}{a.asset_number && <span className="text-muted-foreground">· Asset # {a.asset_number}</span>}
                        </span>))}
                    </div>}
                  </td>
                  <td className="px-3 py-2"><span className={`font-mono text-base font-bold ${r.out ? 'text-red-700' : r.low ? 'text-orange-500' : ''}`} data-testid={`ems-station-onhand-${r.item_id}`}>{r.on_hand}</span><span className="text-xs text-muted-foreground">{r.unit ? ` ${r.unit}` : ''}</span>{r.low && <span className="ml-2 rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-600">{r.out ? 'OUT' : `short ${r.short_by}`}</span>}</td>
                  <td className="px-3 py-2"><div className="flex items-center gap-1.5">{canEdit ? <Input type="number" min={0} key={`${r.item_id}-${r.par}`} defaultValue={r.par || 0} onBlur={(e) => Number(e.target.value) !== (r.par || 0) && patch(r, { par: Number(e.target.value) })} className={`h-8 w-20 font-mono ${r.par_from_template ? 'border-teal-500/50 text-teal-700 dark:text-teal-300' : ''}`} data-testid={`ems-station-par-${r.item_id}`} /> : <span className="font-mono">{r.par || 0}</span>}{r.par_from_template && <span className="text-[10px] uppercase tracking-wider text-teal-700 dark:text-teal-300" title="From the department par template — type a par to override" data-testid={`ems-station-par-tmpl-${r.item_id}`}>template</span>}</div></td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    {r.controlled ? <span className="text-[10px] text-muted-foreground" data-testid={`ems-station-custody-only-${r.item_id}`}>Use logged by custody holder on the unit</span>
                      : <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => use(r)} disabled={r.on_hand <= 0} data-testid={`ems-station-use-${r.item_id}`}><PackageMinus className="mr-1 h-3.5 w-3.5" /> Used</Button>}
                    {canEdit && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { const q = window.prompt('Counted on hand at this station', String(r.on_hand)); if (q != null) patch(r, { on_hand: Number(q) }); }} data-testid={`ems-station-count-${r.item_id}`}>Count</Button>}
                  </td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        {stock?.issues?.length > 0 && <div className="rounded-xl border bg-card p-3" data-testid="ems-station-issues">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Recent issue slips</div>
          <ul className="divide-y text-sm">{stock.issues.map(s => <li key={s.id} className="py-1.5"><span className="font-medium">{s.date} {s.time}</span> <span className="text-xs text-muted-foreground">{s.shift} · {s.by}</span><div className="text-xs text-muted-foreground">{s.lines.map(l => `${l.qty}× ${l.item_name}`).join(', ')}{s.note ? ` — ${s.note}` : ''}</div></li>)}</ul>
        </div>}
      </div>
    </div>
  );
};
