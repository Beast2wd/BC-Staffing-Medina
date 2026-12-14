import { useCallback, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';
import { BellRing } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDisplayDate } from '../../utils/dateUtils';
import { toast } from 'sonner';

// Managers: every document needing sign-off with percent signed, overdue count and reminders
export const SignoffTrackerDialog = ({ onClose, onOpenAcks }) => {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.get('/documents/tracker').then(r => setD(r.data)).catch(() => toast.error('Could not load the tracker')), [api]);
  useEffect(() => { load(); }, [load]);
  const remind = async (docs) => {
    setBusy(docs.length > 1 ? 'all' : docs[0].id);
    let sent = 0;
    for (const doc of docs) { try { sent += (await api.post(`/documents/${doc.id}/remind`)).data.sent; } catch (e) { if (docs.length === 1) toast.error(e?.response?.data?.detail || 'Could not send'); } }
    if (sent) toast.success(`Reminder sent to ${sent} member${sent === 1 ? '' : 's'}`);
    setBusy(''); load();
  };
  const overdueDocs = (d?.documents || []).filter(x => x.overdue > 0);
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85dvh] overflow-y-auto" data-testid="signoff-tracker">
        <DialogHeader><DialogTitle>Sign-off tracker</DialogTitle>
          <DialogDescription>{d?.overdue_mode === 'unsigned' ? 'Anyone who has not signed counts as overdue.' : 'Members are overdue once a document\'s due date passes.'} {d?.weekly_reminders ? 'Weekly reminder emails are on.' : 'Weekly reminder emails are off.'}</DialogDescription></DialogHeader>
        {!d ? <p className="text-sm text-muted-foreground">Loading…</p> : !d.ack_enabled ? <p className="text-sm text-muted-foreground" data-testid="tracker-off">"Read and understood" sign-off is turned off.</p> : <>
          {overdueDocs.length > 0 && <Button onClick={() => remind(overdueDocs)} disabled={!!busy} className="w-fit" data-testid="tracker-remind-all"><BellRing className="mr-1.5 h-4 w-4" />{busy === 'all' ? 'Sending…' : `Remind all overdue (${overdueDocs.reduce((a, x) => a + x.overdue, 0)})`}</Button>}
          {!d.documents.length ? <p className="py-8 text-center text-sm text-muted-foreground" data-testid="tracker-empty">No documents need a sign-off.</p> : (
            <div className="divide-y rounded-lg border">{d.documents.map(x => (
              <div key={x.id} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_11rem] sm:items-center" data-testid={`tracker-row-${x.id}`}>
                <button type="button" onClick={() => onOpenAcks(x)} className="min-w-0 text-left" data-testid={`tracker-open-${x.id}`}>
                  <p className="truncate font-medium hover:underline">{x.number ? `${x.number} · ` : ''}{x.title}</p>
                  <p className="text-xs text-muted-foreground">{[x.category, `v${x.version}`, x.due_date ? `Due ${formatDisplayDate(x.due_date)}` : 'No due date', x.last_reminded_at && `Reminded ${new Date(x.last_reminded_at).toLocaleDateString()}`].filter(Boolean).join(' · ')}</p></button>
                <div><div className="mb-1 flex justify-between text-xs"><span data-testid={`tracker-pct-${x.id}`}>{x.percent}%</span><span className="text-muted-foreground">{x.signed}/{x.total}</span></div><Progress value={x.percent} className="h-1.5" /></div>
                <div className="flex items-center gap-2 sm:justify-end">
                  {x.overdue > 0 ? <span className="text-xs font-semibold text-red-400" data-testid={`tracker-overdue-${x.id}`}>{x.overdue} overdue</span> : <span className="text-xs text-muted-foreground">None overdue</span>}
                  <Button size="sm" variant="outline" disabled={!x.overdue || !!busy} onClick={() => remind([x])} data-testid={`tracker-remind-${x.id}`}>{busy === x.id ? 'Sending…' : 'Remind'}</Button>
                </div>
              </div>))}</div>)}
        </>}
      </DialogContent>
    </Dialog>
  );
};
