import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Button } from '../ui/button';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { CalendarCheck, Save } from 'lucide-react';

// Admin: cap on personnel off per shift (request calendar / approval warnings) and shift-trade payback tracking.
export const LeaveRequestSettings = () => {
  const { api } = useAuth();
  const [maxOff, setMaxOff] = useState(0);
  const [payback, setPayback] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.get('/tenants/me').then(r => { const s = r.data.settings || {}; setMaxOff(s.max_off_per_shift ?? 0); setPayback(!!s.trade_payback_tracking); }).catch(() => {}); }, [api]);
  const save = async () => {
    setSaving(true);
    try { await api.put('/tenants/settings', { max_off_per_shift: Number(maxOff) || 0, trade_payback_tracking: payback }); toast.success('Leave & trade settings saved'); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setSaving(false); }
  };
  return (
    <Card data-testid="leave-request-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarCheck className="h-5 w-5" /> Leave Requests &amp; Shift Trades</CardTitle>
        <CardDescription>Used by the Request Calendar and the approval panels in Leave Management.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="max-off">Max personnel off per shift</Label>
          <Input id="max-off" type="number" min="0" value={maxOff} onChange={e => setMaxOff(e.target.value)} data-testid="max-off-input" />
          <p className="text-xs text-muted-foreground">Approved leave on a shift day at or above this number turns red on the calendar and warns the approving officer. 0 = no limit.</p>
        </div>
        <div className="flex items-center justify-between rounded-lg border p-3">
          <div><p className="font-medium">Track shift-trade payback</p><p className="text-xs text-muted-foreground">Keeps a running tally per member of shifts covered for them vs shifts they covered; shown on profiles and the Shift Trade tab.</p></div>
          <Switch checked={payback} onCheckedChange={setPayback} data-testid="payback-switch" />
        </div>
        <Button onClick={save} disabled={saving} data-testid="leave-settings-save"><Save className="mr-2 h-4 w-4" /> {saving ? 'Saving…' : 'Save'}</Button>
      </CardContent>
    </Card>
  );
};
