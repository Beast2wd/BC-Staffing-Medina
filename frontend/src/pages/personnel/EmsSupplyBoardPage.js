import { useEffect, useMemo, useState, useRef } from 'react';
import { PhoneStickySearch } from '../../components/ui/phone-sticky-search';
import { Link } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { RecordCard, DesktopOnly, PhoneOnly } from '../../components/ui/record-card';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Pill, Plus, Upload, Download, Loader2, Search, Pencil, Trash2, History, ShieldCheck, Sparkles, ClipboardCheck, ArrowUpDown, Truck, Inbox, Warehouse, SlidersHorizontal, Eye } from 'lucide-react';
import { ItemDialog, AdjustDialog, ImportDialog, LogDialog, levelClass, expiryText } from './emsSupplyParts';
import { IssueDialog, RequestDialog, RequestsPanel, StationsPanel } from './emsSupplyStations';
import { ParTemplateDialog } from './emsParTemplate';
import { AccessLogPanel } from './emsAccessLog';

const ALL = '__all__';
const FILTERS = [['all', 'All'], ['attention', 'Needs attention'], ['expired', 'Expired'], ['30', '≤ 30 days'], ['60', '≤ 60 days'], ['90', '≤ 90 days'], ['low', 'Below par'], ['controlled', 'Controlled']];

const Stat = ({ label, value, tone, active, onClick, testId }) => (
  <button type="button" onClick={onClick} className={`rounded-xl border px-3 py-2 text-left transition-colors ${active ? 'border-sky-500 bg-sky-500/10' : 'hover:bg-muted/50'}`} data-testid={testId}>
    <div className={`font-heading text-2xl font-bold leading-none ${tone}`}>{value}</div><div className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
  </button>
);

// Department-wide Central EMS Supply & Expiration Board
export default function EmsSupplyBoardPage() {
  const searchAnchor = useRef(null);
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(ALL);
  const [filter, setFilter] = useState('attention');
  const [dlg, setDlg] = useState(null); // { type: 'item'|'adjust'|'import'|'log'|'clog', item }
  const [busy, setBusy] = useState(false);
  const qs = new URLSearchParams(window.location.search);
  const [view, setView] = useState(['board', 'stations', 'requests'].includes(qs.get('view')) ? qs.get('view') : 'board'); // board | stations | requests
  const initialStation = qs.get('station') || null;
  const [stations, setStations] = useState([]);
  const [tick, setTick] = useState(0);
  const [locked, setLocked] = useState(false);
  const load = () => { setTick(n => n + 1); api.get('/ems-supply/stations').then(r => setStations(r.data.stations)).catch(() => {}); return api.get('/ems-supply/board').then(r => { setData(r.data); setLocked(false); }).catch(e => { if (e.response?.status === 403) { setLocked(true); setView(v => v === 'board' || v === 'requests' ? 'stations' : v); return; } toast.error(e.response?.data?.detail || 'Could not load the supply board'); }); };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => {
    if (!data) return [];
    const f = q.trim().toLowerCase();
    return data.items.filter(i => (cat === ALL || i.category === cat) && (!f || i.name.toLowerCase().includes(f) || (i.lot_number || '').toLowerCase().includes(f) || (i.control_number || '').toLowerCase().includes(f) || (i.location || '').toLowerCase().includes(f)))
      .filter(i => filter === 'all' ? true : filter === 'attention' ? (i.low || ['expired', '30', '60'].includes(i.expiry_level)) : filter === 'low' ? i.low : filter === 'controlled' ? i.controlled : i.expiry_level === filter);
  }, [data, q, cat, filter]);
  const seed = async () => { setBusy(true); try { const r = await api.post('/ems-supply/seed-starter'); toast.success(`Starter catalog loaded — ${r.data.added} items added`); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not load starters'); } finally { setBusy(false); } };
  const del = async (i) => { if (!window.confirm(`Remove "${i.name}" from the board?`)) return; try { await api.delete(`/ems-supply/items/${i.id}`); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not remove'); } };
  const exportCsv = async () => { try { const r = await api.get('/ems-supply/export', { responseType: 'blob' }); const u = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = u; a.download = 'ems-supply-board.csv'; a.click(); URL.revokeObjectURL(u); } catch { toast.error('Export failed'); } };
  const s = data?.summary;
  const edit = data?.can_edit;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="ems-supply-page">
        <PhoneStickySearch value={q} onChange={setQ} placeholder="Search name, lot, location…" count={items.length} anchorRef={searchAnchor} testId="ems-sticky-search" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-3 font-heading text-3xl font-bold uppercase tracking-wider"><img src="/bc-shield-red.png" alt="BC EMS shield" className="h-12 w-12 shrink-0" data-testid="ems-board-logo" /> Central EMS Supply & Expiration Board</h1>
            <p className="mt-1 text-sm text-muted-foreground" data-testid="ems-summary-line">{data ? `${s.total} items · ${s.expired} expired · ${s.d30} within 30 days · ${s.low} below par${edit ? '' : ' · view only — officers and admins update counts'}` : locked ? 'Main supply board is limited to Battalion Chief and above — your station stock is below' : 'Loading…'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/personnel/truck-checks" data-testid="ems-to-checks"><ClipboardCheck className="mr-1 h-4 w-4" /> Apparatus Checks</Link></Button>
            <Button variant="outline" size="sm" onClick={() => setDlg({ type: 'request' })} data-testid="ems-request"><Inbox className="mr-1 h-4 w-4" /> Request supplies</Button>
            {edit && <Button variant="outline" size="sm" className="border-sky-500/50 text-sky-700 dark:text-sky-300" onClick={() => setDlg({ type: 'issue' })} data-testid="ems-issue"><Truck className="mr-1 h-4 w-4" /> Issue to apparatus &amp; station</Button>}
            {edit && <Button variant="outline" size="sm" className="border-teal-500/50 text-teal-700 dark:text-teal-300" onClick={() => setDlg({ type: 'partmpl' })} data-testid="ems-par-template"><SlidersHorizontal className="mr-1 h-4 w-4" /> Station par template</Button>}
            {edit && data?.narcotic_enabled && <Button asChild variant="outline" size="sm" className="border-purple-500/50"><Link to="/personnel/controlled" data-testid="ems-cs-compliance"><ShieldCheck className="mr-1 h-4 w-4" /> DEA compliance</Link></Button>}
            {edit && <Button variant="outline" size="sm" onClick={() => setDlg({ type: 'clog' })} data-testid="ems-controlled-log"><ShieldCheck className="mr-1 h-4 w-4" /> Controlled log</Button>}
            {!locked && <Button variant="outline" size="sm" onClick={exportCsv} data-testid="ems-export"><Download className="mr-1 h-4 w-4" /> CSV</Button>}
            {edit && <Button variant="outline" size="sm" onClick={() => setDlg({ type: 'import' })} data-testid="ems-import"><Upload className="mr-1 h-4 w-4" /> Import CSV</Button>}
            {edit && <Button size="sm" onClick={() => setDlg({ type: 'item' })} data-testid="ems-add"><Plus className="mr-1 h-4 w-4" /> Add item</Button>}
          </div>
        </div>

        <div className="flex max-w-full flex-wrap gap-1 rounded-lg border bg-muted/30 p-1 w-fit" data-testid="ems-views">
          {[['board', 'Supply board', Pill], ['stations', 'Station stock', Warehouse], ['requests', `Requests${data?.open_requests ? ` (${data.open_requests})` : ''}`, Inbox], ['access', 'Access log', Eye]].filter(([k]) => !locked || k === 'stations').map(([k, l, I]) => (
            <button key={k} type="button" onClick={() => setView(k)} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${view === k ? 'bg-background shadow' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`ems-view-${k}`}><I className="h-4 w-4" /> {l}</button>
          ))}
        </div>

        {view === 'stations' && <StationsPanel api={api} canEdit={edit} refreshKey={tick} initialStation={initialStation} onIssue={(sid) => setDlg({ type: 'issue', prefill: { station_id: sid } })} onRequest={(sid) => setDlg({ type: 'request', station: sid })} />}
        {view === 'access' && !locked && <AccessLogPanel api={api} refreshKey={tick} />}
        {view === 'requests' && <RequestsPanel api={api} refreshKey={tick} onChanged={load} onFill={(r) => setDlg({ type: 'issue', prefill: { station_id: r.station_id, lines: r.lines, note: r.note || `Request from Station ${r.station_number}`, request_id: r.id } })} />}

        {view === 'board' && data && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8" data-testid="ems-stats">
            <Stat label="Items" value={s.total} tone="" active={filter === 'all'} onClick={() => setFilter('all')} testId="ems-stat-all" />
            <Stat label="Expired" value={s.expired} tone="text-red-600" active={filter === 'expired'} onClick={() => setFilter('expired')} testId="ems-stat-expired" />
            <Stat label="≤ 30 days" value={s.d30} tone="text-red-500" active={filter === '30'} onClick={() => setFilter('30')} testId="ems-stat-30" />
            <Stat label="≤ 60 days" value={s.d60} tone="text-amber-500" active={filter === '60'} onClick={() => setFilter('60')} testId="ems-stat-60" />
            <Stat label="≤ 90 days" value={s.d90} tone="text-yellow-500" active={filter === '90'} onClick={() => setFilter('90')} testId="ems-stat-90" />
            <Stat label="Below par" value={s.low} tone="text-orange-500" active={filter === 'low'} onClick={() => setFilter('low')} testId="ems-stat-low" />
            <Stat label="Out" value={s.out} tone="text-red-700" active={false} onClick={() => setFilter('low')} testId="ems-stat-out" />
            <Stat label="Controlled" value={s.controlled} tone="text-purple-500" active={filter === 'controlled'} onClick={() => setFilter('controlled')} testId="ems-stat-controlled" />
          </div>
        )}

        {view === 'board' && <div className="flex flex-wrap items-center gap-2" data-testid="ems-filters">
          <div className="relative" ref={searchAnchor}><Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, lot, location…" className="h-9 w-60 pl-8" data-testid="ems-search" /></div>
          <Select value={cat} onValueChange={setCat}><SelectTrigger className="h-9 w-56" data-testid="ems-category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={ALL}>All categories</SelectItem>{data?.categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
          <div className="flex flex-wrap gap-1">{FILTERS.map(([k, l]) => <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full border px-2.5 py-1 text-xs font-medium ${filter === k ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'hover:bg-muted'}`} data-testid={`ems-filter-${k}`}>{l}</button>)}</div>
        </div>}

        {view !== 'board' ? null : !data ? <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div> : data.items.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center" data-testid="ems-empty">
            <Pill className="mx-auto mb-2 h-8 w-8 text-muted-foreground" /><div className="font-heading text-lg font-bold uppercase tracking-wider">Nothing on the board yet</div>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Load the ALS/BLS starter catalog and set your par levels and dates, import a CSV from your current spreadsheet, or add items one at a time.</p>
            {edit && <div className="mt-4 flex flex-wrap justify-center gap-2">{data.is_admin && <Button onClick={seed} disabled={busy} data-testid="ems-seed"><Sparkles className="mr-1 h-4 w-4" /> Load starter catalog</Button>}<Button variant="outline" onClick={() => setDlg({ type: 'import' })}><Upload className="mr-1 h-4 w-4" /> Import CSV</Button><Button variant="outline" onClick={() => setDlg({ type: 'item' })}><Plus className="mr-1 h-4 w-4" /> Add item</Button></div>}
          </div>
        ) : items.length === 0 ? <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="ems-no-match">{filter === 'attention' ? 'Nothing needs attention — no expired, expiring (≤60d) or below-par items.' : 'No items match these filters.'}</div> : (
          <><PhoneOnly testId="ems-cards">
            {items.map(i => (
              <RecordCard key={i.id} testId={`ems-card-${i.id}`} className={i.expiry_level === 'expired' || i.out ? 'border-red-500/40 bg-red-500/5' : ''}
                title={<>{i.name}{i.controlled && <span className="ml-2 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">Controlled</span>}</>} subtitle={i.category}
                badge={<span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${levelClass(i.expiry_level)}`}>{expiryText(i)}</span>}
                lines={[<><span className={`font-mono text-base font-bold ${i.out ? 'text-red-700' : i.low ? 'text-orange-500' : 'text-foreground'}`}>{i.on_hand}</span> / {i.par_level}{i.unit ? ` ${i.unit}` : ''} on hand{i.low && <span className="ml-2 rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-600">{i.out ? 'OUT' : `short ${i.short_by}`}</span>}</>,
                  [i.lot_number && `Lot ${i.lot_number}`, i.controlled && (i.control_number ? `Control # ${i.control_number}` : 'Control # —'), i.location].filter(Boolean).join(' · ') || null, i.notes]}
                actions={(edit || data.is_admin) && <>
                  {edit && <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => setDlg({ type: 'adjust', item: i })} data-testid={`ems-adjust-card-${i.id}`}>Adjust</Button>}
                  {edit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setDlg({ type: 'log', item: i })} title="History" data-testid={`ems-log-card-${i.id}`}><History className="h-4 w-4" /></Button>}
                  {edit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setDlg({ type: 'item', item: i })} title="Edit" data-testid={`ems-edit-card-${i.id}`}><Pencil className="h-4 w-4" /></Button>}
                  {data.is_admin && <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(i)} title="Remove" data-testid={`ems-delete-card-${i.id}`}><Trash2 className="h-4 w-4" /></Button>}
                </>} />
            ))}
          </PhoneOnly>
          <DesktopOnly className="overflow-x-auto rounded-xl border" testId="ems-table">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2">Item</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">On hand / par</th><th className="px-3 py-2">Expiration</th><th className="hidden px-3 py-2 md:table-cell">Lot # · Control # · location</th><th className="px-2 py-2"></th></tr></thead>
              <tbody className="divide-y">
                {items.map(i => (
                  <tr key={i.id} className={`${i.expiry_level === 'expired' || i.out ? 'bg-red-500/5' : ''}`} data-testid={`ems-row-${i.id}`}>
                    <td className="px-3 py-2"><div className="font-medium">{i.name}{i.controlled && <span className="ml-2 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">Controlled</span>}</div>{i.notes && <div className="text-[11px] text-muted-foreground">{i.notes}</div>}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{i.category}</td>
                    <td className="px-3 py-2"><span className={`font-mono text-base font-bold ${i.out ? 'text-red-700' : i.low ? 'text-orange-500' : ''}`} data-testid={`ems-onhand-${i.id}`}>{i.on_hand}</span><span className="text-xs text-muted-foreground"> / {i.par_level}{i.unit ? ` ${i.unit}` : ''}</span>{i.low && <span className="ml-2 rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-600" data-testid={`ems-low-${i.id}`}>{i.out ? 'OUT' : `short ${i.short_by}`}</span>}</td>
                    <td className="px-3 py-2"><span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${levelClass(i.expiry_level)}`} data-testid={`ems-exp-${i.id}`}>{expiryText(i)}</span></td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground md:table-cell">{[i.lot_number && `Lot ${i.lot_number}`, i.controlled && (i.control_number ? `Control # ${i.control_number}` : 'Control # —'), i.location].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      {edit && <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => setDlg({ type: 'adjust', item: i })} data-testid={`ems-adjust-${i.id}`}><ArrowUpDown className="mr-1 h-3.5 w-3.5" /> Count</Button>}
                      {edit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setDlg({ type: 'log', item: i })} title="History" data-testid={`ems-history-${i.id}`}><History className="h-3.5 w-3.5" /></Button>}
                      {edit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setDlg({ type: 'item', item: i })} title="Edit" data-testid={`ems-edit-${i.id}`}><Pencil className="h-3.5 w-3.5" /></Button>}
                      {data.is_admin && <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(i)} title="Remove" data-testid={`ems-delete-${i.id}`}><Trash2 className="h-3.5 w-3.5" /></Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DesktopOnly></>
        )}
        {view === 'board' && data && data.items.length > 0 && data.is_admin && <div className="text-right"><Button variant="ghost" size="sm" onClick={seed} disabled={busy} className="text-xs text-muted-foreground" data-testid="ems-seed-more"><Sparkles className="mr-1 h-3.5 w-3.5" /> Add missing starter items</Button></div>}

        <ItemDialog api={api} open={dlg?.type === 'item'} item={dlg?.item} categories={data?.categories || []} onClose={() => setDlg(null)} onSaved={load} />
        <AdjustDialog api={api} open={dlg?.type === 'adjust'} item={dlg?.item} onClose={() => setDlg(null)} onSaved={load} />
        <ImportDialog api={api} open={dlg?.type === 'import'} onClose={() => setDlg(null)} onSaved={load} />
        <LogDialog api={api} open={dlg?.type === 'log' || dlg?.type === 'clog'} item={dlg?.item} controlledOnly={dlg?.type === 'clog'} onClose={() => setDlg(null)} />
        <ParTemplateDialog api={api} open={dlg?.type === 'partmpl'} onClose={() => setDlg(null)} onSaved={load} />
        <IssueDialog api={api} open={dlg?.type === 'issue'} items={data?.items || []} stations={stations} prefill={dlg?.prefill} onClose={() => setDlg(null)} onDone={load} />
        <RequestDialog api={api} open={dlg?.type === 'request'} items={data?.items || []} stations={stations} defaultStation={dlg?.station} onClose={() => setDlg(null)} onDone={load} />
      </main>
    </div>
  );
}
