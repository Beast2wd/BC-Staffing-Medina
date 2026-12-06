import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Switch } from '../ui/switch';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';

const ROWS = [
  { key: 'riding_assignment', label: 'Riding assignment updated', hint: 'Members get an email when their apparatus/seat assignment changes. The person saving the change is asked "Notify these members by email?" each time.' },
  { key: 'overtime_changed', label: 'Overtime changed', hint: "When an approved overtime's date, station or hours is edited, the member gets the new details and a calendar entry that replaces the old one." },
  { key: 'leave_outlook', label: 'Leave outlook for the upcoming tour', hint: 'Sent automatically at 7 AM on the first day of a tour to Battalion and Deputy Chiefs. Off = in-app bell only.' },
];

// Admin: on/off switches for optional automatic emails
export const EmailNotificationSettings = () => {
  const { api } = useAuth();
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get('/tenants/settings/email-notifications').then(r => setCfg(r.data)).catch(() => {}); }, [api]);

  const toggle = async (key, value) => {
    const next = { ...cfg, [key]: value };
    setCfg(next);
    try {
      setCfg((await api.put('/tenants/settings/email-notifications', next)).data);
      toast.success(`${ROWS.find(r => r.key === key).label} emails ${value ? 'on' : 'off'}`);
    } catch (e) {
      setCfg(cfg);
      toast.error(e.response?.data?.detail || 'Could not save');
    }
  };

  if (!cfg) return null;
  return (
    <Card data-testid="email-notification-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Mail className="h-5 w-5" /> Automatic Email Notifications</CardTitle>
        <CardDescription>Choose which of these automatic emails go out. Members still see them in the notification bell when email is off.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {ROWS.map(r => (
          <label key={r.key} className="flex items-start gap-3 cursor-pointer">
            <Switch checked={!!cfg[r.key]} onCheckedChange={(v) => toggle(r.key, v)} data-testid={`email-toggle-${r.key}`} />
            <span>
              <span className="block text-sm font-medium">{r.label}</span>
              <span className="block text-xs text-muted-foreground leading-snug">{r.hint}</span>
            </span>
          </label>
        ))}
      </CardContent>
    </Card>
  );
};
