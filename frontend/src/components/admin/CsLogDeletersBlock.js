import { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { X, UserPlus, Trash2 } from 'lucide-react';

// Admin: who (besides admins) may delete controlled log entries. Every deletion is recorded under Reports › Controlled Substance Log › Deletions.
export const CsLogDeletersBlock = ({ api, cfg, save }) => {
  const [d, setD] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { api.get('/controlled/register/deleters').then(r => setD(r.data)).catch(() => {}); }, [api, cfg, tick]);
  const ids = cfg.cs_log_deleters || [];
  const add = async (id) => { if (!id || ids.includes(id)) return; await save({ cs_log_deleters: [...ids, id] }); setTick(t => t + 1); };
  const remove = async (id) => { await save({ cs_log_deleters: ids.filter(x => x !== id) }); setTick(t => t + 1); };

  return (
    <div className="mt-3 border-t pt-3" data-testid="tc-cs-deleters">
      <div className="flex items-center gap-1.5 text-xs font-medium"><Trash2 className="h-3.5 w-3.5" /> Who can delete controlled log entries</div>
      <p className="mt-1 text-[11px] text-muted-foreground">Admins always can. Appoint others below. Every deletion records who, when and why, and stays visible under Reports › Controlled Substance Log › Deletions.</p>
      <Select value="" onValueChange={add}>
        <SelectTrigger className="mt-1.5 h-9 w-full sm:w-80" data-testid="tc-cs-deleters-add"><UserPlus className="mr-1.5 h-4 w-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Appoint a person…" /></SelectTrigger>
        <SelectContent className="max-h-72">
          {(d?.candidates || []).map(p => <SelectItem key={p.id} value={p.id} data-testid={`tc-cs-deleters-candidate-${p.id}`}>{p.name}{p.rank ? ` — ${p.rank}` : ''}</SelectItem>)}
        </SelectContent>
      </Select>
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tc-cs-deleters-list">
        {d && (d.appointed || []).length === 0 && <span className="text-[11px] text-muted-foreground" data-testid="tc-cs-deleters-none">No one appointed — admins only.</span>}
        {(d?.appointed || []).map(p => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/10 py-0.5 pl-2.5 pr-1 text-xs text-red-700 dark:text-red-300" data-testid={`tc-cs-deleters-${p.id}`}>
            {p.name}{p.rank ? ` · ${p.rank}` : ''}<button type="button" onClick={() => remove(p.id)} className="rounded-full p-0.5 hover:bg-red-500/20" aria-label={`Remove ${p.name}`} data-testid={`tc-cs-deleters-remove-${p.id}`}><X className="h-3 w-3" /></button>
          </span>
        ))}
      </div>
    </div>
  );
};
