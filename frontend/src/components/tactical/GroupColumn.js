import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Shield, ShieldOff, X, Maximize2, Star, Layers, CornerLeftUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { DivisionQr } from './DivisionQr';
import { UnitCard } from './UnitCard';
import { isChiefUnit, unitLabel } from './tacticalUtils';

// "Place under…" — put this assignment group under a division (one level), or stand alone again.
export const PlacementMenu = ({ group, allGroups, act, disabled, onReorder }) => {
  const hasKids = allGroups.some(g => g.parent_id === group.id);
  const isStaging = group.name.toLowerCase() === 'staging';
  if (isStaging) return null;
  const divisions = hasKids ? [] : allGroups.filter(g => g.id !== group.id && !g.parent_id && g.name.toLowerCase() !== 'staging');
  const parent = allGroups.find(g => g.id === group.parent_id);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={disabled} className={`rounded p-0.5 ${parent ? 'text-sky-400' : 'text-muted-foreground hover:text-sky-400'}`} title={parent ? `Under ${parent.name} — arrange` : 'Arrange: move or place under a division'} data-testid={`group-place-${group.id}`}><Layers className="h-3.5 w-3.5" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" data-testid={`place-menu-${group.id}`}>
        <DropdownMenuLabel className="font-heading uppercase tracking-wide">Arrange {group.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <MoveItems id={group.id} onReorder={onReorder} testPrefix={hasKids ? 'div' : 'col'} />
        {!hasKids && <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground py-1">Place under</DropdownMenuLabel>}
        {divisions.map(d => <DropdownMenuItem key={d.id} disabled={d.id === group.parent_id} onClick={() => act('patch', `/groups/${group.id}`, { parent_id: d.id })} data-testid={`place-under-${group.id}-${d.id}`}><CornerLeftUp className="h-4 w-4 mr-2 text-sky-400" /> {d.name}{d.id === group.parent_id ? <span className="ml-auto text-[10px] uppercase text-muted-foreground">current</span> : ''}</DropdownMenuItem>)}
        {!hasKids && !divisions.length && <p className="px-2 py-2 text-xs text-muted-foreground">Add a division group first (e.g. Division A), then place assignments under it.</p>}
        {hasKids && <p className="px-2 py-1 text-xs text-muted-foreground">This division holds other groups — move them out to nest it elsewhere.</p>}
        {parent && <><DropdownMenuSeparator /><DropdownMenuItem onClick={() => act('patch', `/groups/${group.id}`, { clear_parent: true })} data-testid={`place-standalone-${group.id}`}><X className="h-4 w-4 mr-2" /> Stand alone (out of {parent.name})</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Division officer picker: units working in this group, plus chief officers from anywhere on the board (incl. Available/Staging).
export const OfficerPicker = ({ group, units, allUnits, onOfficer, disabled }) => {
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

// Column reorder controls: ‹ › nudge one slot, grip = drag the column (desktop). Drop onto another column of the same level.
// "Move left / right" menu items — rendered inside the arrange menu (header drag does the same by touch/mouse)
export const MoveItems = ({ id, onReorder, testPrefix = 'col' }) => onReorder ? (
  <>
    <DropdownMenuItem onClick={() => onReorder(id, 'left')} data-testid={`${testPrefix}-left-${id}`}><ChevronLeft className="h-4 w-4 mr-2" /> Move left</DropdownMenuItem>
    <DropdownMenuItem onClick={() => onReorder(id, 'right')} data-testid={`${testPrefix}-right-${id}`}><ChevronRight className="h-4 w-4 mr-2" /> Move right</DropdownMenuItem>
    <DropdownMenuSeparator />
  </>
) : null;

// One ICS group / division column: drop target + officer + its units. `nested` = rendered inside a DivisionBlock.
export const GroupColumn = ({ group, units, allUnits, allGroups, onMove, onCommand, onTask, onOfficer, commandUnitId, drag, act, disabled, onFocus, focused, nested = false, title, onReorder, colDrag, incidentId }) => {
  const over = drag.isOver(group.id);
  const people = units.reduce((n, u) => n + (u.crew_count || 0), 0);
  const isStaging = group.name.toLowerCase() === 'staging';
  const parent = !nested && allGroups.find(g => g.id === group.parent_id);
  const canReorder = !disabled && !isStaging && !title ? onReorder : null;
  const colOver = !!colDrag && canReorder && colDrag.isOver(group.id);
  const lifting = !!colDrag && colDrag.dragging === group.id;
  const unitTarget = drag.targetProps(group.id);
  const colTarget = canReorder && colDrag ? colDrag.targetProps(group.id) : {};
  // both unit tiles and whole columns can be dropped here — route by what is being dragged
  const targetProps = { ...unitTarget, ...colTarget,
    onDragOver: (e) => (e.dataTransfer.types.includes('text/column-id') ? colTarget.onDragOver?.(e) : unitTarget.onDragOver?.(e)),
    onDrop: (e) => (e.dataTransfer.getData('text/column-id') ? colTarget.onDrop?.(e) : unitTarget.onDrop?.(e)) };
  return (
    <div {...targetProps} data-testid={`group-${group.id}`} data-parent={group.parent_id || ''}
      className={`flex ${nested ? 'w-56' : 'w-64'} shrink-0 flex-col rounded-xl border transition-all ${lifting ? 'opacity-40 scale-[0.98]' : ''} ${colOver ? 'border-sky-400 ring-2 ring-sky-400/60 bg-sky-500/10' : over ? 'border-red-500 bg-red-500/10 ring-2 ring-red-500/40' : isStaging ? 'border-amber-500/40 bg-amber-950/10' : nested ? 'border-zinc-800 bg-zinc-900/40' : 'border-zinc-800 bg-zinc-950/40'}`}>
      <div {...(canReorder && colDrag ? colDrag.headerProps(group.id, group.name) : {})} className={`flex items-start justify-between gap-2 border-b border-zinc-800 px-3 py-2 ${canReorder && colDrag ? 'touch-manipulation' : ''}`} data-testid={`group-header-${group.id}`}>
        <div className="min-w-0">
          <h3 className={`font-heading ${nested ? 'text-base' : 'text-lg'} uppercase tracking-wide leading-tight break-words`} data-testid={`group-name-${group.id}`}>{title || group.name}</h3>
          {parent && <p className="text-[10px] uppercase tracking-wider text-sky-400" data-testid={`group-under-${group.id}`}>under {parent.name}</p>}
          {!isStaging && <OfficerPicker group={group} units={units} allUnits={allUnits} onOfficer={onOfficer} disabled={disabled} />}
        </div>
        <div className="flex items-center gap-1">
          <span className="whitespace-nowrap rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300 tabular-nums" title="units / personnel" data-testid={`group-count-${group.id}`}>{units.length} · {people}</span>
          {!disabled && !title && <PlacementMenu group={group} allGroups={allGroups} act={act} disabled={disabled} onReorder={canReorder} />}
          {onFocus && !nested && incidentId && <DivisionQr incidentId={incidentId} group={group} />}
          {onFocus && !nested && <button type="button" onClick={() => onFocus(focused ? null : group.id)} className={`rounded p-0.5 ${focused ? 'text-sky-400' : 'text-muted-foreground hover:text-sky-400'}`} title={focused ? 'Back to full board' : 'Division supervisor view — only this group'} data-testid={`group-focus-${group.id}`}><Maximize2 className="h-3.5 w-3.5" /></button>}
          {!disabled && !isStaging && !title && units.length === 0 && (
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
