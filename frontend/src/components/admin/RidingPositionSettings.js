import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Armchair, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { RIDING_CODES, RIDING_PRESETS, ridingNames, setRidingPositions } from '../../utils/ridingPositions';

// Admin: show riding seats as letters, an Officer/Engineer/Firefighter preset, or custom names
export const RidingPositionSettings = () => {
  const { api } = useAuth();
  const [cfg, setCfg] = useState(null);
  const [custom, setCustom] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.get('/tenants/settings/riding-positions').then(r => { setCfg(r.data); setCustom({ ...ridingNames({ mode: 'custom', custom: r.data.custom || {} }) }); }).catch(() => setCfg({ mode: 'letters', custom: {} }));
  }, [api]);

  const save = async (next) => {
    setSaving(true);
    try {
      const r = await api.put('/tenants/settings/riding-positions', next);
      setCfg(r.data); setRidingPositions(r.data);
      toast.success(r.data.mode === 'letters' ? 'Riding positions show as A, B, C, D' : 'Riding position names saved');
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); }
    finally { setSaving(false); }
  };

  if (!cfg) return null;
  return (
    <Card data-testid="riding-position-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Armchair className="h-5 w-5 text-red-500" /> Riding position names</CardTitle>
        <CardDescription>How seats A, B, C and D read on Apparatus Assignments, worksheets, fill-ins, reports and station boards. Existing assignments keep their seat.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(RIDING_PRESETS).map(([mode, p]) => (
            <button key={mode} type="button" disabled={saving} onClick={() => mode !== cfg.mode && save({ mode, custom: mode === 'custom' ? custom : cfg.custom })} data-testid={`riding-mode-${mode}`}
              className={`rounded-lg border p-3 text-left transition-colors ${cfg.mode === mode ? 'border-red-500 bg-red-500/10' : 'hover:bg-muted'}`}>
              <div className="flex items-center gap-2 text-sm font-semibold">{p.label}{saving && cfg.mode !== mode && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}</div>
              <div className="mt-1 text-xs text-muted-foreground">{mode === 'custom' ? 'Type your own name for each seat' : RIDING_CODES.map(c => `${c} = ${p.names[c]}`).join(' · ')}</div>
            </button>
          ))}
        </div>
        {cfg.mode === 'custom' && (
          <div className="space-y-2 rounded-lg border p-3" data-testid="riding-custom-names">
            <div className="grid gap-2 sm:grid-cols-4">
              {RIDING_CODES.map(c => (
                <label key={c} className="text-xs text-muted-foreground">Seat {c}
                  <Input value={custom[c] || ''} maxLength={24} onChange={e => setCustom({ ...custom, [c]: e.target.value })} className="mt-1 h-8" data-testid={`riding-custom-${c}`} />
                </label>
              ))}
            </div>
            <Button size="sm" disabled={saving} onClick={() => save({ mode: 'custom', custom })} data-testid="riding-custom-save">Save names</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
