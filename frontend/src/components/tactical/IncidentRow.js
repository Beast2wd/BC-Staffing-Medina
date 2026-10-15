import { useState } from 'react';
import { Trash2, Lock } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { fmtClock } from './tacticalUtils';
import { useSwipeReveal } from '../../hooks/useSwipeReveal';

// Incident row on the Command landing page. Swipe left (touch) or hover (mouse) to reveal Delete; tap to open.
export const IncidentRow = ({ incident: i, onOpen, onDelete }) => {
  const [confirm, setConfirm] = useState(false);
  const canDelete = !!onDelete && !i.locked; // locked worksheets are sealed — unlock on the board first
  const { dx, handlers, click, mouse, slide, style } = useSwipeReveal({ enabled: canDelete, onTap: () => onOpen(i.id) });
  return (
    <div className="relative overflow-hidden rounded-lg" onMouseEnter={() => mouse(true)} onMouseLeave={() => mouse(false)} data-testid={`incident-row-wrap-${i.id}`}>
      {canDelete && (
        <button type="button" onClick={() => setConfirm(true)} className="absolute inset-y-0 right-0 flex w-[104px] items-center justify-center gap-1 bg-red-600 text-white font-heading uppercase tracking-wide text-sm hover:bg-red-500" data-testid={`incident-delete-${i.id}`}>
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      )}
      <button type="button" onClick={click} {...handlers} data-testid={`incident-row-${i.id}`} style={style} data-locked={i.locked ? 'true' : 'false'}
        className={`relative w-full rounded-lg border bg-card px-4 py-3 text-left ${i.locked ? 'border-red-600 ring-1 ring-red-600/60 hover:border-red-500' : 'border-zinc-800 hover:border-red-500/60'} ${dx !== 0 ? 'rounded-r-none' : ''}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-heading text-xl uppercase tracking-wide truncate">{i.address || 'Unnamed incident'}</p>
            <p className="text-xs text-muted-foreground">#{i.number} · {i.incident_type} · Alarm {i.alarm_level} · IC {i.ic_name} · {fmtClock(i.created_at)}{i.ended_at ? ` – ${fmtClock(i.ended_at)}` : ''}{i.tapped_out_at && !i.ended_at ? ' · tapped out' : ''}</p>
          </div>
          <span className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
            {i.locked && <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white" data-testid={`incident-row-locked-${i.id}`}><Lock className="h-3 w-3" /> Locked</span>}
            {i.units_on_scene} units · {i.personnel_on_scene} FF
          </span>
        </div>
      </button>
      {canDelete && (
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent data-testid={`incident-delete-dialog-${i.id}`}>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete incident #{i.number}?</AlertDialogTitle>
              <AlertDialogDescription>{i.address || 'This board'}, its timeline, ICS forms and After-Action Report are removed for good{i.status === 'active' ? ' — a real incident should be terminated instead so it stays in Incident History' : ''}.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => slide(0)} data-testid={`incident-delete-cancel-${i.id}`}>Keep</AlertDialogCancel>
              <AlertDialogAction onClick={() => onDelete(i)} className="bg-red-600 hover:bg-red-500" data-testid={`incident-delete-confirm-${i.id}`}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
};
