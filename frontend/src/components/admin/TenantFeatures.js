import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Badge } from '../ui/badge';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Loader2, SlidersHorizontal } from 'lucide-react';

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
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

// Super admin: flip an existing department's switches.
export const TenantFeaturesDialog = ({ tenant, open, onClose }) => {
  const { api } = useAuth();
  const [catalog, setCatalog] = useState([]);
  const [presets, setPresets] = useState({});
  const [value, setValue] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !tenant) return;
    setLoading(true);
    Promise.all([api.get('/tenants/features/catalog'), api.get(`/tenants/${tenant.id}/features`)])
      .then(([c, f]) => { setCatalog(c.data.catalog); setPresets(c.data.presets); setValue(f.data.features); })
      .catch(() => toast.error('Could not load feature switches'))
      .finally(() => setLoading(false));
  }, [open, tenant, api]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/tenants/${tenant.id}/features`, { features: value });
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
          : <FeatureSwitches catalog={catalog} presets={presets} value={value} onChange={setValue} idPrefix="tenant-feat" />}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} data-testid="tenant-features-cancel">Cancel</Button>
          <Button onClick={save} disabled={saving || loading} data-testid="tenant-features-save">{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save switches</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
