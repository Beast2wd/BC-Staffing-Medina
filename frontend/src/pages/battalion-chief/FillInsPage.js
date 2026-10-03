import { useState, useEffect, useCallback } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { FillInDialog } from '../../components/fillin/FillInDialog';
import { toast } from 'sonner';
import { Plus, Trash2, Download, ArrowRight, Home, Repeat, MoveRight, XCircle } from 'lucide-react';

const MOVE_ICONS = { fill_in: MoveRight, reroute: Repeat, return: Home, cancelled: XCircle };
const MOVE_LABELS = { fill_in: 'Fill-in', reroute: 'Re-routed', return: 'Returned home', cancelled: 'Removed' };
const MOVE_COLORS = { fill_in: 'bg-teal-500', reroute: 'bg-amber-500', return: 'bg-blue-500', cancelled: 'bg-red-500' };

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().split('T')[0]; };
const daysAhead = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().split('T')[0]; };

export const FillInsPage = () => {
  const { api, canEdit } = useAuth();
  const { stations, fetchStations, selectedDate } = useStaffing();
  const [allStations, setAllStations] = useState([]);
  const [fillIns, setFillIns] = useState([]);
  const [movements, setMovements] = useState([]);
  const [range, setRange] = useState({ start_date: daysAgo(30), end_date: daysAhead(30) });
  const [dialog, setDialog] = useState({ open: false, preset: null });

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
    const rows = [['Personnel', 'From Station', 'To Station', 'Scope', 'Start', 'End', 'Reason', 'Notes', 'Assigned By']];
    fillIns.forEach(f => rows.push([f.personnel_name, stationLabel(f.from_station_id), stationLabel(f.to_station_id), f.scope.replace('_', ' '), f.start_date, f.end_date, f.reason, f.notes, f.created_by]));
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `fill-ins-${range.start_date}-to-${range.end_date}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const inCount = fillIns.filter(f => f.scope === 'in_battalion').length;

  // Home → each hop of a re-routed detail, in order (e.g. Sta 10 → Sta 15 → Sta 12)
  const chainFor = (f) => {
    const hops = movements
      .filter(m => m.chain_id === (f.chain_id || f.id) && (m.action === 'fill_in' || m.action === 'reroute'))
      .sort((a, b) => a.at.localeCompare(b.at))
      .map(m => m.to_station_id);
    const path = hops.length ? hops : [f.to_station_id];
    const returned = movements.some(m => m.chain_id === (f.chain_id || f.id) && m.action === 'return');
    return { path: [f.from_station_id, ...path], returned, current: f.to_station_id };
  };
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };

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
            <Button variant="outline" onClick={exportCSV} disabled={fillIns.length === 0} data-testid="fillins-export-btn"><Download className="h-4 w-4 mr-2" /> Export CSV</Button>
            {canEdit && (
              <Button onClick={() => setDialog({ open: true, preset: { date: selectedDate } })} data-testid="fillins-add-btn"><Plus className="h-4 w-4 mr-2" /> Move Personnel</Button>
            )}
          </div>
        </div>

        <Card className="mb-6">
          <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div><Label>Start Date</Label><Input type="date" value={range.start_date} onChange={(e) => setRange({ ...range, start_date: e.target.value })} data-testid="fillins-start-date" /></div>
            <div><Label>End Date</Label><Input type="date" value={range.end_date} onChange={(e) => setRange({ ...range, end_date: e.target.value })} data-testid="fillins-end-date" /></div>
            <div className="md:col-span-2 flex gap-6 text-sm">
              <div><p className="text-2xl font-bold" data-testid="fillins-total">{fillIns.length}</p><p className="text-muted-foreground">Total</p></div>
              <div><p className="text-2xl font-bold text-blue-500">{inCount}</p><p className="text-muted-foreground">In Battalion</p></div>
              <div><p className="text-2xl font-bold text-purple-500">{fillIns.length - inCount}</p><p className="text-muted-foreground">Out of Battalion</p></div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="font-heading uppercase">Fill-In Records</CardTitle><CardDescription>Newest first</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Move</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead>By</TableHead>
                  {canEdit && <TableHead className="w-16"></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {fillIns.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">No fill-ins in this range</TableCell></TableRow>
                ) : fillIns.map(f => (
                  <TableRow key={f.id} data-testid={`fillin-row-${f.id}`}>
                    <TableCell className="font-medium">{f.personnel_name}</TableCell>
                    <TableCell>
                      {(() => { const c = chainFor(f); return (
                        <span className="flex items-center gap-1 flex-wrap" data-testid={`fillin-chain-${f.id}`}>
                          {c.path.map((id, i) => (
                            <span key={`${id}-${i}`} className="flex items-center gap-1">
                              {i > 0 && <ArrowRight className="h-3 w-3" />}
                              <span className={id === c.current && i > 0 ? 'font-bold' : (i > 0 ? 'text-muted-foreground' : '')}>{stationLabel(id)}</span>
                            </span>
                          ))}
                          {c.returned && <Badge variant="outline" className="ml-1 text-[10px] border-blue-500 text-blue-600 dark:text-blue-400"><Home className="h-3 w-3 mr-1" />Returned</Badge>}
                        </span>
                      ); })()}
                    </TableCell>
                    <TableCell><Badge className={f.scope === 'in_battalion' ? 'bg-blue-500' : 'bg-purple-500'}>{f.scope === 'in_battalion' ? 'In Battalion' : 'Out of Battalion'}</Badge></TableCell>
                    <TableCell>{f.start_date === f.end_date ? f.start_date : `${f.start_date} → ${f.end_date}`}</TableCell>
                    <TableCell>{f.reason}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">{f.notes || '-'}</TableCell>
                    <TableCell className="text-xs">{f.created_by}</TableCell>
                    {canEdit && (
                      <TableCell>
                        <Button variant="ghost" size="sm" className="text-red-500 h-8 w-8 p-0" onClick={() => handleDelete(f)} data-testid={`fillin-delete-${f.id}`}><Trash2 className="h-4 w-4" /></Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="mt-6" data-testid="fillin-movement-log">
          <CardHeader><CardTitle className="font-heading uppercase">Movement Log</CardTitle><CardDescription>Every fill-in, re-route and return in this range, newest first</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Move</TableHead>
                  <TableHead>Effective</TableHead>
                  <TableHead>Reason / Notes</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No movements in this range</TableCell></TableRow>
                ) : [...movements].reverse().map(m => {
                  const Icon = MOVE_ICONS[m.action] || MoveRight;
                  return (
                    <TableRow key={m.id} data-testid={`movement-row-${m.id}`}>
                      <TableCell className="text-xs whitespace-nowrap">{fmtTime(m.at)}</TableCell>
                      <TableCell className="font-medium">{m.personnel_name}</TableCell>
                      <TableCell><Badge className={MOVE_COLORS[m.action] || ''}><Icon className="h-3 w-3 mr-1" />{MOVE_LABELS[m.action] || m.action}</Badge></TableCell>
                      <TableCell><span className="flex items-center gap-1">{stationLabel(m.from_station_id)} <ArrowRight className="h-3 w-3" /> <strong>{stationLabel(m.to_station_id)}</strong></span></TableCell>
                      <TableCell>{m.date}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[240px] truncate">{[m.reason, m.notes].filter(Boolean).join(' · ') || '-'}</TableCell>
                      <TableCell className="text-xs">{m.performed_by}</TableCell>
                    </TableRow>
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
