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
import { StationPicker } from './StationPicker';
import { posLabel, seatText } from '../../utils/ridingPositions';

const REASONS = ['Minimum staffing', 'Cover vacancy', 'Deployment backfill', 'Training', 'Apparatus out of service', 'Other'];
const SEATS = ['A', 'B', 'C', 'D'];
const NO_APPARATUS = '__none__';

export const stationLabel = (s) => s ? `Station ${s.station_number}${s.name && s.name !== `Station ${s.station_number}` ? ` – ${s.name}` : ''}` : '—';

// Second-step moves for someone already filling in. move: { mode: 'reroute'|'return', fillIn, toStationId?, apparatus?, position?, date, getTakenSeats?(apparatus) }
export const FillInMoveDialog = ({ open, onOpenChange, move, onSaved }) => {
  const { api } = useAuth();
  const [saving, setSaving] = useState(false);
  const [stations, setStations] = useState([]);
  const [form, setForm] = useState({ to_station_id: '', reason: REASONS[0], notes: '', apparatus: '', position: '' });

  useEffect(() => {
    if (!open) return;
    api.get('/stations').then(r => setStations(r.data)).catch(() => toast.error('Failed to load stations'));
    setForm({ to_station_id: move?.toStationId || '', reason: move?.reason || REASONS[0], notes: move?.notes || '', apparatus: move?.apparatus || '', position: move?.position || '' });
  }, [open, move, api]);

  if (!move?.fillIn) return null;
  const { fillIn, date, mode } = move;
  const home = stations.find(s => s.id === fillIn.from_station_id);
  const current = stations.find(s => s.id === fillIn.to_station_id);
  const target = mode === 'return' ? home : stations.find(s => s.id === form.to_station_id);
  const multiDay = fillIn.start_date !== fillIn.end_date;
  const startsToday = date <= fillIn.start_date;
  const takenSeats = form.apparatus ? (move.getTakenSeats?.(form.apparatus) || {}) : {};

  const handleSave = async () => {
    if (mode === 'reroute' && !form.to_station_id) { toast.error('Select a receiving station'); return; }
    setSaving(true);
    try {
      const url = `/fill-ins/${fillIn.id}/${mode}`;
      const body = mode === 'return'
        ? { date, notes: form.notes, apparatus_name: form.apparatus || null, position: form.apparatus && form.position ? form.position : null }
        : { date, to_station_id: form.to_station_id, reason: form.reason, notes: form.notes };
      const { data } = await api.post(url, body);
      toast.success(mode === 'return' ? `${fillIn.personnel_name} returned to ${stationLabel(home)}${form.apparatus ? ` · ${form.apparatus}${form.position ? ' ' + seatText(form.position) : ''}` : ''}` : `${fillIn.personnel_name} re-routed to ${stationLabel(target)}`);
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
                <div className="font-medium" data-testid="fillin-move-target">{stationLabel(home)} <Badge variant="outline" className="ml-1 text-[10px]">Home</Badge></div>
              ) : (
                <StationPicker
                  value={form.to_station_id}
                  onChange={(v) => setForm({ ...form, to_station_id: v })}
                  stations={stations}
                  exclude={[fillIn.to_station_id, fillIn.from_station_id]}
                  highlightBattalionId={home?.battalion_id}
                  className="h-8"
                  testId="fillin-move-to"
                />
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
          {mode === 'return' && (
            <div>
              <Label>Riding assignment at {stationLabel(home)}</Label>
              <Select value={form.apparatus || NO_APPARATUS} onValueChange={(v) => setForm({ ...form, apparatus: v === NO_APPARATUS ? '' : v, position: '' })}>
                <SelectTrigger data-testid="fillin-return-apparatus-select"><SelectValue placeholder="Select apparatus" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_APPARATUS}>Unassigned (seat later)</SelectItem>
                  {(home?.apparatus || []).map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                </SelectContent>
              </Select>
              {form.apparatus && (
                <>
                  <div className="flex gap-2 mt-2" data-testid="fillin-return-seats">
                    {SEATS.map(seat => {
                      const taken = takenSeats[seat];
                      return (
                        <button key={seat} type="button" onClick={() => setForm({ ...form, position: form.position === seat ? '' : seat })}
                          className={`flex-1 rounded-md border py-2 text-sm font-semibold transition-colors ${form.position === seat ? 'border-teal-500 bg-teal-500/15' : taken ? 'border-amber-500/50 text-amber-500' : 'hover:bg-muted/40'}`}
                          title={taken ? `Currently ${taken}` : seatText(seat)} data-testid={`fillin-return-seat-${seat}`}>
                          {posLabel(seat)}{taken && <span className="block text-[10px] font-normal truncate">{taken}</span>}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">{form.position ? seatText(form.position) : 'No seat selected — rides unassigned on this apparatus'}</p>
                </>
              )}
            </div>
          )}
          <div>
            <Label>Notes</Label>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} data-testid="fillin-move-notes" />
          </div>
          <p className="text-xs text-muted-foreground">Worksheet fill-in (+/−) cells recount automatically. Riding positions at {stationLabel(current)} are cleared{mode === 'return' ? '.' : '; assign a seat at the new station below.'}</p>
          <Button onClick={handleSave} disabled={saving} className="w-full" data-testid="fillin-move-save-btn">
            {mode === 'return' ? 'Return to Home Station' : 'Re-route Personnel'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
