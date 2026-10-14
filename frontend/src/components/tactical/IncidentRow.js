import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { fmtClock } from './tacticalUtils';

const REVEAL = 104;

// Incident row on the Command landing page. Swipe left (touch) or hover (mouse) to reveal Delete; tap to open.
export const IncidentRow = ({ incident: i, onOpen, onDelete }) => {
  const [dx, setDx] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const t = useRef({ x: 0, y: 0, dragging: false, moved: false, dx: 0, touchedAt: 0 });
  const canDelete = !!onDelete;
  const slide = (v) => { t.current.dx = v; setDx(v); };
  const start = (e) => { const p = e.touches[0]; t.current = { ...t.current, x: p.clientX, y: p.clientY, dragging: true, moved: false, base: t.current.dx, touchedAt: Date.now() }; };
  const move = (e) => {
    if (!t.current.dragging || !canDelete) return;
    const p = e.touches[0]; const ddx = p.clientX - t.current.x, ddy = p.clientY - t.current.y;
    if (Math.abs(ddy) > Math.abs(ddx) && !t.current.moved) { t.current.dragging = false; return; }
    if (Math.abs(ddx) > 6) t.current.moved = true;
    slide(Math.max(-REVEAL, Math.min(0, (t.current.base || 0) + ddx)));
  };
  const end = () => { if (!t.current.dragging) return; t.current.dragging = false; t.current.touchedAt = Date.now(); if (!t.current.moved) return; const open = t.current.dx < -REVEAL / 2; t.current.byTouch = open; slide(open ? -REVEAL : 0); };
  const click = () => { if (t.current.moved) { t.current.moved = false; return; } if (t.current.dx !== 0 && t.current.byTouch) { slide(0); return; } onOpen(i.id); };
  // Mouse (desktop/iPad trackpad): hovering the row reveals Delete. Ignored right after a touch so taps don't trigger it.
  const mouse = (over) => { if (!canDelete || Date.now() - t.current.touchedAt < 800) return; t.current.byTouch = false; slide(over ? -REVEAL : 0); };
  return (
    <div className="relative overflow-hidden rounded-lg" onMouseEnter={() => mouse(true)} onMouseLeave={() => mouse(false)} data-testid={`incident-row-wrap-${i.id}`}>
      {canDelete && (
        <button type="button" onClick={() => setConfirm(true)} className="absolute inset-y-0 right-0 flex w-[104px] items-center justify-center gap-1 bg-red-600 text-white font-heading uppercase tracking-wide text-sm hover:bg-red-500" data-testid={`incident-delete-${i.id}`}>
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      )}
      <button type="button" onClick={click} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end} data-testid={`incident-row-${i.id}`}
        style={{ transform: `translateX(${dx}px)`, transition: t.current.dragging ? 'none' : 'transform 160ms ease-out', touchAction: 'pan-y', WebkitTouchCallout: 'none' }}
        className={`relative w-full select-none rounded-lg border border-zinc-800 bg-card px-4 py-3 text-left hover:border-red-500/60 ${dx !== 0 ? 'rounded-r-none' : ''}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-heading text-xl uppercase tracking-wide truncate">{i.address || 'Unnamed incident'}</p>
            <p className="text-xs text-muted-foreground">#{i.number} · {i.incident_type} · Alarm {i.alarm_level} · IC {i.ic_name} · {fmtClock(i.created_at)}{i.ended_at ? ` – ${fmtClock(i.ended_at)}` : ''}{i.tapped_out_at && !i.ended_at ? ' · tapped out' : ''}{i.locked ? ' · locked' : ''}</p>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{i.units_on_scene} units · {i.personnel_on_scene} FF</span>
        </div>
      </button>
      {canDelete && (
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent data-testid={`incident-delete-dialog-${i.id}`}>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete incident #{i.number}?</AlertDialogTitle>
              <AlertDialogDescription>{i.address || 'This board'} and its timeline are removed for good. Use this for training boards or incidents opened by mistake — a real incident should be terminated instead so it stays in Incident History.</AlertDialogDescription>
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
