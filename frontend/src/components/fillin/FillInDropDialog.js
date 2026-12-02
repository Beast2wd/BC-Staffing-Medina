import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { ArrowRight, AlertTriangle, Clock } from 'lucide-react';
import { tourRangeFrom } from '../../utils/tourUtils';
import { formatDisplayDate } from '../../utils/dateUtils';
import { posLabel, seatText } from '../../utils/ridingPositions';
import { SeatFlag } from '../apparatus/SeatFlag';

const REASONS = ['Minimum staffing', 'Cover vacancy', 'Deployment backfill', 'Training', 'Apparatus out of service', 'Other'];
const SEATS = ['A', 'B', 'C', 'D'];

// Popup after a drag/drop on Day of Staffing. drop: { personnelId, name, fromStationId, fromLabel, toStationId, toLabel, apparatus?, date, inBattalion, takenSeats? }
export const FillInDropDialog = ({ open, onOpenChange, drop, onSaved }) => {
  const { api } = useAuth();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ reason: REASONS[0], notes: '', duration: 'shift', position: '' });
  const [now, setNow] = useState(new Date());

  useEffect(() => { if (open) { setForm({ reason: drop?.defaults?.reason || REASONS[0], notes: drop?.defaults?.notes || '', duration: drop?.defaults?.duration || 'shift', position: drop?.defaults?.position || '' }); setNow(new Date()); } }, [open, drop]);

  if (!drop) return null;
  const tour = tourRangeFrom(drop.date);
  const endDate = form.duration === 'tour' ? tour.end : drop.date;

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data } = await api.post('/fill-ins', {
        personnel_id: drop.personnelId, to_station_id: drop.toStationId, start_date: drop.date, end_date: endDate,
        reason: form.reason, notes: form.notes, apparatus_name: drop.apparatus || null, position: drop.apparatus && form.position ? form.position : null,
      });
      toast.success(`${drop.name} filling in at ${drop.toLabel}${drop.apparatus ? ` · ${drop.apparatus}${form.position ? ' ' + seatText(form.position) : ''}` : ''}`);
      if (data.warning) toast.warning(data.warning, { duration: 8000, icon: <AlertTriangle className="h-4 w-4" /> });
      onOpenChange(false);
      onSaved?.(data);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to record fill-in');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="fillin-drop-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase">Fill-In / Detail</DialogTitle>
          <DialogDescription className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {now.toLocaleString([], { month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · logged to both stations' worksheet remarks</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-3 text-sm">
            <div className="flex-1">
              <p className="font-medium" data-testid="fillin-drop-name">{drop.name}</p>
              <p className="text-xs text-muted-foreground">from {drop.fromLabel}</p>
            </div>
            <ArrowRight className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1 text-right">
              <p className="font-medium" data-testid="fillin-drop-target">{drop.toLabel}</p>
              <p className="text-xs text-muted-foreground">{drop.apparatus || 'Unassigned (seat later)'}</p>
            </div>
          </div>
          <Badge className={drop.inBattalion ? 'bg-blue-500' : 'bg-purple-500'}>{drop.inBattalion ? 'In Battalion Fill-In' : 'Out of Battalion Fill-In'}</Badge>

          {drop.apparatus && (
            <div>
              <Label>Riding position on {drop.apparatus}</Label>
              <div className="flex gap-2 mt-1" data-testid="fillin-drop-seats">
                {SEATS.map(seat => {
                  const taken = drop.takenSeats?.[seat];
                  return (
                    <button key={seat} type="button" onClick={() => setForm({ ...form, position: form.position === seat ? '' : seat })}
                      className={`flex-1 rounded-md border py-2 text-sm font-semibold transition-colors ${form.position === seat ? 'border-teal-500 bg-teal-500/15' : taken ? 'border-amber-500/50 text-amber-500' : 'hover:bg-muted/40'}`}
                      title={taken ? `Currently ${taken} — selecting replaces them in this seat` : ''} data-testid={`fillin-drop-seat-${seat}`}>
                      {posLabel(seat)}{taken && <span className="block text-[10px] font-normal truncate px-1">{taken}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">{form.position ? seatText(form.position) : 'No seat selected — rides unassigned on this apparatus'}</p>
              {form.position && <div className="mt-1"><SeatFlag person={drop.person} code={form.position} apparatusName={drop.apparatus} testId="fillin-drop-seat-flag" /></div>}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {[['shift', 'This shift', `Day ${tour.day} · ${formatDisplayDate(drop.date)}`], ['tour', 'Whole tour', tour.day === 1 ? `Through ${formatDisplayDate(tour.end)}` : 'Day 2 — ends tonight']].map(([val, title, hint]) => (
              <button key={val} type="button" onClick={() => setForm({ ...form, duration: val })} className={`rounded-md border px-3 py-2 text-left ${form.duration === val ? 'border-teal-500 bg-teal-500/10' : 'hover:bg-muted/40'}`} data-testid={`fillin-drop-duration-${val}`}>
                <span className="block text-sm font-medium">{title}</span><span className="block text-[11px] text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          <div>
            <Label>Reason</Label>
            <Select value={form.reason} onValueChange={(v) => setForm({ ...form, reason: v })}>
              <SelectTrigger data-testid="fillin-drop-reason"><SelectValue /></SelectTrigger>
              <SelectContent>{REASONS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional — added to the remarks line" data-testid="fillin-drop-notes" />
          </div>
          <Button onClick={handleSave} disabled={saving} className="w-full" data-testid="fillin-drop-save">Record Fill-In</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
