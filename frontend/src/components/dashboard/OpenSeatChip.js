import { Button } from '../ui/button';
import { UserPlus, Check } from 'lucide-react';
import { posLabel } from '../../utils/ridingPositions';

export const OpenSeatChip = ({ assignment, seat, canEdit, onSeatCovering, onClear }) => (
  <span
    className="text-xs px-2 py-1 rounded flex items-center gap-1.5 bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-dashed border-amber-500/60"
    data-testid={`open-seat-${assignment.id}-${seat.personnel_id}`}
  >
    <span className="font-semibold">{posLabel(seat.position) || '-'}</span>
    <span className="line-through opacity-70">{seat.rank} {seat.name}</span>
    <span className="font-medium">· {seat.reason}</span>
    <span className="rounded-sm bg-amber-500 text-white px-1 py-px text-[10px] uppercase tracking-wide" data-testid={`open-seat-flag-${assignment.id}-${seat.personnel_id}`}>Needs fill</span>
    {seat.covering_name && !canEdit && <span className="opacity-80">({seat.covering_name} covering)</span>}
    {canEdit && seat.covering_personnel_id && (
      <Button variant="ghost" size="sm" className="h-5 px-1.5 text-[11px] text-emerald-700 dark:text-emerald-300" onClick={() => onSeatCovering(assignment, seat)} title={`Seat ${seat.covering_name} here`} data-testid={`open-seat-cover-${assignment.id}-${seat.personnel_id}`}>
        <UserPlus className="h-3 w-3 mr-1" /> Seat {seat.covering_name}
      </Button>
    )}
    {canEdit && (
      <Button variant="ghost" size="sm" className="h-5 px-1.5 text-[11px]" onClick={() => onClear(assignment, seat)} title="Run short — clear the needs-fill flag" data-testid={`open-seat-clear-${assignment.id}-${seat.personnel_id}`}>
        <Check className="h-3 w-3 mr-1" /> Staffing OK
      </Button>
    )}
  </span>
);
