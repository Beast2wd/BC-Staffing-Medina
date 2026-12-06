import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { SeatFlag } from '../apparatus/SeatFlag';
import { useNotifyPrompt } from '../apparatus/useNotifyPrompt';
import { useAuth } from '../../context/AuthContext';
import { posLabel, seatText, RIDING_CODES } from '../../utils/ridingPositions';
import { toast } from 'sonner';

// Seat a member on an apparatus at the station they are already at (click-to-assign or same-station drag on Day of Staffing).
// seat: { person, name, station, apparatus, date, shift, assignments (that station's apparatus assignments) }
export const SeatAssignDialog = ({ seat, onClose, onSaved }) => {
  const { api } = useAuth();
  const [askNotify, notifyDialog] = useNotifyPrompt();
  const [position, setPosition] = useState('');
  const [saving, setSaving] = useState(false);
  const pid = seat?.person?.id;
  const target = seat?.assignments.find(a => a.apparatus_name === seat.apparatus);
  const nameOf = (id) => seat?.names?.[id] || target?.personnel_names?.[id] || 'taken';
  const taken = Object.fromEntries(Object.entries(target?.position_assignments || {}).filter(([id]) => id !== pid).map(([id, code]) => [code, nameOf(id)]));

  useEffect(() => { if (seat) setPosition(target?.position_assignments?.[pid] || ''); }, [seat]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    try {
      const leaving = seat.assignments.filter(x => x.apparatus_name !== seat.apparatus && x.personnel_ids?.includes(pid));
      const affected = [...new Set([pid, ...(target?.personnel_ids || []), ...leaving.flatMap(a => a.personnel_ids)])];
      const notify = await askNotify(affected.map(id => (id === pid ? seat.name : nameOf(id))).filter(n => n !== 'taken'));
      if (notify === null) return;
      // Leave any other apparatus at this station first (drop the record if nobody is left on it)
      for (const a of leaving) {
        const rest = a.personnel_ids.filter(x => x !== pid);
        const positions = { ...(a.position_assignments || {}) }; delete positions[pid];
        if (rest.length) await api.put(`/apparatus-assignments/${a.id}?notify=${notify}`, { personnel_ids: rest, position_assignments: positions });
        else await api.delete(`/apparatus-assignments/${a.id}`);
      }
      const positions = { ...(target?.position_assignments || {}) };
      if (position) Object.keys(positions).forEach(id => { if (positions[id] === position && id !== pid) delete positions[id]; }); // whoever held the seat rides unassigned
      if (position) positions[pid] = position; else delete positions[pid];
      if (target) {
        const ids = target.personnel_ids?.includes(pid) ? target.personnel_ids : [...(target.personnel_ids || []), pid];
        await api.put(`/apparatus-assignments/${target.id}?notify=${notify}`, { personnel_ids: ids, position_assignments: positions });
      } else {
        await api.post('/apparatus-assignments', { date: seat.date, station_id: seat.station.id, apparatus_name: seat.apparatus, battalion_id: seat.station.battalion_id, shift: seat.shift, personnel_ids: [pid], position_assignments: positions });
      }
      toast.success(`${seat.name} assigned to ${seat.apparatus}${position ? ` · ${seatText(position)}` : ''}`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not assign');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {notifyDialog}
      <Dialog open={!!seat} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="max-w-md" data-testid="seat-assign-dialog">
          <DialogHeader>
            <DialogTitle>Assign to {seat?.apparatus}</DialogTitle>
            <DialogDescription>{seat?.name} · Station {seat?.station?.station_number}. Pick a riding position, or leave none to ride unassigned.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {RIDING_CODES.map(code => (
              <button key={code} type="button" onClick={() => setPosition(position === code ? '' : code)}
                className={`rounded-md border py-2 text-sm font-semibold transition-colors ${position === code ? 'border-teal-500 bg-teal-500/15' : taken[code] ? 'border-amber-500/50 text-amber-500' : 'hover:bg-muted/40'}`}
                title={taken[code] ? `${posLabel(code)}: ${taken[code]}` : posLabel(code)} data-testid={`seat-assign-pos-${code}`}>
                {posLabel(code)}{taken[code] && <span className="block text-[10px] font-normal truncate px-1">{taken[code]}</span>}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">{position ? (taken[position] ? `${taken[position]} will move to unassigned on this apparatus.` : seatText(position)) : 'No riding position selected'}</p>
          {position && <SeatFlag person={seat?.person} code={position} apparatusName={seat?.apparatus} testId="seat-assign-flag" />}
          <DialogFooter>
            <Button variant="outline" onClick={onClose} data-testid="seat-assign-cancel">Cancel</Button>
            <Button onClick={save} disabled={saving} data-testid="seat-assign-save">{saving ? 'Saving…' : 'Assign'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
