import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Switch } from '../ui/switch';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

const ROWS = [
  { key: 'page_enabled', label: 'Security Activity page', help: 'Adds Tools › Security Activity: failed sign-ins, lockouts, idle locks and email codes.' },
  { key: 'alerts_enabled', label: 'Email me security alerts', help: 'Admins get an email when an account locks, 10+ failed sign-ins happen within 10 minutes, or email codes are guessed. At most one email per type every 30 minutes.' },
  { key: 'code_signin', label: 'Email code at sign-in', help: 'Admins and appointed controlled-log deleters enter a 6-digit emailed code after their password, every sign-in. Users without an email on file cannot sign in until one is added.', code: true },
  { key: 'code_deletion', label: 'Email code for each controlled-log deletion', help: 'Every deletion from the controlled substance log needs a fresh emailed code.', code: true },
];

// Admin › Settings › Security
export const SecuritySettings = () => {
  const { api } = useAuth();
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get('/security/settings').then(r => setCfg(r.data)).catch(() => {}); }, [api]);

  const toggle = async (key, v) => {
    try {
      const r = await api.put('/security/settings', { [key]: v });
      setCfg(r.data);
      toast.success('Security setting saved');
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); }
  };

  if (!cfg) return null;
  return (
    <Card data-testid="security-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-red-500" /> Security</CardTitle>
        <CardDescription>Activity page, alert emails and the emailed security code.{!cfg.email_code_allowed && ' The email code check is turned off for your department by the platform Super Admin.'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {ROWS.map(r => (
          <label key={r.key} className={`flex items-start justify-between gap-3 rounded-md border p-3 ${r.code && !cfg.email_code_allowed ? 'opacity-50' : ''}`}>
            <span>
              <span className="block text-sm font-medium">{r.label}</span>
              <span className="block text-xs text-muted-foreground">{r.help}</span>
            </span>
            <Switch checked={!!cfg[r.key]} disabled={r.code && !cfg.email_code_allowed} onCheckedChange={(v) => toggle(r.key, v)} data-testid={`security-${r.key}`} />
          </label>
        ))}
      </CardContent>
    </Card>
  );
};
