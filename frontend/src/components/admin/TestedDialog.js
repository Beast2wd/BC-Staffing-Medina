import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from 'sonner';
import { Loader2, RotateCcw } from 'lucide-react';

const today = () => new Date().toISOString().slice(0, 10);

// Admin: record a completed flow (pack) or hydro (cylinder) test — writes the dated log entry and rolls the due date forward
export const TestedDialog = ({ api, target, onClose, onDone, intervalText }) => {
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) { setDate(today()); setNote(''); } }, [target]);
  if (!target) return null;
  const isPack = target.kind === 'pack';
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/truck-checks/${isPack ? 'packs' : 'cylinders'}/${target.id}/tested`, { date, note: note || null });
      toast.success(`${isPack ? 'Flow' : 'Hydro'} test logged for ${target.serial} — next due ${isPack ? r.data.flow_test_due : r.data.hydro_due}`);
      onDone?.(r.data); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not log the test'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md" data-testid="tested-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wider">{isPack ? 'Flow test done' : 'Hydro test done'} — {target.serial}</DialogTitle>
          <DialogDescription>Adds a dated entry to the SCBA test log and moves the due date {intervalText ? `${intervalText} ahead` : 'forward'}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div><Label className="text-xs">Test date</Label><Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="h-9" data-testid="tested-date" /></div>
          <div><Label className="text-xs">Tester / vendor / result <span className="text-muted-foreground">(optional)</span></Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={isPack ? 'e.g. Posichek, Acme SCBA Service — passed' : 'e.g. Acme Hydro Testing, cert #1234'} className="h-9" data-testid="tested-note" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} data-testid="tested-cancel">Cancel</Button>
          <Button onClick={save} disabled={busy || !date} data-testid="tested-save">{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1 h-4 w-4" />} Log test &amp; reset due date</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
