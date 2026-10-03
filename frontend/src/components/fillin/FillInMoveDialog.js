import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { ArrowRight, AlertTriangle, Home, Repeat } from 'lucide-react';
import { formatDisplayDate } from '../../utils/dateUtils';

const REASONS = ['Minimum staffing', 'Cover vacancy', 'Deployment backfill', 'Training', 'Apparatus out of service', 'Other'];

export const stationLabel = (s) => s ? `Station ${s.station_number}${s.name && s.name !== `Station ${s.station_number}` ? ` – ${s.name}` : ''}` : '—';

// Second-step moves for someone already filling in. move: { mode: 'reroute'|'return', fillIn, toStationId?, date }
export const FillInMoveDialog = ({ open, onOpenChange, move, onSaved }) => {
  const { api } = useAuth();
  const [saving, setSaving] = useState(false);
  const [stations, setStations] = useState([]);
  const [form, setForm] = useState({ to_station_id: '', reason: REASONS[0], notes: '' });

  useEffect(() => {
    if (!open) return;
    api.get('/stations').then(r => setStations(r.data)).catch(() => toast.error('Failed to load stations'));
    setForm({ to_station_id: move?.toStationId || '', reason: REASONS[0], notes: '' });
  }, [open, move, api]);

  if (!move?.fillIn) return null;
  const { fillIn, date, mode } = move;
  const home = stations.find(s => s.id === fillIn.from_station_id);
  const current = stations.find(s => s.id === fillIn.to_station_id);
  const target = mode === 'return' ? home : stations.find(s => s.id === form.to_station_id);
  const multiDay = fillIn.start_date !== fillIn.end_date;
  const startsToday = date <= fillIn.start_date;

  const handleSave = async () => {
    if (mode === 'reroute' && !form.to_station_id) { toast.error('Select a receiving station'); return; }
    setSaving(true);
    try {
      const url = `/fill-ins/${fillIn.id}/${mode}`;
      const body = mode === 'return' ? { date, notes: form.notes } : { date, ...form };
      const { data } = await api.post(url, body);
      toast.success(mode === 'return' ? `${fillIn.personnel_name} returned to ${stationLabel(home)}` : `${fillIn.personnel_name} re-routed to ${stationLabel(target)}`);
      if (data.warning) toast.warning(data.warning, { duration: 8000, icon: <AlertTriangle className="h-4 w-4" /> });
      onOpenChange(false);
      onSaved?.(data);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to move personnel');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="fillin-move-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase flex items-center gap-2">
            {mode === 'return' ? <Home className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
            {mode === 'return' ? 'Return to Home Station' : 'Re-route Fill-In'}
          </DialogTitle>
          <DialogDescription>
            {fillIn.personnel_name} · effective {formatDisplayDate(date)}
            {multiDay && !startsToday && ` (fill-in at ${stationLabel(current)} ends ${formatDisplayDate(date)})`}
            {multiDay && startsToday && mode === 'return' && ' (entire fill-in removed)'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-3 text-sm">
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">Currently at</p>
              <p className="font-medium" data-testid="fillin-move-current">{stationLabel(current)}</p>
              <p className="text-[11px] text-muted-foreground">Home: {stationLabel(home)}</p>
            </div>
            <ArrowRight className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">To</p>
              {mode === 'return' ? (
                <p className="font-medium" data-testid="fillin-move-target">{stationLabel(home)} <Badge variant="outline" className="ml-1 text-[10px]">Home</Badge></p>
              ) : (
                <Select value={form.to_station_id} onValueChange={(v) => setForm({ ...form, to_station_id: v })}>
                  <SelectTrigger className="h-8" data-testid="fillin-move-to-select"><SelectValue placeholder="Receiving station" /></SelectTrigger>
                  <SelectContent>
                    {stations.filter(s => s.id !== fillIn.to_station_id && s.id !== fillIn.from_station_id).map(s => <SelectItem key={s.id} value={s.id}>{stationLabel(s)}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          {mode === 'reroute' && home && target && (
            <Badge className={home.battalion_id === target.battalion_id ? 'bg-blue-500' : 'bg-purple-500'} data-testid="fillin-move-scope-badge">
              {home.battalion_id === target.battalion_id ? 'In Battalion Fill-In' : 'Out of Battalion Fill-In'}
            </Badge>
          )}
          {mode === 'reroute' && (
            <div>
              <Label>Reason</Label>
              <Select value={form.reason} onValueChange={(v) => setForm({ ...form, reason: v })}>
                <SelectTrigger data-testid="fillin-move-reason-select"><SelectValue /></SelectTrigger>
                <SelectContent>{REASONS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} data-testid="fillin-move-notes" />
          </div>
          <p className="text-xs text-muted-foreground">Worksheet fill-in (+/−) cells recount automatically. Riding positions at {stationLabel(current)} are cleared; assign a seat at the new station below.</p>
          <Button onClick={handleSave} disabled={saving} className="w-full" data-testid="fillin-move-save-btn">
            {mode === 'return' ? 'Return to Home Station' : 'Re-route Personnel'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
