import { useMemo, useState } from 'react';
import { Input } from '../ui/input';
import { Search } from 'lucide-react';

const pct = (h, t) => Math.min(100, Math.round(((h || 0) / t) * 100));

// Department ISO roster: every member's hours this year against their targets
export const DepartmentTable = ({ members, categories, onPick }) => {
  const [q, setQ] = useState('');
  const shown = useMemo(() => members.filter(m => !q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())), [members, q]);
  const isoCats = Object.keys(categories).filter(k => categories[k].iso_hours);
  const met = members.filter(m => m.targets_count && m.targets_met === m.targets_count).length;
  return (
    <div className="space-y-3" data-testid="training-department">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground"><span className="font-semibold text-foreground" data-testid="dept-met-count">{met}</span> of {members.length} members have met every ISO target this year.</p>
        <div className="relative w-full sm:w-64"><Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search member" className="h-9 pl-8" data-testid="dept-search" /></div>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground"><tr>
            <th className="p-2 text-left">Member</th>{isoCats.map(k => <th key={k} className="p-2 text-right whitespace-nowrap">{categories[k].label.split(' (')[0].replace(' training', '')}</th>)}<th className="p-2 text-right">EMS CE</th><th className="p-2 text-right">Total</th></tr></thead>
          <tbody className="divide-y">
            {shown.map(m => (
              <tr key={m.personnel_id} className="cursor-pointer hover:bg-muted/30" onClick={() => onPick(m)} data-testid={`dept-row-${m.personnel_id}`}>
                <td className="p-2"><p className="font-medium">{m.name}</p><p className="text-xs text-muted-foreground">{[m.rank, m.shift && `${m.shift} Shift`].filter(Boolean).join(' · ')}</p></td>
                {isoCats.map(k => <td key={k} className="p-2 text-right tabular-nums">{m.targets[k] ? <span className={pct(m.hours[k], m.targets[k]) >= 100 ? 'text-emerald-400' : pct(m.hours[k], m.targets[k]) < 50 ? 'text-amber-400' : ''}>{m.hours[k] || 0}<span className="text-muted-foreground">/{m.targets[k]}</span></span> : <span className="text-muted-foreground">—</span>}</td>)}
                <td className="p-2 text-right tabular-nums">{m.ems_total}</td><td className="p-2 text-right font-semibold tabular-nums">{m.total}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
