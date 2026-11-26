import { useEffect, useState } from 'react';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { X, UserPlus, Users } from 'lucide-react';

const RANKS = [['ems_supervisor', 'EMS / Medical Supervisor'], ['captain', 'Captains'], ['lieutenant', 'Lieutenants']];
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

export const BoardAccessBlock = ({ api, cfg, save }) => {
  const [acc, setAcc] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { api.get('/ems-supply/access').then(r => setAcc(r.data)).catch(() => {}); }, [api, cfg, tick]);

  const ids = cfg.ems_board_users || [];
  const add = async (id) => { if (!id || ids.includes(id)) return; await save({ ems_board_users: [...ids, id] }); setTick(t => t + 1); };
  const remove = async (id) => { await save({ ems_board_users: ids.filter(x => x !== id) }); setTick(t => t + 1); };
  const c = acc?.counts;

  return (
    <div className="rounded-lg border border-red-500/40 p-3" data-testid="tc-ems-board-access">
      <Label className="text-xs">Who can open the main EMS Supply Board</Label>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Department stock, issue slips and DEA compliance are limited to admins and Battalion Chief &amp; above
        {c && <span data-testid="tc-ems-board-base-count"> — currently {people(c.admins + c.chiefs)} ({c.admins} admin{c.admins === 1 ? '' : 's'}, {c.chiefs} chief{c.chiefs === 1 ? '' : 's'})</span>}.
        Switch on a rank or add individuals below. Every station's own Station EMS Supply stays open to its crews.
      </p>
      <div className="mt-2 grid gap-1.5 sm:grid-cols-3">
        {RANKS.map(([k, l]) => { const on = !!(cfg.ems_board_ranks || {})[k]; const n = c ? c[k] : null; return (
          <label key={k} className={`flex cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${on ? 'border-red-500/60 bg-red-500/10' : 'hover:bg-muted'}`} data-testid={`tc-ems-board-${k}`}>
            <span className="flex items-center gap-2">
              <Switch checked={on} onCheckedChange={(v) => save({ ems_board_ranks: { [k]: v } })} className="h-4 w-7 data-[state=checked]:bg-red-600 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" aria-label={l} data-testid={`tc-ems-board-${k}-switch`} />
              <span className={on ? 'font-medium text-red-700 dark:text-red-300' : 'text-muted-foreground'}>{l}</span>
              <span className={`ml-auto text-[10px] font-bold uppercase ${on ? 'text-red-600 dark:text-red-300' : 'text-muted-foreground'}`}>{on ? 'On' : 'Off'}</span>
            </span>
            <span className="pl-9 text-[10px] text-muted-foreground" data-testid={`tc-ems-board-${k}-count`}>{n == null ? '…' : on ? `lets in ${people(n)}` : `would let in ${people(n)}`}</span>
          </label>); })}
      </div>

      <div className="mt-3 rounded-lg border bg-muted/30 p-2.5" data-testid="tc-ems-board-individuals">
        <div className="flex items-center gap-1.5 text-xs font-medium"><Users className="h-3.5 w-3.5" /> Individuals with access</div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Pick anyone below Battalion Chief to let just that person onto the main board, whatever their rank switch says.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select value="" onValueChange={add}>
            <SelectTrigger className="h-9 w-full sm:w-80" data-testid="tc-ems-board-add-person"><UserPlus className="mr-1.5 h-4 w-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Add a person…" /></SelectTrigger>
            <SelectContent className="max-h-72">
              {(acc?.candidates || []).map(p => <SelectItem key={p.id} value={p.id} data-testid={`tc-ems-board-candidate-${p.id}`}>{p.name}{p.rank ? ` — ${p.rank}` : ''}{p.shift ? ` · ${p.shift} Shift` : ''}</SelectItem>)}
              {acc && acc.candidates.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Everyone eligible already has access</div>}
            </SelectContent>
          </Select>
        </div>
        {acc && acc.allowed.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tc-ems-board-allowed-list">
            {acc.allowed.map(p => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/10 py-0.5 pl-2.5 pr-1 text-xs text-red-700 dark:text-red-300" data-testid={`tc-ems-board-allowed-${p.id}`}>
                {p.name}{p.rank ? <span className="text-[10px] opacity-70">· {p.rank}</span> : null}
                <button type="button" onClick={() => remove(p.id)} className="rounded-full p-0.5 hover:bg-red-500/20" aria-label={`Remove ${p.name}`} data-testid={`tc-ems-board-remove-${p.id}`}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        ) : acc && <p className="mt-2 text-[11px] text-muted-foreground" data-testid="tc-ems-board-allowed-empty">No individuals added yet.</p>}
      </div>
    </div>
  );
};
