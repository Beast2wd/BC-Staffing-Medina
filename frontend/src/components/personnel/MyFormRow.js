import { useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { fmtClock } from '../tactical/tacticalUtils';
import { useSwipeReveal } from '../../hooks/useSwipeReveal';

// ICS form row (personal or shared). Swipe left (touch) or hover (mouse) to reveal Delete; tap to open.
export const MyFormRow = ({ doc: d, onOpen, onDelete, subtitle, action, confirmText, testPrefix = 'my-form', accent = 'text-sky-400' }) => {
  const [confirm, setConfirm] = useState(false);
  const canDelete = !!onDelete;
  const { dx, handlers, click, mouse, slide, style } = useSwipeReveal({ enabled: canDelete, onTap: () => onOpen(d) });
  return (
    <div className="relative overflow-hidden rounded-lg" onMouseEnter={() => mouse(true)} onMouseLeave={() => mouse(false)} data-testid={`${testPrefix}-${d.id}`}>
      {canDelete && (
        <button type="button" onClick={() => setConfirm(true)} className="absolute inset-y-0 right-0 flex w-[104px] items-center justify-center gap-1 bg-red-600 text-white font-heading uppercase tracking-wide text-sm hover:bg-red-500" data-testid={`${testPrefix}-delete-${d.id}`}>
          <Trash2 className="h-4 w-4" /> Delete
        </button>
      )}
      <div {...handlers} onClick={click} style={style} className={`relative flex w-full cursor-pointer items-center gap-3 rounded-lg border border-zinc-800 bg-card px-4 py-3 hover:border-sky-500/60 ${dx !== 0 ? 'rounded-r-none' : ''}`}>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" data-testid={`${testPrefix}-open-${d.id}`}>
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
              <AlertDialogDescription>{confirmText || `${d.title}${d.incident_label ? ` for ${d.incident_label}` : ''} and everything typed into it will be removed for good. This cannot be undone.`}</AlertDialogDescription>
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
