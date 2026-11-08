import { useState } from 'react';
import { ClipboardList, Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { PositionSlot } from './IcsPositions';
import { HAZMAT_POSITIONS, HazmatChecklist, checklistProgress, useHazmatChecklists } from './HazmatChecklist';

const ProgressPill = ({ done, total }) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${done === total && total ? 'bg-emerald-600 text-white' : done ? 'bg-amber-600/80 text-white' : 'bg-zinc-800 text-muted-foreground'}`}>{done}/{total}</span>
);

const PositionCard = ({ posKey, label, h, units, act, closed, items, onMyDevice }) => {
  const [open, setOpen] = useState(false);
  const p = checklistProgress(h, posKey, items);
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/40 p-2" data-testid={`hz-pos-${posKey}`}>
      <PositionSlot posKey={posKey} label={label} value={h?.positions?.[posKey]} units={units} disabled={closed} act={act} basePath="/hazmat/positions" />
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex flex-1 items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-1 text-xs hover:border-yellow-500/60" data-testid={`hz-pos-checklist-${posKey}`}>
          <ClipboardList className="h-3.5 w-3.5 text-yellow-400" /> Checklist <ProgressPill done={p.done} total={p.total} />
        </button>
        <button type="button" onClick={() => onMyDevice(posKey)} title="Open this position's checklist as its own view (for the member's device)" className="rounded-md border border-zinc-700 p-1 text-muted-foreground hover:text-sky-400" data-testid={`hz-pos-device-${posKey}`}><Smartphone className="h-3.5 w-3.5" /></button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid={`hz-pos-dialog-${posKey}`}>
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl uppercase tracking-wide">{label}</DialogTitle>
            <DialogDescription>{h?.positions?.[posKey]?.name ? `Held by ${h.positions[posKey].name}` : 'Position not yet filled'} · {p.done}/{p.total} done · tap an item to check it</DialogDescription>
          </DialogHeader>
          <HazmatChecklist h={h} posKey={posKey} items={items} act={act} closed={closed} />
          <Button variant="outline" onClick={() => { setOpen(false); onMyDevice(posKey); }} data-testid={`hz-pos-dialog-device-${posKey}`}><Smartphone className="h-4 w-4 mr-2" /> Open as this position's view</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
};

// Hazmat Group organization — FOG-style positions with per-position checklists (department wording editable in board settings).
export const HazmatOrg = ({ incident, h, act, closed, onRole }) => {
  const { checklists } = useHazmatChecklists();
  const units = (incident.units || []).filter(u => u.status !== 'released');
  return (
    <div className="space-y-2" data-testid="hz-org">
      <p className="text-xs text-muted-foreground">Fill each position from the board or by name; every position has its own checklist that can be worked from the member's own device.</p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {HAZMAT_POSITIONS.map(([key, label]) => <PositionCard key={key} posKey={key} label={label} h={h} units={units} act={act} closed={closed} items={checklists[key] || []} onMyDevice={onRole} />)}
      </div>
    </div>
  );
};
