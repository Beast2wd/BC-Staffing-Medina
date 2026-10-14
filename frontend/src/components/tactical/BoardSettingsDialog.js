import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { useAuth } from '../../context/AuthContext';

const PAR_STEPS = [10, 20, 30, 40, 50, 60];

// Department defaults (BC/admin) + this incident's PAR interval.
export const BoardSettingsDialog = ({ open, onOpenChange, settings, onSettingsSaved, incident, act }) => {
  const { api, user } = useAuth();
  const canEditDept = ['admin', 'battalion_chief'].includes(user?.role);
  const [par, setPar] = useState(settings?.par_interval_min || 30);
  const [tpl, setTpl] = useState(settings?.default_template || 'standard');
  const [incPar, setIncPar] = useState(incident?.par_interval_min || 30);
  useEffect(() => { setPar(settings?.par_interval_min || 30); setTpl(settings?.default_template || 'standard'); }, [settings]);
  useEffect(() => { setIncPar(incident?.par_interval_min || 30); }, [incident]);

  const saveDept = async () => {
    try { const r = await api.put('/tactical/settings', { par_interval_min: par, default_template: tpl }); onSettingsSaved?.(r.data); toast.success('Department board defaults saved'); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not save settings'); }
  };
  const saveIncident = async () => { if (await act('patch', '', { par_interval_min: incPar })) toast.success(`PAR every ${incPar} min for this incident`); };

  const Steps = ({ value, onChange, testPrefix }) => (
    <div className="flex flex-wrap gap-2">
      {PAR_STEPS.map(n => <button key={n} type="button" onClick={() => onChange(n)} data-testid={`${testPrefix}-${n}`} className={`h-10 w-14 rounded-md border font-heading text-lg ${value === n ? 'bg-fuchsia-600 border-fuchsia-500 text-white' : 'border-input hover:bg-muted'}`}>{n}</button>)}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="board-settings-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide">Board settings</DialogTitle>
          <DialogDescription>PAR prompts repeat for the whole incident at the chosen interval (steps of 10 minutes).</DialogDescription>
        </DialogHeader>
        {incident && incident.status === 'active' && (
          <div className="space-y-2 rounded-md border border-fuchsia-500/40 bg-fuchsia-950/20 p-3">
            <Label>This incident — PAR every (minutes)</Label>
            <Steps value={incPar} onChange={setIncPar} testPrefix="inc-par" />
            <Button size="sm" onClick={saveIncident} disabled={incPar === incident.par_interval_min} data-testid="inc-par-save">Apply to this incident</Button>
            <div className="flex items-center justify-between gap-2 border-t border-fuchsia-500/30 pt-2">
              <span className="text-xs text-muted-foreground">PAR timer prompts {incident.par_reminders_off ? 'are off for this incident' : 'are on'}</span>
              <Button size="sm" variant="outline" onClick={() => act('post', '/reminders', { kind: 'par', enabled: !!incident.par_reminders_off })} className={incident.par_reminders_off ? 'border-amber-500/60 text-amber-300' : ''} data-testid="inc-par-prompts-toggle">{incident.par_reminders_off ? 'Turn PAR prompts on' : 'Turn PAR prompts off'}</Button>
            </div>
          </div>
        )}
        <div className={`space-y-3 rounded-md border border-input p-3 ${canEditDept ? '' : 'opacity-70'}`}>
          <div className="space-y-2">
            <Label>Department default — PAR every (minutes)</Label>
            <Steps value={par} onChange={canEditDept ? setPar : () => {}} testPrefix="dept-par" />
          </div>
          <div className="space-y-2">
            <Label>Default board layout</Label>
            <div className="flex gap-2">
              {['standard', 'minimal'].map(k => <button key={k} type="button" disabled={!canEditDept} onClick={() => setTpl(k)} data-testid={`dept-template-${k}`} className={`rounded-md border px-3 py-2 text-sm capitalize ${tpl === k ? 'border-red-500 bg-red-500/10' : 'border-input hover:bg-muted'}`}>{k}</button>)}
            </div>
          </div>
          {canEditDept ? <Button size="sm" variant="outline" onClick={saveDept} data-testid="dept-settings-save">Save department defaults</Button>
            : <p className="text-xs text-muted-foreground">Battalion Chiefs and admins can change department defaults.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
