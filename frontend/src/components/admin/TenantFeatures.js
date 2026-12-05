import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Badge } from '../ui/badge';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Loader2, SlidersHorizontal, Plus, Trash2 } from 'lucide-react';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';

export const GROUP_LABELS = { leave: 'Leave & trades', staffing: 'Staffing', command: 'Command boards', admin: 'Administration' };

// Grouped switches + preset buttons. Pure/controlled so the onboarding wizard can reuse it.
export const FeatureSwitches = ({ catalog, presets, value, onChange, idPrefix = 'feat' }) => {
  const applyPreset = (key) => onChange({ ...presets[key].features });
  const groups = Object.keys(GROUP_LABELS).filter(g => catalog.some(c => c.group === g));
  const onCount = catalog.filter(c => value[c.key] !== false).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wider text-muted-foreground mr-1">Preset</span>
        {Object.entries(presets || {}).map(([k, p]) => (
          <Button key={k} type="button" size="sm" variant="outline" onClick={() => applyPreset(k)} title={p.description} data-testid={`${idPrefix}-preset-${k}`}>{p.label}</Button>
        ))}
        <Badge variant="secondary" className="ml-auto" data-testid={`${idPrefix}-on-count`}>{onCount} / {catalog.length} on</Badge>
      </div>
      {groups.map(g => (
        <div key={g}>
          <h4 className="font-heading text-xs uppercase tracking-wider text-muted-foreground mb-2">{GROUP_LABELS[g]}</h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {catalog.filter(c => c.group === g).map(c => (
              <label key={c.key} className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${value[c.key] === false ? 'border-border opacity-70' : 'border-emerald-500/40 bg-emerald-500/5'}`} data-testid={`${idPrefix}-row-${c.key}`}>
                <Switch checked={value[c.key] !== false} onCheckedChange={(v) => onChange({ ...value, [c.key]: v })} data-testid={`${idPrefix}-switch-${c.key}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{c.label}</span>
                  {c.description && <span className="block text-xs text-muted-foreground leading-snug">{c.description}</span>}
                  {['station_display', 'truck_checks'].includes(c.key) && <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">Once available, the department Admin can turn this on/off in Tools → Admin Settings.</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

// Super admin: department-defined benefit banks (Kelly Day, Comp Time …), each with its own balance per member.
export const LeaveTypesEditor = ({ types, onChange, idPrefix = 'leave-type' }) => {
  const update = (i, patch) => onChange(types.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="space-y-2" data-testid={`${idPrefix}-editor`}>
      <div className="flex items-center justify-between">
        <h4 className="font-heading text-xs uppercase tracking-wider text-muted-foreground">Custom leave types (own balance)</h4>
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([...types, { label: '', annual_hours: 0, allow_negative: false }])} data-testid={`${idPrefix}-add`}><Plus className="h-3.5 w-3.5 mr-1" /> Add type</Button>
      </div>
      {types.length === 0 && <p className="text-xs text-muted-foreground">None — members only see Vacation / Holiday / Sick (and the special leave types switched on above).</p>}
      {types.map((t, i) => (
        <div key={t.key || `new-${i}`} className="grid grid-cols-[1fr_7rem_auto_auto] items-center gap-2 rounded-lg border p-2" data-testid={`${idPrefix}-row-${t.key || i}`}>
          <Input value={t.label} placeholder="e.g. Kelly Day" onChange={(e) => update(i, { label: e.target.value })} data-testid={`${idPrefix}-label-${t.key || i}`} />
          <Input type="number" min="0" step="1" value={t.annual_hours} title="Hours each member starts with per year" onChange={(e) => update(i, { annual_hours: Number(e.target.value) })} data-testid={`${idPrefix}-hours-${t.key || i}`} />
          <label className="flex items-center gap-1.5 text-xs whitespace-nowrap"><Checkbox checked={!!t.allow_negative} onCheckedChange={(v) => update(i, { allow_negative: !!v })} data-testid={`${idPrefix}-negative-${t.key || i}`} /> may go negative</label>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-red-500" onClick={() => onChange(types.filter((_, j) => j !== i))} title="Remove (existing records keep their history)" data-testid={`${idPrefix}-remove-${t.key || i}`}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <p className="text-[11px] text-muted-foreground">Hours / yr seeds every member's balance when the type is created. Requests, approvals and the worksheet treat it like vacation time.</p>
    </div>
  );
};

// Super admin: flip an existing department's switches.
// Super Admin: lock idle sessions for this department; users sign back in to the same page with work intact
const IdleSignoutSetting = ({ value, onChange }) => (
  <div className="mt-6 space-y-3 border-t pt-4" data-testid="idle-signout-setting">
    <label className="flex items-start gap-3 cursor-pointer">
      <Switch checked={value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} data-testid="idle-signout-switch" />
      <span>
        <span className="block text-sm font-medium">Automatic sign-out when idle</span>
        <span className="block text-xs text-muted-foreground leading-snug">Locks the screen after no activity. Members sign back in with their password and return to the same page with entries and checklists kept, even after a long call.</span>
      </span>
    </label>
    <div className="flex flex-wrap items-center gap-2 pl-12">
      <span className="text-xs text-muted-foreground">Idle time</span>
      {[15, 20, 30].map(m => (
        <Button key={m} type="button" size="sm" variant={value.minutes === m ? 'default' : 'outline'} disabled={!value.enabled} onClick={() => onChange({ ...value, minutes: m })} data-testid={`idle-signout-${m}`}>{m} min</Button>
      ))}
    </div>
  </div>
);

export const TenantFeaturesDialog = ({ tenant, open, onClose }) => {
  const { api } = useAuth();
  const [catalog, setCatalog] = useState([]);
  const [presets, setPresets] = useState({});
  const [value, setValue] = useState({});
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [idle, setIdle] = useState({ enabled: false, minutes: 15 });
  const [codeAllowed, setCodeAllowed] = useState(true);
  const [brand, setBrand] = useState({ display_name: '', show_logo: true });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !tenant) return;
    setLoading(true);
    Promise.all([api.get('/tenants/features/catalog'), api.get(`/tenants/${tenant.id}/features`), api.get(`/auth/tenants/${tenant.id}/session-policy`), api.get(`/security/tenants/${tenant.id}`), api.get(`/tenants/${tenant.id}/email-branding`)])
      .then(([c, f, sp, sec, eb]) => { setCodeAllowed(sec.data.email_code_allowed); setBrand(eb.data); setCatalog(c.data.catalog); setPresets(c.data.presets); setValue(f.data.features); setLeaveTypes(f.data.custom_leave_types || []); setIdle(sp.data); })
      .catch(() => toast.error('Could not load feature switches'))
      .finally(() => setLoading(false));
  }, [open, tenant, api]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/tenants/${tenant.id}/features`, { features: value });
      await api.put(`/tenants/${tenant.id}/leave-types`, { types: leaveTypes.filter(t => t.label.trim()) });
      await api.put(`/auth/tenants/${tenant.id}/session-policy`, idle);
      await api.put(`/security/tenants/${tenant.id}`, { email_code_allowed: codeAllowed });
      await api.put(`/tenants/${tenant.id}/email-branding`, { display_name: brand.display_name, show_logo: brand.show_logo });
      toast.success(`${tenant.name}: feature switches saved`);
      onClose();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="tenant-features-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><SlidersHorizontal className="h-5 w-5" /> Features — {tenant?.name}</DialogTitle>
          <DialogDescription>Switch modules on or off for this department. Nothing is deleted — switched-off features are hidden and their actions blocked until turned back on.</DialogDescription>
        </DialogHeader>
        {loading ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
          : <>
            <FeatureSwitches catalog={catalog} presets={presets} value={value} onChange={setValue} idPrefix="tenant-feat" />
            <div className="mt-6 border-t pt-4"><LeaveTypesEditor types={leaveTypes} onChange={setLeaveTypes} idPrefix="tenant-leave-type" /></div>
            <IdleSignoutSetting value={idle} onChange={setIdle} />
            <div className="mt-6 space-y-3 border-t pt-4" data-testid="email-branding-setting">
              <div>
                <span className="block text-sm font-medium">Email branding</span>
                <span className="block text-xs text-muted-foreground leading-snug">Name shown in the email header and as the sender name (emails still come from info@bcstaffing360.com). Leave blank to use BC Staffing 360.</span>
              </div>
              <Input value={brand.display_name} maxLength={60} placeholder={brand.tenant_name || 'Medina County Fire/EMS'} onChange={(e) => setBrand({ ...brand, display_name: e.target.value })} data-testid="email-branding-name" />
              <label className="flex items-center gap-3 cursor-pointer">
                <Switch checked={brand.show_logo} onCheckedChange={(v) => setBrand({ ...brand, show_logo: v })} data-testid="email-branding-logo-switch" />
                <span className="text-sm">Show the department logo in emails <span className="text-xs text-muted-foreground">(uses the logo from Tools › Branding)</span></span>
              </label>
            </div>
            <label className="mt-4 flex items-start gap-3 cursor-pointer" data-testid="email-code-allowed-setting">
              <Switch checked={codeAllowed} onCheckedChange={setCodeAllowed} data-testid="email-code-allowed-switch" />
              <span>
                <span className="block text-sm font-medium">Allow email code check</span>
                <span className="block text-xs text-muted-foreground leading-snug">When on, the department admin can require an emailed code at sign-in and for each controlled-log deletion (Settings › Security). Turning this off switches both off.</span>
              </span>
            </label>
          </>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} data-testid="tenant-features-cancel">Cancel</Button>
          <Button onClick={save} disabled={saving || loading} data-testid="tenant-features-save">{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save switches</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
