import { useRef, useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { fmtClock } from '../tactical/tacticalUtils';

const REVEAL = 104;

// ICS form row (personal or shared). Swipe left (touch) or hover (mouse) to reveal Delete; tap to open.
export const MyFormRow = ({ doc: d, onOpen, onDelete, subtitle, action, testPrefix = 'my-form', accent = 'text-sky-400' }) => {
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
  const click = () => { if (t.current.moved) { t.current.moved = false; return; } if (t.current.dx !== 0 && t.current.byTouch) { slide(0); return; } onOpen(d); };
  const mouse = (over) => { if (!canDelete || Date.now() - t.current.touchedAt < 800) return; t.current.byTouch = false; slide(over ? -REVEAL : 0); };
  return (
    <div className="relative overflow-hidden rounded-lg" onMouseEnter={() => mouse(true)} onMouseLeave={() => mouse(false)} data-testid={`${testPrefix}-${d.id}`}>
      {canDelete && (
        <button type="button" onClick={() => setConfirm(true)} className="absolute inset-y-0 right-0 flex w-[104px] items-center justify-center gap-1 bg-red-600 text-white font-heading uppercase tracking-wide text-sm hover:bg-red-500" data-testid={`${testPrefix}-delete-${d.id}`}>
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      )}
      <div onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}
        style={{ transform: `translateX(${dx}px)`, transition: t.current.dragging ? 'none' : 'transform 160ms ease-out', touchAction: 'pan-y', WebkitTouchCallout: 'none' }}
        className={`relative flex w-full select-none items-center gap-3 rounded-lg border border-zinc-800 bg-card px-4 py-3 hover:border-sky-500/60 ${dx !== 0 ? 'rounded-r-none' : ''}`}>
        <button type="button" onClick={click} className="flex min-w-0 flex-1 items-center gap-3 text-left" data-testid={`${testPrefix}-open-${d.id}`}>
          <FileText className={`h-5 w-5 shrink-0 ${accent}`} />
          <span className="min-w-0 flex-1">
            <span className="block font-heading text-lg uppercase tracking-wide">ICS {d.code} <span className="font-sans normal-case tracking-normal text-sm text-muted-foreground">· {d.title}</span></span>
            <span className="block text-xs text-muted-foreground">{subtitle || `${d.filled} fields · updated ${fmtClock(d.updated_at)}`}</span>
          </span>
        </button>
        {action}
      </div>
      {canDelete && (
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent data-testid={`${testPrefix}-delete-dialog-${d.id}`}>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete ICS {d.code}?</AlertDialogTitle>
              <AlertDialogDescription>{d.title}{d.incident_label ? ` for ${d.incident_label}` : ''} and everything typed into it will be removed for good. This cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => slide(0)} data-testid={`${testPrefix}-delete-cancel-${d.id}`}>Keep</AlertDialogCancel>
              <AlertDialogAction onClick={() => onDelete(d)} className="bg-red-600 hover:bg-red-500" data-testid={`${testPrefix}-delete-confirm-${d.id}`}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
};
