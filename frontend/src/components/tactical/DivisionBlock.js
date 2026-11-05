import { useState } from 'react';
import { ChevronDown, ChevronRight, Maximize2, Layers } from 'lucide-react';
import { GroupColumn, OfficerPicker, PlacementMenu } from './GroupColumn';
import { DivisionQr } from './DivisionQr';

// A division with assignment groups placed under it. Expanded: its own "direct" column + one column per assignment.
// Collapsed (for a crowded board): a single tile summarising every assignment; tap a chip to expand.
export const DivisionBlock = ({ division, children, incident, groups, onMove, onCommand, onTask, onOfficer, commandUnitId, drag, act, disabled, onFocus, focused, onReorder, colDrag }) => {
  const [open, setOpen] = useState(true);
  const unitsOf = (g) => incident.units.filter(u => u.group_id === g.id && u.status !== 'released' && u.status !== 'command');
  const direct = unitsOf(division);
  const all = [division, ...children];
  const totalUnits = all.reduce((n, g) => n + unitsOf(g).length, 0);
  const totalPeople = all.reduce((n, g) => n + unitsOf(g).reduce((m, u) => m + (u.crew_count || 0), 0), 0);
  const over = drag.isOver(division.id);
  const canReorder = disabled ? null : onReorder;
  const colOver = !!colDrag && canReorder && colDrag.isOver(division.id);
  const lifting = !!colDrag && colDrag.dragging === division.id;
  const common = { allUnits: incident.units, allGroups: groups, onMove, onCommand, onTask, onOfficer, commandUnitId, drag, act, disabled, nested: true, onReorder: canReorder, colDrag };
  return (
    <div {...(canReorder && colDrag ? colDrag.targetProps(division.id) : {})} className={`flex shrink-0 flex-col rounded-2xl border-2 transition-all ${lifting ? 'opacity-40 scale-[0.98]' : ''} ${colOver ? 'border-sky-300 ring-2 ring-sky-300/70 bg-sky-500/15' : over ? 'border-red-500 bg-red-500/10' : 'border-sky-500/50 bg-sky-950/10'}`} data-testid={`division-${division.id}`} data-open={open ? 'true' : 'false'}>
      <div {...(canReorder && colDrag ? colDrag.headerProps(division.id, division.name) : {})} className="flex items-start justify-between gap-3 border-b border-sky-500/30 px-3 py-2" data-testid={`division-header-${division.id}`}>
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-heading text-xl uppercase tracking-wide leading-tight text-sky-200" data-testid={`division-name-${division.id}`}><Layers className="h-4 w-4 text-sky-400" /> {division.name}</h3>
          <OfficerPicker group={division} units={direct} allUnits={incident.units} onOfficer={onOfficer} disabled={disabled} />
        </div>
        <div className="flex items-center gap-1">
          <span className="whitespace-nowrap rounded bg-sky-500/20 px-1.5 py-0.5 text-[11px] text-sky-100 tabular-nums" title="units / personnel in this division" data-testid={`division-count-${division.id}`}>{totalUnits} · {totalPeople}</span>
          {!disabled && <PlacementMenu group={division} allGroups={groups} act={act} disabled={disabled} onReorder={canReorder} />}
          {onFocus && <DivisionQr incidentId={incident.id} group={division} />}
          {onFocus && <button type="button" onClick={() => onFocus(focused ? null : division.id)} className={`rounded p-0.5 ${focused ? 'text-sky-400' : 'text-muted-foreground hover:text-sky-400'}`} title={focused ? 'Back to full board' : 'Division supervisor view'} data-testid={`group-focus-${division.id}`}><Maximize2 className="h-3.5 w-3.5" /></button>}
          <button type="button" onClick={() => setOpen(o => !o)} className="rounded p-0.5 text-muted-foreground hover:text-sky-300" title={open ? 'Collapse division' : 'Expand division'} data-testid={`division-toggle-${division.id}`}>{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button>
        </div>
      </div>
      {open ? (
        <div className="flex gap-2 p-2 items-stretch">
          <GroupColumn group={division} units={direct} title={`${division.name} · direct`} {...common} />
          {children.map(c => <GroupColumn key={c.id} group={c} units={unitsOf(c)} {...common} />)}
        </div>
      ) : (
        <div {...drag.targetProps(division.id)} className="flex w-64 flex-col gap-1.5 p-2" data-testid={`division-summary-${division.id}`}>
          {all.map(g => { const us = unitsOf(g); return (
            <button key={g.id} type="button" onClick={() => setOpen(true)} className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-900/60 px-2 py-1.5 text-left text-sm hover:border-sky-500/60" data-testid={`division-chip-${g.id}`}>
              <span className="font-heading uppercase tracking-wide text-xs">{g.id === division.id ? 'Direct' : g.name}</span>
              <span className="truncate pl-2 text-xs text-muted-foreground">{us.length ? us.map(u => u.name).join(', ') : '—'}</span>
            </button>); })}
          <p className="text-center text-[10px] text-muted-foreground">{over ? 'Drop → division direct' : 'Tap a row to expand · drop here = direct'}</p>
        </div>
      )}
    </div>
  );
};
