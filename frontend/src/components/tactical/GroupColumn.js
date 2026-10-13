import { useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { UserCog, X, Check, Maximize2 } from 'lucide-react';
import { UnitCard } from './UnitCard';

// One ICS group / division column: drop target + supervisor + its units.
export const GroupColumn = ({ group, units, allGroups, onMove, onCommand, onTask, commandUnitId, drag, act, disabled, onFocus, focused }) => {
  const [editSup, setEditSup] = useState(false);
  const [sup, setSup] = useState(group.supervisor || '');
  const over = drag.isOver(group.id);
  const people = units.reduce((n, u) => n + (u.crew_count || 0), 0);
  const isStaging = group.name.toLowerCase() === 'staging';
  const saveSup = async () => { await act('patch', `/groups/${group.id}`, { supervisor: sup }); setEditSup(false); };
  return (
    <div {...drag.targetProps(group.id)} data-testid={`group-${group.id}`}
      className={`flex w-64 shrink-0 flex-col rounded-xl border transition-colors ${over ? 'border-red-500 bg-red-500/10 ring-2 ring-red-500/40' : isStaging ? 'border-amber-500/40 bg-amber-950/10' : 'border-zinc-800 bg-zinc-950/40'}`}>
      <div className="flex items-start justify-between gap-2 border-b border-zinc-800 px-3 py-2">
        <div className="min-w-0">
          <h3 className="font-heading text-xl uppercase tracking-wide leading-none truncate">{group.name}</h3>
          {editSup ? (
            <div className="mt-1 flex items-center gap-1">
              <Input value={sup} onChange={e => setSup(e.target.value)} placeholder="Supervisor" className="h-7 text-xs" autoFocus onKeyDown={e => e.key === 'Enter' && saveSup()} data-testid={`sup-input-${group.id}`} />
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={saveSup} data-testid={`sup-save-${group.id}`}><Check className="h-3.5 w-3.5" /></Button>
            </div>
          ) : (
            <button type="button" disabled={disabled} onClick={() => setEditSup(true)} className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid={`sup-btn-${group.id}`}>
              <UserCog className="h-3 w-3" /> {group.supervisor || 'Set supervisor'}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300 tabular-nums" title="units / personnel" data-testid={`group-count-${group.id}`}>{units.length} · {people}</span>
          {onFocus && <button type="button" onClick={() => onFocus(focused ? null : group.id)} className={`rounded p-0.5 ${focused ? 'text-sky-400' : 'text-muted-foreground hover:text-sky-400'}`} title={focused ? 'Back to full board' : 'Division supervisor view — only this group'} data-testid={`group-focus-${group.id}`}><Maximize2 className="h-3.5 w-3.5" /></button>}
          {!disabled && !isStaging && units.length === 0 && (
            <button type="button" onClick={() => act('delete', `/groups/${group.id}`)} className="rounded p-0.5 text-muted-foreground hover:text-red-400" title="Remove group" data-testid={`group-remove-${group.id}`}><X className="h-3.5 w-3.5" /></button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-2 p-2 min-h-[88px]">
        {units.map(u => (
          <UnitCard key={u.id} unit={u} groups={allGroups} onMove={onMove} onCommand={onCommand} onTask={onTask} isCommand={commandUnitId === u.id} disabled={disabled}
            dragProps={drag.tileProps({ personnelId: u.id, fromStationId: group.id, label: u.name })} />
        ))}
        {units.length === 0 && <p className="px-1 py-4 text-center text-xs text-muted-foreground/60">{over ? 'Drop here' : 'Drag or tap a unit'}</p>}
      </div>
    </div>
  );
};
