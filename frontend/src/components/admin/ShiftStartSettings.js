import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';

const pad = (n) => String(n).padStart(2, '0');
const MINUTES = ['00', '15', '30', '45'];
export const formatShiftTime = (hhmm, fmt) => {
  const [h, m] = hhmm.split(':').map(Number);
  return fmt === '24h' ? `${pad(h)}${pad(m)} hrs` : `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};

// Admin: shift change time (regular or military) used by add-to-calendar files in overtime and shift-trade emails
export const ShiftStartSettings = () => {
  const { api } = useAuth();
  const [saved, setSaved] = useState(null);
  const [fmt, setFmt] = useState('12h');
  const [h24, setH24] = useState(7);
  const [min, setMin] = useState('00');
  useEffect(() => {
    api.get('/tenants/settings/shift-start').then(r => {
      setSaved(r.data); setFmt(r.data.time_format);
      const [h, m] = r.data.shift_start_time.split(':');
      setH24(Number(h)); setMin(m);
    }).catch(() => {});
  }, [api]);

  const value = `${pad(h24)}:${min}`;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 || 12;
  const set12 = (h, ap) => setH24((Number(h) % 12) + (ap === 'PM' ? 12 : 0));

  const save = async () => {
    try {
      const r = await api.put('/tenants/settings/shift-start', { shift_start_time: value, time_format: fmt });
      setSaved(r.data);
      toast.success(`Shift start time saved: ${formatShiftTime(r.data.shift_start_time, r.data.time_format)}`);
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); }
  };

  if (!saved) return null;
  const dirty = value !== saved.shift_start_time || fmt !== saved.time_format;
  const mins = MINUTES.includes(min) ? MINUTES : [...MINUTES, min].sort();
  return (
    <Card data-testid="shift-start-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5 text-red-500" /> Shift start time</CardTitle>
        <CardDescription>When your shifts change over (department time). Calendar files in overtime and shift-trade emails start at this time.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="inline-flex rounded-lg border p-1" data-testid="shift-time-format">
          {[['12h', 'Regular (7:00 AM)'], ['24h', 'Military (0700)']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFmt(k)} data-testid={`shift-time-format-${k}`}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${fmt === k ? 'bg-red-500 text-white' : 'text-muted-foreground hover:bg-muted'}`}>{l}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fmt === '24h' ? (
            <Select value={pad(h24)} onValueChange={v => setH24(Number(v))}>
              <SelectTrigger className="w-20" data-testid="shift-start-hour"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 24 }, (_, i) => <SelectItem key={i} value={pad(i)}>{pad(i)}</SelectItem>)}</SelectContent>
            </Select>
          ) : (
            <Select value={String(h12)} onValueChange={v => set12(v, ampm)}>
              <SelectTrigger className="w-20" data-testid="shift-start-hour"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 12 }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{i + 1}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <span className="font-bold">{fmt === '24h' ? '' : ':'}</span>
          <Select value={min} onValueChange={setMin}>
            <SelectTrigger className="w-20" data-testid="shift-start-minute"><SelectValue /></SelectTrigger>
            <SelectContent>{mins.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
          {fmt === '12h' && (
            <Select value={ampm} onValueChange={v => set12(h12, v)}>
              <SelectTrigger className="w-20" data-testid="shift-start-ampm"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="AM">AM</SelectItem><SelectItem value="PM">PM</SelectItem></SelectContent>
            </Select>
          )}
          <span className="text-sm text-muted-foreground" data-testid="shift-start-preview">= {formatShiftTime(value, fmt)}</span>
          <Button size="sm" onClick={save} disabled={!dirty} data-testid="shift-start-save">Save</Button>
        </div>
      </CardContent>
    </Card>
  );
};
