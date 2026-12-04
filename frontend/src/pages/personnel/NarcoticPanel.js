import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { toast } from 'sonner';
import { Loader2, Lock, Pencil, Check, X, AlertTriangle, ChevronDown, ChevronUp, ClipboardSignature, Syringe, ArrowRightLeft } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Switch } from '../../components/ui/switch';
import { WitnessPicker } from './emsSupplyStations';
import { TransferDialog } from './csComplianceDialogs';
import { SignaturePad } from '../../components/SignaturePad';
import { SwipeToggle } from '../../components/SwipeToggle';
import { useAuth } from '../../context/AuthContext';
import { useDraft } from '../../hooks/useDraft';

const fmtAt = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

// Admin: which controlled items this rig carries + expected count
const ItemsEditor = ({ api, rig, d, onDone, onCancel }) => {
  const [rows, setRows] = useState(Object.fromEntries(d.items.map(i => [i.id, { carried: i.carried, expected: i.expected ?? '', control_number: i.unit_control_number || '', asset_number: i.unit_asset_number || '', lot: i.unit_lot || '' }])));
  const useC = d.numbers.includes('control'), useL = d.numbers.includes('lot');
  const cols = `grid-cols-[1fr_5rem${useC ? '_7rem' : ''}_7rem${useL ? '_7rem' : ''}]`;
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api.put('/truck-checks/narcotics/rig-items', { station_id: rig.station_id, apparatus_name: rig.apparatus_name, items: rows }); toast.success('Controlled items saved'); onDone(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); } };
  return (
    <div className="space-y-2 p-3" data-testid="narc-items-editor">
      <div className={`grid ${cols} gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground`}><span>Assigned to {rig.apparatus_name}</span><span>Count</span>{useC && <span>Control #</span>}<span>Asset #</span>{useL && <span>Lot #</span>}</div>
      {d.items.map(i => <div key={i.id} className={`grid ${cols} items-center gap-2`}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rows[i.id].carried} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], carried: e.target.checked } })} className="h-4 w-4 accent-purple-600" data-testid={`narc-carried-${i.id}`} /> {i.name}{i.unit && <span className="text-xs text-muted-foreground">· {i.unit}</span>}</label>
        <Input type="number" min={0} value={rows[i.id].expected} disabled={!rows[i.id].carried} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], expected: e.target.value } })} placeholder="—" className="h-8 text-center font-mono" data-testid={`narc-expected-${i.id}`} />
        {useC && <Input value={rows[i.id].control_number} disabled={!rows[i.id].carried} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], control_number: e.target.value } })} placeholder="Control #" className="h-8 text-xs" data-testid={`narc-unit-control-${i.id}`} />}
        <Input value={rows[i.id].asset_number} disabled={!rows[i.id].carried} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], asset_number: e.target.value } })} placeholder="Asset #" className="h-8 text-xs" data-testid={`narc-unit-asset-${i.id}`} />
        {useL && <Input value={rows[i.id].lot} disabled={!rows[i.id].carried} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], lot: e.target.value } })} placeholder="Lot #" className="h-8 text-xs" data-testid={`narc-unit-lot-${i.id}`} />}
      </div>)}
      <p className="text-[11px] text-muted-foreground">The crew's count must match the count assigned here. {[useC && 'Control #', 'asset #', useL && 'lot #'].filter(Boolean).join(', ')} are fixed on the unit when issued — crews see them but cannot change them. Anything swiped red or off-count needs a note and alerts the Equipment Alert Roster.</p>
      <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={onCancel}><X className="mr-1 h-4 w-4" /> Cancel</Button><Button size="sm" onClick={save} disabled={busy} data-testid="narc-items-save"><Check className="mr-1 h-4 w-4" /> Save</Button></div>
    </div>
  );
};

// Controlled-substance custody check-off on a rig: count each item, print name + e-sign; change of custody needs the off-going signature too
// Used on a call: only the custody holder, always with the EMS incident number
const UseForm = ({ api, rig, d, carried, onDone, onCancel }) => {
  const { user } = useAuth();
  const [f, setF] = useState({ item: carried[0]?.id || '', qty: 1, incident: '', note: '', waste: false, amount: '', witness: '', wsig: null });
  const clearDraft = useDraft(`narc-use:${rig.station_id}:${rig.apparatus_name}`, f, setF);
  const [busy, setBusy] = useState(false);
  const item = carried.find(i => i.id === f.item);
  const holder = d.custody_holder;
  const mine = holder && user?.name && holder.trim().toLowerCase() === user.name.trim().toLowerCase();
  const blocker = !holder ? 'No one has taken custody yet — count & sign first' : !mine ? `Only ${holder} (holds custody) can log use` : !item ? 'Pick the drug' : item.expired ? `${item.name} expired ${item.expiration} — cannot be administered; record its destruction (DEA 41) under DEA Compliance` : !(Number(f.qty) >= 1) ? 'Quantity must be at least 1' : item.expected != null && Number(f.qty) > item.expected ? `Only ${item.expected} on this unit` : !f.incident.trim() ? 'EMS incident number required'
    : f.waste && !f.amount.trim() ? 'Enter the amount wasted' : f.waste && !f.witness.trim() ? 'Name the waste witness' : f.waste && !f.wsig ? 'Waste witness must sign' : null;
  const submit = async () => {
    setBusy(true);
    try { const r = await api.post('/truck-checks/narcotics/use', { station_id: rig.station_id, apparatus_name: rig.apparatus_name, item_id: f.item, qty: Number(f.qty), incident_number: f.incident.trim(), note: f.note || null, waste_amount: f.waste ? f.amount.trim() : null, waste_witness: f.waste ? f.witness.trim() : null, waste_witness_signature: f.waste ? f.wsig : null }); toast.success(`${f.qty} ${r.data.name} used on EMS #${r.data.incident_number}${r.data.waste_amount ? ` · ${r.data.waste_amount} wasted, witnessed` : ''} — ${r.data.expected} left on ${r.data.unit}`); clearDraft(); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not log'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 p-3" data-testid="narc-use-form">
      <div className="flex flex-wrap items-center gap-2 text-xs"><Syringe className="h-4 w-4 text-purple-500" /><span className="font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">Used on a call</span><span className="text-muted-foreground">Custody holder: <b className="text-foreground">{holder || 'nobody yet'}</b></span></div>
      <div className="grid gap-2 sm:grid-cols-[1fr_5rem_10rem]">
        <div><Label className="text-xs">Controlled substance</Label><Select value={f.item} onValueChange={(v) => setF({ ...f, item: v })}><SelectTrigger className="mt-1 h-9" data-testid="narc-use-item"><SelectValue placeholder="Pick the drug" /></SelectTrigger><SelectContent>{carried.map(i => <SelectItem key={i.id} value={i.id}>{i.name} — {i.expected ?? '?'} on unit{i.expired ? ' · EXPIRED' : ''}</SelectItem>)}</SelectContent></Select></div>
        <div><Label className="text-xs">Qty</Label><Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="mt-1 h-9 font-mono" data-testid="narc-use-qty" /></div>
        <div><Label className="text-xs">EMS incident #</Label><Input value={f.incident} onChange={(e) => setF({ ...f, incident: e.target.value })} placeholder="Required" className={`mt-1 h-9 font-mono ${!f.incident.trim() ? 'border-red-500' : ''}`} data-testid="narc-use-incident" /></div>
      </div>
      <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional — patient care note" className="mt-1 h-9" data-testid="narc-use-note" /></div>
      <div className={`rounded-lg border p-3 ${f.waste ? 'border-red-500/50 bg-red-500/5' : 'border-dashed'}`} data-testid="narc-waste-block">
        <label className="flex cursor-pointer items-center justify-between gap-3 text-xs"><span><span className="font-bold uppercase tracking-wider">Partial dose wasted at patient side</span><span className="block text-muted-foreground">Logged on the same EMS incident # — a witness signs for the wasted amount.</span></span><Switch checked={f.waste} onCheckedChange={(v) => setF({ ...f, waste: v })} data-testid="narc-waste-toggle" /></label>
        {f.waste && <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="space-y-2"><Label className="text-xs">Amount wasted</Label><Input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="e.g. 50 mcg / 0.5 mL" className={`h-9 ${!f.amount.trim() ? 'border-red-500' : ''}`} data-testid="narc-waste-amount" />
            <Label className="text-xs">Witness — printed name</Label><WitnessPicker api={api} value={f.witness} onChange={(v) => setF({ ...f, witness: v })} exclude={user?.name} testId="narc-waste-witness" /></div>
          <SignaturePad value={f.wsig} onChange={(v) => setF({ ...f, wsig: v })} label="Waste witness signature" testId="narc-waste-signature" height={120} />
        </div>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {blocker && <span className="mr-auto text-xs font-medium text-red-600" data-testid="narc-use-blocker">{blocker}</span>}
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button size="sm" onClick={submit} disabled={busy || !!blocker} className="bg-purple-700 hover:bg-purple-800" data-testid="narc-use-submit">{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Syringe className="mr-1 h-4 w-4" />} Log use</Button>
      </div>
    </div>
  );
};

export const NarcoticPanel = ({ api, rig, onLogged }) => {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [useOpen, setUseOpen] = useState(false);
  const [xfer, setXfer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(null);
  const clearCheckDraft = useDraft(f ? `narc-check:${rig.station_id}:${rig.apparatus_name}:${rig.date}` : null, f, setF);
  const load = () => api.get('/truck-checks/narcotics/rig', { params: { station_id: rig.station_id, apparatus_name: rig.apparatus_name, date: rig.date } }).then(r => setD(r.data)).catch(() => toast.error('Could not load controlled substances'));
  useEffect(() => { load(); }, [rig.station_id, rig.apparatus_name, rig.date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d && !f) setF({ reason: 'shift', counts: Object.fromEntries(d.items.filter(i => i.carried).map(i => [i.id, { count: '', accounted: null, note: '' }])), seal: '', note: '', on_name: user?.name || '', on_sig: null, off_name: d.handoff_both && d.custody_holder ? d.custody_holder : '', off_sig: null }); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="flex justify-center py-3"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  const carried = d.items.filter(i => i.carried);
  const covered = !d.due;
  const rowOk = (i) => { const c = f.counts[i.id]; if (c.count === '' || c.accounted == null) return false; if (c.accounted === false) return !!c.note.trim(); return i.expected == null || Number(c.count) === Number(i.expected); };
  const both = f && (f.reason === 'custody' || (d?.handoff_both && d?.custody_holder));
  const canSubmit = f && carried.every(rowOk) && f.on_name.trim() && f.on_sig && (!both || (f.off_name.trim() && f.off_sig));
  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/truck-checks/narcotics/checks', { station_id: rig.station_id, apparatus_name: rig.apparatus_name, date: rig.date, reason: f.reason, seal_number: f.seal || null, note: f.note || null,
        items: carried.map(i => ({ item_id: i.id, count: Number(f.counts[i.id].count), accounted: f.counts[i.id].accounted, note: f.counts[i.id].note || null })),
        oncoming_name: f.on_name.trim(), oncoming_signature: f.on_sig, offgoing_name: both ? f.off_name.trim() : null, offgoing_signature: both ? f.off_sig : null });
      toast.success('Controlled substance count logged'); clearCheckDraft(); setF(null); setOpen(false); await load(); onLogged?.();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not log the count'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-purple-500/40 bg-card" data-testid="narcotic-panel">
      <div className="flex flex-wrap items-center gap-2 border-b bg-purple-900/90 px-3 py-2 text-white dark:bg-purple-950">
        <Lock className="h-4 w-4" /><span className="font-heading text-sm font-bold uppercase tracking-wider">{d.station ? 'Station safe · controlled substances' : 'Controlled substances · custody'}</span>
        <span className="text-xs text-purple-200">{carried.length} item{carried.length === 1 ? '' : 's'} · {d.cadence === 'shift' ? 'every shift' : 'first day of tour'}</span>
        {covered ? <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold" data-testid="narc-status">✓ Signed {fmtAt(d.covered_by?.completed_at)} · {d.covered_by?.oncoming_name}</span>
          : <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-black" data-testid="narc-status">Count & signature due</span>}
        {carried.length > 0 && !edit && <button type="button" onClick={() => { setUseOpen(!useOpen); setOpen(false); }} className="ml-auto inline-flex h-7 items-center gap-1 rounded bg-white/10 px-2 text-xs font-semibold hover:bg-white/20" data-testid="narc-use-toggle"><Syringe className="h-3.5 w-3.5" /> Used on a call</button>}
        {carried.length > 0 && !edit && !d.station && <button type="button" onClick={() => setXfer(true)} className="inline-flex h-7 items-center gap-1 rounded bg-white/10 px-2 text-xs font-semibold hover:bg-white/20" data-testid="narc-transfer"><ArrowRightLeft className="h-3.5 w-3.5" /> Transfer</button>}
        {d.is_admin && !d.station && !edit && <Button size="sm" variant="ghost" className={`h-7 text-white hover:bg-white/10 ${carried.length > 0 ? '' : 'ml-auto'}`} onClick={() => setEdit(true)} data-testid="narc-edit-items"><Pencil className="mr-1 h-3.5 w-3.5" /> Edit items</Button>}
        {!(d.station && carried.length === 0) && <button type="button" onClick={() => { setOpen(useOpen ? true : !open); setUseOpen(false); }} className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold hover:bg-white/10 ${(d.is_admin && !d.station && !edit) || carried.length > 0 ? '' : 'ml-auto'}`} data-testid="narc-toggle">{open && !useOpen ? <>Hide <ChevronUp className="h-3.5 w-3.5" /></> : <>{covered ? 'Change of custody' : 'Count & sign'} <ChevronDown className="h-3.5 w-3.5" /></>}</button>}
      </div>
      {d.station && d.has_catalog && carried.length === 0 && <p className="px-3 py-2 text-xs text-muted-foreground" data-testid="narc-station-empty">No controlled substances are on hand at this station — issue them to the station from the EMS Supply Board and they will be counted here.</p>}
      {!d.has_catalog && <p className="px-3 py-2 text-xs text-muted-foreground">No controlled substances are in the EMS Supply catalog yet — add them on the EMS Supply Board (mark as Controlled) and they will appear here.</p>}
      {xfer && <TransferDialog api={api} rig={rig} d={d} carried={carried} onClose={() => setXfer(false)} onDone={() => { setF(null); load(); onLogged?.(); }} />}
      {useOpen && !edit && <UseForm api={api} rig={rig} d={d} carried={carried} onDone={() => { setUseOpen(false); setF(null); load(); onLogged?.(); }} onCancel={() => setUseOpen(false)} />}
      {edit ? <ItemsEditor api={api} rig={rig} d={d} onDone={() => { setEdit(false); setF(null); load(); }} onCancel={() => setEdit(false)} /> : !useOpen && open && f && carried.length > 0 && (
        <div className="space-y-3 p-3" data-testid="narc-form">
          <div className="flex flex-wrap items-center gap-3" data-testid="narc-reason">
            <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={f.reason === 'custody'} onChange={(e) => setF({ ...f, reason: e.target.checked ? 'custody' : 'shift' })} className="h-4 w-4 accent-purple-600" data-testid="narc-reason-custody" /> Change of custody — both people sign</label>
            <span className="text-[11px] text-muted-foreground">Swipe each drug <b className="text-emerald-600">left = accounted for</b>, <b className="text-red-600">right = not accounted for</b>.</span>
          </div>
          <div className="divide-y rounded-lg border">
            {carried.map(i => { const c = f.counts[i.id]; const mismatch = i.expected != null && c.count !== '' && Number(c.count) !== Number(i.expected); const red = c.accounted === false; const needNote = red || (mismatch && c.accounted !== false); return (
              <div key={i.id} className={`grid gap-2 px-3 py-2 sm:grid-cols-[1fr_5rem_8rem_minmax(0,1fr)] sm:items-center ${red ? 'bg-red-500/5' : c.accounted ? 'bg-emerald-500/5' : ''}`} data-testid={`narc-item-${i.id}`}>
                <div><div className="font-semibold">{i.name}</div>
                  <div className="text-[11px] text-muted-foreground">{i.unit && `${i.unit} · `}{i.expected != null ? <>{d.station ? 'in the safe' : 'assigned'} <b className="text-foreground">{i.expected}</b>{d.station && i.on_rigs > 0 && <> · {i.on_rigs} on apparatus</>}</> : 'no count assigned yet'}{i.last_count != null && ` · last ${i.last_count}`}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[11px]" data-testid={`narc-fixed-${i.id}`}>{d.numbers.includes('control') && i.unit_control_number && <span>Control # {i.unit_control_number}</span>}{i.unit_asset_number && <span>Asset # {i.unit_asset_number}</span>}{d.numbers.includes('lot') && i.unit_lot && <span>Lot # {i.unit_lot}</span>}{!(d.numbers.includes('control') && i.unit_control_number) && !(d.numbers.includes('lot') && i.unit_lot) && <span className="text-muted-foreground">no {d.numbers.includes('control') ? 'control #' : ''}{d.numbers.length === 2 ? ' / ' : ''}{d.numbers.includes('lot') ? 'lot #' : ''} issued yet</span>}</div>
                </div>
                <Input type="number" min={0} inputMode="numeric" value={c.count} onChange={(e) => setF({ ...f, counts: { ...f.counts, [i.id]: { ...c, count: e.target.value } } })} placeholder="Count" className={`h-9 text-center font-mono text-base ${mismatch ? 'border-red-500 text-red-600' : ''}`} data-testid={`narc-count-${i.id}`} />
                <SwipeToggle value={c.accounted} onChange={(v) => setF({ ...f, counts: { ...f.counts, [i.id]: { ...c, accounted: v } } })} testId={`narc-accounted-${i.id}`} />
                <div className="min-w-0">
                  {mismatch && c.accounted !== false && <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-red-600"><AlertTriangle className="h-3 w-3" /> Count must match the {i.expected} assigned — or swipe red and explain</div>}
                  {red && <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-red-600"><AlertTriangle className="h-3 w-3" /> Not accounted for — note required</div>}
                  <Input value={c.note} onChange={(e) => setF({ ...f, counts: { ...f.counts, [i.id]: { ...c, note: e.target.value } } })} placeholder={needNote ? 'What happened' : 'Note (optional)'} className={`h-8 text-xs ${needNote && !c.note.trim() ? 'border-red-500' : ''}`} data-testid={`narc-note-${i.id}`} />
                </div>
              </div>); })}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><Label className="text-xs">Seal / lock #</Label><Input value={f.seal} onChange={(e) => setF({ ...f, seal: e.target.value })} className="h-9" data-testid="narc-seal" /></div>
            <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="h-9" data-testid="narc-form-note" /></div>
          </div>
          {both && f.reason !== 'custody' && <p className="text-xs text-purple-700 dark:text-purple-300" data-testid="narc-handoff-rule">Department rule: every hand-off is signed by both people — <b>{d.custody_holder}</b> currently holds custody and signs it over.</p>}
          <div className={`grid gap-3 ${both ? 'lg:grid-cols-2' : ''}`}>
            <div className="space-y-2 rounded-lg border border-purple-500/40 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">{both ? 'Taking custody (on-coming)' : 'Counted & verified by'}</div>
              <Input value={f.on_name} onChange={(e) => setF({ ...f, on_name: e.target.value })} placeholder="Printed name" className="h-9" data-testid="narc-on-name" />
              <SignaturePad value={f.on_sig} onChange={(v) => setF({ ...f, on_sig: v })} testId="narc-on-sig" />
            </div>
            {both && <div className="space-y-2 rounded-lg border p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Handing off custody (off-going)</div>
              <Input value={f.off_name} onChange={(e) => setF({ ...f, off_name: e.target.value })} placeholder="Printed name" className="h-9" data-testid="narc-off-name" />
              <SignaturePad value={f.off_sig} onChange={(v) => setF({ ...f, off_sig: v })} testId="narc-off-sig" />
            </div>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!canSubmit && <span className="mr-auto text-xs text-muted-foreground">Count and swipe every drug, print your name and sign{both ? ' — both people' : ''}.</span>}
            <Button onClick={submit} disabled={!canSubmit || busy} className="bg-purple-700 hover:bg-purple-800" data-testid="narc-submit">{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ClipboardSignature className="mr-1 h-4 w-4" />} Log count & signature</Button>
          </div>
        </div>
      )}
      {!edit && d.recent.length > 0 && (
        <div className="border-t px-3 py-2" data-testid="narc-recent">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Recent</div>
          <ul className="divide-y text-xs">{d.recent.slice(0, 3).map(r => <li key={r.id} className="flex flex-wrap items-center gap-2 py-1" data-testid={`narc-recent-${r.id}`}>
            <span className="font-medium">{r.date} {r.time}</span><span className="text-muted-foreground">{r.shift}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${r.reason === 'custody' ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300' : 'bg-muted'}`}>{r.reason === 'custody' ? 'Custody change' : 'Shift count'}</span>
            <span>{r.oncoming_name}{r.offgoing_name && <span className="text-muted-foreground"> ← {r.offgoing_name}</span>}</span>
            <span className="text-muted-foreground">{r.items.map(i => <span key={i.item_id} className={`mr-2 ${i.accounted === false || i.discrepancy ? 'font-bold text-red-600' : ''}`}>{i.name.split(' ')[0]} {i.count}{i.accounted === false ? ' ✗' : ' ✓'}</span>)}</span>
            {r.discrepancy && <span className="inline-flex items-center gap-1 font-bold text-red-600"><AlertTriangle className="h-3 w-3" /> discrepancy</span>}
          </li>)}</ul>
        </div>
      )}
    </div>
  );
};
