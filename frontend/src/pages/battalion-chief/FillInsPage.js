import { useState, useEffect, useCallback, Fragment } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { FillInDialog } from '../../components/fillin/FillInDialog';
import { DateRangePicker } from '../../components/fillin/DateRangePicker';
import { toast } from 'sonner';
import { getDateInTimezone, getBrowserTimezone } from '../../utils/timezoneUtils';
import { Plus, Trash2, Download, ArrowRight, Home, Repeat, MoveRight, XCircle, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';

const MOVE_ICONS = { fill_in: MoveRight, reroute: Repeat, return: Home, cancelled: XCircle };
const MOVE_LABELS = { fill_in: 'Fill-in', reroute: 'Re-routed', return: 'Returned home', cancelled: 'Removed' };
const MOVE_COLORS = { fill_in: 'text-teal-600 dark:text-teal-400', reroute: 'text-amber-600 dark:text-amber-400', return: 'text-blue-600 dark:text-blue-400', cancelled: 'text-red-500' };

const deptTz = () => (localStorage.getItem('use_browser_timezone') === 'true' ? getBrowserTimezone() : (localStorage.getItem('tenant_timezone') || getBrowserTimezone()));
const localDate = (offset = 0) => getDateInTimezone(deptTz(), new Date(Date.now() + offset * 86400000));
const DEFAULT_RANGE = () => ({ start_date: localDate(0), end_date: localDate(1) });
const fmtTime = (iso) => { try { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };

export const FillInsPage = () => {
  const { api, canEdit } = useAuth();
  const { stations, fetchStations, selectedDate } = useStaffing();
  const [allStations, setAllStations] = useState([]);
  const [fillIns, setFillIns] = useState([]);
  const [movements, setMovements] = useState([]);
  const [range, setRange] = useState(DEFAULT_RANGE);
  const isDefaultRange = range.start_date === localDate(0) && range.end_date === localDate(1);
  const [dialog, setDialog] = useState({ open: false, preset: null });
  const [expanded, setExpanded] = useState({});

  const fetchFillIns = useCallback(async () => {
    try {
      const [res, mv] = await Promise.all([api.get('/fill-ins', { params: range }), api.get('/fill-ins/movements', { params: range })]);
      setFillIns(res.data);
      setMovements(mv.data);
    } catch (error) {
      toast.error('Failed to load fill-ins');
    }
  }, [api, range]);

  useEffect(() => { fetchFillIns(); }, [fetchFillIns]);
  useEffect(() => { fetchStations(); api.get('/stations').then(r => setAllStations(r.data)).catch(() => {}); }, [api, fetchStations]);

  const stationLabel = (id) => { const s = allStations.find(x => x.id === id) || stations.find(x => x.id === id); return s ? `Sta ${s.station_number}` : id; };

  // One row per detail (chain): home → every hop in order, newest detail first.
  // Details whose records are gone (returned same day / removed) are rebuilt from the movement log so history is never lost.
  const stationOf = (id) => allStations.find(x => x.id === id) || stations.find(x => x.id === id);
  const groups = {};
  fillIns.forEach(f => { const k = f.chain_id || f.id; (groups[k] = groups[k] || { key: k, hops: [], moves: [] }).hops.push(f); });
  movements.forEach(m => { const k = m.chain_id || m.fill_in_id; (groups[k] = groups[k] || { key: k, hops: [], moves: [] }).moves.push(m); });
  const chains = Object.values(groups).map(c => {
    c.hops.sort((a, b) => a.start_date.localeCompare(b.start_date));
    c.moves.sort((a, b) => a.at.localeCompare(b.at));
    const steps = c.moves.filter(m => m.action === 'fill_in' || m.action === 'reroute');
    const home = c.hops[0]?.from_station_id || c.moves[0]?.home_station_id;
    const lastTo = steps.length ? steps[steps.length - 1].to_station_id : c.hops[c.hops.length - 1]?.to_station_id;
    const path = [home, ...(steps.length ? steps.map(m => m.to_station_id) : c.hops.map(h => h.to_station_id))];
    const scope = c.hops.length ? c.hops[c.hops.length - 1].scope : (!lastTo || stationOf(home)?.battalion_id === stationOf(lastTo)?.battalion_id ? 'in_battalion' : 'out_of_battalion');
    const dates = [...c.hops.flatMap(h => [h.start_date, h.end_date]), ...c.moves.map(m => m.date)].sort();
    const lastMove = c.moves[c.moves.length - 1];
    return {
      ...c, path, scope,
      name: c.hops[0]?.personnel_name || c.moves[0]?.personnel_name || '',
      home, start: dates[0], end: dates[dates.length - 1],
      reason: c.hops[c.hops.length - 1]?.reason || steps[steps.length - 1]?.reason || '',
      by: c.hops[0]?.created_by || c.moves[0]?.performed_by || '',
      returned: c.moves.some(m => m.action === 'return'),
      removed: c.hops.length === 0 && lastMove?.action === 'cancelled',
      rerouted: c.hops.length > 1 || steps.some(m => m.action === 'reroute'),
      firstId: c.hops[0]?.id || c.key
    };
  }).sort((a, b) => b.start.localeCompare(a.start) || a.name.localeCompare(b.name));

  const handleDelete = async (f) => {
    if (!window.confirm(`Remove fill-in for ${f.personnel_name} (${stationLabel(f.from_station_id)} → ${stationLabel(f.to_station_id)}, ${f.start_date})? Worksheet counts will be recalculated.`)) return;
    try {
      await api.delete(`/fill-ins/${f.id}`);
      toast.success('Fill-in removed');
      fetchFillIns();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to remove fill-in');
    }
  };

  const exportCSV = () => {
    const rows = [['Personnel', 'Home Station', 'Path', 'Scope', 'Start', 'End', 'Returned', 'Reason', 'Notes', 'Assigned By']];
    chains.forEach(c => rows.push([c.name, stationLabel(c.home), c.path.map(stationLabel).join(' > '), c.scope.replace('_', ' '), c.start, c.end, c.returned ? 'Yes' : 'No', c.reason, c.hops.map(h => h.notes).filter(Boolean).join(' | '), c.by]));
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `fill-ins-${range.start_date}-to-${range.end_date}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const inCount = chains.filter(c => c.scope === 'in_battalion').length;
  const colCount = canEdit ? 8 : 7;

  return (
    <div className="min-h-screen bg-background" data-testid="fill-ins-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">Fill-Ins / Details</h1>
            <p className="text-muted-foreground mt-1">Personnel temporarily working at a station other than their own</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportCSV} disabled={chains.length === 0} data-testid="fillins-export-btn"><Download className="h-4 w-4 mr-2" /> Export CSV</Button>
            {canEdit && (
              <Button onClick={() => setDialog({ open: true, preset: { date: selectedDate } })} data-testid="fillins-add-btn"><Plus className="h-4 w-4 mr-2" /> Move Personnel</Button>
            )}
          </div>
        </div>

        <Card className="mb-6">
          <CardContent className="pt-6 flex flex-col lg:flex-row lg:items-end gap-6">
            <div className="flex flex-wrap items-center gap-3">
              <DateRangePicker
                value={range}
                onChange={setRange}
                testId="fillins-range"
                presets={[
                  { label: 'Today & tomorrow', range: DEFAULT_RANGE },
                  { label: 'Last 7 days', range: () => ({ start_date: localDate(-6), end_date: localDate(0) }) },
                  { label: 'Last 30 days', range: () => ({ start_date: localDate(-29), end_date: localDate(0) }) },
                  { label: 'This month', range: () => { const d = new Date(); return { start_date: localDate(1 - d.getDate()), end_date: localDate(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate()) }; } },
                ]}
              />
              <Button
                variant={isDefaultRange ? 'ghost' : 'destructive'}
                disabled={isDefaultRange}
                onClick={() => setRange(DEFAULT_RANGE())}
                className="h-10 shrink-0"
                title={isDefaultRange ? 'Showing today and tomorrow' : 'Return to today and tomorrow'}
                data-testid="fillins-today-btn"
              >
                <RotateCcw className="h-4 w-4 mr-2" /> Today
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-4 lg:ml-auto lg:flex lg:gap-10 text-sm lg:text-right">
              <div className="min-w-[5.5rem]"><p className="text-2xl font-bold" data-testid="fillins-total">{chains.length}</p><p className="text-muted-foreground whitespace-nowrap">Details</p></div>
              <div className="min-w-[5.5rem]"><p className="text-2xl font-bold text-blue-500">{inCount}</p><p className="text-muted-foreground whitespace-nowrap">In Battalion</p></div>
              <div className="min-w-[5.5rem]"><p className="text-2xl font-bold text-purple-500">{chains.length - inCount}</p><p className="text-muted-foreground whitespace-nowrap">Out of Battalion</p></div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="font-heading uppercase">Fill-In Records</CardTitle><CardDescription>One row per detail — tap a row to see each timestamped step. Newest first.</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"></TableHead>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Path</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reason</TableHead>
                  {canEdit && <TableHead className="w-16"></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {chains.length === 0 ? (
                  <TableRow><TableCell colSpan={colCount} className="text-center text-muted-foreground py-8">No fill-ins in this range</TableCell></TableRow>
                ) : chains.map(c => {
                  const isOpen = !!expanded[c.key];
                  return (
                    <Fragment key={c.key}>
                      <TableRow className={`cursor-pointer ${c.removed ? 'opacity-60' : ''}`} onClick={() => setExpanded(prev => ({ ...prev, [c.key]: !isOpen }))} data-testid={`fillin-row-${c.firstId}`}>
                        <TableCell className="pr-0">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</TableCell>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>
                          <span className="flex items-center gap-1 flex-wrap" data-testid={`fillin-chain-${c.firstId}`}>
                            {c.path.map((id, i) => (
                              <span key={`${id}-${i}`} className="flex items-center gap-1">
                                {i > 0 && <ArrowRight className="h-3 w-3" />}
                                <span className={i === c.path.length - 1 && i > 0 ? 'font-bold' : (i > 0 ? 'text-muted-foreground' : '')}>{stationLabel(id)}</span>
                              </span>
                            ))}
                            {c.returned && <Home className="h-3.5 w-3.5 ml-1 text-blue-500" title="Returned home" />}
                          </span>
                        </TableCell>
                        <TableCell><Badge className={c.scope === 'in_battalion' ? 'bg-blue-500' : 'bg-purple-500'}>{c.scope === 'in_battalion' ? 'In Battalion' : 'Out of Battalion'}</Badge></TableCell>
                        <TableCell>{c.start === c.end ? c.start : `${c.start} → ${c.end}`}</TableCell>
                        <TableCell>
                          {c.returned
                            ? <Badge variant="outline" className="border-blue-500 text-blue-600 dark:text-blue-400">Returned</Badge>
                            : c.removed ? <Badge variant="outline" className="border-red-500 text-red-500">Removed</Badge>
                            : c.rerouted ? <Badge variant="outline" className="border-amber-500 text-amber-600 dark:text-amber-400">Re-routed</Badge>
                            : <Badge variant="outline" className="border-teal-500 text-teal-600 dark:text-teal-400">Filling in</Badge>}
                        </TableCell>
                        <TableCell className="text-sm">{c.reason}</TableCell>
                        {canEdit && (
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            {c.hops.length === 1 && (
                              <Button variant="ghost" size="sm" className="text-red-500 h-8 w-8 p-0" onClick={() => handleDelete(c.hops[0])} data-testid={`fillin-delete-${c.hops[0].id}`}><Trash2 className="h-4 w-4" /></Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                      {isOpen && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30" data-testid={`fillin-steps-${c.firstId}`}>
                          <TableCell></TableCell>
                          <TableCell colSpan={colCount - 1} className="py-3">
                            <ol className="space-y-1.5 text-xs">
                              <li className="flex items-center gap-2"><Home className="h-3.5 w-3.5 text-muted-foreground" /><span><span className="font-medium">Initial assignment</span> · {stationLabel(c.home)} (home)</span></li>
                              {c.moves.map(m => {
                                const Icon = MOVE_ICONS[m.action] || MoveRight;
                                const hop = c.hops.find(h => h.id === m.fill_in_id);
                                return (
                                  <li key={m.id} className="flex items-center gap-2" data-testid={`movement-row-${m.id}`}>
                                    <Icon className={`h-3.5 w-3.5 ${MOVE_COLORS[m.action] || ''}`} />
                                    <span className="flex-1">
                                      <span className="font-medium">{MOVE_LABELS[m.action] || m.action}</span> · {stationLabel(m.from_station_id)} → <strong>{stationLabel(m.to_station_id)}</strong>
                                      <span className="text-muted-foreground"> · effective {m.date} · {fmtTime(m.at)}{m.performed_by ? ` · ${m.performed_by}` : ''}{m.reason ? ` · ${m.reason}` : ''}{m.notes ? ` · “${m.notes}”` : ''}</span>
                                    </span>
                                    {canEdit && hop && c.hops.length > 1 && m.action !== 'return' && m.action !== 'cancelled' && (
                                      <Button variant="ghost" size="sm" className="text-red-500 h-6 w-6 p-0" title="Remove this hop" onClick={() => handleDelete(hop)} data-testid={`fillin-delete-${hop.id}`}><Trash2 className="h-3 w-3" /></Button>
                                    )}
                                  </li>
                                );
                              })}
                              {c.moves.length === 0 && c.hops.map(h => (
                                <li key={h.id} className="flex items-center gap-2"><MoveRight className="h-3.5 w-3.5 text-teal-600" /><span><span className="font-medium">Fill-in</span> · {stationLabel(h.from_station_id)} → <strong>{stationLabel(h.to_station_id)}</strong><span className="text-muted-foreground"> · {h.start_date}{h.end_date !== h.start_date ? ` → ${h.end_date}` : ''} · {h.created_by}{h.reason ? ` · ${h.reason}` : ''}</span></span></li>
                              ))}
                            </ol>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <FillInDialog open={dialog.open} onOpenChange={(open) => setDialog(prev => ({ ...prev, open }))} preset={dialog.preset} onSaved={fetchFillIns} />
      </main>
    </div>
  );
};
