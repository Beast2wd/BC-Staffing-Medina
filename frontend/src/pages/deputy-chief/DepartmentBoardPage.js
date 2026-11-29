import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { useWebSocket } from '../../contexts/WebSocketContext';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';
import { addDays } from '../../utils/tourUtils';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, AlertTriangle, Building2, RefreshCw, ArrowRightLeft, Clock, Users } from 'lucide-react';


const Stat = ({ label, value, cls = '', testId }) => (
  <div className="rounded-lg border p-3 min-w-[6rem]">
    <p className={`text-2xl font-bold ${cls}`} data-testid={testId}>{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </div>
);

const StationCell = ({ s, onOpen }) => {
  const cls = s.status === 'below' ? 'border-red-500 bg-red-500/10' : s.status === 'at' ? 'border-amber-500/70 bg-amber-500/5' : s.status === 'above' ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-border bg-muted/30';
  const num = s.status === 'below' ? 'text-red-500' : s.status === 'at' ? 'text-amber-500' : s.status === 'above' ? 'text-emerald-500' : 'text-muted-foreground';
  return (
    <button type="button" onClick={onOpen} className={`rounded-md border p-2 text-left transition-colors hover:brightness-110 ${cls}`} title="Open Apparatus Assignments for this station's battalion" data-testid={`board-station-${s.id}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-heading uppercase text-xs">Sta {s.station_number}</span>
        <span className={`text-sm font-bold ${num}`}>{s.projected}<span className="text-[10px] font-normal text-muted-foreground"> / {s.minimum || '—'}</span></span>
      </div>
      {s.status === 'below' && <p className="text-[11px] text-red-500 font-medium mt-0.5">Short {s.short}</p>}
      <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
        {s.regular} reg{s.leave ? ` · ${s.leave} leave` : ''}{s.fill_in_in ? ` · +${s.fill_in_in} in` : ''}{s.fill_in_out ? ` · −${s.fill_in_out} out` : ''}{s.overtime ? ` · ${s.overtime} OT` : ''}
      </p>
    </button>
  );
};

export const DepartmentBoardPage = () => {
  const { api } = useAuth();
  const { selectedDate, setSelectedDate, setSelectedBattalion, goToToday, isToday } = useStaffing();
  const { addEventListener, isConnected } = useWebSocket();
  const navigate = useNavigate();
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [belowOnly, setBelowOnly] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);

  const fetchBoard = useCallback(async () => {
    try {
      const { data } = await api.get('/staffing/department-board', { params: { date: selectedDate } });
      setBoard(data); setUpdatedAt(new Date());
    } catch (e) {
      toast.error('Failed to load department board');
    } finally {
      setLoading(false);
    }
  }, [api, selectedDate]);

  useEffect(() => { fetchBoard(); }, [fetchBoard]);
  useEffect(() => {
    if (!isConnected) return;
    const offs = ['min_staffing_alert', 'staffing_update', 'apparatus_update'].map(t => addEventListener(t, () => fetchBoard()));
    return () => offs.forEach(off => off && off());
  }, [isConnected, addEventListener, fetchBoard]);

  const openBattalion = (battalionId) => { setSelectedBattalion(battalionId); navigate('/officer/apparatus', { state: { from: { path: '/deputy-chief/all-battalions', label: 'All Battalions' } } }); };
  const battalions = (board?.battalions || []).map(b => ({ ...b, stations: belowOnly ? b.stations.filter(s => s.status === 'below') : b.stations })).filter(b => !belowOnly || b.stations.length);
  const t = board?.totals;

  return (
    <div className="min-h-screen bg-background" data-testid="department-board-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold flex items-center gap-2"><Building2 className="h-7 w-7" /> All Battalions</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-1">
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSelectedDate(addDays(selectedDate, -1))} data-testid="board-prev-day"><ChevronLeft className="h-4 w-4" /></Button>
              <p className="text-muted-foreground">{formatDisplayDateWithDay(selectedDate)}</p>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSelectedDate(addDays(selectedDate, 1))} data-testid="board-next-day"><ChevronRight className="h-4 w-4" /></Button>
              <Input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="w-36 h-7 text-xs" data-testid="board-date-picker" />
              <Button variant={isToday ? 'outline' : 'destructive'} size="sm" className="h-7 text-xs" onClick={goToToday} data-testid="board-today-btn">Today</Button>
              {board && <Badge className={`h-7 text-xs font-semibold ${shiftBadgeClass(board.shift)}`} data-testid="board-shift-badge">{board.shift} Shift</Badge>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant={belowOnly ? 'destructive' : 'outline'} size="sm" onClick={() => setBelowOnly(v => !v)} data-testid="board-below-only"><AlertTriangle className="h-4 w-4 mr-1" /> Below minimum only</Button>
            <Button variant="ghost" size="sm" onClick={fetchBoard} title="Refresh" data-testid="board-refresh"><RefreshCw className="h-4 w-4" /></Button>
          </div>
        </div>

        {t && (
          <div className="flex flex-wrap gap-3 mb-6" data-testid="board-totals">
            <Stat label="Stations below minimum" value={t.below} cls={t.below ? 'text-red-500' : 'text-emerald-500'} testId="board-total-below" />
            <Stat label="Positions short" value={t.short_total} cls={t.short_total ? 'text-red-500' : ''} testId="board-total-short" />
            <Stat label="Projected on duty" value={t.projected} />
            <Stat label="Department minimum" value={t.minimum} />
            <Stat label="Fill-ins active" value={t.fill_ins} cls="text-teal-500" />
            <Stat label="OT assigned" value={t.overtime} cls="text-yellow-500" />
            <div className="ml-auto self-end text-[11px] text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3" /> {updatedAt ? `Updated ${updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · live` : ''}</div>
          </div>
        )}

        {loading ? <p className="text-muted-foreground">Loading…</p> : battalions.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-muted-foreground" data-testid="board-empty">{belowOnly ? 'No stations below minimum — all battalions are covered.' : 'No battalions configured.'}</CardContent></Card>
        ) : (
          <div className="space-y-4">
            {battalions.map(b => (
              <Card key={b.id} className={b.below ? 'border-red-500/50' : ''} data-testid={`board-battalion-${b.id}`}>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="font-heading uppercase text-base flex items-center gap-2">
                        {b.name}
                        {b.below ? <Badge className="bg-red-600">{b.below} below · short {b.short_total}</Badge> : <Badge variant="outline" className="border-emerald-500 text-emerald-500">Covered</Badge>}
                      </CardTitle>
                      <CardDescription className="flex items-center gap-3">
                        {b.chief && <span>BC: {b.chief}</span>}
                        <span className="flex items-center gap-1"><Users className="h-3 w-3" /> {b.projected} / {b.minimum} projected vs minimum</span>
                      </CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => openBattalion(b.id)} data-testid={`board-open-${b.id}`}><ArrowRightLeft className="h-4 w-4 mr-1" /> Open battalion</Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2">
                    {b.stations.map(s => <StationCell key={s.id} s={s} onOpen={() => openBattalion(b.id)} />)}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-6">Projected = regular crew on this shift − leave − detailed out + detailed in + assigned overtime. Red = below minimum, amber = exactly at minimum, green = above.</p>
      </main>
    </div>
  );
};
