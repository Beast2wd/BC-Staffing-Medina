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
import { StationPicker, PersonnelPicker } from './StationPicker';
import { tourRangeFrom } from '../../utils/tourUtils';
import { formatDisplayDate } from '../../utils/dateUtils';

const REASONS = ['Minimum staffing', 'Cover vacancy', 'Deployment backfill', 'Training', 'Apparatus out of service', 'Other'];

// Shared "Move Personnel" dialog. preset: { personnelId?, toStationId?, fromStationId?, date }
export const FillInDialog = ({ open, onOpenChange, preset, onSaved }) => {
  const { api } = useAuth();
  const [personnel, setPersonnel] = useState([]);
  const [stations, setStations] = useState([]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ personnel_id: '', to_station_id: '', start_date: '', end_date: '', reason: REASONS[0], notes: '' });
  const [duration, setDuration] = useState('shift'); // shift | tour | custom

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
    setDuration('shift');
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
            <PersonnelPicker value={form.personnel_id} onChange={(v) => setForm({ ...form, personnel_id: v })} personnel={candidates} stations={stations} testId="fillin-personnel" />
          </div>

          <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-3 text-sm">
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">From (home)</p>
              <p className="font-medium" data-testid="fillin-from-station">{fromStation ? stationLabel(fromStation) : '—'}</p>
            </div>
            <ArrowRight className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">To</p>
              <StationPicker
                value={form.to_station_id}
                onChange={(v) => setForm({ ...form, to_station_id: v })}
                stations={stations}
                exclude={person?.station_id ? [person.station_id] : []}
                highlightBattalionId={fromStation?.battalion_id}
                className="h-8"
                testId="fillin-to-station"
              />
            </div>
          </div>
          {fromStation && toStation && (
            <Badge className={fromStation.battalion_id === toStation.battalion_id ? 'bg-blue-500' : 'bg-purple-500'} data-testid="fillin-scope-badge">
              {fromStation.battalion_id === toStation.battalion_id ? 'In Battalion Fill-In' : 'Out of Battalion Fill-In'}
            </Badge>
          )}

          <div>
            <Label>Duration</Label>
            {(() => { const tour = tourRangeFrom(form.start_date); return (
              <div className="grid grid-cols-3 gap-2 mt-1" data-testid="fillin-duration">
                {[
                  ['shift', 'This shift', `Day ${tour.day} only · ${formatDisplayDate(form.start_date)}`],
                  ['tour', 'Whole tour', tour.day === 1 ? `Day 1 + Day 2 · through ${formatDisplayDate(tour.end)}` : 'Day 2 today · tour ends tonight'],
                  ['custom', 'Custom dates', 'Pick start / end'],
                ].map(([val, title, hint]) => (
                  <button
                    key={val} type="button"
                    onClick={() => { setDuration(val); if (val === 'shift') setForm(f => ({ ...f, end_date: f.start_date })); if (val === 'tour') setForm(f => ({ ...f, end_date: tourRangeFrom(f.start_date).end })); }}
                    className={`rounded-md border px-2 py-2 text-left transition-colors ${duration === val ? 'border-teal-500 bg-teal-500/10' : 'border-border hover:bg-muted/40'}`}
                    data-testid={`fillin-duration-${val}`}
                  >
                    <span className="block text-sm font-medium">{title}</span>
                    <span className="block text-[11px] text-muted-foreground leading-tight">{hint}</span>
                  </button>
                ))}
              </div>
            ); })()}
          </div>

          {duration === 'custom' ? (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Start Date</Label>
                <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value, end_date: form.end_date < e.target.value ? e.target.value : form.end_date })} data-testid="fillin-start-date" />
              </div>
              <div>
                <Label>End Date</Label>
                <Input type="date" value={form.end_date} min={form.start_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} data-testid="fillin-end-date" />
              </div>
            </div>
          ) : (
            <div>
              <Label>Date</Label>
              <Input type="date" value={form.start_date} onChange={(e) => { const d = e.target.value; setForm({ ...form, start_date: d, end_date: duration === 'tour' ? tourRangeFrom(d).end : d }); }} data-testid="fillin-start-date" />
            </div>
          )}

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
