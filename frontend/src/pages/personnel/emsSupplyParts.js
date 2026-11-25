import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { Loader2, Plus, Minus, ClipboardList, Upload, FileSpreadsheet } from 'lucide-react';
import { SignaturePad } from '../../components/SignaturePad';

export const levelClass = (lvl) => ({
  expired: 'bg-red-600 text-white', '30': 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/40',
  '60': 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40', '90': 'bg-yellow-400/15 text-yellow-700 dark:text-yellow-300 border border-yellow-500/40',
  ok: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', none: 'text-muted-foreground',
}[lvl] || '');

export const expiryText = (i) => i.expiration ? (i.days_to_expiry < 0 ? `EXPIRED ${-i.days_to_expiry}d ago` : i.days_to_expiry === 0 ? 'Expires today' : `${i.expiration} · ${i.days_to_expiry}d`) : 'No expiration';

const F = ({ label, children, className = '' }) => <div className={className}><Label className="text-xs">{label}</Label><div className="mt-1">{children}</div></div>;

// Add / edit an item (officers + admins)
export const ItemDialog = ({ api, open, onClose, item, categories, onSaved }) => {
  const blank = { name: '', category: 'Medication', unit: '', par_level: 0, on_hand: 0, expiration: '', lot_number: '', control_number: '', controlled: false, location: '', notes: '' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF(item ? { ...blank, ...item, expiration: item.expiration || '', unit: item.unit || '', control_number: item.control_number || '', lot_number: item.lot_number || '', location: item.location || '', notes: item.notes || '' } : blank); }, [open, item]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!f.name.trim()) { toast.error('Enter the item name'); return; }
    setBusy(true);
    const body = { ...f, par_level: Number(f.par_level) || 0, on_hand: Number(f.on_hand) || 0, expiration: f.expiration || null, controlled: f.controlled || f.category === 'Controlled Substance' };
    try {
      if (item) await api.put(`/ems-supply/items/${item.id}`, { ...body, clear_expiration: !f.expiration });
      else await api.post('/ems-supply/items', body);
      toast.success(item ? 'Item updated' : `${f.name} added to the board`); onSaved(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-item-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">{item ? 'Edit item' : 'Add item'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Item name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Epinephrine 1 mg/mL" data-testid="ems-item-name" /></F>
          <F label="Category"><Select value={f.category} onValueChange={(v) => setF({ ...f, category: v, controlled: f.controlled || v === 'Controlled Substance' })}><SelectTrigger data-testid="ems-item-category"><SelectValue /></SelectTrigger><SelectContent>{categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></F>
          <F label="Unit"><Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="vial, box, each…" data-testid="ems-item-unit" /></F>
          <F label="Par level (minimum to keep)"><Input type="number" min={0} value={f.par_level} onChange={(e) => setF({ ...f, par_level: e.target.value })} data-testid="ems-item-par" /></F>
          <F label="On hand"><Input type="number" min={0} value={f.on_hand} onChange={(e) => setF({ ...f, on_hand: e.target.value })} data-testid="ems-item-onhand" /></F>
          <F label="Expiration (earliest lot)"><Input type="date" value={f.expiration} onChange={(e) => setF({ ...f, expiration: e.target.value })} data-testid="ems-item-exp" /></F>
          <F label="Lot number"><Input value={f.lot_number} onChange={(e) => setF({ ...f, lot_number: e.target.value })} data-testid="ems-item-lot" /></F>
          {(f.controlled || f.category === 'Controlled Substance') && <F label="Control #"><Input value={f.control_number} onChange={(e) => setF({ ...f, control_number: e.target.value })} placeholder="Agency control / tracking #" data-testid="ems-item-control" /></F>}
          <F label="Location"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Supply room shelf B, drug box 2…" data-testid="ems-item-location" /></F>
          <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={!!f.controlled} onChange={(e) => setF({ ...f, controlled: e.target.checked })} data-testid="ems-item-controlled" /> Controlled substance (sign-out trail)</label>
          <F label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} data-testid="ems-item-notes" /></F>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy} data-testid="ems-item-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} {item ? 'Save' : 'Add item'}</Button></div>
      </DialogContent>
    </Dialog>
  );
};

// Restock / use / waste / physical count / controlled sign-out
export const AdjustDialog = ({ api, open, onClose, item, onSaved }) => {
  const [f, setF] = useState({ kind: 'restock', qty: 1, set_on_hand: '', lot_number: '', control_number: '', expiration: '', witness: '', note: '', issued_by_name: '', signature: null, witness_signature: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && item) setF({ kind: item.controlled ? 'signout' : 'restock', qty: 1, set_on_hand: item.on_hand, lot_number: '', control_number: item.control_number || '', expiration: '', witness: '', note: '', issued_by_name: '', signature: null, witness_signature: null }); }, [open, item]);
  if (!item) return null;
  const kinds = [['restock', 'Restock (+)'], item.controlled ? ['signout', 'Sign out (−)'] : ['use', 'Used (−)'], ['waste', 'Wasted / expired (−)'], ['adjust', 'Physical count']];
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, qty: Number(f.qty) || 0, set_on_hand: f.set_on_hand === '' ? null : Number(f.set_on_hand), expiration: f.expiration || null, lot_number: f.lot_number || null, control_number: f.control_number || null };
      const r = await api.post(`/ems-supply/items/${item.id}/adjust`, body);
      toast.success(`${item.name}: now ${r.data.item.on_hand} on hand`); onSaved(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); }
  };
  const needsWitness = item.controlled && (f.kind === 'signout' || f.kind === 'waste');
  const isWaste = item.controlled && f.kind === 'waste';
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-adjust-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">{item.name}</DialogTitle></DialogHeader>
        <p className="-mt-2 text-sm text-muted-foreground">{item.on_hand} on hand · par {item.par_level}{item.unit ? ` · ${item.unit}` : ''}{item.controlled && <span className="ml-2 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">Controlled</span>}</p>
        <div className="flex flex-wrap gap-1.5" data-testid="ems-adjust-kinds">{kinds.map(([k, l]) => <button key={k} type="button" onClick={() => setF({ ...f, kind: k })} className={`rounded-full border px-3 py-1 text-xs font-medium ${f.kind === k ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'hover:bg-muted'}`} data-testid={`ems-adjust-kind-${k}`}>{l}</button>)}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {f.kind === 'adjust' ? <F label="Counted on hand"><Input type="number" min={0} value={f.set_on_hand} onChange={(e) => setF({ ...f, set_on_hand: e.target.value })} data-testid="ems-adjust-count" /></F>
            : <F label="Quantity"><div className="flex items-center gap-1"><Button type="button" size="icon" variant="outline" className="h-9 w-9" onClick={() => setF({ ...f, qty: Math.max(1, Number(f.qty) - 1) })}><Minus className="h-4 w-4" /></Button><Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} className="w-20 text-center font-mono" data-testid="ems-adjust-qty" /><Button type="button" size="icon" variant="outline" className="h-9 w-9" onClick={() => setF({ ...f, qty: Number(f.qty) + 1 })}><Plus className="h-4 w-4" /></Button></div></F>}
          {f.kind === 'restock' && <F label="New lot's expiration (board keeps the earliest while older stock remains)"><Input type="date" value={f.expiration} onChange={(e) => setF({ ...f, expiration: e.target.value })} data-testid="ems-adjust-exp" /></F>}
          {f.kind === 'restock' && <F label="Lot number"><Input value={f.lot_number} onChange={(e) => setF({ ...f, lot_number: e.target.value })} data-testid="ems-adjust-lot" /></F>}
          {isWaste && <F label="Lot # (required)"><Input value={f.lot_number} onChange={(e) => setF({ ...f, lot_number: e.target.value })} data-testid="ems-adjust-waste-lot" /></F>}
          {isWaste && <F label="Control # (required)"><Input value={f.control_number} onChange={(e) => setF({ ...f, control_number: e.target.value })} data-testid="ems-adjust-waste-control" /></F>}
          {needsWitness && <F label="Issued by — printed name (required)"><Input value={f.issued_by_name} onChange={(e) => setF({ ...f, issued_by_name: e.target.value })} placeholder="Person taking it from inventory" data-testid="ems-adjust-issued-by" /></F>}
          {needsWitness && <F label="Witness (required)" className={isWaste ? 'sm:col-span-2' : ''}><Input value={f.witness} onChange={(e) => setF({ ...f, witness: e.target.value })} placeholder="Name of the second provider" data-testid="ems-adjust-witness" /></F>}
          {needsWitness && <F label={isWaste ? 'Signature of the person wasting (required)' : 'Signature of the person issuing (required)'} className={isWaste ? '' : 'sm:col-span-2'}><SignaturePad value={f.signature} onChange={(v) => setF({ ...f, signature: v })} testId="ems-adjust-signature" height={120} /></F>}
          {isWaste && <F label="Witness signature (required)"><SignaturePad value={f.witness_signature} onChange={(v) => setF({ ...f, witness_signature: v })} label="Witness signs here" testId="ems-adjust-witness-signature" height={120} /></F>}
          <F label="Note" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={item.controlled ? 'Run # / patient / reason' : 'Optional'} data-testid="ems-adjust-note" /></F>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || (needsWitness && (!f.witness.trim() || !f.issued_by_name.trim() || !f.signature)) || (isWaste && (!f.witness_signature || !f.lot_number.trim() || !f.control_number.trim()))} data-testid="ems-adjust-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Save</Button></div>
      </DialogContent>
    </Dialog>
  );
};

// Paste a CSV (header row: name, category, unit, par_level, on_hand, expiration, lot_number, controlled, location, notes)
export const ImportDialog = ({ api, open, onClose, onSaved }) => {
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => { if (open) { setText(''); setResult(null); } }, [open]);
  const onFile = (e) => { const file = e.target.files?.[0]; if (!file) return; const r = new FileReader(); r.onload = () => setText(String(r.result || '')); r.readAsText(file); };
  const run = async () => {
    setBusy(true);
    try { const r = await api.post('/ems-supply/import', { csv: text, replace_counts: replace }); setResult(r.data); toast.success(`Imported — ${r.data.added} added, ${r.data.updated} updated`); onSaved(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Import failed'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-import-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><FileSpreadsheet className="h-5 w-5 text-sky-500" /> Import supplies from CSV</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">First row must be a header. Columns: <code>name, category, unit, par_level, on_hand, expiration, lot_number, controlled, location, notes</code> (only <b>name</b> is required). Existing items are matched by name and updated.</p>
        <div className="flex flex-wrap items-center gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"><Upload className="h-4 w-4" /> Choose .csv file<input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} data-testid="ems-import-file" /></label>
          <label className="ml-auto flex items-center gap-2 text-xs"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} data-testid="ems-import-replace" /> Replace on-hand counts with the file's</label></div>
        <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'name,category,unit,par_level,on_hand,expiration,lot_number,controlled\nEpinephrine 1 mg/mL,Medication,amp,4,3,2027-03-31,A123,\nFentanyl 100 mcg,Controlled Substance,vial,4,4,2026-12-31,F77,yes'} className="font-mono text-xs" data-testid="ems-import-text" />
        {result && <div className="rounded-md border p-2 text-xs" data-testid="ems-import-result"><b>{result.added} added · {result.updated} updated</b>{result.errors?.length > 0 && <ul className="mt-1 list-disc pl-4 text-red-600">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}</div>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={run} disabled={busy || !text.trim()} data-testid="ems-import-run">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Import</Button></div>
      </DialogContent>
    </Dialog>
  );
};

// History for one item (or the controlled-substance trail)
export const LogDialog = ({ api, open, onClose, item, controlledOnly }) => {
  const [rows, setRows] = useState(null);
  useEffect(() => { if (!open) return; setRows(null); api.get('/ems-supply/log', { params: { item_id: item?.id, controlled_only: controlledOnly || undefined, limit: 300 } }).then(r => setRows(r.data.entries)).catch(() => toast.error('Could not load history')); }, [open, item, controlledOnly, api]);
  const kindLabel = { restock: 'Restock', use: 'Used', waste: 'Wasted', adjust: 'Count', signout: 'Sign-out', issue: 'Issued', station_use: 'Used at station', station_adjust: 'Station count', safe_to_rig: 'Safe → apparatus', custody_use: 'Used on call', custody_waste: 'Wasted on call' };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto" data-testid="ems-log-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><ClipboardList className="h-5 w-5 text-sky-500" /> {controlledOnly ? 'Controlled substance log' : `${item?.name} — history`}</DialogTitle></DialogHeader>
        {!rows ? <Loader2 className="mx-auto h-6 w-6 animate-spin" /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">No entries yet.</p> : (
          <table className="w-full text-sm"><thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="py-1 pr-2">When</th>{controlledOnly && <th className="py-1 pr-2">Item</th>}<th className="py-1 pr-2">Action</th><th className="py-1 pr-2">Change</th><th className="py-1 pr-2">After</th><th className="py-1 pr-2">By</th><th className="py-1 pr-2">Witness / note</th></tr></thead>
            <tbody className="divide-y">{rows.map(r => <tr key={r.id} data-testid={`ems-log-${r.id}`}><td className="whitespace-nowrap py-1 pr-2 text-xs">{r.date} {r.time} <span className="text-muted-foreground">{r.shift}</span></td>{controlledOnly && <td className="py-1 pr-2">{r.item_name}</td>}<td className="py-1 pr-2">{kindLabel[r.kind] || r.kind}</td><td className={`py-1 pr-2 font-mono ${r.change < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{r.change > 0 ? '+' : ''}{r.change}</td><td className="py-1 pr-2 font-mono">{r.on_hand_after}{r.station_number && <span className="ml-1 text-[10px] font-sans text-muted-foreground">at Sta {r.station_number}</span>}</td><td className="py-1 pr-2 text-xs">{r.by}</td><td className="py-1 pr-2 text-xs text-muted-foreground">{[r.waste_amount && `Wasted ${r.waste_amount}`, r.incident_number && `EMS # ${r.incident_number}`, r.unit_label && `on ${r.unit_label}`, r.custody_holder && `custody: ${r.custody_holder}`, r.control_number && `Control # ${r.control_number}`, r.lot_number && `Lot ${r.lot_number}`, r.note].filter(Boolean).join(' · ')}
              {(r.issued_by || r.witness) && <div className="mt-0.5 flex flex-wrap gap-2" data-testid={`ems-log-sigs-${r.id}`}>
                {r.issued_by && <span className="inline-flex items-center gap-1 rounded border bg-white px-1 py-0.5 text-[10px] text-black"><span className="font-semibold">By {r.issued_by}</span>{r.signature && <img src={r.signature} alt="issuer signature" className="h-6 w-16 object-contain" data-testid={`ems-log-sig-${r.id}`} />}</span>}
                {r.witness && <span className="inline-flex items-center gap-1 rounded border bg-white px-1 py-0.5 text-[10px] text-black"><span className="font-semibold">Witness {r.witness}</span>{r.witness_signature && <img src={r.witness_signature} alt="witness signature" className="h-6 w-16 object-contain" data-testid={`ems-log-wsig-${r.id}`} />}</span>}
              </div>}</td></tr>)}</tbody></table>
        )}
      </DialogContent>
    </Dialog>
  );
};
