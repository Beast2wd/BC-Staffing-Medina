import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, ArrowRightLeft, Loader2, Lock, Truck } from 'lucide-react';
import { NarcoticPanel } from './NarcoticPanel';
import { SignaturePad } from '../../components/SignaturePad';
import { WitnessPicker } from './emsSupplyStations';
import { useDraft } from '../../hooks/useDraft';

export const STATION_UNIT = 'EMS Station Supply';

// One tap: safe → apparatus with control # / lot riding along, both custody signatures
const SafeMoveDialog = ({ api, stationId, stationNumber, item, rigs, onClose, onDone }) => {
  const { user } = useAuth();
  const [f, setF] = useState({ rig: '', qty: 1, control: item?.unit_control_number || '', lot: item?.unit_lot || '', asset: '', name: user?.name || '', sig: null, witness: '', wsig: null, note: '' });
  const clearDraft = useDraft(item ? `safe-move:${stationId}:${item.id}` : null, f, setF);
  const [busy, setBusy] = useState(false);
  if (!item) return null;
  const blocker = !f.rig ? 'Pick the apparatus' : !(Number(f.qty) >= 1) ? 'Quantity must be at least 1' : Number(f.qty) > item.expected ? `Only ${item.expected} in the safe` : !f.name.trim() ? 'issuer printed name' : !f.sig ? 'issuer signature' : !f.witness.trim() ? 'witness printed name' : !f.wsig ? 'witness signature' : null;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/ems-supply/stations/${stationId}/safe-to-apparatus`, { item_id: item.id, qty: Number(f.qty), apparatus_name: f.rig, control_number: f.control || null, lot_number: f.lot || null, asset_number: f.asset || null, issued_by_name: f.name.trim(), signature: f.sig, witness: f.witness.trim(), witness_signature: f.wsig, note: f.note || null });
      toast.success(`${f.qty} ${item.name} moved to ${r.data.apparatus_name} — now ${r.data.lines[0].unit_assigned} on that unit`); clearDraft(); onDone(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not move'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="safe-move-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><ArrowRightLeft className="h-5 w-5 text-purple-500" /> Safe → apparatus · {item.name}</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">{item.expected} {item.unit || ''} in the Station {stationNumber} safe. The control # and lot # below are fixed on the receiving unit's check-off.</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
          <div><Label className="text-xs">Apparatus</Label><Select value={f.rig} onValueChange={(v) => setF({ ...f, rig: v })}><SelectTrigger className="mt-1 h-9" data-testid="safe-move-rig"><SelectValue placeholder="Pick the apparatus" /></SelectTrigger><SelectContent>{rigs.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Qty</Label><Input type="number" min={1} max={item.expected} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="mt-1 h-9 font-mono" data-testid="safe-move-qty" /></div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div><Label className="text-xs">Control #</Label><Input value={f.control} onChange={(e) => setF({ ...f, control: e.target.value })} className="mt-1 h-9 font-mono" data-testid="safe-move-control" /></div>
          <div><Label className="text-xs">Lot #</Label><Input value={f.lot} onChange={(e) => setF({ ...f, lot: e.target.value })} className="mt-1 h-9 font-mono" data-testid="safe-move-lot" /></div>
          <div><Label className="text-xs">Asset #</Label><Input value={f.asset} onChange={(e) => setF({ ...f, asset: e.target.value })} className="mt-1 h-9 font-mono" data-testid="safe-move-asset" /></div>
        </div>
        <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="mt-1 h-9" data-testid="safe-move-note" /></div>
        <div className="space-y-2 rounded-lg border border-purple-500/40 bg-purple-500/5 p-3" data-testid="safe-move-custody">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">Chain of custody — both sign</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label className="text-xs">Issued by — printed name</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`h-9 ${!f.name.trim() ? 'border-red-500' : ''}`} data-testid="safe-move-issued-by" />
              <SignaturePad value={f.sig} onChange={(v) => setF({ ...f, sig: v })} label="Signature of the person issuing" testId="safe-move-signature" height={120} /></div>
            <div className="space-y-2"><Label className="text-xs">Witness — printed name</Label><WitnessPicker api={api} value={f.witness} onChange={(v) => setF({ ...f, witness: v })} exclude={f.name.trim()} testId="safe-move-witness" />
              <SignaturePad value={f.wsig} onChange={(v) => setF({ ...f, wsig: v })} label="Witness signature" testId="safe-move-witness-signature" height={120} /></div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {blocker && <span className="mr-auto text-xs font-medium text-red-600" data-testid="safe-move-blocker">{/name|signature/.test(blocker) ? `Still needed: ${blocker}` : blocker}</span>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy || !!blocker} className="bg-purple-700 hover:bg-purple-800" data-testid="safe-move-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Move to {f.rig || 'apparatus'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// What the safe holds right now, with the one-tap move
const SafeContents = ({ api, stationId, stationNumber, rigs, refreshKey, onMoved }) => {
  const [d, setD] = useState(null);
  const [mv, setMv] = useState(null);
  useEffect(() => { api.get('/truck-checks/narcotics/rig', { params: { station_id: stationId, apparatus_name: STATION_UNIT } }).then(r => setD(r.data)).catch(() => {}); }, [api, stationId, refreshKey]);
  const inSafe = (d?.items || []).filter(i => i.carried && i.expected > 0);
  return (
    <div className="rounded-xl border bg-card p-3" data-testid="safe-contents">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground"><Lock className="h-3.5 w-3.5" /> In the safe now</div>
      {!d ? <Loader2 className="h-5 w-5 animate-spin" /> : inSafe.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="safe-contents-empty">Nothing in the safe — issue controlled substances to this station from the EMS Supply Board.</p> : (
        <ul className="divide-y text-sm">{inSafe.map(i => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={`safe-item-${i.id}`}>
            <span className="font-semibold">{i.name}</span>
            <span className="font-mono"><b>{i.expected}</b> {i.unit || ''}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{i.unit_control_number && `Control # ${i.unit_control_number}`}{i.unit_control_number && i.unit_lot && ' · '}{i.unit_lot && `Lot # ${i.unit_lot}`}</span>
            {i.on_rigs > 0 && <span className="text-[11px] text-muted-foreground">· {i.on_rigs} on apparatus</span>}
            {rigs.length > 0 && <Button size="sm" variant="outline" className="ml-auto h-7 border-purple-500/50 text-purple-700 dark:text-purple-300" onClick={() => setMv(i)} data-testid={`safe-move-${i.id}`}><Truck className="mr-1 h-3.5 w-3.5" /> Move to apparatus</Button>}
          </li>))}</ul>
      )}
      {mv && <SafeMoveDialog api={api} stationId={stationId} stationNumber={stationNumber} item={mv} rigs={rigs} onClose={() => setMv(null)} onDone={onMoved} />}
    </div>
  );
};

// Apparatus Checks → EMS Station Supply: the station safe's controlled-substance count & sign (same check-off the rigs use)
export default function StationSupplyPage() {
  const { stationId } = useParams();
  const { api } = useAuth();
  const [stock, setStock] = useState(null);
  const [tick, setTick] = useState(0);
  const load = () => { setTick(n => n + 1); return api.get(`/ems-supply/stations/${stationId}/stock`).then(r => setStock(r.data)).catch(() => toast.error('Could not load the station supply')); };
  useEffect(() => { load(); }, [stationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const controlled = (stock?.rows || []).filter(r => r.controlled && r.on_hand - (r.apparatus || []).reduce((n, a) => n + (a.assigned || 0), 0) > 0);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="station-supply-page">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to="/personnel/truck-checks" data-testid="station-supply-back"><ArrowLeft className="mr-1 h-4 w-4" /> Apparatus Checks</Link></Button>
        {!stock ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="flex items-center gap-3 font-heading text-3xl font-bold uppercase tracking-wider"><img src="/bc-shield-red.png" alt="BC EMS shield" className="h-12 w-12 shrink-0" data-testid="station-supply-logo" /> Station EMS Supply · Station {stock.station.station_number}</h1>
                <p className="mt-1 text-sm text-muted-foreground" data-testid="station-supply-summary">{controlled.length} controlled substance{controlled.length === 1 ? '' : 's'} in the station safe · {stock.rows.filter(r => r.on_hand > 0).length} items on hand</p>
              </div>
              <Button asChild variant="outline" size="sm"><Link to={`/personnel/ems-supply?view=stations&station=${stationId}`} data-testid="station-supply-stock-link">Station stock &amp; requests</Link></Button>
            </div>
            {stock.station.narcotic_mode !== 'station' ? (
              <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground" data-testid="station-supply-no-safe"><Lock className="mb-2 h-5 w-5" /> This station does not keep a controlled-substance safe under the department's settings — drugs are counted on the apparatus that carry them.</div>
            ) : (
              <>
                <SafeContents api={api} stationId={stationId} stationNumber={stock.station.station_number} rigs={stock.station.apparatus || []} refreshKey={tick} onMoved={load} />
                <NarcoticPanel key={tick} api={api} rig={{ station_id: stationId, apparatus_name: STATION_UNIT }} onLogged={load} />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
