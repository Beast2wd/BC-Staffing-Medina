import { useEffect, useState, useCallback, Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { toast } from 'sonner';
import { CalendarRange, ChevronDown, ChevronRight, Download, AlertTriangle, ArrowRightLeft, Clock } from 'lucide-react';

const HORIZONS = [[14, '2 weeks'], [30, '30 days'], [60, '60 days'], [90, '90 days']];
const fmt = (s) => { const [y, m, d] = s.split('-'); return `${m}/${d}`; };
const cellCls = (b) => !b || !b.minimum ? 'text-muted-foreground' : b.projected < b.minimum ? 'bg-red-500/15 text-red-500' : b.projected === b.minimum ? 'bg-amber-500/10 text-amber-500' : 'bg-emerald-500/10 text-emerald-500';

export const TourProjectionsPage = () => {
  const { api } = useAuth();
  const { selectedDate, setSelectedBattalion, setSelectedDate } = useStaffing();
  const navigate = useNavigate();
  const [start, setStart] = useState(selectedDate);
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState({});

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/staffing/tour-projections', { params: { start_date: start, days } });
      setData(res.data);
    } catch (e) {
      toast.error('Failed to load projections');
    } finally {
      setLoading(false);
    }
  }, [api, start, days]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const openDay = (date, battalionId) => { setSelectedDate(date); if (battalionId) setSelectedBattalion(battalionId); navigate('/officer/apparatus', { state: { from: { path: '/deputy-chief/tour-projections', label: 'Tour Projections' } } }); };

  const exportCSV = () => {
    if (!data) return;
    const rows = [['Tour', 'Shift', 'Day', 'Date', ...data.battalions.map(b => `${b.name} projected`), ...data.battalions.map(b => `${b.name} minimum`), 'Dept projected', 'Dept minimum', 'Short']];
    data.tours.forEach(t => t.days.forEach((d, i) => rows.push([`${fmt(t.start_date)}–${fmt(t.end_date)}`, t.shift, i + 1, d.date, ...data.battalions.map(b => d.battalions[b.id]?.projected ?? ''), ...data.battalions.map(b => d.battalions[b.id]?.minimum ?? ''), d.totals.projected, d.totals.minimum, d.totals.short_total])));
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `tour-projections-${data.start_date}-${days}d.csv`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-background" data-testid="tour-projections-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold flex items-center gap-2"><CalendarRange className="h-7 w-7" /> Tour Projections</h1>
            <p className="text-muted-foreground mt-1">Projected manpower vs minimum for each upcoming 48-hour tour, by battalion</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="w-36 h-9 text-xs" data-testid="proj-start-date" />
            <div className="flex rounded-md border overflow-hidden">
              {HORIZONS.map(([n, label]) => (
                <button key={n} type="button" onClick={() => setDays(n)} className={`h-9 px-3 text-xs ${days === n ? 'bg-muted font-semibold' : ''} border-l first:border-l-0`} data-testid={`proj-horizon-${n}`}>{label}</button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={exportCSV} disabled={!data} data-testid="proj-export-btn"><Download className="h-4 w-4 mr-1" /> CSV</Button>
          </div>
        </div>

        {data?.worst_tours?.length > 0 && (
          <Card className="mb-6 border-red-500/40" data-testid="proj-worst-tours">
            <CardHeader className="pb-2"><CardTitle className="text-base font-heading uppercase flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-red-500" /> Shortest tours in this window</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {data.worst_tours.map(t => (
                <button key={t.start_date} type="button" onClick={() => openDay(t.start_date)} className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-left hover:bg-red-500/20" data-testid={`proj-worst-${t.start_date}`}>
                  <span className="flex items-center gap-2 text-sm font-medium"><Badge className={`text-[10px] ${shiftBadgeClass(t.shift)}`}>{t.shift}</Badge> {fmt(t.start_date)}–{fmt(t.end_date)}</span>
                  <span className="block text-xs text-red-500">{t.short} short · {t.below} station{t.below === 1 ? '' : 's'} below</span>
                </button>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="font-heading uppercase">Upcoming Tours</CardTitle>
            <CardDescription>Each cell shows projected / minimum for the worst of the two tour days. Tap a tour to see both days and every station; tap a cell to open that battalion's Apparatus Assignments on that date.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {loading ? <p className="text-muted-foreground">Calculating…</p> : (
              <Table data-testid="proj-table">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8"></TableHead>
                    <TableHead>Tour</TableHead>
                    <TableHead>Shift</TableHead>
                    {data.battalions.map(b => <TableHead key={b.id} className="text-center">{b.name}</TableHead>)}
                    <TableHead className="text-center">Department</TableHead>
                    <TableHead className="text-center">Short</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.tours.map(t => {
                    const isOpen = !!open[t.start_date];
                    const worstDay = t.days.reduce((a, b) => (b.totals.short_total > a.totals.short_total ? b : a), t.days[0]);
                    return (
                      <Fragment key={t.start_date}>
                        <TableRow className="cursor-pointer" onClick={() => setOpen(prev => ({ ...prev, [t.start_date]: !isOpen }))} data-testid={`proj-tour-${t.start_date}`}>
                          <TableCell className="pr-0">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</TableCell>
                          <TableCell className="font-medium whitespace-nowrap">{fmt(t.start_date)} – {fmt(t.end_date)}</TableCell>
                          <TableCell><Badge className={`text-[10px] ${shiftBadgeClass(t.shift)}`}>{t.shift} Shift</Badge></TableCell>
                          {data.battalions.map(b => {
                            const cell = worstDay.battalions[b.id];
                            return (
                              <TableCell key={b.id} className="text-center">
                                <button type="button" onClick={(e) => { e.stopPropagation(); openDay(worstDay.date, b.id); }} title="Open this battalion's Apparatus Assignments on the shortest day" className={`inline-block rounded px-2 py-0.5 text-sm font-semibold hover:ring-2 hover:ring-teal-500/60 ${cellCls(cell)}`} data-testid={`proj-cell-${t.start_date}-${b.id}`}>
                                  {cell ? `${cell.projected} / ${cell.minimum || '—'}` : '—'}
                                </button>
                                {cell?.below > 0 && <span className="block text-[10px] text-red-500">{cell.below} sta below</span>}
                              </TableCell>
                            );
                          })}
                          <TableCell className="text-center font-semibold">{worstDay.totals.projected} / {worstDay.totals.minimum}</TableCell>
                          <TableCell className={`text-center font-bold ${t.worst_short ? 'text-red-500' : 'text-emerald-500'}`}>{t.worst_short}</TableCell>
                        </TableRow>
                        {isOpen && t.days.map((d, i) => (
                          <TableRow key={d.date} className="bg-muted/30 hover:bg-muted/30" data-testid={`proj-day-${d.date}`}>
                            <TableCell></TableCell>
                            <TableCell colSpan={2} className="text-xs">
                              <span className="font-medium">Day {i + 1} · {fmt(d.date)}</span>
                              <Button variant="link" size="sm" className="h-auto p-0 ml-2 text-xs" onClick={() => openDay(d.date)}><ArrowRightLeft className="h-3 w-3 mr-1" />Open</Button>
                            </TableCell>
                            {data.battalions.map(b => {
                              const cell = d.battalions[b.id];
                              return (
                                <TableCell key={b.id} className="text-xs align-top">
                                  {cell ? (
                                    <div className="flex flex-wrap justify-center gap-1">
                                      {cell.stations.map(s => (
                                        <span key={s.id} title={s.leave_names?.length ? `On leave: ${s.leave_names.join(', ')}` : undefined} className={`rounded border px-1.5 py-0.5 whitespace-nowrap ${s.status === 'below' ? 'border-red-500/50 text-red-500 bg-red-500/10' : s.status === 'at' ? 'border-amber-500/50 text-amber-500' : s.status === 'above' ? 'border-emerald-500/40 text-emerald-500' : 'border-border text-muted-foreground'}`}>
                                          Sta {s.station_number} <strong>{s.projected}/{s.minimum || '—'}</strong>{s.leave_names?.length ? <span className="text-muted-foreground"> · {s.leave_names.length}L</span> : null}
                                        </span>
                                      ))}
                                    </div>
                                  ) : '—'}
                                </TableCell>
                              );
                            })}
                            <TableCell className="text-center text-xs">{d.totals.projected} / {d.totals.minimum}</TableCell>
                            <TableCell className={`text-center text-xs font-semibold ${d.totals.short_total ? 'text-red-500' : ''}`}>{d.totals.short_total}</TableCell>
                          </TableRow>
                        ))}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1"><Clock className="h-3 w-3" /> Projection = regular crew on that shift − leave on the books − detailed out + detailed in + assigned overtime. Future OT and fill-ins only count once they are entered.</p>
      </main>
    </div>
  );
};
