import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Switch } from '../../components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardList, Download, FileText, Flame, Loader2, PackagePlus, Printer, Search, ShieldCheck } from 'lucide-react';
import { CustodyBlock, DestructionDialog, ReceiptDialog, custodyBlocker } from './csComplianceDialogs';
import { openPdf } from './TruckCheckHistoryPage';
import { useDraft } from '../../hooks/useDraft';

const KIND = { receipt: 'Receipt', restock: 'Restock', issue: 'Issued', signout: 'Signed out', safe_to_rig: 'Safe → apparatus', transfer: 'Transfer', custody_use: 'Administered', custody_waste: 'Partial waste', waste: 'Waste', destruction: 'Destruction', custody_check: 'Custody count', count: 'Count', expired: 'Expired', station_use: 'Used at station', station_adjust: 'Station count', adjust: 'Adjusted', use: 'Used' };
const qtyOf = (e) => (e.kind === 'destruction' || e.kind === 'custody_use' ? -Math.abs(e.qty ?? e.change ?? 0) : (e.qty ?? e.change));
const where = (e) => e.unit_label || (e.apparatus_name ? `${e.apparatus_name} (Sta ${e.station_number})` : e.station_number ? `Station ${e.station_number}` : 'Board');
const TABS = [['overview', 'Overview', ShieldCheck], ['recon', 'Reconciliation', ClipboardList], ['cases', 'Discrepancies', AlertTriangle], ['reports', 'Reports', FileText]];

const Kpi = ({ label, value, tone = '', testId }) => <div className={`rounded-xl border p-3 ${tone}`} data-testid={testId}><div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div><div className="mt-1 font-heading text-2xl font-bold">{value}</div></div>;

const today = new Date().toISOString().slice(0, 10);
const Overview = ({ d }) => (
  <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
    <div className="rounded-xl border bg-card" data-testid="cs-locations">
      <div className="border-b px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Where every controlled substance is right now</div>
      {d.locations.map(l => (
        <div key={l.key} className="border-b px-3 py-2 last:border-0" data-testid={`cs-loc-${l.key}`}>
          <div className="text-sm font-semibold">{l.label}<span className="ml-2 font-mono text-xs text-muted-foreground">{l.items.reduce((n, i) => n + i.expected, 0)} total</span></div>
          {l.items.length === 0 ? <div className="text-xs text-muted-foreground">nothing on hand</div> : <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-xs sm:grid-cols-2">{l.items.map(i => <li key={i.item_id} className="flex justify-between gap-2"><span>{i.name}{(i.control_number || i.lot) && <span className="text-muted-foreground"> · {[i.control_number && `C# ${i.control_number}`, i.lot && `Lot ${i.lot}`].filter(Boolean).join(' · ')}</span>}</span><b className="font-mono">{i.expected}</b></li>)}</ul>}
        </div>))}
    </div>
    <div className="space-y-4">
      {d.expiring.length > 0 && <div className="rounded-xl border border-orange-500/50 bg-orange-500/5 p-3 text-sm" data-testid="cs-expiring"><div className="text-[11px] font-bold uppercase tracking-wider text-orange-600">Expiring within 90 days</div>{d.expiring.map(e => <div key={e.item_id} className={`flex justify-between text-xs ${e.expiration < today ? 'font-bold text-red-600' : ''}`}><span>{e.name}{e.lot && ` · Lot ${e.lot}`}{e.expiration < today && ' · EXPIRED'}</span><span className="font-mono">{e.expiration}</span></div>)}</div>}
      <div className="rounded-xl border bg-card" data-testid="cs-recent">
        <div className="border-b px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Latest events</div>
        {d.recent.map(e => <div key={e.id} className="flex flex-wrap items-baseline gap-x-2 border-b px-3 py-1.5 text-xs last:border-0"><span className="font-mono text-muted-foreground">{e.date} {e.time}</span><b>{KIND[e.kind] || e.kind}</b><span>{e.item_name}</span><span className="text-muted-foreground">{where(e)}</span>{e.incident_number && <span className="text-muted-foreground">EMS #{e.incident_number}</span>}<span className="ml-auto font-mono">{qtyOf(e)}</span></div>)}
      </div>
    </div>
  </div>
);

// Full count of everything, two signatures; mismatches open cases
const Reconciliation = ({ api, status, onDone, biennial }) => {
  const { user } = useAuth();
  const [prep, setPrep] = useState(null);
  const [hist, setHist] = useState([]);
  const [counts, setCounts] = useState({});
  const [f, setF] = useState({ name: user?.name || '', sig: null, witness: '', wsig: null, note: '' });
  const clearCounts = useDraft('cs-recon-counts', counts, setCounts);
  const clearF = useDraft('cs-recon-signers', f, setF, { silent: true });
  const [run, setRun] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => { api.get('/controlled/reconciliation/prepare').then(r => setPrep(r.data)); api.get('/controlled/reconciliations').then(r => setHist(r.data.reconciliations)); };
  useEffect(load, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => (prep?.locations || []).flatMap(l => l.items.map(i => ({ ...i, key: l.key, label: l.label }))), [prep]);
  const missing = lines.filter(l => counts[`${l.key}|${l.item_id}`] === undefined || counts[`${l.key}|${l.item_id}`] === '').length;
  const blocker = missing ? `${missing} line${missing === 1 ? '' : 's'} not counted` : custodyBlocker(f);
  const diffs = lines.filter(l => counts[`${l.key}|${l.item_id}`] !== undefined && counts[`${l.key}|${l.item_id}`] !== '' && Number(counts[`${l.key}|${l.item_id}`]) !== l.expected).length;
  const save = async () => {
    setBusy(true);
    try { const r = await api.post('/controlled/reconciliations', { counts: lines.map(l => ({ key: l.key, item_id: l.item_id, counted: Number(counts[`${l.key}|${l.item_id}`]) })), counted_by_name: f.name.trim(), signature: f.sig, witness: f.witness.trim(), witness_signature: f.wsig, note: f.note || null }); toast[r.data.discrepancies ? 'warning' : 'success'](r.data.discrepancies ? `Reconciliation saved — ${r.data.discrepancies} discrepancy case(s) opened` : 'Reconciliation saved — everything matched'); clearCounts(); clearF(); setRun(false); setCounts({}); load(); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${status.overdue ? 'border-red-500/50 bg-red-500/5' : 'border-emerald-500/40 bg-emerald-500/5'}`} data-testid="cs-recon-status">
        <div className="text-sm"><b>Full reconciliation</b> · {status.cadence} · {status.last ? <>last {status.last.date}{status.last.discrepancies ? ` (${status.last.discrepancies} discrepancies)` : ' (clean)'} · next due {status.next_due}</> : 'never run'}</div>
        {status.overdue && <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-bold text-red-600">DUE</span>}
        {!run && <Button size="sm" className="ml-auto bg-purple-700 hover:bg-purple-800" onClick={() => setRun(true)} data-testid="cs-recon-start"><ClipboardList className="mr-1 h-4 w-4" /> Count everything now</Button>}
      </div>
      {run && prep && <div className="space-y-3 rounded-xl border bg-card p-3" data-testid="cs-recon-form">
        <p className="text-xs text-muted-foreground">Physically count each line at its location and type what you found. Lines that do not match the record are flagged red and open a discrepancy case for command staff.</p>
        {prep.locations.map(l => l.items.length > 0 && <div key={l.key}><div className="text-xs font-bold uppercase tracking-wider">{l.label}</div>
          <table className="w-full text-sm"><tbody>{l.items.map(i => { const k = `${l.key}|${i.item_id}`; const v = counts[k]; const bad = v !== undefined && v !== '' && Number(v) !== i.expected; return (
            <tr key={k} className={`border-t ${bad ? 'bg-red-500/5' : ''}`} data-testid={`cs-recon-line-${l.key}-${i.item_id}`}><td className="py-1 pr-2">{i.name}<span className="ml-1 text-[11px] text-muted-foreground">{[i.control_number && `C# ${i.control_number}`, i.lot && `Lot ${i.lot}`].filter(Boolean).join(' · ')}</span></td><td className="w-24 py-1 pr-2 text-right font-mono text-xs text-muted-foreground">record {i.expected}</td><td className="w-24 py-1"><Input type="number" min={0} value={v ?? ''} onChange={(e) => setCounts({ ...counts, [k]: e.target.value })} placeholder="count" className={`h-8 font-mono ${bad ? 'border-red-500 text-red-600' : v !== undefined && v !== '' ? 'border-emerald-500' : ''}`} data-testid={`cs-recon-count-${l.key}-${i.item_id}`} /></td></tr>); })}</tbody></table></div>)}
        <div><Label className="text-xs">Note</Label><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Optional" className="mt-1 h-9" data-testid="cs-recon-note" /></div>
        <CustodyBlock api={api} f={f} setF={setF} who="Counted by" testId="cs-recon" />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs font-medium" data-testid="cs-recon-blocker">{blocker ? <span className="text-red-600">{/name|signature/.test(blocker) ? `Still needed: ${blocker}` : blocker}</span> : diffs ? <span className="text-red-600">{diffs} line{diffs === 1 ? '' : 's'} do not match — cases will be opened</span> : <span className="text-emerald-600">Every line matches</span>}</span>
          <Button variant="ghost" onClick={() => setRun(false)}>Cancel</Button><Button onClick={save} disabled={busy || !!blocker} className="bg-purple-700 hover:bg-purple-800" data-testid="cs-recon-save">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Sign & save reconciliation</Button>
        </div>
      </div>}
      <div className="rounded-xl border bg-card" data-testid="cs-recon-history"><div className="border-b px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Past reconciliations</div>
        {hist.length === 0 ? <div className="px-3 py-3 text-sm text-muted-foreground">None yet.</div> : hist.map(h => <div key={h.id} className="flex flex-wrap gap-x-3 border-b px-3 py-1.5 text-xs last:border-0"><span className="font-mono">{h.date} {h.time}</span><span>{h.lines} lines</span><span className={h.discrepancies ? 'font-bold text-red-600' : 'text-emerald-600'}>{h.discrepancies ? `${h.discrepancies} discrepancies` : 'clean'}</span><span className="text-muted-foreground">counted by {h.counted_by} · witness {h.witness}</span>{biennial && <button type="button" onClick={() => openPdf(api, {}, `biennial-inventory-${h.date}.pdf`, null, `/controlled/reconciliations/${h.id}/biennial.pdf`)} className="ml-auto inline-flex items-center gap-1 font-semibold text-purple-700 hover:underline dark:text-purple-300" data-testid={`cs-recon-biennial-${h.id}`}><Printer className="h-3.5 w-3.5" /> Biennial inventory form</button>}</div>)}
      </div>
    </div>
  );
};

const CaseDialog = ({ api, c, canClose, onClose, onDone }) => {
  const [f, setF] = useState({ status: c.status, resolution: c.resolution || '', note: '', loss: !!c.loss_or_theft, dea106: c.dea106_number || '' });
  const [busy, setBusy] = useState(false);
  const save = async (status) => {
    setBusy(true);
    try { await api.patch(`/controlled/discrepancies/${c.id}`, { status: status || f.status, resolution: f.resolution || null, note: f.note || null, loss_or_theft: f.loss, dea106_number: f.dea106 || null }); toast.success(status === 'closed' ? 'Case closed' : 'Case updated'); onDone(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="cs-case-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Discrepancy · {c.item_name}</DialogTitle></DialogHeader>
        <div className="rounded-lg border p-3 text-sm"><div><b>{c.location}</b> · {c.date} · found by {c.found_by || c.opened_by}</div><div className="font-mono">record {c.expected ?? '—'} · counted {c.counted ?? '—'} · difference <span className={c.difference < 0 ? 'text-red-600' : ''}>{c.difference > 0 ? `+${c.difference}` : c.difference}</span></div>{(c.control_number || c.lot) && <div className="text-xs text-muted-foreground">{[c.control_number && `Control # ${c.control_number}`, c.lot && `Lot # ${c.lot}`].filter(Boolean).join(' · ')}</div>}<div className="text-xs text-muted-foreground">source: {c.source.replace('_', ' ')}</div></div>
        {c.notes?.length > 0 && <div className="space-y-1 text-xs" data-testid="cs-case-notes">{c.notes.map((n, i) => <div key={i}><span className="font-mono text-muted-foreground">{n.at.slice(0, 16).replace('T', ' ')}</span> <b>{n.by}</b>: {n.text}</div>)}</div>}
        {canClose ? <>
          <div><Label className="text-xs">Add investigation note</Label><Textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} rows={2} data-testid="cs-case-note" /></div>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-red-500/40 p-2 text-xs"><span><b>Loss or theft suspected</b><span className="block text-muted-foreground">DEA Form 106 must be filed within one business day of discovery.</span></span><Switch checked={f.loss} onCheckedChange={(v) => setF({ ...f, loss: v })} data-testid="cs-case-loss" /></label>
          {f.loss && <div><Label className="text-xs">DEA Form 106 #</Label><Input value={f.dea106} onChange={(e) => setF({ ...f, dea106: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-case-dea106" /></div>}
          <div><Label className="text-xs">Resolution (required to close)</Label><Textarea value={f.resolution} onChange={(e) => setF({ ...f, resolution: e.target.value })} rows={2} placeholder="What was found and what was done" data-testid="cs-case-resolution" /></div>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button>{c.status !== 'closed' && <Button variant="outline" onClick={() => save('investigating')} disabled={busy} data-testid="cs-case-investigate">Save · investigating</Button>}{c.status !== 'closed' ? <Button onClick={() => save('closed')} disabled={busy || !f.resolution.trim()} className="bg-emerald-700 hover:bg-emerald-800" data-testid="cs-case-close"><CheckCircle2 className="mr-1 h-4 w-4" /> Close case</Button> : <Button variant="outline" onClick={() => save('open')} disabled={busy} data-testid="cs-case-reopen">Reopen</Button>}</div>
        </> : <p className="text-xs text-muted-foreground">Only admins and command staff can investigate and close this case.{c.resolution && <> Resolution: {c.resolution}</>}</p>}
      </DialogContent>
    </Dialog>
  );
};

const Cases = ({ api, onDone }) => {
  const [d, setD] = useState(null);
  const [sel, setSel] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const load = () => api.get('/controlled/discrepancies').then(r => setD(r.data));
  useEffect(() => { load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <Loader2 className="h-5 w-5 animate-spin" />;
  const rows = d.cases.filter(c => showClosed || c.status !== 'closed');
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-sm"><b data-testid="cs-cases-open">{d.open} open</b><label className="ml-auto flex items-center gap-2 text-xs"><Switch checked={showClosed} onCheckedChange={setShowClosed} data-testid="cs-cases-show-closed" /> show closed</label></div>
      <div className="rounded-xl border bg-card" data-testid="cs-cases">
        {rows.length === 0 ? <div className="px-3 py-4 text-sm text-muted-foreground">No discrepancy cases{showClosed ? '' : ' open'} — every count has matched the record.</div> : rows.map(c => (
          <button key={c.id} type="button" onClick={() => setSel(c)} className="flex w-full flex-wrap items-center gap-x-3 border-b px-3 py-2 text-left text-sm hover:bg-muted/40 last:border-0" data-testid={`cs-case-${c.id}`}>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${c.status === 'closed' ? 'bg-emerald-500/15 text-emerald-700' : c.status === 'investigating' ? 'bg-amber-500/15 text-amber-700' : 'bg-red-500/15 text-red-600'}`}>{c.status}</span>
            {c.loss_or_theft && <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">loss / theft{c.dea106_number ? ` · DEA 106 #${c.dea106_number}` : ''}</span>}
            <b>{c.item_name}</b><span>{c.location}</span><span className="font-mono text-xs">record {c.expected ?? '—'} · counted {c.counted ?? '—'}</span><span className="ml-auto font-mono text-xs text-muted-foreground">{c.date}</span>
          </button>))}
      </div>
      {sel && <CaseDialog api={api} c={sel} canClose={d.can_close} onClose={() => setSel(null)} onDone={() => { load(); onDone(); }} />}
    </div>
  );
};

const Reports = ({ api }) => {
  const [r, setR] = useState({ start: new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), end: today });
  const [q, setQ] = useState({ control: '', lot: '' });
  const [res, setRes] = useState(null);
  const open = async (path, params, filename) => {
    if (!filename) { await openPdf(api, params, 'controlled-report.pdf', null, path); return; }
    try {
      const resp = await api.get(path, { params, responseType: 'blob' });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    } catch { toast.error('Could not build the report'); }
  };
  const lookup = async () => { try { const resp = await api.get('/controlled/history', { params: { control_number: q.control || undefined, lot: q.lot || undefined } }); setRes(resp.data); } catch (e) { toast.error(e.response?.data?.detail || 'Could not search'); } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 rounded-xl border bg-card p-3" data-testid="cs-register">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Controlled substance register — any date range</div>
        <div className="grid grid-cols-2 gap-2"><div><Label className="text-xs">From</Label><Input type="date" value={r.start} onChange={(e) => setR({ ...r, start: e.target.value })} className="mt-1 h-9" data-testid="cs-register-start" /></div><div><Label className="text-xs">To</Label><Input type="date" value={r.end} onChange={(e) => setR({ ...r, end: e.target.value })} className="mt-1 h-9" data-testid="cs-register-end" /></div></div>
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => open('/controlled/register', { ...r, format: 'pdf' })} data-testid="cs-register-pdf"><Printer className="mr-1 h-4 w-4" /> Register PDF</Button><Button size="sm" variant="outline" onClick={() => open('/controlled/register', { ...r, format: 'csv' }, `controlled-register-${r.start}-to-${r.end}.csv`)} data-testid="cs-register-csv"><Download className="mr-1 h-4 w-4" /> CSV</Button></div>
        <p className="text-xs text-muted-foreground">Every receipt, issue, transfer, custody count, administration, waste and destruction in the range, with who signed. Print it for the DEA inspector or export for your records.</p>
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-3" data-testid="cs-history">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cradle-to-grave history — one control # or lot #</div>
        <div className="grid grid-cols-2 gap-2"><div><Label className="text-xs">Control #</Label><Input value={q.control} onChange={(e) => setQ({ ...q, control: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-history-control" /></div><div><Label className="text-xs">Lot #</Label><Input value={q.lot} onChange={(e) => setQ({ ...q, lot: e.target.value })} className="mt-1 h-9 font-mono" data-testid="cs-history-lot" /></div></div>
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={lookup} disabled={!q.control && !q.lot} data-testid="cs-history-search"><Search className="mr-1 h-4 w-4" /> Look up</Button>{res && <Button size="sm" variant="outline" onClick={() => open('/controlled/history', { control_number: q.control || undefined, lot: q.lot || undefined, format: 'pdf' })} data-testid="cs-history-pdf"><Printer className="mr-1 h-4 w-4" /> PDF</Button>}</div>
        {res && <div className="max-h-72 overflow-y-auto rounded-lg border text-xs" data-testid="cs-history-results">{res.count === 0 ? <div className="p-3 text-muted-foreground">No events for that number.</div> : res.entries.map(e => <div key={e.id} className="flex flex-wrap gap-x-2 border-b px-2 py-1 last:border-0"><span className="font-mono text-muted-foreground">{e.date} {e.time}</span><b>{KIND[e.kind] || e.kind}</b><span>{e.item_name}</span><span className="text-muted-foreground">{where(e)}</span><span className="ml-auto font-mono">{e.qty ?? e.change}</span></div>)}</div>}
      </div>
    </div>
  );
};

export default function ControlledCompliancePage() {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  const [off, setOff] = useState(false);
  const [tab, setTab] = useState('overview');
  const [dlg, setDlg] = useState(null);
  const load = () => api.get('/controlled/dashboard').then(r => setD(r.data)).catch(e => { if (e.response?.status === 403) setOff(true); else toast.error(e.response?.data?.detail || 'Could not load'); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (off) return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-10 text-center" data-testid="cs-compliance-off">
        <ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground/50" />
        <h1 className="font-heading text-2xl font-bold uppercase tracking-wider">Controlled substance tracking is off</h1>
        <p className="text-sm text-muted-foreground">An admin can turn it on under Admin → Apparatus Checks → Controlled substances. Until then nothing controlled-related is shown.</p>
        <Button asChild variant="outline" size="sm"><Link to="/personnel/truck-checks" data-testid="cs-off-back"><ArrowLeft className="mr-1 h-4 w-4" /> Apparatus Checks</Link></Button>
      </main>
    </div>
  );
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="cs-compliance-page">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to="/personnel/truck-checks" data-testid="cs-back"><ArrowLeft className="mr-1 h-4 w-4" /> Apparatus Checks</Link></Button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="flex items-center gap-3 font-heading text-3xl font-bold uppercase tracking-wider"><img src="/bc-shield-red.png" alt="BC EMS shield" className="h-12 w-12 shrink-0" data-testid="dea-page-logo" /> Controlled Substance Compliance</h1><p className="mt-1 text-sm text-muted-foreground">DEA PPAEMA cradle-to-grave record: receipt → storage → transfer → administration → waste → destruction, readily retrievable.</p></div>
          {d && <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" className="border-emerald-500/50" onClick={() => setDlg('receipt')} data-testid="cs-add-receipt"><PackagePlus className="mr-1 h-4 w-4" /> Receipt (DEA 222)</Button>{d.is_command && <Button size="sm" variant="outline" className="border-red-500/50" onClick={() => setDlg('destroy')} data-testid="cs-add-destruction"><Flame className="mr-1 h-4 w-4" /> Destruction (DEA 41)</Button>}</div>}
        </div>
        {!d ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="On hand everywhere" value={d.total_on_hand} testId="cs-kpi-onhand" />
            <Kpi label="Open discrepancy cases" value={d.open_cases} tone={d.open_cases ? 'border-red-500/50 bg-red-500/5' : ''} testId="cs-kpi-cases" />
            <Kpi label={`Reconciliation · ${d.reconciliation.cadence}`} value={d.reconciliation.overdue ? 'DUE' : 'OK'} tone={d.reconciliation.overdue ? 'border-amber-500/50 bg-amber-500/5' : ''} testId="cs-kpi-recon" />
            <Kpi label="Expiring ≤ 90 days" value={d.expiring.length} tone={d.expiring.length ? 'border-orange-500/50 bg-orange-500/5' : ''} testId="cs-kpi-expiring" />
          </div>
          <div className="flex flex-wrap gap-1 border-b">{TABS.map(([k, l, I]) => <button key={k} type="button" onClick={() => setTab(k)} className={`-mb-px inline-flex items-center gap-1 border-b-2 px-3 py-2 text-sm font-semibold ${tab === k ? 'border-purple-600 text-purple-700 dark:text-purple-300' : 'border-transparent text-muted-foreground hover:text-foreground'}`} data-testid={`cs-tab-${k}`}><I className="h-4 w-4" /> {l}</button>)}</div>
          {tab === 'overview' && <Overview d={d} />}
          {tab === 'recon' && <Reconciliation api={api} status={d.reconciliation} onDone={load} biennial={d.biennial_form} />}
          {tab === 'cases' && <Cases api={api} onDone={load} />}
          {tab === 'reports' && <Reports api={api} />}
          <ReceiptDialog api={api} open={dlg === 'receipt'} onClose={() => setDlg(null)} onDone={load} />
          <DestructionDialog api={api} open={dlg === 'destroy'} onClose={() => setDlg(null)} onDone={load} locations={d.locations} />
        </>}
      </main>
    </div>
  );
}
