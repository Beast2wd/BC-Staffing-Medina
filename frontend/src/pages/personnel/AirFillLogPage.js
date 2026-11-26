import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, Printer, Loader2, ChevronLeft, ChevronRight, ShieldAlert, X, Trash2, FileText } from 'lucide-react';
import { ScbaBottle } from '../../components/icons/ScbaBottle';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { openPdf } from './TruckCheckHistoryPage';
import { fillLabel } from './AirFillDialog';

const ALL = '__all__';
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

const hydroText = (c) => c.hydro_days == null ? null : c.hydro_days < 0 ? `hydro overdue ${-c.hydro_days}d` : `hydro due ${c.hydro_due} · ${c.hydro_days}d`;

// Admin only: every air fill, filterable; tap a serial for that cylinder's own history; printable PDF (kept 5 / 7 / 10 years)
export default function AirFillLogPage() {
  const { api } = useAuth();
  const [sp, setSp] = useSearchParams();
  const f = { cylinder_id: sp.get('cylinder_id') || '', station_id: sp.get('station_id') || '', apparatus_name: sp.get('apparatus_name') || '', start: sp.get('start') || isoDaysAgo(90), end: sp.get('end') || new Date().toISOString().slice(0, 10), page: Number(sp.get('page') || 1) };
  const set = (patch) => { const n = new URLSearchParams(sp); Object.entries({ ...patch, page: patch.page ?? 1 }).forEach(([k, v]) => (v === '' || v == null) ? n.delete(k) : n.set(k, String(v))); setSp(n); };
  const [data, setData] = useState(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [reload, setReload] = useState(0);
  const remove = async () => {
    const x = toDelete; setToDelete(null);
    try { await api.delete(`/truck-checks/air-fills/${x.id}`); toast.success(`Removed fill of ${x.serial} on ${x.date}`); setReload(n => n + 1); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not delete the entry'); }
  };
  useEffect(() => {
    const params = { start: f.start, end: f.end, page: f.page, cylinder_id: f.cylinder_id || undefined, station_id: f.station_id || undefined, apparatus_name: f.apparatus_name || undefined };
    api.get('/truck-checks/air-fills/log', { params }).then(r => setData(r.data)).catch(e => { if (e.response?.status === 403) setDenied(true); else toast.error(e.response?.data?.detail || 'Could not load the air fill log'); });
  }, [sp, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const cyl = data?.cylinders.find(c => c.id === f.cylinder_id);
  const rigs = f.station_id ? (data?.rigs || []).filter(r => r.station_id === f.station_id) : (data?.rigs || []);
  const stations = [...new Map((data?.rigs || []).map(r => [r.station_id, r])).values()];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const pdfParams = { start: f.start, end: f.end, cylinder_id: f.cylinder_id || undefined, station_id: f.station_id || undefined, apparatus_name: f.apparatus_name || undefined };
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="air-fill-log-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="air-fill-log-back"><ArrowLeft className="h-4 w-4" /> Apparatus Checks</Link>
        {denied ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-8 text-center" data-testid="air-fill-log-denied"><ShieldAlert className="mx-auto mb-2 h-8 w-8 text-red-500" /><div className="font-heading text-lg font-bold uppercase tracking-wider">Admins only</div><p className="mt-1 text-sm text-muted-foreground">Crews log fills from the Air fill button; the full log and PDF are available to department admins.</p></div>
        ) : (<>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><ScbaBottle className="h-7 w-7 text-sky-500" /><FileText className="h-6 w-6 text-sky-500" /> Air Fill Log</h1>
              <p className="mt-1 text-sm text-muted-foreground" data-testid="air-fill-log-summary">{data ? `${data.total} fill${data.total === 1 ? '' : 's'} · ${data.by_cylinder.length} cylinder${data.by_cylinder.length === 1 ? '' : 's'} in range · log kept ${data.fill_retention_years} years` : 'Loading…'}</p>
            </div>
            <Button onClick={() => openPdf(api, pdfParams, `air-fill-log-${f.start}_${f.end}.pdf`, setBusy, '/truck-checks/air-fills/pdf')} disabled={busy || !data} data-testid="air-fill-log-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Log PDF</Button>
          </div>

          <div className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="air-fill-log-filters">
            <div><Label className="text-xs">Cylinder</Label>
              <Select value={f.cylinder_id || ALL} onValueChange={(v) => set({ cylinder_id: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="air-fill-filter-cylinder"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>All cylinders</SelectItem>{data?.cylinders.map(c => <SelectItem key={c.id} value={c.id}>SN {c.serial}{c.asset_number ? ` · #${c.asset_number}` : ''}{c.status !== 'in_service' ? ' · OOS' : ''}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Station</Label>
              <Select value={f.station_id || ALL} onValueChange={(v) => set({ station_id: v === ALL ? '' : v, apparatus_name: '' })}><SelectTrigger className="h-9" data-testid="air-fill-filter-station"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>All stations</SelectItem>{stations.map(s => <SelectItem key={s.station_id} value={s.station_id}>Station {s.station_number}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Rig</Label>
              <Select value={f.apparatus_name || ALL} onValueChange={(v) => set({ apparatus_name: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="air-fill-filter-rig"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>All rigs</SelectItem>{[...new Set(rigs.map(r => r.apparatus_name))].map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">From</Label><Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} className="h-9" data-testid="air-fill-filter-start" /></div>
            <div><Label className="text-xs">To</Label><Input type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} className="h-9" data-testid="air-fill-filter-end" /></div>
          </div>

          {cyl && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/40 bg-sky-500/5 px-4 py-3 text-sm" data-testid="air-fill-cylinder-card">
              <ScbaBottle className="h-5 w-5 text-sky-500" />
              <span className="font-mono text-base font-bold">SN {cyl.serial}</span>
              {cyl.duration_min && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-xs font-bold text-sky-700 dark:text-sky-300" data-testid="air-fill-cylinder-size">{cyl.duration_min} min</span>}{cyl.asset_number && <span className="text-muted-foreground">Asset #{cyl.asset_number}</span>}
              <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${cyl.status === 'in_service' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/15 text-red-600'}`}>{cyl.status === 'in_service' ? 'In service' : 'Out of service'}</span>
              {cyl.apparatus_name && <span className="text-muted-foreground">on {cyl.apparatus_name}</span>}
              {hydroText(cyl) && <span className={`text-xs font-semibold ${cyl.hydro_days <= 90 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`} data-testid="air-fill-cylinder-hydro">{hydroText(cyl)}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{data.total} fill{data.total === 1 ? '' : 's'} in range</span>
              <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => set({ cylinder_id: '' })} data-testid="air-fill-cylinder-clear"><X className="mr-1 h-3.5 w-3.5" /> All cylinders</Button>
            </div>
          )}

          {!data ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : data.fills.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground" data-testid="air-fill-log-empty">No fills match these filters.</div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
              <div className="overflow-hidden rounded-xl border" data-testid="air-fill-log-table">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Serial</th><th className="px-3 py-2">Filled to</th><th className="px-3 py-2">Filled at</th><th className="hidden px-3 py-2 sm:table-cell">Rig</th><th className="px-3 py-2">Filled by</th><th className="w-10 px-2 py-2"></th></tr></thead>
                  <tbody className="divide-y">
                    {data.fills.map(x => (
                      <tr key={x.id} className="transition-colors hover:bg-muted/40" data-testid={`air-fill-row-${x.id}`}>
                        <td className="whitespace-nowrap px-3 py-2"><span className="font-medium">{x.date}</span> <span className="text-xs text-muted-foreground">{x.time}</span> <span className={`ml-1 rounded px-1 py-0.5 text-[10px] font-semibold ${shiftBadgeClass(x.shift)}`}>{x.shift}</span></td>
                        <td className="px-3 py-2"><button type="button" onClick={() => set({ cylinder_id: x.cylinder_id })} className="font-mono font-semibold text-sky-700 hover:underline dark:text-sky-300" data-testid={`air-fill-serial-${x.id}`}>{x.serial}</button>{x.asset_number && <span className="ml-1 text-xs text-muted-foreground">#{x.asset_number}</span>}</td>
                        <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${x.issue ? 'bg-red-500/15 text-red-700 dark:text-red-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>{fillLabel(x).toUpperCase()}</span></td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium" data-testid={`air-fill-station-${x.id}`}>{x.station_number ? `Station ${x.station_number}` : '—'}</td>
                        <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">{x.apparatus_name || 'Spare'}</td>
                        <td className="px-3 py-2">{x.by}{x.issue && <div className="text-[11px] font-semibold text-red-600 dark:text-red-400" data-testid={`air-fill-issue-${x.id}`}>Issue: {x.issue_note || 'noted during fill'}</div>}{x.note && <div className="text-[11px] text-muted-foreground">{x.note}</div>}</td>
                        <td className="px-2 py-2 text-right"><button type="button" onClick={() => setToDelete(x)} className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600" title="Delete this entry" data-testid={`air-fill-delete-${x.id}`}><Trash2 className="h-4 w-4" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {pages > 1 && <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground" data-testid="air-fill-pager">
                  <Button variant="ghost" size="sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })} data-testid="air-fill-prev"><ChevronLeft className="h-4 w-4" /> Newer</Button>
                  <span>Page {f.page} of {pages}</span>
                  <Button variant="ghost" size="sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })} data-testid="air-fill-next">Older <ChevronRight className="h-4 w-4" /></Button>
                </div>}
              </div>
              <aside className="rounded-xl border bg-card p-3" data-testid="air-fill-by-cylinder">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Fills per cylinder</div>
                <ul className="divide-y text-sm">
                  {data.by_cylinder.map(c => (
                    <li key={c.cylinder_id}><button type="button" onClick={() => set({ cylinder_id: c.cylinder_id })} className={`flex w-full items-center justify-between py-1.5 text-left hover:text-sky-700 dark:hover:text-sky-300 ${c.cylinder_id === f.cylinder_id ? 'font-bold text-sky-700 dark:text-sky-300' : ''}`} data-testid={`air-fill-cyl-${c.cylinder_id}`}>
                      <span className="font-mono">{c.serial}</span><span className="text-xs text-muted-foreground">{c.fills} fill{c.fills === 1 ? '' : 's'} · last {c.last?.date}</span></button></li>
                  ))}
                </ul>
              </aside>
            </div>
          )}
        </>)}
        <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
          <AlertDialogContent data-testid="air-fill-delete-dialog">
            <AlertDialogHeader><AlertDialogTitle>Delete this fill entry?</AlertDialogTitle>
              <AlertDialogDescription>{toDelete && <>Cylinder <b>SN {toDelete.serial}</b> · {toDelete.date} {toDelete.time} · {fillLabel(toDelete)} · by {toDelete.by}. This removes it from the 5-year log and the cylinder's last-fill record. It cannot be undone.</>}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel data-testid="air-fill-delete-cancel">Keep it</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-red-600 text-white hover:bg-red-700" data-testid="air-fill-delete-confirm">Delete entry</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </div>
  );
}
