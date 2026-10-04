import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { ArrowRight, AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { formatDisplayDate } from '../../utils/dateUtils';
import { Checkbox } from '../ui/checkbox';
import { tourRangeFrom } from '../../utils/tourUtils';

// One-tap confirm after a drop. quick: { mode: 'fillin'|'reroute', name, fromLabel, toLabel, date, inBattalion, personnelId?, toStationId, fillIn? }
export const FillInQuickConfirm = ({ open, onOpenChange, quick, onSaved, onDetails }) => {
  const { api } = useAuth();
  const [saving, setSaving] = useState(false);
  const [wholeTour, setWholeTour] = useState(false);
  useEffect(() => { if (open) setWholeTour(false); }, [open]);
  if (!quick) return null;
  const isReroute = quick.mode === 'reroute';
  const tour = tourRangeFrom(quick.date);
  const endDate = wholeTour && tour.day === 1 ? tour.end : quick.date;

  const handleMove = async () => {
    setSaving(true);
    try {
      const { data } = isReroute
        ? await api.post(`/fill-ins/${quick.fillIn.id}/reroute`, { to_station_id: quick.toStationId, date: quick.date })
        : await api.post('/fill-ins', { personnel_id: quick.personnelId, to_station_id: quick.toStationId, start_date: quick.date, end_date: endDate });
      toast.success(`${quick.name} ${isReroute ? 're-routed to' : 'filling in at'} ${quick.toLabel}`);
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
      <DialogContent className="max-w-sm" data-testid="fillin-quick-confirm">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase text-base">{isReroute ? 'Re-route Fill-In' : 'Fill In'}</DialogTitle>
          <DialogDescription data-testid="fillin-quick-text">
            {isReroute ? 'Send' : 'Fill in'} <span className="font-semibold text-foreground">{quick.name}</span> {isReroute ? 'on to' : 'at'} <span className="font-semibold text-foreground">{quick.toLabel}</span> for this shift ({formatDisplayDate(quick.date)})?
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
          <span className="text-muted-foreground">{quick.fromLabel}</span>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{quick.toLabel}</span>
          <Badge className={`ml-auto text-[10px] ${quick.inBattalion ? 'bg-blue-500' : 'bg-purple-500'}`}>{quick.inBattalion ? 'In Battalion' : 'Out of Battalion'}</Badge>
        </div>
        {!isReroute && tour.day === 1 && (
          <label className="flex items-center gap-2 text-sm cursor-pointer" htmlFor="quick-whole-tour">
            <Checkbox id="quick-whole-tour" checked={wholeTour} onCheckedChange={(v) => setWholeTour(!!v)} data-testid="fillin-quick-whole-tour" />
            <span>Whole tour — also Day 2 ({formatDisplayDate(tour.end)})</span>
          </label>
        )}
        {!isReroute && tour.day === 2 && <p className="text-xs text-muted-foreground">Day 2 of tour — fill-in ends tonight.</p>}
        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={() => { onOpenChange(false); onDetails?.(quick); }} disabled={saving} data-testid="fillin-quick-details-btn">
            <SlidersHorizontal className="h-4 w-4 mr-2" /> Move with details…
          </Button>
          <Button className="flex-1" onClick={handleMove} disabled={saving} data-testid="fillin-quick-move-btn">Move</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
