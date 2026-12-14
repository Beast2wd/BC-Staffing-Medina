import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { useAuth } from '../../../context/AuthContext';
import { CompareBars, HoursTrend, Panel } from './Charts';
import { ActivityPanel, ExpiringPanel, IsoPanel, KpiStrip } from './Panels';
import { TcfpPanel } from './TcfpPanel';

// Training dashboard: department view for officers (if allowed), personal view for everyone
export const TrainingDashboard = ({ year, tick }) => {
  const { api } = useAuth();
  const [scope, setScope] = useState(null);
  const [d, setD] = useState(null);
  useEffect(() => {
    setD(null);
    api.get('/training/dashboard', { params: { year, ...(scope === 'me' ? { scope: 'me' } : {}) } }).then(r => setD(r.data)).catch(() => setD({ error: true }));
  }, [api, year, scope, tick]);

  if (!d) return <div className="grid gap-3 md:grid-cols-3">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted/40" />)}</div>;
  if (d.error) return <p className="text-sm text-red-400" data-testid="dash-error">Couldn't load the dashboard.</p>;
  if (d.empty) return <p className="text-sm text-muted-foreground" data-testid="dash-empty">Your login isn't linked to a personnel record, so there's no personal dashboard.</p>;
  const personal = d.scope === 'me';

  return (
    <div className="space-y-4" data-testid="training-dashboard">
      {d.can_department && <div className="flex gap-1 rounded-full border p-1 w-fit">{[['department', 'Department'], ['me', 'My dashboard']].map(([k, l]) => (
        <Button key={k} size="sm" variant={(scope || 'department') === k ? 'default' : 'ghost'} className="h-8 rounded-full px-4" onClick={() => setScope(k)} data-testid={`dash-scope-${k}`}>{l}</Button>))}</div>}
      <KpiStrip d={d} personal={personal} />
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3"><IsoPanel d={d} personal={personal} /></div>
        <div className="xl:col-span-2"><ExpiringPanel d={d} showName={!personal} /></div>
      </div>
      <Panel title="Hours trend" hint={`Fire and EMS hours by month, ${year} against ${year - 1}`} testId="dash-trend"><HoursTrend data={d.monthly} year={year} /></Panel>
      <div className={`grid gap-4 ${personal ? '' : 'lg:grid-cols-2'}`}>
        {!personal && <Panel title="Station and shift" hint="Average hours per member" testId="dash-compare">
          <div className="grid gap-6 sm:grid-cols-2"><div><p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">By station</p><CompareBars rows={d.stations} testId="dash-stations" /></div>
            <div><p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">By shift</p><CompareBars rows={d.shifts} testId="dash-shifts" /></div></div></Panel>}
        <ActivityPanel d={d} />
      </div>
      <TcfpPanel d={d} personal={personal} />
    </div>
  );
};
