import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, History, Printer, Loader2, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, FileText, Trash2, Wrench, BarChart3 } from 'lucide-react';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { AuthImage } from '../../components/AuthImage';

const CADENCE = { shift: 'Shift check', weekly: 'Weekly', monthly: 'Monthly', asneeded: 'As-needed' };
const ALL = '__all__';
const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

// Open a PDF in a new tab; the tab is opened synchronously so Safari/iPad does not block it
export const openPdf = async (api, params, fallbackName, setBusy, path = '/truck-checks/pdf') => {
  const win = window.open('', '_blank');
  setBusy?.(true);
  try {
    const r = await api.get(path, { params, responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
    if (win && !win.closed) win.location.href = url;
    else { const a = document.createElement('a'); a.href = url; a.download = fallbackName; a.click(); }
  } catch (e) {
    if (win) win.close();
    const detail = e.response?.data instanceof Blob ? JSON.parse(await e.response.data.text()).detail : e.response?.data?.detail;
    toast.error(detail || 'Could not build the PDF');
  } finally { setBusy?.(false); }
};

const StatusPill = ({ s }) => {
  const m = { pass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', fail: 'bg-red-500/15 text-red-700 dark:text-red-300', na: 'bg-muted text-muted-foreground' };
  return <span className={`inline-block min-w-[3rem] rounded px-1.5 py-0.5 text-center text-[11px] font-bold uppercase ${m[s] || m.na}`}>{s === 'na' ? 'N/A' : s || '—'}</span>;
};

const valueText = (i) => i.kind === 'scba' ? (i.psi_band ? `${i.psi_band} PSI` : '') : i.kind === 'expiration' ? (i.expires_on || '') : i.value != null ? `${i.value} ${i.unit || ''}`.trim() : '';

export const CheckDetailDialog = ({ api, checkId, onClose, onDeleted }) => {
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => api.get(`/truck-checks/rig/checks/${checkId}`).then(r => setC(r.data)).catch(e => { toast.error(e.response?.data?.detail || 'Could not load check'); onClose(); }), [api, checkId, onClose]);
  useEffect(() => { if (!checkId) return; setC(null); reload(); }, [checkId, reload]);
  const del = async () => {
    const n = c.log_entries?.length || 0;
    if (!window.confirm(`Delete this ${CADENCE[c.cadence] || ''} check for ${c.apparatus_name} on ${c.date}?${n ? `\n\n${n} Officer Log item${n > 1 ? 's' : ''} created by it will be removed too.` : ''}\n\nThe check will show as due again.`)) return;
    setBusy(true);
    try { await api.delete(`/truck-checks/rig/checks/${c.id}`); toast.success('Check deleted'); onDeleted?.(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not delete'); } finally { setBusy(false); }
  };
  const fix = async (l) => {
    const note = window.prompt('Mark fixed — what was done? (optional)');
    if (note === null) return;
    try { await api.post(`/truck-checks/alerts/${l.id}/fix`, { note }); toast.success('Marked fixed — Officer Log item closed'); reload(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not mark fixed'); }
  };
  return (
    <Dialog open={!!checkId} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto" data-testid="check-detail-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><FileText className="h-5 w-5 text-red-500" /> {c ? `${c.apparatus_name} · ${fmtDate(c.date)}` : 'Loading…'}</DialogTitle></DialogHeader>
        {!c ? <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="check-detail-meta">
              <span>Station {c.station_number}</span>·<span className={`rounded px-1.5 py-0.5 font-semibold ${shiftBadgeClass(c.shift)}`}>{c.shift} Shift</span>·<span>{CADENCE[c.cadence] || c.cadence}</span>·<span>by {c.by}</span>
              <span className={`ml-auto inline-flex items-center gap-1 font-semibold ${c.fail_count ? 'text-red-600' : 'text-emerald-600'}`}>{c.fail_count ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}{c.pass_count} pass · {c.fail_count} fail · {c.na_count} N/A</span>
            </div>
            {Object.keys(c.readings || {}).length > 0 && <div className="flex flex-wrap gap-3 rounded-lg border bg-muted/30 px-3 py-2 text-xs" data-testid="check-detail-readings">{Object.entries(c.readings).map(([k, v]) => <span key={k}><span className="text-muted-foreground">{k.replace('_', ' ')}:</span> <b>{v}</b></span>)}</div>}
            {c.groups.map(g => (
              <div key={g.compartment} data-testid="check-detail-group">
                <div className="mb-1 font-heading text-xs font-bold uppercase tracking-wider text-muted-foreground">{g.compartment}</div>
                <ul className="divide-y rounded-lg border">
                  {g.items.map(i => (
                    <li key={i.item_id} className={`px-3 py-2 ${i.status === 'fail' ? 'bg-red-500/5' : ''}`}>
                      <div className="flex flex-wrap items-start gap-2">
                        <StatusPill s={i.status} />
                        <span className="flex-1">{i.name}{i.asset_number && <span className="ml-1 text-xs text-muted-foreground">#{i.asset_number}</span>}
                          {(i.note || i.warning) && <div className={`text-xs ${i.status === 'fail' ? 'text-red-600 dark:text-red-300' : 'text-amber-600'}`}>{i.note || i.warning}</div>}</span>
                        <span className="text-xs font-medium tabular-nums">{valueText(i)}</span>
                      </div>
                      {i.photo_ids?.length > 0 && <div className="mt-1.5 flex gap-2" data-testid={`detail-photos-${i.item_id}`}>{i.photo_ids.map(pid => <AuthImage key={pid} src={`/truck-checks/photos/${pid}`} className="h-20 w-20 rounded-md border" testId={`detail-photo-${pid}`} />)}</div>}
                      {i.steps?.length > 0 && (
                        <ul className="mt-1.5 ml-2 space-y-0.5 border-l-2 pl-3 text-xs" data-testid={`detail-steps-${i.item_id}`}>
                          {i.steps.map(s => <li key={s.id} className="flex flex-wrap items-center gap-2"><StatusPill s={s.status} /><span className="flex-1"><span className="text-muted-foreground">{s.section ? `${s.section} · ` : ''}</span>{s.text}{s.note && <span className="ml-1 text-red-600 dark:text-red-300">— {s.note}</span>}</span><span className="font-mono">{s.psi_band ? `${s.psi_band} PSI` : s.date || (s.value ?? '')}</span></li>)}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {c.log_entries?.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3" data-testid="check-detail-log-items">
                <div className="mb-1 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">Officer Log items from this check</div>
                <ul className="space-y-1.5 text-xs">{c.log_entries.map(l => <li key={l.id} className="flex flex-wrap items-center gap-2"><span className={`font-bold ${l.resolved ? 'text-emerald-600' : 'text-red-600'}`}>{l.resolved ? 'RESOLVED' : 'OPEN'}</span><span className="flex-1">{l.text}</span>{!l.resolved && <Button size="sm" variant="outline" className="h-6 border-emerald-500/50 px-2 text-[11px] text-emerald-700 dark:text-emerald-300" onClick={() => fix(l)} data-testid={`detail-fix-${l.id}`}><Wrench className="mr-1 h-3 w-3" /> Mark fixed</Button>}</li>)}</ul>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              {c.can_delete ? <Button variant="ghost" className="text-red-600 hover:bg-red-500/10 hover:text-red-700" onClick={del} disabled={busy} data-testid="check-detail-delete"><Trash2 className="mr-2 h-4 w-4" /> Delete check</Button> : <span />}
              <Button onClick={() => openPdf(api, { check_id: c.id }, `truck-check-${c.date}.pdf`, setBusy)} disabled={busy} data-testid="check-detail-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Open PDF</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default function TruckCheckHistoryPage() {
  const { api } = useAuth();
  const [sp, setSp] = useSearchParams();
  const f = { station_id: sp.get('station_id') || '', apparatus_name: sp.get('apparatus_name') || '', cadence: sp.get('cadence') || '', start: sp.get('start') || isoDaysAgo(90), end: sp.get('end') || new Date().toISOString().slice(0, 10), fails_only: sp.get('fails_only') === '1', page: Number(sp.get('page') || 1) };
  const set = (patch) => { const n = new URLSearchParams(sp); Object.entries({ ...patch, page: patch.page ?? 1 }).forEach(([k, v]) => (v === '' || v === false || v == null) ? n.delete(k) : n.set(k, v === true ? '1' : String(v))); setSp(n); };
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const checkId = sp.get('check');
  const closeDetail = useCallback(() => { const n = new URLSearchParams(window.location.search); n.delete('check'); setSp(n); }, [setSp]);
  useEffect(() => {
    const params = { ...f, fails_only: f.fails_only || undefined, station_id: f.station_id || undefined, apparatus_name: f.apparatus_name || undefined, cadence: f.cadence || undefined };
    api.get('/truck-checks/history', { params }).then(r => setData(r.data)).catch(e => toast.error(e.response?.data?.detail || 'Could not load history'));
  }, [sp, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const station = data?.stations.find(s => s.id === f.station_id);
  const rigs = station ? station.apparatus || [] : [...new Set((data?.stations || []).flatMap(s => s.apparatus || []))];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const pdfParams = { station_id: f.station_id || undefined, apparatus_name: f.apparatus_name || undefined, cadence: f.cadence || undefined, start: f.start, end: f.end, fails_only: f.fails_only || undefined };
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="truck-check-history-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="history-back"><ArrowLeft className="h-4 w-4" /> Apparatus Checks</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><History className="h-7 w-7 text-red-500" /> Check History</h1>
            <p className="mt-1 text-sm text-muted-foreground">{data ? `${data.total} completed check${data.total === 1 ? '' : 's'}` : 'Loading…'}{data?.retention_years ? ` · records kept ${data.retention_years} year${data.retention_years > 1 ? 's' : ''}` : data ? ' · records kept forever' : ''}</p>
          </div>
          <div className="flex gap-2">
          <Button asChild variant="outline"><Link to="/personnel/truck-checks/report" data-testid="history-shift-report"><BarChart3 className="mr-2 h-4 w-4" /> Shift comparison</Link></Button>
          <Button onClick={() => openPdf(api, pdfParams, `truck-checks-${f.start}_${f.end}.pdf`, setBusy)} disabled={busy || !data} data-testid="history-report-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Report PDF</Button>
          </div>
        </div>

        <div className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="history-filters">
          <div><Label className="text-xs">Station</Label>
            <Select value={f.station_id || ALL} onValueChange={(v) => set({ station_id: v === ALL ? '' : v, apparatus_name: '' })}><SelectTrigger className="h-9" data-testid="history-filter-station"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All stations</SelectItem>{data?.stations.map(s => <SelectItem key={s.id} value={s.id}>Station {s.station_number}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Rig</Label>
            <Select value={f.apparatus_name || ALL} onValueChange={(v) => set({ apparatus_name: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="history-filter-rig"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All rigs</SelectItem>{rigs.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Type</Label>
            <Select value={f.cadence || ALL} onValueChange={(v) => set({ cadence: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="history-filter-cadence"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All types</SelectItem>{Object.entries(CADENCE).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">From</Label><Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} className="h-9" data-testid="history-filter-start" /></div>
          <div><Label className="text-xs">To</Label><Input type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} className="h-9" data-testid="history-filter-end" /></div>
          <div className="flex items-end"><Button variant={f.fails_only ? 'destructive' : 'outline'} className="h-9 w-full" onClick={() => set({ fails_only: !f.fails_only })} data-testid="history-filter-fails"><AlertTriangle className="mr-1 h-4 w-4" /> {f.fails_only ? 'Issues only' : 'All results'}</Button></div>
        </div>

        {!data ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : data.checks.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground" data-testid="history-empty">No completed checks match these filters.</div>
        ) : (
          <div className="overflow-hidden rounded-xl border" data-testid="history-table">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Sta</th><th className="px-3 py-2">Rig</th><th className="hidden px-3 py-2 sm:table-cell">Type</th><th className="hidden px-3 py-2 md:table-cell">By</th><th className="px-3 py-2 text-right">Result</th></tr></thead>
              <tbody className="divide-y">
                {data.checks.map(c => (
                  <tr key={c.id} onClick={() => set({ check: c.id, page: f.page })} className="cursor-pointer transition-colors hover:bg-muted/40" data-testid={`history-row-${c.id}`}>
                    <td className="whitespace-nowrap px-3 py-2.5"><span className="font-medium">{c.date}</span> <span className={`ml-1 rounded px-1 py-0.5 text-[10px] font-semibold ${shiftBadgeClass(c.shift)}`}>{c.shift}</span></td>
                    <td className="px-3 py-2.5">{c.station_number}</td>
                    <td className="px-3 py-2.5"><span className="font-heading font-bold uppercase tracking-wide">{c.apparatus_name}</span>{c.compartments?.length > 0 && <div className="text-[11px] text-muted-foreground">{c.compartments.join(', ')}</div>}</td>
                    <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{CADENCE[c.cadence] || c.cadence}</td>
                    <td className="hidden px-3 py-2.5 text-muted-foreground md:table-cell">{c.by}</td>
                    <td className="px-3 py-2.5 text-right">{c.fail_count ? <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white"><AlertTriangle className="h-3 w-3" /> {c.fail_count} issue{c.fail_count > 1 ? 's' : ''}</span> : <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600"><CheckCircle2 className="h-4 w-4" /> {c.pass_count} pass</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pages > 1 && <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground" data-testid="history-pager">
              <Button variant="ghost" size="sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })} data-testid="history-prev"><ChevronLeft className="h-4 w-4" /> Newer</Button>
              <span>Page {f.page} of {pages}</span>
              <Button variant="ghost" size="sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })} data-testid="history-next">Older <ChevronRight className="h-4 w-4" /></Button>
            </div>}
          </div>
        )}
      </main>
      <CheckDetailDialog api={api} checkId={checkId} onClose={closeDetail} onDeleted={() => setTick(t => t + 1)} />
    </div>
  );
}
