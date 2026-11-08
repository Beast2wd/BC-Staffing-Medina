import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { BenchmarkOrderEditor } from './BenchmarkOrderEditor';
import { HazmatChecklistEditor } from './HazmatChecklistEditor';
import { useHazmatChecklists } from './HazmatChecklist';
import { BENCH_BY_KIND, orderBench } from './BenchmarksBar';

// Every board kind, every key — the server validates complete lists.
const fullOrder = (order) => Object.fromEntries(Object.keys(BENCH_BY_KIND).map(k => [k, orderBench(BENCH_BY_KIND[k], order?.[k]).map(b => b[0])]));
import { useAuth } from '../../context/AuthContext';

const PAR_STEPS = [10, 20, 30, 40, 50, 60];
const RIT_STEPS = [10, 15, 20, 30, 45];

// Department defaults (BC/admin) + this incident's PAR interval.
export const BoardSettingsDialog = ({ open, onOpenChange, settings, onSettingsSaved, incident, act }) => {
  const { api, user } = useAuth();
  const canEditDept = ['admin', 'battalion_chief'].includes(user?.role);
  const [par, setPar] = useState(settings?.par_interval_min || 30);
  const [tpl, setTpl] = useState(settings?.default_template || 'standard');
  const [rit, setRit] = useState({ enabled: settings?.rit_clock_enabled !== false, min: settings?.rit_clock_min || 15, callouts: settings?.rit_callouts_enabled !== false });
  const [order, setOrder] = useState(settings?.benchmark_order || {});
  const [hzLists, setHzLists] = useState(settings?.hazmat_checklists || {});
  const { defaults: hzDefaults } = useHazmatChecklists();
  const [incPar, setIncPar] = useState(incident?.par_interval_min || 30);
  useEffect(() => { setPar(settings?.par_interval_min || 30); setTpl(settings?.default_template || 'standard'); setRit({ enabled: settings?.rit_clock_enabled !== false, min: settings?.rit_clock_min || 15, callouts: settings?.rit_callouts_enabled !== false }); setOrder(settings?.benchmark_order || {}); setHzLists(settings?.hazmat_checklists || {}); }, [settings]);
  useEffect(() => { setIncPar(incident?.par_interval_min || 30); }, [incident]);

  const saveDept = async () => {
    try { const r = await api.put('/tactical/settings', { par_interval_min: par, default_template: tpl, rit_clock_enabled: rit.enabled, rit_clock_min: rit.min, rit_callouts_enabled: rit.callouts, benchmark_order: fullOrder(order), hazmat_checklists: hzLists }); onSettingsSaved?.(r.data); window.dispatchEvent(new Event('hazmat-checklists-changed')); toast.success('Department board defaults saved'); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not save settings'); }
  };
  const saveIncident = async () => { if (await act('patch', '', { par_interval_min: incPar })) toast.success(`PAR every ${incPar} min for this incident`); };

  const Steps = ({ value, onChange, testPrefix, steps = PAR_STEPS }) => (
    <div className="flex flex-wrap gap-2">
      {steps.map(n => <button key={n} type="button" onClick={() => onChange(n)} data-testid={`${testPrefix}-${n}`} className={`h-10 w-14 rounded-md border font-heading text-lg ${value === n ? 'bg-fuchsia-600 border-fuchsia-500 text-white' : 'border-input hover:bg-muted'}`}>{n}</button>)}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto" data-testid="board-settings-dialog">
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
          <div className="space-y-2 border-t border-input pt-3">
            <div className="flex items-center justify-between gap-2">
              <Label>RIT air clock on “RIT deployed”</Label>
              <Switch checked={rit.enabled} disabled={!canEditDept} onCheckedChange={(c) => setRit(s => ({ ...s, enabled: c }))} data-testid="dept-rit-clock-toggle" />
            </div>
            {rit.enabled && <Steps value={rit.min} onChange={canEditDept ? (n) => setRit(s => ({ ...s, min: n })) : () => {}} testPrefix="dept-rit" steps={RIT_STEPS} />}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm text-muted-foreground">Chief calls out “RIT 5 minutes in…” every 5 minutes</Label>
              <Switch checked={rit.callouts} disabled={!canEditDept} onCheckedChange={(c) => setRit(s => ({ ...s, callouts: c }))} data-testid="dept-rit-callouts-toggle" />
            </div>
          </div>
          <div className="border-t border-input pt-3">
            <BenchmarkOrderEditor order={order} onChange={setOrder} disabled={!canEditDept} />
          </div>
          <div className="border-t border-input pt-3">
            <HazmatChecklistEditor value={hzLists} defaults={hzDefaults} onChange={setHzLists} disabled={!canEditDept} />
          </div>
          {canEditDept ? <Button size="sm" variant="outline" onClick={saveDept} data-testid="dept-settings-save">Save department defaults</Button>
            : <p className="text-xs text-muted-foreground">Battalion Chiefs and admins can change department defaults.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
