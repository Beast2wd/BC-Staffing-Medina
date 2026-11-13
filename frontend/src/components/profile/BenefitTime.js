import { Palmtree, Thermometer, Gift, Shield, Wallet } from 'lucide-react';
import { useFeatures, BANK_FEATURE } from '../../context/FeaturesContext';

const TYPES = [['vacation', 'Vacation', Palmtree, 'text-emerald-400'], ['sick', 'Sick', Thermometer, 'text-amber-400'], ['holiday', 'Holiday', Gift, 'text-sky-400']];

// Benefit time: shift days used / remaining this leave year, plus the running hours balance.
export const BenefitTime = ({ balances }) => {
  const { has, customLeaveTypes } = useFeatures();
  if (!balances) return <p className="text-sm text-muted-foreground" data-testid="profile-no-balances">No personnel record is linked to this login, so benefit time isn't available.</p>;
  return (
    <div className="space-y-3" data-testid="profile-benefit-time">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">Leave year {balances.year} · {balances.year_start} → {balances.year_end}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {TYPES.filter(([k]) => has(BANK_FEATURE[k])).map(([k, label, Icon, color]) => {
          const b = balances[k]; const pct = b.annual ? Math.min(100, Math.round((b.used / b.annual) * 100)) : 0;
          return (
            <div key={k} className="rounded-xl border border-border bg-background/60 p-4" data-testid={`benefit-${k}`}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-heading uppercase tracking-wide"><Icon className={`h-4 w-4 ${color}`} />{label}</span>
                <span className="text-xs text-muted-foreground">{b.used} of {b.annual} shifts used</span>
              </div>
              <p className="mt-2 font-heading text-4xl tabular-nums" data-testid={`benefit-${k}-remaining`}>{b.remaining}<span className="ml-1 text-sm font-normal text-muted-foreground">shifts left</span></p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${k === 'vacation' ? 'bg-emerald-500' : k === 'sick' ? 'bg-amber-500' : 'bg-sky-500'}`} style={{ width: `${pct}%` }} /></div>
              <p className="mt-2 text-xs text-muted-foreground tabular-nums">Hours balance <b className={b.hours_balance < 0 ? 'text-red-400' : 'text-foreground'}>{Number(b.hours_balance || 0).toFixed(1)}</b>{b.annual_hours ? ` · ${b.annual_hours} hrs / yr` : ''}</p>
            </div>
          );
        })}
        {customLeaveTypes.map(c => {
          const b = balances[c.key] || { hours_balance: c.annual_hours, annual_hours: c.annual_hours };
          return (
            <div key={c.key} className="rounded-xl border border-border bg-background/60 p-4" data-testid={`benefit-${c.key}`}>
              <span className="inline-flex items-center gap-1.5 font-heading uppercase tracking-wide"><Wallet className="h-4 w-4 text-fuchsia-400" />{c.label}</span>
              <p className="mt-2 font-heading text-4xl tabular-nums" data-testid={`benefit-${c.key}-remaining`}>{Number(b.hours_balance || 0).toFixed(1)}<span className="ml-1 text-sm font-normal text-muted-foreground">hrs left</span></p>
              <p className="mt-2 text-xs text-muted-foreground tabular-nums">{c.annual_hours ? `${c.annual_hours} hrs / yr` : 'Department bank'}{c.allow_negative ? ' · may go negative' : ''}</p>
            </div>
          );
        })}
      </div>
      {balances.military && <MilitaryCounter m={balances.military} />}
    </div>
  );
};

// Military members: 15 paid military days per fiscal year (Oct 1 – Sep 30), resets automatically each FY.
export const MilitaryCounter = ({ m, compact = false }) => {
  if (!m) return null;
  const pct = Math.min(100, Math.round(((m.used + m.pending) / m.allowance) * 100));
  if (compact) return <span className="text-xs text-muted-foreground tabular-nums" data-testid="military-counter-compact">{m.fy_label}: {m.used} used{m.pending ? ` + ${m.pending} pending` : ''} · <b className={m.remaining === 0 ? 'text-red-400' : 'text-foreground'}>{m.remaining} of {m.allowance}</b> military days left</span>;
  return (
    <div className="rounded-xl border border-border bg-background/60 p-4" data-testid="benefit-military">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-heading uppercase tracking-wide"><Shield className="h-4 w-4 text-indigo-400" />Military</span>
        <span className="text-xs text-muted-foreground">{m.used} of {m.allowance} days used{m.pending ? ` · ${m.pending} pending` : ''}</span>
      </div>
      <p className="mt-2 font-heading text-4xl tabular-nums" data-testid="benefit-military-remaining">{m.remaining}<span className="ml-1 text-sm font-normal text-muted-foreground">paid military days left</span></p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} /></div>
      <p className="mt-2 text-xs text-muted-foreground">{m.fy_label} · {m.fy_start} → {m.fy_end} · resets Oct 1</p>
    </div>
  );
};
