import { useEffect, useState } from 'react';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Link } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { ClipboardCheck, AlertTriangle, CheckCircle2, Clock, ChevronRight, Loader2, Wrench, History, CalendarClock, Users, BarChart3, Pill, Lock, ShieldCheck, FileText } from 'lucide-react';
import { ScbaBottle } from '../../components/icons/ScbaBottle';
import { useFeatures, featureForPath } from '../../context/FeaturesContext';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { ShiftTabs, ShiftSummary, RecurringStrip, tourStart } from './truckCheckHeader';
import { AirFillDialog } from './AirFillDialog';

const tourDays = (iso, n) => { const f = (d) => d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }); const a = new Date(iso + 'T12:00:00Z'); const b = new Date(a); b.setUTCDate(b.getUTCDate() + n - 1); return `${f(a)}–${f(b)}`; };

export const rigPath = (stationId, name) => `/personnel/truck-checks/${encodeURIComponent(stationId)}/${encodeURIComponent(name)}`;

const DueChip = ({ label, d, testId }) => {
  if (!d) return null;
  const map = { due: 'bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/40', partial: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40', done: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/40', asneeded: 'bg-muted text-muted-foreground' };
  const Icon = d.state === 'done' ? CheckCircle2 : Clock;
  const text = d.state === 'done' ? 'done' : d.state === 'partial' ? `${d.done_count}/${d.total}` : 'due';
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${map[d.state] || map.asneeded}`} data-testid={testId}><Icon className="h-3 w-3" />{label} {text}</span>;
};

// Every station carries its own medical equipment supply — shown beside the station's apparatus, driven by the stations list so new stations get one automatically
const StationSupplyCard = ({ station, sup }) => {
  const bad = (sup?.out || 0) + (sup?.low || 0);
  const narc = sup?.narcotic;
  return (
    <div className={`rounded-xl border transition-colors ${bad ? 'border-orange-500/50 bg-orange-500/5' : 'border-teal-500/40 bg-teal-500/5'}`} data-testid={`station-supply-card-${station.station_number}`}>
      <Link to={`/personnel/ems-supply?view=stations&station=${station.id}`} className="group block p-4 hover:bg-muted/30" data-testid={`station-supply-link-${station.station_number}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><div className="flex items-center gap-2 font-heading text-base font-bold uppercase tracking-wider"><img src="/bc-shield-red.png" alt="" className="h-5 w-5 shrink-0" data-testid={`station-supply-logo-${station.station_number}`} /> Station EMS Supply</div><div className="text-xs text-muted-foreground">Medical equipment &amp; supplies kept at Station {station.station_number}</div></div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full border px-2 py-0.5" data-testid={`station-supply-items-${station.station_number}`}>{sup ? `${sup.items} item${sup.items === 1 ? '' : 's'} stocked` : 'Loading…'}</span>
          {sup?.out > 0 && <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-bold text-red-600 dark:text-red-400">{sup.out} out</span>}
          {sup?.low > 0 && <span className="rounded-full bg-orange-500/15 px-2 py-0.5 font-bold text-orange-600 dark:text-orange-400">{sup.low} low</span>}
          {sup?.open_requests > 0 && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-bold text-sky-700 dark:text-sky-300">{sup.open_requests} request{sup.open_requests === 1 ? '' : 's'} open</span>}
          {sup && sup.items === 0 && !bad && <span className="text-muted-foreground">nothing issued yet — tap to stock</span>}
        </div>
      </Link>
      {narc?.enabled && <Link to={`/personnel/truck-checks/station/${station.id}/supply`} className={`flex items-center gap-2 border-t px-4 py-2 text-xs font-semibold hover:bg-muted/30 ${narc.due ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`} data-testid={`station-supply-custody-${station.station_number}`}>
        <Lock className="h-3.5 w-3.5" /> Controlled substance safe · {narc.due ? 'count & signature due' : `✓ signed · ${narc.covered_by?.oncoming_name}`}<ChevronRight className="ml-auto h-3.5 w-3.5" />
      </Link>}
    </div>
  );
};

const RigCard = ({ station, rig }) => (
  <Link to={rigPath(station.id, rig.apparatus_name)} className="group block rounded-xl border bg-card p-4 transition-colors hover:border-red-500/50 hover:bg-muted/30" data-testid={`rig-card-${station.station_number}-${rig.apparatus_name.replace(/\s+/g, '-')}`}>
    <div className="flex items-start justify-between gap-2">
      <div>
        <div className="font-heading text-lg font-bold uppercase tracking-wide">{rig.apparatus_name}</div>
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{rig.type}</div>
      </div>
      {rig.alerts > 0
        ? <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white" data-testid={`rig-alerts-${station.station_number}-${rig.apparatus_name.replace(/\s+/g, '-')}`}><AlertTriangle className="h-3 w-3" /> {rig.alerts}</span>
        : <ChevronRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
    </div>
    <div className="mt-3 flex flex-wrap gap-1.5">
      {rig.configured ? (<>
        <DueChip label="Shift" d={rig.due.shift} testId={`rig-due-shift-${station.station_number}-${rig.apparatus_name.replace(/\s+/g, '-')}`} />
        <DueChip label="Weekly" d={rig.due.weekly} />
        <DueChip label="Monthly" d={rig.due.monthly} />
        {rig.expiring > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-400" data-testid={`rig-expiring-${station.station_number}-${rig.apparatus_name.replace(/\s+/g, '-')}`}><CalendarClock className="h-3 w-3" /> {rig.expiring} expiring</span>}
      </>) : <span className="text-xs text-muted-foreground">No checklist yet — tap to set up</span>}
    </div>
    {rig.contributors?.length > 0 && <div className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground" data-testid={`rig-contributors-${station.station_number}-${rig.apparatus_name.replace(/\s+/g, '-')}`}><Users className="h-3 w-3" /> Started by <b className="text-foreground">{rig.contributors[0]}</b>{rig.contributors.length > 1 && <> · with {rig.contributors.slice(1).join(', ')}</>}</div>}
    {rig.last_check && <div className="mt-2 text-[11px] text-muted-foreground">Last: {rig.last_check.date} · {rig.last_check.by}{rig.last_check.fail_count ? ` · ${rig.last_check.fail_count} issue${rig.last_check.fail_count > 1 ? 's' : ''}` : ''}</div>}
  </Link>
);

export default function TruckChecksPage() {
  const { api } = useAuth();
  const { has } = useFeatures();
  const on = (path) => has(featureForPath(path));
  const { selectedDate: globalDate } = useStaffing();
  const [selectedDate, setSelectedDate] = useState(globalDate);   // local view date — never moves the Daily Worksheet
  const [data, setData] = useState(null);
  const [supply, setSupply] = useState({});
  useEffect(() => { api.get('/ems-supply/stations').then(r => setSupply(Object.fromEntries(r.data.stations.map(x => [x.station_id, x])))).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [stationFilter, setStationFilter] = useState(() => sessionStorage.getItem('tc_station') || '');
  // admin setting: open on the member's assigned station (default) or all stations; the picker choice only lasts for this tab
  const defaultStation = data ? ((data.config?.default_station || 'mine') === 'mine' && data.my_station_id ? data.my_station_id : '__all__') : '__all__';
  const [seeding, setSeeding] = useState(false);
  const [showFill, setShowFill] = useState(false);
  const load = () => api.get('/truck-checks/overview', { params: { date: selectedDate } }).then(r => setData(r.data)).catch(e => toast.error(e.response?.data?.detail || 'Could not load apparatus checks'));
  useEffect(() => { load(); }, [selectedDate]); // eslint-disable-line react-hooks/exhaustive-deps
  // tour mode: checks happen on day 1 only, so always land on the tour's first day
  useEffect(() => { if (data?.config?.shift_cadence === 'tour') { const t = tourStart(selectedDate); if (t !== selectedDate) setSelectedDate(t); } }, [data, selectedDate]); // eslint-disable-line react-hooks/exhaustive-deps
  const seed = async () => {
    setSeeding(true);
    try { const r = await api.post('/truck-checks/seed'); toast.success(`Starter checklists added to ${r.data.seeded.length} rig${r.data.seeded.length === 1 ? '' : 's'}`); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not seed templates'); } finally { setSeeding(false); }
  };
  const unconfigured = data?.stations.some(s => s.rigs.some(r => !r.configured));
  const totalAlerts = data?.stations.reduce((n, s) => n + s.rigs.reduce((m, r) => m + r.alerts, 0), 0) || 0;
  const dueCount = data?.stations.reduce((n, s) => n + s.rigs.filter(r => r.due.shift?.state === 'due').length, 0) || 0;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6" data-testid="truck-checks-page">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-bold uppercase tracking-wider flex items-center gap-2"><ClipboardCheck className="h-7 w-7 text-red-500" /> Apparatus Checks</h1>
            <p className="mt-1 text-sm text-muted-foreground">{formatDisplayDateWithDay(selectedDate)}{data && <> · <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${shiftBadgeClass(data.shift)}`}>{data.shift} Shift</span> · shift checks {data.config.shift_cadence === 'tour' ? 'on Day 1 of each tour' : 'every shift day'}{data.config.shift_cadence === 'tour' && data.tour_length > 1 && <> · covers {tourDays(selectedDate, data.tour_length)}</>}</>}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm sm:gap-3">
            <span className="sr-only" data-testid="truck-checks-due-count">{dueCount} due</span><span className="sr-only" data-testid="truck-checks-alert-count">{totalAlerts} open issues</span>
            <Button size="sm" variant="outline" className="border-sky-500/50 text-sky-700 dark:text-sky-300" onClick={() => setShowFill(true)} data-testid="truck-checks-air-fill"><ScbaBottle className="mr-1 h-4 w-4" /> Air fill</Button>
            {data?.is_admin && <Button asChild size="sm" variant="outline"><Link to="/personnel/truck-checks/air-fills" data-testid="truck-checks-air-fill-log-link"><ScbaBottle className="mr-1 h-4 w-4" /><FileText className="mr-1 h-4 w-4" /> Air Fill Log</Link></Button>}
            {data?.is_admin && <Button asChild size="sm" variant="outline"><Link to="/personnel/truck-checks/test-log" data-testid="truck-checks-test-log-link"><ClipboardCheck className="mr-1 h-4 w-4" /> Test Record</Link></Button>}
            {data?.is_admin && data?.config?.narcotic_enabled && <Button asChild size="sm" variant="outline" className="border-purple-500/50"><Link to="/personnel/truck-checks/narcotics" data-testid="truck-checks-narcotic-log-link"><Lock className="mr-1 h-4 w-4" /> Custody Log</Link></Button>}
            {data?.is_admin && data?.config?.narcotic_enabled && <Button asChild size="sm" variant="outline" className="border-purple-500/50"><Link to="/personnel/controlled" data-testid="truck-checks-cs-compliance-link"><ShieldCheck className="mr-1 h-4 w-4" /> DEA Compliance</Link></Button>}
            {on('/personnel/ems-supply') && <Button asChild size="sm" variant="outline" className="border-red-500/40 text-red-700 dark:text-red-300"><Link to="/personnel/ems-supply" data-testid="truck-checks-ems-supply-link"><Pill className="mr-1 h-4 w-4" /> EMS Supply Board</Link></Button>}
            <Button asChild size="sm" variant="outline"><Link to="/personnel/truck-checks/report" data-testid="truck-checks-report-link"><BarChart3 className="mr-1 h-4 w-4" /> Shift comparison</Link></Button>
            <Button asChild size="sm" variant="outline"><Link to="/personnel/truck-checks/history" data-testid="truck-checks-history-link"><History className="mr-1 h-4 w-4" /> History &amp; reports</Link></Button>
            {data?.is_admin && unconfigured && data.can_seed && <Button size="sm" variant="outline" onClick={seed} disabled={seeding} data-testid="truck-checks-seed"> {seeding ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}Add starter checklists</Button>}
          </div>
        </div>
        <ShiftTabs data={data} selectedDate={selectedDate} onPickDate={setSelectedDate} />
        {data && <div className="flex flex-wrap items-center gap-2" data-testid="station-picker">
          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Station</Label>
          <Select value={(() => { const sid = stationFilter || defaultStation; return sid === '__all__' || data.stations.some(s => s.id === sid) ? sid : '__all__'; })()} onValueChange={(v) => { setStationFilter(v); sessionStorage.setItem('tc_station', v); }}>
            <SelectTrigger className="h-9 w-56" data-testid="station-select"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="__all__">All stations</SelectItem>{data.stations.map(st => <SelectItem key={st.id} value={st.id}>Station {st.station_number}{st.id === data.my_station_id ? ' · mine' : ''}</SelectItem>)}</SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">{(() => { const sid = stationFilter || defaultStation; const st = data.stations.find(s => s.id === sid); if (sid !== '__all__' && !st) return `${data.stations.reduce((a, s) => a + s.rigs.length, 0)} units`; return st ? `${st.rigs.length} unit${st.rigs.length === 1 ? '' : 's'}` : `${data.stations.reduce((a, s) => a + s.rigs.length, 0)} units`; })()}</span>
        </div>}
        <ShiftSummary data={data} />
        <RecurringStrip api={api} data={data} reload={load} />
        {!data && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>}
        {data?.stations.filter(st => { const sid = stationFilter || defaultStation; return sid === '__all__' || !data.stations.some(s => s.id === sid) || st.id === sid; }).map(st => (
          <section key={st.id} data-testid={`truck-checks-station-${st.station_number}`}>
            <div className="mb-2 flex items-center gap-3">
              <h2 className="font-heading text-lg font-bold uppercase tracking-wider">Station {st.station_number}</h2>
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">{st.rigs.length} rig{st.rigs.length === 1 ? '' : 's'}</span>
            </div>
            {st.rigs.length === 0 ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Card><CardContent className="py-4 text-sm text-muted-foreground">No apparatus assigned to this station.</CardContent></Card><StationSupplyCard station={st} sup={supply[st.id]} /></div>
              : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{st.rigs.map(r => <RigCard key={r.apparatus_name} station={st} rig={r} />)}<StationSupplyCard station={st} sup={supply[st.id]} /></div>}
          </section>
        ))}
      </main>
      <AirFillDialog api={api} open={showFill} onClose={() => setShowFill(false)} rig={null} onDone={load} />
    </div>
  );
}
