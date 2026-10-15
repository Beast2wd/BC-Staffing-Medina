import { useEffect, useState } from 'react';
import { History, Lock, Unlock, Paperclip, Share2, PencilLine } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { fmtClock } from '../tactical/tacticalUtils';

const ICONS = { edit: PencilLine, lock: Lock, unlock: Unlock, attach: Paperclip, detach: Paperclip, shared: Share2 };
const short = (s) => { const t = String(s ?? ''); return t.length > 60 ? `${t.slice(0, 57)}…` : t; };
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Who-changed-what trail on a shared ICS form (newest first). Reads `activity[]` kept by the backend.
export const FormActivityDialog = ({ open, onOpenChange, docId, api, code }) => {
  const [items, setItems] = useState(null);
  useEffect(() => { if (open) api.get(`/tactical/shared-ics-forms/${docId}`).then(r => setItems([...(r.data.activity || [])].reverse())).catch(() => setItems([])); }, [open, api, docId]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="form-activity-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide flex items-center gap-2"><History className="h-5 w-5 text-sky-300" /> ICS {code} activity</DialogTitle>
          <DialogDescription>Every edit, attachment and lock on this shared form — who, when, and what changed.</DialogDescription>
        </DialogHeader>
        <ol className="max-h-[60vh] space-y-2 overflow-y-auto pr-1" data-testid="form-activity-list">
          {items === null && <li className="text-sm text-muted-foreground">Loading…</li>}
          {items?.length === 0 && <li className="text-sm text-muted-foreground" data-testid="form-activity-empty">No activity yet.</li>}
          {items?.map((e, i) => { const Icon = ICONS[e.kind] || PencilLine; return (
            <li key={`${e.at}-${i}`} className="rounded-md border border-zinc-800 bg-card px-3 py-2" data-testid={`form-activity-${i}`}>
              <p className="flex items-center gap-2 text-sm"><Icon className={`h-4 w-4 ${e.kind === 'lock' ? 'text-amber-400' : 'text-sky-300'}`} /><span className="font-medium">{e.by}</span><span className="ml-auto text-xs text-muted-foreground tabular-nums">{day(e.at)} {fmtClock(e.at)}</span></p>
              {e.text && <p className="mt-1 text-xs text-muted-foreground">{e.text}</p>}
              {e.fields?.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {e.fields.map(f => <li key={f.name} className="truncate"><span className="text-muted-foreground">{f.name}:</span> {f.from ? <><span className="line-through text-red-300/80">{short(f.from)}</span> → </> : null}<span className="text-emerald-300">{f.to ? short(f.to) : '(cleared)'}</span></li>)}
                </ul>
              )}
            </li>
          ); })}
        </ol>
      </DialogContent>
    </Dialog>
  );
};
