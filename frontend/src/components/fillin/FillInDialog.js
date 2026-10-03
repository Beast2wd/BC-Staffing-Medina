import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { ArrowRight, AlertTriangle } from 'lucide-react';

const REASONS = ['Minimum staffing', 'Cover vacancy', 'Deployment backfill', 'Training', 'Apparatus out of service', 'Other'];

// Shared "Move Personnel" dialog. preset: { personnelId?, toStationId?, fromStationId?, date }
export const FillInDialog = ({ open, onOpenChange, preset, onSaved }) => {
  const { api } = useAuth();
  const [personnel, setPersonnel] = useState([]);
  const [stations, setStations] = useState([]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ personnel_id: '', to_station_id: '', start_date: '', end_date: '', reason: REASONS[0], notes: '' });

  useEffect(() => {
    if (!open) return;
    Promise.all([api.get('/personnel'), api.get('/stations')]).then(([p, s]) => {
      setPersonnel(p.data.filter(x => x.is_active !== false && x.station_id));
      setStations(s.data);
    }).catch(() => toast.error('Failed to load personnel/stations'));
    setForm({
      personnel_id: preset?.personnelId || '',
      to_station_id: preset?.toStationId || '',
      start_date: preset?.date || new Date().toISOString().split('T')[0],
      end_date: preset?.date || new Date().toISOString().split('T')[0],
      reason: REASONS[0],
      notes: ''
    });
  }, [open, preset, api]);

  const person = personnel.find(p => p.id === form.personnel_id);
  const fromStation = stations.find(s => s.id === person?.station_id);
  const toStation = stations.find(s => s.id === form.to_station_id);
  const candidates = preset?.fromStationId ? personnel.filter(p => p.station_id === preset.fromStationId) : personnel;
  const stationLabel = (s) => `Station ${s.station_number}${s.name && s.name !== `Station ${s.station_number}` ? ` – ${s.name}` : ''}`;

  const handleSave = async () => {
    if (!form.personnel_id || !form.to_station_id) { toast.error('Select personnel and a receiving station'); return; }
    setSaving(true);
    try {
      const { data } = await api.post('/fill-ins', form);
      toast.success(`${data.personnel_name} moved to ${toStation ? stationLabel(toStation) : 'station'}`);
      if (data.warning) toast.warning(data.warning, { duration: 8000, icon: <AlertTriangle className="h-4 w-4" /> });
      onOpenChange(false);
      onSaved?.(data);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to save fill-in');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="fillin-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase">Move Personnel / Fill-In</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Personnel</Label>
            <Select value={form.personnel_id} onValueChange={(v) => setForm({ ...form, personnel_id: v })}>
              <SelectTrigger data-testid="fillin-personnel-select"><SelectValue placeholder="Select personnel" /></SelectTrigger>
              <SelectContent>
                {candidates.map(p => {
                  const st = stations.find(s => s.id === p.station_id);
                  return <SelectItem key={p.id} value={p.id}>{p.rank} {p.name}{st ? ` · Sta ${st.station_number} ${p.shift || ''}` : ''}</SelectItem>;
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-3 text-sm">
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">From (home)</p>
              <p className="font-medium" data-testid="fillin-from-station">{fromStation ? stationLabel(fromStation) : '—'}</p>
            </div>
            <ArrowRight className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">To</p>
              <Select value={form.to_station_id} onValueChange={(v) => setForm({ ...form, to_station_id: v })}>
                <SelectTrigger className="h-8" data-testid="fillin-to-station-select"><SelectValue placeholder="Receiving station" /></SelectTrigger>
                <SelectContent>
                  {stations.filter(s => s.id !== person?.station_id).map(s => <SelectItem key={s.id} value={s.id}>{stationLabel(s)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {fromStation && toStation && (
            <Badge className={fromStation.battalion_id === toStation.battalion_id ? 'bg-blue-500' : 'bg-purple-500'} data-testid="fillin-scope-badge">
              {fromStation.battalion_id === toStation.battalion_id ? 'In Battalion Fill-In' : 'Out of Battalion Fill-In'}
            </Badge>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Start Date</Label>
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value, end_date: form.end_date < e.target.value ? e.target.value : form.end_date })} data-testid="fillin-start-date" />
            </div>
            <div>
              <Label>End Date <span className="text-muted-foreground text-xs">(same day = this shift only)</span></Label>
              <Input type="date" value={form.end_date} min={form.start_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} data-testid="fillin-end-date" />
            </div>
          </div>

          <div>
            <Label>Reason</Label>
            <Select value={form.reason} onValueChange={(v) => setForm({ ...form, reason: v })}>
              <SelectTrigger data-testid="fillin-reason-select"><SelectValue /></SelectTrigger>
              <SelectContent>{REASONS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} data-testid="fillin-notes" />
          </div>

          <Button onClick={handleSave} disabled={saving} className="w-full" data-testid="fillin-save-btn">
            Move Personnel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
