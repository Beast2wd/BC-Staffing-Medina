import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, Lock, Printer, Loader2, ChevronLeft, ChevronRight, ShieldAlert, Trash2, AlertTriangle, PenLine } from 'lucide-react';
import { openPdf } from './TruckCheckHistoryPage';

const ALL = '__all__';
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

// Admin: every controlled-substance custody check with counts, names, signatures; printable record
export default function NarcoticLogPage() {
  const { api } = useAuth();
  const [sp, setSp] = useSearchParams();
  const f = { rig: sp.get('rig') || '', start: sp.get('start') || isoDaysAgo(90), end: sp.get('end') || new Date().toISOString().slice(0, 10), page: Number(sp.get('page') || 1) };
  const set = (patch) => { const n = new URLSearchParams(sp); Object.entries({ ...patch, page: patch.page ?? 1 }).forEach(([k, v]) => (v === '' || v == null) ? n.delete(k) : n.set(k, String(v))); setSp(n); };
  const [data, setData] = useState(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sigs, setSigs] = useState(null);
  const [reload, setReload] = useState(0);
  const params = { start: f.start, end: f.end, apparatus_name: f.rig || undefined };
  useEffect(() => {
    api.get('/truck-checks/narcotics/checks', { params: { ...params, page: f.page } }).then(r => setData(r.data)).catch(e => { if (e.response?.status === 403) setDenied(true); else toast.error(e.response?.data?.detail || 'Could not load the custody log'); });
  }, [sp, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const showSigs = async (c) => { try { const r = await api.get(`/truck-checks/narcotics/checks/${c.id}/signatures`); setSigs({ ...r.data, check: c }); } catch { toast.error('Could not load signatures'); } };
  const remove = async (c) => { if (!window.confirm(`Delete the ${c.date} custody check on ${c.apparatus_name}? This cannot be undone.`)) return; try { await api.delete(`/truck-checks/narcotics/checks/${c.id}`); toast.success('Entry deleted'); setReload(n => n + 1); } catch (e) { toast.error(e.response?.data?.detail || 'Could not delete'); } };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="narc-log-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="narc-log-back"><ArrowLeft className="h-4 w-4" /> Apparatus Checks</Link>
        {denied ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-8 text-center" data-testid="narc-log-denied"><ShieldAlert className="mx-auto mb-2 h-8 w-8 text-red-500" /><div className="font-heading text-lg font-bold uppercase tracking-wider">Admins only</div></div>
        ) : (<>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><Lock className="h-7 w-7 text-purple-500" /> Controlled Substance Custody</h1>
              <p className="mt-1 text-sm text-muted-foreground" data-testid="narc-log-summary">{data ? `${data.total} check${data.total === 1 ? '' : 's'} · ${data.discrepancies} with a count discrepancy` : 'Loading…'}</p>
            </div>
            <Button onClick={() => openPdf(api, params, `controlled-substance-custody-${f.start}_${f.end}.pdf`, setBusy, '/truck-checks/narcotics/pdf')} disabled={busy || !data} data-testid="narc-log-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Print record</Button>
          </div>
          <div className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-3" data-testid="narc-log-filters">
            <div><Label className="text-xs">Apparatus</Label>
              <Select value={f.rig || ALL} onValueChange={(v) => set({ rig: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="narc-log-filter-rig"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>All apparatus</SelectItem>{(data?.rigs || []).map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">From</Label><Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} className="h-9" data-testid="narc-log-filter-start" /></div>
            <div><Label className="text-xs">To</Label><Input type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} className="h-9" data-testid="narc-log-filter-end" /></div>
          </div>
          {!data ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : data.checks.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground" data-testid="narc-log-empty">No custody checks for these filters.</div>
          ) : (
            <div className="space-y-3">
              {data.checks.map(c => (
                <div key={c.id} className={`rounded-xl border p-3 ${c.discrepancy ? 'border-red-500/50 bg-red-500/5' : 'bg-card'}`} data-testid={`narc-log-row-${c.id}`}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{c.date} {c.time}</span><span className="text-muted-foreground">{c.shift}</span>
                    <span className="font-heading font-bold uppercase tracking-wider">{c.station_number ? `Sta ${c.station_number} · ` : ''}{c.apparatus_name}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${c.reason === 'custody' ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300' : 'bg-muted'}`}>{c.reason === 'custody' ? 'Change of custody' : 'Shift count'}</span>
                    {c.seal_number && <span className="text-xs text-muted-foreground">seal {c.seal_number}</span>}
                    {c.discrepancy && <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600"><AlertTriangle className="h-3.5 w-3.5" /> Discrepancy</span>}
                    <div className="ml-auto flex items-center gap-1">
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => showSigs(c)} data-testid={`narc-log-sigs-${c.id}`}><PenLine className="mr-1 h-3.5 w-3.5" /> Signatures</Button>
                      <button type="button" onClick={() => remove(c)} className="rounded p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-600" title="Delete" data-testid={`narc-log-delete-${c.id}`}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">{c.items.map(i => <span key={i.item_id} className={`rounded-full border px-2 py-0.5 text-xs ${i.discrepancy ? 'border-red-500 text-red-600' : ''}`}>{i.name}: <b className="font-mono">{i.count}</b>{i.expected != null && <span className="text-muted-foreground"> / {i.expected}</span>}{i.control_number && <span className="text-muted-foreground"> · control # {i.control_number}</span>}{i.lot && <span className="text-muted-foreground"> · lot {i.lot}</span>}{i.note && <span className="text-muted-foreground"> · {i.note}</span>}</span>)}</div>
                  <div className="mt-2 text-xs text-muted-foreground">Taking custody: <b className="text-foreground">{c.oncoming_name}</b>{c.offgoing_name && <> · Handing off: <b className="text-foreground">{c.offgoing_name}</b></>} · logged by {c.by}{c.note && ` · ${c.note}`}</div>
                </div>
              ))}
              {pages > 1 && <div className="flex items-center justify-between text-xs text-muted-foreground" data-testid="narc-log-pager">
                <Button variant="ghost" size="sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })}><ChevronLeft className="h-4 w-4" /> Newer</Button><span>Page {f.page} of {pages}</span><Button variant="ghost" size="sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })}>Older <ChevronRight className="h-4 w-4" /></Button></div>}
            </div>
          )}
        </>)}
        <Dialog open={!!sigs} onOpenChange={(v) => !v && setSigs(null)}>
          <DialogContent className="max-w-lg" data-testid="narc-sigs-dialog">
            <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Signatures — {sigs?.check.apparatus_name} · {sigs?.check.date}</DialogTitle></DialogHeader>
            {sigs && <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-2"><div className="text-xs font-semibold">{sigs.check.reason === 'custody' ? 'Taking custody' : 'Counted by'}: {sigs.oncoming_name}</div>{sigs.signatures?.oncoming ? <img src={sigs.signatures.oncoming} alt="signature" className="mt-1 h-24 w-full rounded bg-white object-contain" data-testid="narc-sig-on" /> : <div className="text-xs text-muted-foreground">No signature</div>}</div>
              {sigs.check.reason === 'custody' && <div className="rounded-lg border p-2"><div className="text-xs font-semibold">Handing off: {sigs.offgoing_name}</div>{sigs.signatures?.offgoing ? <img src={sigs.signatures.offgoing} alt="signature" className="mt-1 h-24 w-full rounded bg-white object-contain" data-testid="narc-sig-off" /> : <div className="text-xs text-muted-foreground">No signature</div>}</div>}
            </div>}
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
