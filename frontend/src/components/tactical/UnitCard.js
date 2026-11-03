import { useEffect, useState } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { GripVertical, Users, Clock, ArrowRight, Undo2, LogOut, Star, Wrench, Shield, ShieldOff } from 'lucide-react';
import { elapsedSec, unitLabel } from './tacticalUtils';

const useMinuteTick = () => { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s(n => n + 1), 15000); return () => clearInterval(t); }, []); };
const TASKS = ['Fire Attack', 'Backup Line', 'Primary Search', 'Secondary Search', 'Ventilation', 'Water Supply', 'Exposure Protection', 'Utilities', 'Forcible Entry', 'Salvage', 'Overhaul', 'RIT', 'Rehab', 'Medical'];

// Fireground function picker shown on a unit once it sits in a division — one tap sets what the unit is doing there.
const FunctionSelect = ({ unit, group, onTask, disabled }) => {
  const value = unit.task || '';
  const custom = value && !TASKS.includes(value);
  return (
    <select value={custom ? '__custom' : value} disabled={disabled} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}
      onChange={e => { const v = e.target.value; if (v === '__custom') return; onTask(unit, v); }} data-testid={`unit-function-${unit.id}`} title={`Function in ${group.name}`}
      className={`mt-1 w-full rounded-md border px-2 py-1 text-xs font-semibold uppercase tracking-wide outline-none ${value ? 'border-amber-500/60 bg-amber-500/10 text-amber-200' : 'border-dashed border-zinc-600 bg-zinc-900 text-zinc-400'}`}>
      <option value="">— function in {group.name} —</option>
      {TASKS.map(t => <option key={t} value={t}>{t}</option>)}
      {custom && <option value="__custom">{value}</option>}
    </select>
  );
};

const TaskDialog = ({ unit, groupName, open, onOpenChange, onSave }) => {
  const [task, setTask] = useState(unit.task || '');
  useEffect(() => { if (open) setTask(unit.task || ''); }, [open, unit.task]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="task-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide">Task for {unitLabel(unit)}</DialogTitle>
          <DialogDescription>{groupName ? `Working in ${groupName}. ` : ''}What is this company doing?</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5" data-testid="task-quick-picks">
          {TASKS.map(t => <button key={t} type="button" onClick={() => setTask(t)} data-testid={`task-pick-${t.toLowerCase().replace(/\s+/g, '-')}`} className={`rounded-md border px-2.5 py-1 text-sm ${task === t ? 'border-red-500 bg-red-500/15' : 'border-zinc-700 hover:border-zinc-500'}`}>{t}</button>)}
        </div>
        <Input value={task} onChange={e => setTask(e.target.value)} placeholder="Or type a task (e.g., 2nd line to Division 2)" onKeyDown={e => e.key === 'Enter' && onSave(task)} data-testid="task-input" />
        <div className="flex justify-between">
          <Button variant="ghost" onClick={() => onSave('')} disabled={!unit.task} data-testid="task-clear-btn">Clear task</Button>
          <Button onClick={() => onSave(task)} className="bg-red-600 hover:bg-red-500" data-testid="task-save-btn">Save task</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// Transfer of command: pick the unit taking over; the hand-off is written to the timeline.
const TransferDialog = ({ unit, candidates, open, onOpenChange, onPick }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-md" data-testid="transfer-command-dialog">
      <DialogHeader>
        <DialogTitle className="font-heading uppercase tracking-wide">Transfer of command</DialogTitle>
        <DialogDescription>{unitLabel(unit)} is passing command. Who is the new Incident Commander?</DialogDescription>
      </DialogHeader>
      {candidates.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="transfer-command-empty">No other unit is on this incident yet.</p> : (
        <div className="grid max-h-[50vh] gap-1.5 overflow-y-auto sm:grid-cols-2" data-testid="transfer-command-list">
          {candidates.map(c => (
            <button key={c.id} type="button" onClick={() => onPick(c)} data-testid={`transfer-command-pick-${c.id}`} className="flex items-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-left hover:border-amber-400 hover:bg-amber-500/10">
              <Star className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="min-w-0"><span className="block font-heading uppercase tracking-wide">{unitLabel(c)}</span>{c.crew?.length > 0 && <span className="block truncate text-xs text-muted-foreground">{c.crew.map(x => x.name).join(', ')}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </DialogContent>
  </Dialog>
);

// Menu for the unit holding command: only the three command actions.
const CommandMenu = ({ unit, onTransfer, onMove }) => (
  <>
    <DropdownMenuItem onClick={onTransfer} data-testid={`command-transfer-${unit.id}`}><Star className="h-4 w-4 mr-2 text-amber-400" /> Transfer of Command</DropdownMenuItem>
    <DropdownMenuItem onClick={() => onMove(unit, 'released')} data-testid={`release-${unit.id}`}><LogOut className="h-4 w-4 mr-2" /> Release from Incident</DropdownMenuItem>
    <DropdownMenuItem onClick={() => onMove(unit, null)} data-testid={`unassign-${unit.id}`}><Undo2 className="h-4 w-4 mr-2" /> Back to Available</DropdownMenuItem>
  </>
);

// One rig on the board. Mouse: drag natively, click for the menu. Touch: press-and-hold drags, tap opens the menu.
// The menu is opened on click (not pointerdown) so Radix never swallows the drag start.
export const UnitCard = ({ unit, groups, onMove, onCommand, isCommand, transferCandidates = [], onTask, onOfficer, dragProps, compact, disabled }) => {
  useMinuteTick();
  const [menuOpen, setMenuOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const onScene = unit.status === 'staging' || unit.status === 'assigned' || unit.status === 'command';
  const inAssignment = unit.assigned_at && onScene ? elapsedSec(unit.assigned_at) : null;
  const longHaul = inAssignment != null && inAssignment >= 20 * 60;
  const crewNames = unit.crew?.length ? unit.crew.map(c => c.name.split(' ').slice(-1)[0]).join(', ') : null;
  const group = groups.find(g => g.id === unit.group_id);
  const inDivision = unit.status === 'assigned' && !!group;
  const isOfficer = inDivision && group.supervisor_unit_id === unit.id;
  const frame = isCommand ? 'border-amber-400 bg-amber-500/10' : isOfficer ? 'border-sky-400/70 bg-sky-950/40' : unit.source === 'manual' ? 'border-sky-500/50 bg-sky-950/30' : 'border-zinc-700 bg-zinc-900/80';
  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <div {...dragProps} role="button" tabIndex={0} data-testid={`unit-card-${unit.id}`} data-status={unit.status} onClick={() => !disabled && setMenuOpen(true)} onKeyDown={(e) => e.key === 'Enter' && !disabled && setMenuOpen(true)}
          className={`group relative rounded-lg border px-3 py-2 cursor-grab active:cursor-grabbing select-none transition-colors ${frame} hover:border-red-500/60 ${unit.par_missed ? 'ring-2 ring-red-500 border-red-500' : longHaul ? 'ring-1 ring-amber-500/70' : ''}`} data-par-missed={unit.par_missed ? 'true' : 'false'}>
          <DropdownMenuTrigger asChild><span className="absolute inset-x-0 bottom-0 h-px pointer-events-none" aria-hidden /></DropdownMenuTrigger>
          <div className="flex items-center gap-2">
            <GripVertical className="h-4 w-4 text-muted-foreground/60 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {isCommand && <Star className="h-4 w-4 fill-amber-400 text-amber-400 shrink-0" title="Unit in command" />}
                {isOfficer && <Shield className="h-4 w-4 fill-sky-400/30 text-sky-400 shrink-0" title={`${group.name} officer`} />}
                <span className="font-heading text-lg uppercase tracking-wide leading-none truncate">{unitLabel(unit)}</span>
                <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300" data-testid={`unit-crew-count-${unit.id}`}><Users className="h-3 w-3" /> {unit.crew_count}</span>
              </div>
              {isOfficer && <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-300" data-testid={`unit-officer-${unit.id}`}>{group.name} officer</p>}
              {!(inDivision && onTask) && unit.task && onScene && <p className="text-xs text-amber-300 font-semibold flex items-center gap-1" data-testid={`unit-task-${unit.id}`}><Wrench className="h-3 w-3" /> {unit.task}</p>}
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
          {inDivision && onTask && <FunctionSelect unit={unit} group={group} onTask={onTask} disabled={disabled} />}
        </div>
        <DropdownMenuContent align="start" className="w-60" data-testid={`unit-menu-${unit.id}`}>
          <DropdownMenuLabel className="font-heading uppercase tracking-wide">{unitLabel(unit)}{unit.station_number ? ` · Sta ${unit.station_number}` : ''}{isCommand ? ' · COMMAND' : group ? ` · ${group.name}` : ''}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {isCommand ? <CommandMenu unit={unit} onTransfer={() => setTransferOpen(true)} onMove={onMove} /> : (
            <>
              {inDivision && onTask && <DropdownMenuItem onClick={() => setTaskOpen(true)} data-testid={`task-${unit.id}`}><Wrench className="h-4 w-4 mr-2 text-amber-400" /> {unit.task ? `Function: ${unit.task} — edit / custom` : 'Custom function in ' + group.name}</DropdownMenuItem>}
              {inDivision && onOfficer && !isOfficer && <DropdownMenuItem onClick={() => onOfficer(group, unit)} data-testid={`officer-${unit.id}`}><Shield className="h-4 w-4 mr-2 text-sky-400" /> Make {group.name} officer</DropdownMenuItem>}
              {inDivision && onOfficer && isOfficer && <DropdownMenuItem onClick={() => onOfficer(group, null)} data-testid={`officer-clear-${unit.id}`}><ShieldOff className="h-4 w-4 mr-2" /> Step down as {group.name} officer</DropdownMenuItem>}
              {inDivision && (onTask || onOfficer) && <DropdownMenuSeparator />}
              {groups.filter(g => g.id !== unit.group_id).map(g => (
                <DropdownMenuItem key={g.id} onClick={() => onMove(unit, g.id)} data-testid={`move-${unit.id}-${g.id}`}><ArrowRight className="h-4 w-4 mr-2" /> {g.name}</DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              {onCommand && <DropdownMenuItem onClick={() => onCommand(unit)} data-testid={`command-${unit.id}`}><Star className="h-4 w-4 mr-2 text-amber-400" /> Assume Command</DropdownMenuItem>}
              {onScene && <DropdownMenuItem onClick={() => onMove(unit, 'released')} data-testid={`release-${unit.id}`}><LogOut className="h-4 w-4 mr-2" /> Release from incident</DropdownMenuItem>}
              {onScene && <DropdownMenuItem onClick={() => onMove(unit, null)} data-testid={`unassign-${unit.id}`}><Undo2 className="h-4 w-4 mr-2" /> Back to available</DropdownMenuItem>}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {onTask && <TaskDialog unit={unit} groupName={group?.name} open={taskOpen} onOpenChange={setTaskOpen} onSave={async (t) => { await onTask(unit, t); setTaskOpen(false); }} />}
      {isCommand && <TransferDialog unit={unit} candidates={transferCandidates} open={transferOpen} onOpenChange={setTransferOpen} onPick={async (c) => { await onCommand(c); setTransferOpen(false); }} />}
    </>
  );
};
