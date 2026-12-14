import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const FIRE = '#ef4444', EMS = '#38bdf8';
const tip = { contentStyle: { background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }, labelStyle: { color: 'hsl(var(--foreground))' } };
const axis = { stroke: 'hsl(var(--muted-foreground))', fontSize: 11, tickLine: false, axisLine: false };

export const Panel = ({ title, hint, children, className = '', testId, action }) => (
  <section className={`dash-rise rounded-2xl border bg-card/60 p-5 backdrop-blur-sm ${className}`} data-testid={testId}>
    <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-heading text-lg font-bold uppercase tracking-wider">{title}</h3>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>{action}</div>
    {children}
  </section>
);

// Fire and EMS hours by month, this year against last year
export const HoursTrend = ({ data, year }) => (
  <div className="h-64" data-testid="dash-trend-chart">
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
        <defs><linearGradient id="gFire" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={FIRE} stopOpacity={0.45} /><stop offset="100%" stopColor={FIRE} stopOpacity={0} /></linearGradient>
          <linearGradient id="gEms" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={EMS} stopOpacity={0.4} /><stop offset="100%" stopColor={EMS} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
        <XAxis dataKey="month" {...axis} /><YAxis {...axis} />
        <Tooltip {...tip} />
        <Legend wrapperStyle={{ fontSize: 12 }} itemSorter={(i) => ['fire', 'ems', 'last_fire', 'last_ems'].indexOf(i.dataKey)} />
        <Area type="monotone" dataKey="fire" name={`Fire ${year}`} stroke={FIRE} strokeWidth={2} fill="url(#gFire)" />
        <Area type="monotone" dataKey="ems" name={`EMS ${year}`} stroke={EMS} strokeWidth={2} fill="url(#gEms)" />
        <Line type="monotone" dataKey="last_fire" name={`Fire ${year - 1}`} stroke={FIRE} strokeOpacity={0.45} strokeDasharray="4 4" dot={false} />
        <Line type="monotone" dataKey="last_ems" name={`EMS ${year - 1}`} stroke={EMS} strokeOpacity={0.45} strokeDasharray="4 4" dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  </div>
);

// Average hours per member by station or shift
export const CompareBars = ({ rows, testId }) => (
  !rows.length ? <p className="py-8 text-center text-xs text-muted-foreground">No data yet</p> :
  <div style={{ height: Math.max(140, rows.length * 38) }} data-testid={testId}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
        <XAxis type="number" {...axis} /><YAxis type="category" dataKey="name" width={90} {...axis} />
        <Tooltip {...tip} formatter={(v, n, p) => [`${v} h avg (${p.payload.members} members)`, 'Per member']} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
        <Bar dataKey="avg_hours" fill={FIRE} radius={[0, 6, 6, 0]} barSize={18} />
      </BarChart>
    </ResponsiveContainer>
  </div>
);

// Ring gauge for one ISO category
export const Ring = ({ pct, label, sub, testId }) => {
  const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct));
  const color = v >= 80 ? '#10b981' : v >= 50 ? '#f59e0b' : FIRE;
  return (
    <div className="flex flex-col items-center text-center" data-testid={testId}>
      <svg width="88" height="88" viewBox="0 0 88 88" className="-rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth="8" />
        <circle cx="44" cy="44" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1)' }} />
      </svg>
      <p className="-mt-[58px] mb-[30px] font-heading text-xl font-bold tabular-nums">{v}%</p>
      <p className="mt-1 text-xs font-medium leading-tight">{label}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
};
