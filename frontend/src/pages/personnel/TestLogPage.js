import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, ClipboardCheck, Printer, Loader2, ChevronLeft, ChevronRight, ShieldAlert, X, Trash2, AlertTriangle } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../components/ui/alert-dialog';
import { openPdf } from './TruckCheckHistoryPage';

const ALL = '__all__';
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const kindLabel = (k) => k === 'flow' ? 'Flow test' : 'Hydro test';
const kindClass = (k) => k === 'flow' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-sky-500/15 text-sky-700 dark:text-sky-300';
const dueClass = (d) => d == null ? 'text-muted-foreground' : d <= 90 ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted-foreground';
const dueText = (x) => x.days == null ? 'no due date' : x.days < 0 ? `overdue ${-x.days}d` : `due ${x.due} · ${x.days}d`;

// Admin only: every flow / hydro test reset, filterable, tap a serial for that unit's history; printable record for ISO / state inspector
export default function TestLogPage() {
  const { api } = useAuth();
  const [sp, setSp] = useSearchParams();
  const f = { kind: sp.get('kind') || '', equip_id: sp.get('equip_id') || '', start: sp.get('start') || isoDaysAgo(365), end: sp.get('end') || new Date().toISOString().slice(0, 10), page: Number(sp.get('page') || 1) };
  const set = (patch) => { const n = new URLSearchParams(sp); Object.entries({ ...patch, page: patch.page ?? 1 }).forEach(([k, v]) => (v === '' || v == null) ? n.delete(k) : n.set(k, String(v))); setSp(n); };
  const [data, setData] = useState(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [reload, setReload] = useState(0);
  const params = { start: f.start, end: f.end, kind: f.kind || undefined, equip_id: f.equip_id || undefined };
  useEffect(() => {
    api.get('/truck-checks/test-log', { params: { ...params, page: f.page } }).then(r => setData(r.data)).catch(e => { if (e.response?.status === 403) setDenied(true); else toast.error(e.response?.data?.detail || 'Could not load the test log'); });
  }, [sp, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async () => {
    const x = toDelete; setToDelete(null);
    try { await api.delete(`/truck-checks/test-log/${x.id}`); toast.success(`Removed ${kindLabel(x.kind).toLowerCase()} entry for ${x.serial}`); setReload(n => n + 1); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not delete the entry'); }
  };
  const unit = data?.equipment.find(e => e.id === f.equip_id);
  const equipment = (data?.equipment || []).filter(e => !f.kind || e.kind === f.kind);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const dueSoon = (data?.equipment || []).filter(e => e.status === 'in_service' && e.days != null && e.days <= 90);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="test-log-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="test-log-back"><ArrowLeft className="h-4 w-4" /> Apparatus Checks</Link>
        {denied ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-8 text-center" data-testid="test-log-denied"><ShieldAlert className="mx-auto mb-2 h-8 w-8 text-red-500" /><div className="font-heading text-lg font-bold uppercase tracking-wider">Admins only</div><p className="mt-1 text-sm text-muted-foreground">The flow / hydro test record is available to department admins.</p></div>
        ) : (<>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><ClipboardCheck className="h-7 w-7 text-emerald-500" /> SCBA Test Record</h1>
              <p className="mt-1 text-sm text-muted-foreground" data-testid="test-log-summary">{data ? `${data.total} test${data.total === 1 ? '' : 's'} · ${data.by_equipment.length} unit${data.by_equipment.length === 1 ? '' : 's'} in range · flow every ${data.flow_test_months} months · hydro every ${data.hydro_years} years` : 'Loading…'}</p>
            </div>
            <Button onClick={() => openPdf(api, params, `scba-test-record-${f.start}_${f.end}.pdf`, setBusy, '/truck-checks/test-log/pdf')} disabled={busy || !data} data-testid="test-log-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Print record</Button>
          </div>

          <div className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="test-log-filters">
            <div><Label className="text-xs">Test</Label>
              <Select value={f.kind || ALL} onValueChange={(v) => set({ kind: v === ALL ? '' : v, equip_id: '' })}><SelectTrigger className="h-9" data-testid="test-log-filter-kind"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={ALL}>Flow + hydro</SelectItem><SelectItem value="flow">Pack flow tests</SelectItem><SelectItem value="hydro">Cylinder hydro tests</SelectItem></SelectContent></Select></div>
            <div><Label className="text-xs">Unit</Label>
              <Select value={f.equip_id || ALL} onValueChange={(v) => set({ equip_id: v === ALL ? '' : v })}><SelectTrigger className="h-9" data-testid="test-log-filter-unit"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72"><SelectItem value={ALL}>All packs and cylinders</SelectItem>{equipment.map(e => <SelectItem key={e.id} value={e.id}>{e.kind === 'flow' ? 'Pack' : 'Cyl'} {e.serial}{e.asset_number ? ` · #${e.asset_number}` : ''}{e.status !== 'in_service' ? ' · OOS' : ''}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">From</Label><Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} className="h-9" data-testid="test-log-filter-start" /></div>
            <div><Label className="text-xs">To</Label><Input type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} className="h-9" data-testid="test-log-filter-end" /></div>
          </div>

          {unit && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 px-4 py-3 text-sm" data-testid="test-log-unit-card">
              <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${kindClass(unit.kind)}`}>{unit.kind === 'flow' ? 'SCBA pack' : 'Cylinder'}</span>
              <span className="font-mono text-base font-bold">SN {unit.serial}</span>{unit.asset_number && <span className="text-muted-foreground">Asset #{unit.asset_number}</span>}
              <span className="text-xs text-muted-foreground">last test {unit.last || '—'}</span>
              <span className={`text-xs ${dueClass(unit.days)}`} data-testid="test-log-unit-due">{dueText(unit)}</span>
              <Button size="sm" variant="ghost" className="ml-auto h-7 px-2" onClick={() => set({ equip_id: '' })} data-testid="test-log-unit-clear"><X className="mr-1 h-3.5 w-3.5" /> All units</Button>
            </div>
          )}

          {!data ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
            <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
              {data.entries.length === 0 ? (
                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground" data-testid="test-log-empty">No tests logged for these filters. Use “Tested” on a pack or cylinder (inventory, rig seat row) to record one.</div>
              ) : (
                <div className="overflow-hidden rounded-xl border" data-testid="test-log-table">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2">Test date</th><th className="px-3 py-2">Test</th><th className="px-3 py-2">Serial</th><th className="hidden px-3 py-2 md:table-cell">Location</th><th className="px-3 py-2">Next due</th><th className="px-3 py-2">Logged by</th><th className="w-10 px-2 py-2"></th></tr></thead>
                    <tbody className="divide-y">
                      {data.entries.map(x => (
                        <tr key={x.id} className="transition-colors hover:bg-muted/40" data-testid={`test-log-row-${x.id}`}>
                          <td className="whitespace-nowrap px-3 py-2 font-medium">{x.test_date}</td>
                          <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${kindClass(x.kind)}`}>{kindLabel(x.kind)}</span></td>
                          <td className="px-3 py-2"><button type="button" onClick={() => set({ equip_id: x.equip_id })} className="font-mono font-semibold text-emerald-700 hover:underline dark:text-emerald-300" data-testid={`test-log-serial-${x.id}`}>{x.serial}</button>{x.asset_number && <span className="ml-1 text-xs text-muted-foreground">#{x.asset_number}</span>}</td>
                          <td className="hidden px-3 py-2 text-muted-foreground md:table-cell">{[x.station_number ? `Sta ${x.station_number}` : '', x.apparatus_name, x.seat].filter(Boolean).join(' · ') || 'Unassigned'}</td>
                          <td className="whitespace-nowrap px-3 py-2">{x.next_due} <span className="text-[11px] text-muted-foreground">({x.interval})</span></td>
                          <td className="px-3 py-2">{x.by}{x.note && <div className="text-[11px] text-muted-foreground" data-testid={`test-log-note-${x.id}`}>{x.note}</div>}</td>
                          <td className="px-2 py-2 text-right"><button type="button" onClick={() => setToDelete(x)} className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600" title="Delete this entry" data-testid={`test-log-delete-${x.id}`}><Trash2 className="h-4 w-4" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {pages > 1 && <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground" data-testid="test-log-pager">
                    <Button variant="ghost" size="sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })} data-testid="test-log-prev"><ChevronLeft className="h-4 w-4" /> Newer</Button>
                    <span>Page {f.page} of {pages}</span>
                    <Button variant="ghost" size="sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })} data-testid="test-log-next">Older <ChevronRight className="h-4 w-4" /></Button>
                  </div>}
                </div>
              )}
              <aside className="space-y-4">
                {dueSoon.length > 0 && (
                  <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-3" data-testid="test-log-due-soon">
                    <div className="mb-2 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400"><AlertTriangle className="h-3.5 w-3.5" /> Due within 90 days</div>
                    <ul className="divide-y text-sm">{dueSoon.map(e => <li key={e.id} className="flex items-center justify-between py-1.5"><button type="button" onClick={() => set({ equip_id: e.id, kind: e.kind })} className="font-mono hover:underline" data-testid={`test-log-due-${e.id}`}>{e.kind === 'flow' ? 'Pack' : 'Cyl'} {e.serial}</button><span className={`text-xs ${dueClass(e.days)}`}>{e.days < 0 ? `overdue ${-e.days}d` : `${e.days}d`}</span></li>)}</ul>
                  </div>
                )}
                <div className="rounded-xl border bg-card p-3" data-testid="test-log-by-unit">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tests per unit (in range)</div>
                  {data.by_equipment.length === 0 ? <div className="text-xs text-muted-foreground">—</div> : (
                    <ul className="divide-y text-sm">
                      {data.by_equipment.map(b => <li key={b.equip_id}><button type="button" onClick={() => set({ equip_id: b.equip_id })} className={`flex w-full items-center justify-between py-1.5 text-left hover:text-emerald-700 dark:hover:text-emerald-300 ${b.equip_id === f.equip_id ? 'font-bold text-emerald-700 dark:text-emerald-300' : ''}`} data-testid={`test-log-unit-${b.equip_id}`}>
                        <span className="font-mono">{b.kind === 'flow' ? 'Pack' : 'Cyl'} {b.serial}</span><span className="text-xs text-muted-foreground">{b.tests} test{b.tests === 1 ? '' : 's'} · last {b.last}</span></button></li>)}
                    </ul>
                  )}
                </div>
              </aside>
            </div>
          )}
        </>)}
        <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
          <AlertDialogContent data-testid="test-log-delete-dialog">
            <AlertDialogHeader><AlertDialogTitle>Delete this test entry?</AlertDialogTitle>
              <AlertDialogDescription>{toDelete && <><b>{kindLabel(toDelete.kind)}</b> of SN {toDelete.serial} on {toDelete.test_date}, logged by {toDelete.by}. The unit's current due date is not changed. This cannot be undone.</>}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel data-testid="test-log-delete-cancel">Keep it</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-red-600 text-white hover:bg-red-700" data-testid="test-log-delete-confirm">Delete entry</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </div>
  );
}
