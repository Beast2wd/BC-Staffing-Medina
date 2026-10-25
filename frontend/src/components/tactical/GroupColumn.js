import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Shield, ShieldOff, X, Maximize2, Star } from 'lucide-react';
import { UnitCard } from './UnitCard';
import { isChiefUnit, unitLabel } from './tacticalUtils';

// Division officer picker: units working in this group, plus chief officers from anywhere on the board (incl. Available/Staging).
const OfficerPicker = ({ group, units, allUnits, onOfficer, disabled }) => {
  const officer = allUnits.find(u => u.id === group.supervisor_unit_id && u.status !== 'released');
  const inGroup = units.filter(u => u.id !== group.supervisor_unit_id);
  const chiefs = allUnits.filter(u => isChiefUnit(u) && u.status !== 'released' && u.group_id !== group.id);
  const label = officer ? unitLabel(officer) : group.supervisor;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={disabled} className={`mt-0.5 flex items-center gap-1 text-xs ${label ? 'text-sky-300 font-semibold' : 'text-muted-foreground'} hover:text-foreground`} data-testid={`sup-btn-${group.id}`}>
          <Shield className="h-3 w-3" /> {label ? `Officer: ${label}` : 'Set officer'}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64" data-testid={`officer-menu-${group.id}`}>
        <DropdownMenuLabel className="font-heading uppercase tracking-wide">{group.name} officer</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {inGroup.length > 0 && <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground py-1">Operating in {group.name}</DropdownMenuLabel>}
        {inGroup.map(u => <DropdownMenuItem key={u.id} onClick={() => onOfficer(group, u)} data-testid={`officer-pick-${group.id}-${u.id}`}><Shield className="h-4 w-4 mr-2 text-sky-400" /> {unitLabel(u)}</DropdownMenuItem>)}
        {chiefs.length > 0 && <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground py-1">Chief officers</DropdownMenuLabel>}
        {chiefs.map(u => <DropdownMenuItem key={u.id} onClick={() => onOfficer(group, u)} data-testid={`officer-pick-${group.id}-${u.id}`}>{u.status === 'command' ? <Star className="h-4 w-4 mr-2 text-amber-400" /> : <Shield className="h-4 w-4 mr-2 text-amber-400" />} {unitLabel(u)}<span className="ml-auto text-[10px] text-muted-foreground uppercase">{u.status === 'command' ? 'command' : u.status}</span></DropdownMenuItem>)}
        {!inGroup.length && !chiefs.length && <p className="px-2 py-2 text-xs text-muted-foreground">Move a unit into {group.name} first — only a unit operating here or a chief officer can be its officer.</p>}
        {(officer || group.supervisor) && <><DropdownMenuSeparator /><DropdownMenuItem onClick={() => onOfficer(group, null)} data-testid={`officer-clear-${group.id}`}><ShieldOff className="h-4 w-4 mr-2" /> Clear officer</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// One ICS group / division column: drop target + officer + its units.
export const GroupColumn = ({ group, units, allUnits, allGroups, onMove, onCommand, onTask, onOfficer, commandUnitId, drag, act, disabled, onFocus, focused }) => {
  const over = drag.isOver(group.id);
  const people = units.reduce((n, u) => n + (u.crew_count || 0), 0);
  const isStaging = group.name.toLowerCase() === 'staging';
  return (
    <div {...drag.targetProps(group.id)} data-testid={`group-${group.id}`}
      className={`flex w-64 shrink-0 flex-col rounded-xl border transition-colors ${over ? 'border-red-500 bg-red-500/10 ring-2 ring-red-500/40' : isStaging ? 'border-amber-500/40 bg-amber-950/10' : 'border-zinc-800 bg-zinc-950/40'}`}>
      <div className="flex items-start justify-between gap-2 border-b border-zinc-800 px-3 py-2">
        <div className="min-w-0">
          <h3 className="font-heading text-lg uppercase tracking-wide leading-tight break-words" data-testid={`group-name-${group.id}`}>{group.name}</h3>
          {!isStaging && <OfficerPicker group={group} units={units} allUnits={allUnits} onOfficer={onOfficer} disabled={disabled} />}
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
          <UnitCard key={u.id} unit={u} groups={allGroups} onMove={onMove} onCommand={onCommand} onTask={onTask} onOfficer={isStaging ? null : onOfficer} isCommand={commandUnitId === u.id} disabled={disabled}
            dragProps={drag.tileProps({ personnelId: u.id, fromStationId: group.id, label: u.name })} />
        ))}
        {units.length === 0 && <p className="px-1 py-4 text-center text-xs text-muted-foreground/60">{over ? 'Drop here' : 'Drag (press & hold on iPad) or tap a unit'}</p>}
      </div>
    </div>
  );
};
