import { useState } from 'react';
import { UserX, Plus } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { fmtClock } from './tacticalUtils';

// Members held from entry (rehab) — the server refuses an entry team that names any of them until released.
export const RehabHolds = ({ h, act, closed }) => {
  const holds = (h.rehab_holds || []).filter(r => !r.released_at);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', reason: '' });
  const add = async () => { if (!f.name.trim()) return; if (await act('post', '/hazmat/rehab-hold', f)) { setF({ name: '', reason: '' }); setAdding(false); } };
  if (!holds.length && closed) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/20 px-2 py-1.5 text-xs" data-testid="hz-rehab-holds">
      <UserX className="h-3.5 w-3.5 text-red-300" /><span className="font-heading uppercase tracking-wide text-red-200">Held from entry</span>
      {holds.length === 0 && <span className="text-muted-foreground">none</span>}
      {holds.map(r => (
        <span key={r.id} className="inline-flex items-center gap-1 rounded bg-red-900/60 px-1.5 py-0.5 text-red-100" data-testid={`hz-hold-${r.id}`}>
          <b>{r.name}</b>{r.reason ? ` — ${r.reason}` : ''} · {fmtClock(r.at)}
          {!closed && <button type="button" onClick={() => act('post', `/hazmat/rehab-hold/${r.id}/release`)} className="ml-1 rounded bg-zinc-900/70 px-1 text-[10px] uppercase hover:bg-emerald-800" title="Release — cleared for entry" data-testid={`hz-hold-release-${r.id}`}>Release</button>}
        </span>
      ))}
      {!closed && !adding && <button type="button" onClick={() => setAdding(true)} className="ml-auto inline-flex items-center gap-0.5 text-[10px] uppercase text-red-200 hover:text-white" data-testid="hz-hold-add"><Plus className="h-3 w-3" /> Hold a member</button>}
      {!closed && adding && (
        <span className="ml-auto flex items-center gap-1">
          <Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Name" className="h-7 w-28 text-xs" data-testid="hz-hold-name" onKeyDown={e => e.key === 'Enter' && add()} />
          <Input value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} placeholder="Reason (heat stress…)" className="h-7 w-40 text-xs" data-testid="hz-hold-reason" onKeyDown={e => e.key === 'Enter' && add()} />
          <Button size="sm" className="h-7 bg-red-700 px-2 text-xs hover:bg-red-600" onClick={add} disabled={!f.name.trim()} data-testid="hz-hold-save">Hold</Button>
          <button type="button" onClick={() => setAdding(false)} className="text-[10px] uppercase text-muted-foreground" data-testid="hz-hold-cancel">Cancel</button>
        </span>
      )}
    </div>
  );
};
