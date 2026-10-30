import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Button } from '../ui/button';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { CalendarCheck, Save } from 'lucide-react';

const Row = ({ title, hint, checked, onChange, testId }) => (
  <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
    <div><p className="font-medium">{title}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testId} />
  </div>
);

// Admin: cap on personnel off per shift, shift-trade payback tracking, and day-before trade reminders.
export const LeaveRequestSettings = () => {
  const { api } = useAuth();
  const [s, setS] = useState({ max_off_per_shift: 0, trade_payback_tracking: false, trade_reminder_morning: true, trade_reminder_evening: true, leave_projection_hour: 7, leave_projection_captains: false, leave_projection_lieutenants: false });
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setS(prev => ({ ...prev, [k]: v }));
  useEffect(() => {
    api.get('/tenants/me').then(r => { const t = r.data.settings || {}; setS({ max_off_per_shift: t.max_off_per_shift ?? 0, trade_payback_tracking: !!t.trade_payback_tracking, trade_reminder_morning: t.trade_reminder_morning ?? true, trade_reminder_evening: t.trade_reminder_evening ?? true, leave_projection_hour: t.leave_projection_hour ?? 7, leave_projection_captains: !!t.leave_projection_captains, leave_projection_lieutenants: !!t.leave_projection_lieutenants }); }).catch(() => {});
  }, [api]);
  const save = async () => {
    setSaving(true);
    try { await api.put('/tenants/settings', { ...s, max_off_per_shift: Number(s.max_off_per_shift) || 0, leave_projection_hour: Number(s.leave_projection_hour) }); toast.success('Leave & trade settings saved'); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setSaving(false); }
  };
  const hourLabel = (h) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`;
  return (
    <Card data-testid="leave-request-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarCheck className="h-5 w-5" /> Leave Requests &amp; Shift Trades</CardTitle>
        <CardDescription>Used by the Request Calendar, the approval panels in Leave Management and trade reminders.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="max-off">Max personnel off per shift</Label>
          <Input id="max-off" type="number" min="0" value={s.max_off_per_shift} onChange={e => set('max_off_per_shift')(e.target.value)} data-testid="max-off-input" />
          <p className="text-xs text-muted-foreground">Approved leave on a shift day at or above this number turns red on the calendar and warns the approving officer. 0 = no limit.</p>
        </div>
        <Row title="Track shift-trade payback" hint="Keeps a running tally per member of shifts covered for them vs shifts they covered; shown on profiles and the Shift Trade tab." checked={s.trade_payback_tracking} onChange={set('trade_payback_tracking')} testId="payback-switch" />
        <p className="text-sm font-medium pt-1">Day-before trade reminders <span className="text-xs font-normal text-muted-foreground">— bell notification to both members, department time</span></p>
        <Row title="Morning reminder · 8:00 AM" hint="The morning before a traded shift." checked={s.trade_reminder_morning} onChange={set('trade_reminder_morning')} testId="reminder-morning-switch" />
        <Row title="Evening reminder · 6:00 PM" hint="The evening before a traded shift." checked={s.trade_reminder_evening} onChange={set('trade_reminder_evening')} testId="reminder-evening-switch" />
        <p className="text-sm font-medium pt-1">Tour leave projection <span className="text-xs font-normal text-muted-foreground">— first morning of each tour, the working shift's Battalion Chiefs and Deputy Chiefs get the approved vacation/holiday for the next two tours</span></p>
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="proj-hour">Send time (department time)</Label>
          <Select value={String(s.leave_projection_hour)} onValueChange={(v) => set('leave_projection_hour')(Number(v))}>
            <SelectTrigger id="proj-hour" data-testid="projection-hour-select"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">{Array.from({ length: 24 }, (_, h) => <SelectItem key={h} value={String(h)} data-testid={`projection-hour-${h}`}>{hourLabel(h)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Row title="Also send to Captains on the working shift" hint="Station Captains see the same two-tour projection." checked={s.leave_projection_captains} onChange={set('leave_projection_captains')} testId="projection-captains-switch" />
        <Row title="Also send to Lieutenants on the working shift" hint="Station Lieutenants see the same two-tour projection." checked={s.leave_projection_lieutenants} onChange={set('leave_projection_lieutenants')} testId="projection-lieutenants-switch" />
        <Button onClick={save} disabled={saving} data-testid="leave-settings-save"><Save className="mr-2 h-4 w-4" /> {saving ? 'Saving…' : 'Save'}</Button>
      </CardContent>
    </Card>
  );
};
