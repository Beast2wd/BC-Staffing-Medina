import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Flame, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const OPTIONS = [
  ['all', 'All ranks', 'Every member can open and run a command board. Officers keep every control.'],
  ['officers', 'Officers and above only', 'Lieutenants, Captains, Battalion Chiefs and admins run boards; everyone else watches live.'],
];

// Admin: who may open / run the BC Staffing 360 Command Board (tactical worksheet)
export const CommandAccessSettings = () => {
  const { api } = useAuth();
  const [value, setValue] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.get('/tactical/settings').then(r => setValue(r.data.command_access || 'all')).catch(() => setValue('all')); }, [api]);

  const pick = async (v) => {
    if (v === value) return;
    setSaving(true);
    try { const r = await api.put('/tactical/settings', { command_access: v }); setValue(r.data.command_access); toast.success(v === 'all' ? 'Every rank can now run the command board' : 'Command board limited to officers and above'); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); }
    finally { setSaving(false); }
  };

  return (
    <Card data-testid="command-access-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Flame className="h-5 w-5 text-red-500" /> Command Board access</CardTitle>
        <CardDescription>Who may open and run the BC Staffing 360 Command Board. Every rank can always watch a live board.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-2 sm:grid-cols-2">
          {OPTIONS.map(([v, title, desc]) => (
            <button key={v} type="button" onClick={() => pick(v)} disabled={saving || value === null} data-testid={`command-access-${v}`}
              className={`rounded-lg border p-3 text-left transition-colors ${value === v ? 'border-red-500 bg-red-500/10' : 'hover:bg-muted'}`}>
              <div className="flex items-center gap-2 text-sm font-semibold">{title}{saving && value !== v && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}</div>
              <div className="mt-1 text-xs text-muted-foreground">{desc}</div>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
