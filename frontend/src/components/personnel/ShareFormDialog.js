import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

// Tag a shared ICS form to an incident: pick a tactical board or type the incident by hand.
export const ShareFormDialog = ({ open, onOpenChange, title, onSubmit }) => {
  const { api } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [incidentId, setIncidentId] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setIncidentId(''); setLabel(''); api.get('/tactical/shared-ics-forms/incidents').then(r => setIncidents(r.data)).catch(() => setIncidents([])); } }, [open, api]);
  const ok = incidentId || label.trim();
  const submit = async () => {
    setBusy(true);
    try { await onSubmit({ incident_id: incidentId || null, incident_label: label.trim() || null }); onOpenChange(false); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="share-form-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide">{title || 'Share this form'}</DialogTitle>
          <DialogDescription>Everyone in the department can open it and add to it. Which incident is it for?</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-xs uppercase tracking-wide text-muted-foreground">Command board
            <select value={incidentId} onChange={e => setIncidentId(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="share-incident-select">
              <option value="">— none / not on a board —</option>
              {incidents.map(i => <option key={i.id} value={i.id}>#{i.number} · {i.address || i.incident_type || 'Incident'}{i.status === 'active' ? ' (active)' : ''}</option>)}
            </select>
          </label>
          <label className="block text-xs uppercase tracking-wide text-muted-foreground">Or type the incident
            <Input value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. 2026-0142 · 410 Main St MVC" className="mt-1" data-testid="share-incident-label" />
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="share-cancel">Cancel</Button>
          <Button onClick={submit} disabled={!ok || busy} className="bg-sky-600 hover:bg-sky-500" data-testid="share-confirm">{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Share</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
