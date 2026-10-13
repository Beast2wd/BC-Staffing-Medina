import { useEffect, useState } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { GripVertical, Users, Clock, ArrowRight, Undo2, LogOut, Star } from 'lucide-react';
import { elapsedSec, unitLabel } from './tacticalUtils';

const useMinuteTick = () => { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s(n => n + 1), 15000); return () => clearInterval(t); }, []); };

// One rig on the board. Drag it (mouse / press-and-hold) or tap it for the move menu.
export const UnitCard = ({ unit, groups, onMove, onCommand, isCommand, dragProps, compact, disabled }) => {
  useMinuteTick();
  const onScene = unit.status === 'staging' || unit.status === 'assigned';
  const inAssignment = unit.assigned_at && onScene ? elapsedSec(unit.assigned_at) : null;
  const longHaul = inAssignment != null && inAssignment >= 20 * 60;
  const crewNames = unit.crew?.length ? unit.crew.map(c => c.name.split(' ').slice(-1)[0]).join(', ') : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <div {...dragProps} role="button" tabIndex={0} data-testid={`unit-card-${unit.id}`}
          className={`group relative rounded-lg border px-3 py-2 cursor-grab active:cursor-grabbing select-none transition-colors ${unit.source === 'manual' ? 'border-sky-500/50 bg-sky-950/30' : 'border-zinc-700 bg-zinc-900/80'} hover:border-red-500/60 ${unit.par_missed ? 'ring-2 ring-red-500 border-red-500' : longHaul ? 'ring-1 ring-amber-500/70' : ''}`} data-par-missed={unit.par_missed ? 'true' : 'false'}>
          <div className="flex items-center gap-2">
            <GripVertical className="h-4 w-4 text-muted-foreground/60 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {isCommand && <Star className="h-4 w-4 fill-amber-400 text-amber-400 shrink-0" title="Unit in command" />}
                <span className="font-heading text-lg uppercase tracking-wide leading-none truncate">{unitLabel(unit)}</span>
                <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300" data-testid={`unit-crew-count-${unit.id}`}><Users className="h-3 w-3" /> {unit.crew_count}</span>
              </div>
              {unit.par_missed && <p className="text-[11px] font-semibold text-red-400">MISSED LAST PAR</p>}
              {!compact && (
                <p className="text-xs text-muted-foreground truncate" title={unit.crew?.map(c => `${c.rank || ''} ${c.name}`.trim()).join(', ')}>
                  {crewNames || (unit.station_number ? `Station ${unit.station_number} · no crew on worksheet` : 'crew not listed')}
                  {unit.crew_source === 'roster' && crewNames && <span className="ml-1 text-amber-500/80">(station roster)</span>}
                </p>
              )}
            </div>
            {inAssignment != null && (
              <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${longHaul ? 'text-amber-400' : 'text-muted-foreground'}`} data-testid={`unit-timer-${unit.id}`}><Clock className="h-3 w-3" /> {Math.floor(inAssignment / 60)}m</span>
            )}
          </div>
        </div>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56" data-testid={`unit-menu-${unit.id}`}>
        <DropdownMenuLabel className="font-heading uppercase tracking-wide">{unitLabel(unit)}{unit.station_number ? ` · Sta ${unit.station_number}` : ''}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {groups.filter(g => g.id !== unit.group_id).map(g => (
          <DropdownMenuItem key={g.id} onClick={() => onMove(unit, g.id)} data-testid={`move-${unit.id}-${g.id}`}><ArrowRight className="h-4 w-4 mr-2" /> {g.name}</DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {onCommand && !isCommand && <DropdownMenuItem onClick={() => onCommand(unit)} data-testid={`command-${unit.id}`}><Star className="h-4 w-4 mr-2 text-amber-400" /> Assume Command</DropdownMenuItem>}
        {onCommand && isCommand && <DropdownMenuItem onClick={() => onCommand(null)} data-testid={`command-release-${unit.id}`}><Star className="h-4 w-4 mr-2" /> Release Command</DropdownMenuItem>}
        {onScene && <DropdownMenuItem onClick={() => onMove(unit, 'released')} data-testid={`release-${unit.id}`}><LogOut className="h-4 w-4 mr-2" /> Release from incident</DropdownMenuItem>}
        {onScene && <DropdownMenuItem onClick={() => onMove(unit, null)} data-testid={`unassign-${unit.id}`}><Undo2 className="h-4 w-4 mr-2" /> Back to available</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
