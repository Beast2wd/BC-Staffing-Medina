import { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Eye } from 'lucide-react';
import { shiftBadgeClass } from '../../utils/shiftSchedule';

const ANY = '__any__';
const OPEN = new Set(['opened', 'export']);

export const AccessLogPanel = ({ api, refreshKey }) => {
  const [rank, setRank] = useState('');
  const [shift, setShift] = useState('');
  const [action, setAction] = useState('');
  const [d, setD] = useState(null);

  useEffect(() => {
    api.get('/ems-supply/access-log', { params: { rank: rank || undefined, shift: shift || undefined, action: action || undefined } }).then(r => setD(r.data)).catch(() => setD({ entries: [], ranks: [], shifts: [], actions: [] }));
  }, [api, rank, shift, action, refreshKey]);

  const Pick = ({ label, value, onChange, items, all, testid }) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Select value={value || ANY} onValueChange={v => onChange(v === ANY ? '' : v)}>
        <SelectTrigger className="h-9 w-40" data-testid={testid}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{all}</SelectItem>
          {items.map(i => <SelectItem key={i.key ?? i} value={i.key ?? i}>{i.label ?? (label === 'Shift' ? `${i} Shift` : i)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  const rows = d?.entries || [];
  return (
    <div className="space-y-3" data-testid="ems-access-log">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <Pick label="Rank" value={rank} onChange={setRank} items={d?.ranks || []} all="All ranks" testid="ems-access-rank" />
        <Pick label="Shift" value={shift} onChange={setShift} items={d?.shifts || []} all="All shifts" testid="ems-access-shift" />
        <Pick label="Activity" value={action} onChange={setAction} items={d?.actions || []} all="Opened + changes" testid="ems-access-action" />
        {(rank || shift || action) && <Button size="sm" variant="ghost" onClick={() => { setRank(''); setShift(''); setAction(''); }} data-testid="ems-access-clear">Clear</Button>}
        <span className="ml-auto text-xs text-muted-foreground" data-testid="ems-access-count">{d ? `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}` : 'Loading…'}</span>
      </div>
      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground" data-testid="ems-access-empty"><Eye className="mx-auto mb-2 h-8 w-8 opacity-40" />No board activity matches these filters.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-left uppercase tracking-wider text-[10px]">
              <tr><th className="px-2 py-2">When</th><th className="px-2 py-2">Who</th><th className="px-2 py-2">Rank</th><th className="px-2 py-2">Shift</th><th className="px-2 py-2">On duty</th><th className="px-2 py-2">Activity</th><th className="px-2 py-2">Detail</th></tr>
            </thead>
            <tbody>
              {rows.map(e => (
                <tr key={e.id} className="border-t align-top" data-testid={`ems-access-row-${e.id}`}>
                  <td className="whitespace-nowrap px-2 py-1.5 font-mono">{e.date} {e.time}</td>
                  <td className="px-2 py-1.5 font-semibold">{e.name}</td>
                  <td className="px-2 py-1.5">{e.rank || '—'}</td>
                  <td className="px-2 py-1.5">{e.shift ? <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${shiftBadgeClass(e.shift)}`}>{e.shift}</span> : '—'}</td>
                  <td className="px-2 py-1.5">{e.duty_shift ? <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${shiftBadgeClass(e.duty_shift)}`}>{e.duty_shift}</span> : '—'}</td>
                  <td className={`px-2 py-1.5 ${OPEN.has(e.action) ? 'text-muted-foreground' : 'font-semibold text-red-600'}`}>{e.label}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{e.detail || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
