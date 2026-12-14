import { useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { PersonPicker } from '../common/PersonPicker';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const Toggle = ({ checked, onChange, title, hint, testId }) => (
  <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testId} />
    <span><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{hint}</span></span>
  </label>
);

// Admin: who can log, training staff, expiration emails and extra certifications
export const TrainingSettings = ({ settings, onSaved }) => {
  const { api } = useAuth();
  const [s, setS] = useState({ ...settings, certsText: (settings.custom_certs || []).join(', ') });
  const set = (k, v) => setS(x => ({ ...x, [k]: v }));
  const save = async () => {
    try {
      await api.put('/training/settings', { entry_mode: s.entry_mode, staff_ids: s.staff_ids, cert_reminders: s.cert_reminders, pace_enabled: s.pace_enabled, officers_department_view: s.officers_department_view, tcfp_enabled: s.tcfp_enabled, custom_certs: s.certsText.split(',').map(x => x.trim()).filter(Boolean) });
      toast.success('Training settings saved'); onSaved();
    } catch { toast.error('Could not save settings'); }
  };
  return (
    <div className="max-w-2xl space-y-4" data-testid="training-settings">
      <Toggle checked={s.entry_mode === 'officers'} onChange={v => set('entry_mode', v ? 'officers' : 'members')} testId="setting-officers-only"
        title="Only officers and training staff can log training" hint="When off, members log their own training and certifications." />
      <Toggle checked={s.cert_reminders} onChange={v => set('cert_reminders', v)} testId="setting-cert-reminders"
        title="Certification expiration emails" hint="Members get an email 90, 60 and 30 days before a certification expires, and on the day." />
      <Toggle checked={s.officers_department_view} onChange={v => set('officers_department_view', v)} testId="setting-officers-dept-view"
        title="Officers see the department dashboard" hint="When off, only admins see department-wide numbers; officers and members see their own." />
      <Toggle checked={s.pace_enabled} onChange={v => set('pace_enabled', v)} testId="setting-pace"
        title="Prorate ISO targets to today's date" hint="On: members are judged on the hours expected by today. Off: progress toward the full-year target." />
      <Toggle checked={s.tcfp_enabled} onChange={v => set('tcfp_enabled', v)} testId="setting-tcfp"
        title="Track TCFP continuing education" hint="Structural firefighter CE: 20 hours a year, including 2 hours of structural subjects and the 2-hour injury report review." />
      <div className="space-y-2 rounded-lg border p-4"><Label className="font-medium">Training staff</Label>
        <p className="text-sm text-muted-foreground">These members can log training and certifications for anyone, like officers.</p>
        <PersonPicker value={s.staff_ids} onChange={v => set('staff_ids', v)} testId="training-staff-picker" /></div>
      <div className="space-y-2 rounded-lg border p-4"><Label className="font-medium">Extra certifications</Label>
        <p className="text-sm text-muted-foreground">Added to the pick list, separated by commas.</p>
        <Input value={s.certsText} onChange={e => set('certsText', e.target.value)} placeholder="e.g. Rope Rescue Technician, Swift Water Rescue" data-testid="setting-custom-certs" /></div>
      <Button onClick={save} data-testid="training-settings-save">Save settings</Button>
    </div>
  );
};
