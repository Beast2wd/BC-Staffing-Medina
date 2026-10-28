import { useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { useAuth } from '../../context/AuthContext';
import { fmtDate } from './RequestBits';

export const balanceLabel = (b) => b === 0 ? 'Even' : b > 0 ? `Owed ${b} shift${b === 1 ? '' : 's'}` : `Owes ${-b} shift${b === -1 ? '' : 's'}`;
export const balanceClass = (b) => b === 0 ? 'text-muted-foreground' : b > 0 ? 'text-emerald-400' : 'text-amber-400';

// Officers: department-wide shift-trade payback ledger (only when the admin setting is on).
export const PaybackTable = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => { api.get('/requests/payback').then(r => setData(r.data)).catch(() => setData({ enabled: false, members: [] })); }, [api]);
  if (!data?.enabled) return null;
  return (
    <Card data-testid="payback-table">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><Scale className="h-5 w-5 text-violet-400" /> Trade payback tally</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">From approved trades: shifts a coworker covered for the member vs shifts the member covered. "Owes" means they still have shifts to work back.</p>
        {data.members.length === 0 && <p className="text-sm text-muted-foreground" data-testid="payback-empty">No approved trades yet.</p>}
        {data.members.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="py-1">Member</th><th className="py-1 text-right">Covered for them</th><th className="py-1 text-right">They covered</th><th className="py-1 text-right">Balance</th></tr></thead>
            <tbody className="divide-y divide-border/60">{data.members.map(m => <tr key={m.personnel_id} data-testid={`payback-row-${m.personnel_id}`}><td className="py-1.5 font-medium">{m.name}</td><td className="py-1.5 text-right tabular-nums">{m.covered_for_me}</td><td className="py-1.5 text-right tabular-nums">{m.i_covered}</td><td className={`py-1.5 text-right font-semibold ${balanceClass(m.balance)}`}>{balanceLabel(m.balance)}</td></tr>)}</tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
};

// Member profile: own tally with history.
export const PaybackCard = ({ payback }) => {
  if (!payback) return null;
  return (
    <div data-testid="profile-payback">
      <div className="grid grid-cols-3 gap-2">
        {[['Covered for me', payback.covered_for_me], ['I covered', payback.i_covered]].map(([l, v]) => <div key={l} className="rounded-xl border border-border bg-background/60 p-3"><p className="font-heading text-3xl tabular-nums">{v}</p><p className="text-[11px] uppercase tracking-wide text-muted-foreground">{l}</p></div>)}
        <div className="rounded-xl border border-border bg-background/60 p-3"><p className={`font-heading text-xl ${balanceClass(payback.balance)}`} data-testid="profile-payback-balance">{balanceLabel(payback.balance)}</p><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Balance</p></div>
      </div>
      {payback.history?.length > 0 && <ul className="mt-3 divide-y divide-border/60 text-sm">{payback.history.slice(0, 8).map((h, i) => <li key={i} className="flex justify-between py-1.5"><span>{fmtDate(h.date)}</span><span className="text-muted-foreground">{h.kind === 'i_covered' ? `I covered ${h.other}` : `${h.other} covered me`}</span></li>)}</ul>}
    </div>
  );
};
