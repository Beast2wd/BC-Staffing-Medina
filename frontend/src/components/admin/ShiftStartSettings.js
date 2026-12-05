import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';

// Admin: shift change time used by add-to-calendar files in overtime and shift-trade emails
export const ShiftStartSettings = () => {
  const { api } = useAuth();
  const [time, setTime] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { api.get('/tenants/settings/shift-start').then(r => { setTime(r.data.shift_start_time); setSaved(r.data.shift_start_time); }).catch(() => {}); }, [api]);

  const save = async () => {
    try {
      const r = await api.put('/tenants/settings/shift-start', { shift_start_time: time });
      setSaved(r.data.shift_start_time);
      toast.success('Shift start time saved');
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); }
  };

  if (!saved) return null;
  return (
    <Card data-testid="shift-start-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5 text-red-500" /> Shift start time</CardTitle>
        <CardDescription>When your shifts change over (department time). Calendar files in overtime and shift-trade emails start at this time.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Input type="time" value={time} onChange={e => setTime(e.target.value)} className="w-36" data-testid="shift-start-input" />
        <Button size="sm" onClick={save} disabled={!time || time === saved} data-testid="shift-start-save">Save</Button>
      </CardContent>
    </Card>
  );
};
