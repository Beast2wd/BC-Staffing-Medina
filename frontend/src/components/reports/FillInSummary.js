import { Badge } from '../ui/badge';
import { ArrowRight, Home } from 'lucide-react';

const Stat = ({ label, value, cls = '' }) => (
  <div className="p-3 border rounded-lg text-center bg-teal-500/5 border-teal-500/20">
    <p className={`text-2xl font-bold ${cls}`}>{value || 0}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </div>
);

const Section = ({ title, children }) => (
  <div className="break-inside-avoid">
    <h4 className="font-semibold text-sm uppercase tracking-wider mb-2">{title}</h4>
    {children}
  </div>
);

const thCls = 'text-left p-2 font-semibold';
const numCls = 'text-right p-2';

// Fill-In / Detail summary body shared by the Reports preview.
export const FillInSummary = ({ data }) => {
  if (!data) return null;
  return (
    <div className="space-y-6" data-testid="fillin-summary-report">
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <Stat label="Details" value={data.total_details} cls="text-teal-500" />
        <Stat label="Personnel" value={data.unique_personnel} />
        <Stat label="Fill-In Days" value={data.total_days} />
        <Stat label="Fill-In Hours" value={data.total_hours} cls="text-teal-500" />
        <Stat label="In Battalion" value={data.in_battalion} cls="text-blue-500" />
        <Stat label="Out of Battalion" value={data.out_of_battalion} cls="text-purple-500" />
        <Stat label="Re-routes / Returns" value={`${data.reroutes || 0} / ${data.returns || 0}`} />
      </div>
      <p className="text-xs text-muted-foreground -mt-3">Hours = fill-in days × {data.hours_per_day} h shift. Multi-day details are counted only for the days inside the report period.</p>

      <Section title="By Station">
        <table className="w-full text-sm" data-testid="fillin-by-station">
          <thead><tr className="border-b bg-muted/30">
            <th className={thCls}>Station</th><th className={numCls}>Received</th><th className={numCls}>Hours In</th><th className={numCls}>Sent Out</th><th className={numCls}>Hours Out</th><th className={numCls}>Net Hours</th>
          </tr></thead>
          <tbody>
            {data.by_station.length === 0 ? <tr><td colSpan={6} className="p-3 text-center text-muted-foreground">No fill-ins in this period</td></tr> :
              data.by_station.map(s => {
                const net = s.received_hours - s.sent_hours;
                return (
                  <tr key={s.station} className="border-b">
                    <td className="p-2 font-medium">{s.station}</td>
                    <td className={numCls}>{s.received}</td><td className={numCls}>{s.received_hours}</td>
                    <td className={numCls}>{s.sent}</td><td className={numCls}>{s.sent_hours}</td>
                    <td className={`${numCls} font-semibold ${net > 0 ? 'text-teal-500' : net < 0 ? 'text-orange-500' : ''}`}>{net > 0 ? `+${net}` : net}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </Section>

      <Section title="By Reason">
        <table className="w-full text-sm" data-testid="fillin-by-reason">
          <thead><tr className="border-b bg-muted/30">
            <th className={thCls}>Reason</th><th className={numCls}>Details</th><th className={numCls}>In Batt.</th><th className={numCls}>Out of Batt.</th><th className={numCls}>Days</th><th className={numCls}>Hours</th>
          </tr></thead>
          <tbody>
            {data.by_reason.map(r => (
              <tr key={r.reason} className="border-b">
                <td className="p-2 font-medium">{r.reason}</td>
                <td className={numCls}>{r.count}</td><td className={numCls}>{r.in_battalion}</td><td className={numCls}>{r.out_of_battalion}</td><td className={numCls}>{r.days}</td><td className={`${numCls} font-semibold`}>{r.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="By Personnel">
        <table className="w-full text-sm" data-testid="fillin-by-personnel">
          <thead><tr className="border-b bg-muted/30">
            <th className={thCls}>Name</th><th className={thCls}>Home</th><th className={thCls}>Filled In At</th><th className={numCls}>Details</th><th className={numCls}>Days</th><th className={numCls}>Hours</th>
          </tr></thead>
          <tbody>
            {data.by_personnel.map(p => (
              <tr key={p.personnel_id} className="border-b">
                <td className="p-2 font-medium">{p.name}</td><td className="p-2">{p.home_station}</td><td className="p-2 text-muted-foreground">{p.stations.join(', ')}</td>
                <td className={numCls}>{p.details}</td><td className={numCls}>{p.days}</td><td className={`${numCls} font-semibold`}>{p.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Detail Records">
        <table className="w-full text-sm" data-testid="fillin-records-table">
          <thead><tr className="border-b bg-muted/30">
            <th className={thCls}>Dates</th><th className={thCls}>Personnel</th><th className={thCls}>Move</th><th className={thCls}>Scope</th><th className={thCls}>Reason</th><th className={numCls}>Days</th><th className={numCls}>Hours</th><th className={thCls}>By</th>
          </tr></thead>
          <tbody>
            {data.records.map(r => (
              <tr key={r.id} className="border-b">
                <td className="p-2 whitespace-nowrap">{r.start_date === r.end_date ? r.start_date : `${r.start_date} → ${r.end_date}`}</td>
                <td className="p-2 font-medium">{r.personnel_name}</td>
                <td className="p-2"><span className="inline-flex items-center gap-1 flex-wrap">{r.from_station}{r.previous_station && <><ArrowRight className="h-3 w-3" /><span className="text-muted-foreground">{r.previous_station}</span></>}<ArrowRight className="h-3 w-3" /><strong>{r.to_station}</strong>{r.returned_early && <Home className="h-3 w-3 text-blue-500 ml-1" />}</span></td>
                <td className="p-2"><Badge className={`text-[10px] ${r.scope === 'in_battalion' ? 'bg-blue-500' : 'bg-purple-500'}`}>{r.scope === 'in_battalion' ? 'In' : 'Out'}</Badge></td>
                <td className="p-2">{r.reason}{r.notes && <span className="block text-xs text-muted-foreground">{r.notes}</span>}</td>
                <td className={numCls}>{r.days}</td><td className={numCls}>{r.hours}</td>
                <td className="p-2 text-xs text-muted-foreground">{r.created_by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
};
