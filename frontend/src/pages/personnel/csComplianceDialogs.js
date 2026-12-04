import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SignaturePad } from '../../components/SignaturePad';
import { WitnessPicker } from './emsSupplyStations';
import { useDraft } from '../../hooks/useDraft';

export const STATION_UNIT = 'EMS Station Supply';

// Two-signature custody block shared by receipt / destruction / transfer / reconciliation
export const CustodyBlock = ({ api, f, setF, who = 'Issued by', testId }) => (
  <div className="space-y-2 rounded-lg border border-purple-500/40 bg-purple-500/5 p-3" data-testid={`${testId}-custody`}>
    <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">Chain of custody — both sign</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><Label className="text-xs">{who} — printed name</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`h-9 ${!f.name.trim() ? 'border-red-500' : ''}`} data-testid={`${testId}-name`} />
        <SignaturePad value={f.sig} onChange={(v) => setF({ ...f, sig: v })} label={`${who} — signature`} testId={`${testId}-signature`} height={110} /></div>
      <div className="space-y-2"><Label className="text-xs">Witness — printed name</Label><WitnessPicker api={api} value={f.witness} onChange={(v) => setF({ ...f, witness: v })} exclude={f.name.trim()} testId={`${testId}-witness`} />
        <SignaturePad value={f.wsig} onChange={(v) => setF({ ...f, wsig: v })} label="Witness signature" testId={`${testId}-witness-signature`} height={110} /></div>
    </div>
  </div>
);

export const custodyBlocker = (f) => (!f.name.trim() ? 'printed name' : !f.sig ? 'signature' : !f.witness.trim() ? 'witness name' : !f.wsig ? 'witness signature' : null);

const Footer = ({ blocker, busy, onClose, onSave, label, testId }) => (
  <div className="flex flex-wrap items-center justify-end gap-2">
    {blocker && <span className="mr-auto text-xs font-medium text-red-600" data-testid={`${testId}-blocker`}>{/name|signature/.test(blocker) ? `Still needed: ${blocker}` : blocker}</span>}
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button onClick={onSave} disabled={busy || !!blocker} className="bg-purple-700 hover:bg-purple-800" data-testid={`${testId}-save`}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} {label}</Button>
  </div>
);

const useItems = (api) => {
  const [items, setItems] = useState([]);
  useEffect(() => { api.get('/ems-supply/board').then(r => setItems(r.data.items.filter(i => i.controlled))).catch(() => {}); }, [api]);
  return items;
};

// Receipt / acquisition (DEA Form 222)
export const ReceiptDialog = ({ api, open, onClose, onDone }) => {
  const { user } = useAuth();
  const items = useItems(api);
  const [f, setF] = useState({ item: '', qty: '', supplier: '', dea222: '', invoice: '', lot: '', control: '', exp: '', note: '', name: user?.name || '', sig: null, witness: '', wsig: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ item: '', qty: '', supplier: '', dea222: '', invoice: '', lot: '', control: '', exp: '', note: '', name: user?.name || '', sig: null, witness: '', wsig: null }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = useDraft(open ? 'cs-receipt' : null, f, setF);
  const blocker = !f.item ? 'Pick the controlled substance' : !(Number(f.qty) >= 1) ? 'Quantity received' : !f.supplier.trim() ? 'Supplier / distributor' : custodyBlocker(f);
  const save = async () => {
    setBusy(true);
    try { const r = await api.post('/controlled/receipts', { item_id: f.item, qty: Number(f.qty), supplier: f.supplier.trim(), dea222_number: f.dea222 || null, invoice_number: f.invoice || null, lot_number: f.lot || null, control_number: f.control || null, expiration: f.exp || null, note: f.note || null, received_by_name: f.name.trim(), signature: f.sig, witness: f.witness.trim(), witness_signature: f.wsig }); toast.success(`Received ${r.data.qty} ${r.data.item_name} — ${r.data.on_hand_after} now on the board`); clearDraft(); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not record'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="cs-receipt-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Receipt of controlled substances · DEA 222</DialogTitle></DialogHeader>
        <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
          <div><Label className="text-xs">Controlled substance</Label><Select value={f.item} onValueChange={(v) => setF({ ...f, item: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-receipt-item"><SelectValue placeholder="Pick the drug" /></SelectTrigger><SelectContent>{items.map(i => <SelectItem key={i.id} value={i.id}>{i.name} — {i.on_hand} on board</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Qty received</Label><Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-receipt-qty" /></div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div><Label className="text-xs">Supplier / distributor</Label><Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} className={`mt-1 h-9 ${!f.supplier.trim() ? 'border-red-500' : ''}`} data-testid="cs-receipt-supplier" /></div>
          <div><Label className="text-xs">DEA Form 222 #</Label><Input value={f.dea222} onChange={(e) => setF({ ...f, dea222: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-receipt-dea222" /></div>
          <div><Label className="text-xs">Invoice #</Label><Input value={f.invoice} onChange={(e) => setF({ ...f, invoice: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-receipt-invoice" /></div>
          <div><Label className="text-xs">Lot #</Label><Input value={f.lot} onChange={(e) => setF({ ...f, lot: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-receipt-lot" /></div>
          <div><Label className="text-xs">Control #</Label><Input value={f.control} onChange={(e) => setF({ ...f, control: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-receipt-control" /></div>
          <div><Label className="text-xs">Expiration</Label><Input type="date" value={f.exp} onChange={(e) => setF({ ...f, exp: e.target.value })} className="mt-1 h-9" data-testid="cs-receipt-exp" /></div>
        </div>
        <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="mt-1 h-9" data-testid="cs-receipt-note" /></div>
        <CustodyBlock api={api} f={f} setF={setF} who="Received by" testId="cs-receipt" />
        <Footer blocker={blocker} busy={busy} onClose={onClose} onSave={save} label="Record receipt" testId="cs-receipt" />
      </DialogContent>
    </Dialog>
  );
};

// Destruction / reverse distributor (DEA Form 41) — command staff only
export const DestructionDialog = ({ api, open, onClose, onDone, locations }) => {
  const { user } = useAuth();
  const [f, setF] = useState({ loc: '', item: '', qty: '', method: 'reverse_distributor', reason: 'expired', dea41: '', rd: '', note: '', name: user?.name || '', sig: null, witness: '', wsig: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ loc: 'board', item: '', qty: '', method: 'reverse_distributor', reason: 'expired', dea41: '', rd: '', note: '', name: user?.name || '', sig: null, witness: '', wsig: null }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = useDraft(open ? 'cs-destruction' : null, f, setF);
  const loc = (locations || []).find(l => l.key === f.loc);
  const row = loc?.items.find(i => i.item_id === f.item);
  const blocker = !loc ? 'Pick where it is' : !row ? 'Pick the controlled substance' : !(Number(f.qty) >= 1) ? 'Quantity' : Number(f.qty) > row.expected ? `Only ${row.expected} at ${loc.label}` : f.method === 'reverse_distributor' && !f.rd.trim() ? 'Reverse distributor name' : custodyBlocker(f);
  const save = async () => {
    setBusy(true);
    try { await api.post('/controlled/destructions', { item_id: f.item, qty: Number(f.qty), location: { type: loc.type, station_id: loc.station_id, apparatus_name: loc.type === 'rig' ? loc.apparatus_name : null }, method: f.method, reason: f.reason, dea41_number: f.dea41 || null, reverse_distributor: f.rd || null, note: f.note || null, destroyed_by_name: f.name.trim(), signature: f.sig, witness: f.witness.trim(), witness_signature: f.wsig }); toast.success(`Destruction recorded — ${f.qty} ${row.name} from ${loc.label}`); clearDraft(); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not record'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="cs-destroy-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Destruction / surrender · DEA 41</DialogTitle></DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          <div><Label className="text-xs">Where it is now</Label><Select value={f.loc} onValueChange={(v) => setF({ ...f, loc: v, item: '' })}><SelectTrigger className="mt-1 h-9" data-testid="cs-destroy-loc"><SelectValue placeholder="Pick a location" /></SelectTrigger><SelectContent>{(locations || []).filter(l => l.items.length).map(l => <SelectItem key={l.key} value={l.key}>{l.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Controlled substance</Label><Select value={f.item} onValueChange={(v) => setF({ ...f, item: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-destroy-item"><SelectValue placeholder="Pick the drug" /></SelectTrigger><SelectContent>{(loc?.items || []).filter(i => i.expected > 0).map(i => <SelectItem key={i.item_id} value={i.item_id}>{i.name} — {i.expected} here</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Qty</Label><Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-destroy-qty" /></div>
          <div><Label className="text-xs">Reason</Label><Select value={f.reason} onValueChange={(v) => setF({ ...f, reason: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-destroy-reason"><SelectValue /></SelectTrigger><SelectContent>{['expired', 'damaged', 'recalled', 'unused', 'other'].map(r => <SelectItem key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Method</Label><Select value={f.method} onValueChange={(v) => setF({ ...f, method: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-destroy-method"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="reverse_distributor">Sent to reverse distributor</SelectItem><SelectItem value="witnessed_destruction">Witnessed on-site destruction</SelectItem></SelectContent></Select></div>
          <div><Label className="text-xs">DEA Form 41 #</Label><Input value={f.dea41} onChange={(e) => setF({ ...f, dea41: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-destroy-dea41" /></div>
          {f.method === 'reverse_distributor' && <div className="sm:col-span-2"><Label className="text-xs">Reverse distributor</Label><Input value={f.rd} onChange={(e) => setF({ ...f, rd: e.target.value })} className={`mt-1 h-9 ${!f.rd.trim() ? 'border-red-500' : ''}`} data-testid="cs-destroy-rd" /></div>}
        </div>
        <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="mt-1 h-9" data-testid="cs-destroy-note" /></div>
        <CustodyBlock api={api} f={f} setF={setF} who="Destroyed / surrendered by" testId="cs-destroy" />
        <Footer blocker={blocker} busy={busy} onClose={onClose} onSave={save} label="Record destruction" testId="cs-destroy" />
      </DialogContent>
    </Dialog>
  );
};

// Rig → rig / rig → station safe transfer (from a rig's custody panel)
export const TransferDialog = ({ api, rig, d, carried, onClose, onDone }) => {
  const { user } = useAuth();
  const [rigs, setRigs] = useState([]);
  const [f, setF] = useState({ to: '', item: carried[0]?.id || '', qty: 1, note: '', name: user?.name || '', sig: null, witness: '', wsig: null });
  const clearDraft = useDraft(`cs-transfer:${rig.station_id}:${rig.apparatus_name}`, f, setF);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/ems-supply/stations/${rig.station_id}/stock`).then(r => setRigs((r.data.station.apparatus || []).filter(a => a !== rig.apparatus_name))).catch(() => {}); }, [api, rig]);
  const item = carried.find(i => i.id === f.item);
  const blocker = !f.to ? 'Pick the destination' : !item ? 'Pick the drug' : !(Number(f.qty) >= 1) ? 'Quantity' : Number(f.qty) > (item.expected || 0) ? `Only ${item.expected || 0} on this unit` : custodyBlocker(f);
  const save = async () => {
    setBusy(true);
    try { const r = await api.post('/controlled/transfers', { station_id: rig.station_id, from_apparatus: rig.apparatus_name, to_apparatus: f.to, item_id: f.item, qty: Number(f.qty), note: f.note || null, issued_by_name: f.name.trim(), signature: f.sig, witness: f.witness.trim(), witness_signature: f.wsig }); toast.success(`${f.qty} ${item.name} moved to ${r.data.to_label}`); clearDraft(); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not transfer'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="cs-transfer-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Transfer from {rig.apparatus_name}</DialogTitle></DialogHeader>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_5rem]">
          <div><Label className="text-xs">To</Label><Select value={f.to} onValueChange={(v) => setF({ ...f, to: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-transfer-to"><SelectValue placeholder="Destination" /></SelectTrigger><SelectContent>{d.mode === 'station' && <SelectItem value={STATION_UNIT}>Station safe</SelectItem>}{rigs.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Controlled substance</Label><Select value={f.item} onValueChange={(v) => setF({ ...f, item: v })}><SelectTrigger className="mt-1 h-9" data-testid="cs-transfer-item"><SelectValue /></SelectTrigger><SelectContent>{carried.map(i => <SelectItem key={i.id} value={i.id}>{i.name} — {i.expected ?? '?'} on unit</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Qty</Label><Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-transfer-qty" /></div>
        </div>
        {item && <p className="text-xs text-muted-foreground">Control # {item.unit_control_number || '—'} · Lot # {item.unit_lot || '—'} travel with it to the receiving unit.</p>}
        <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="mt-1 h-9" data-testid="cs-transfer-note" /></div>
        <CustodyBlock api={api} f={f} setF={setF} who="Handing over" testId="cs-transfer" />
        <Footer blocker={blocker} busy={busy} onClose={onClose} onSave={save} label="Transfer" testId="cs-transfer" />
      </DialogContent>
    </Dialog>
  );
};
