import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { useAuth } from '../../context/AuthContext';
import { moduleIcon } from '../hub/moduleIcons';
import { toast } from 'sonner';

const TRAINING = [
  ['officers_only', 'Only officers and training staff log training'], ['cert_reminders', 'Certification expiration emails'],
  ['pace_enabled', 'Prorate ISO targets to today'], ['tcfp_enabled', 'Track TCFP continuing education'], ['officers_department_view', 'Officers see the department dashboard'],
];
const Row = ({ label, checked, onChange, testId, sub }) => (
  <label className="flex cursor-pointer items-center justify-between gap-3 py-2"><span className="text-sm">{label}{sub && <span className="block text-[11px] text-slate-400">{sub}</span>}</span>
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testId} /></label>
);

// Super Admin: turn modules on/off for one department and set its Training and Document Center defaults
export const TenantModulesDialog = ({ tenant, onClose }) => {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!tenant) return;
    setD(null);
    api.get(`/platform/tenants/${tenant.id}/modules`).then(r => setD({ ...r.data, initial: Object.fromEntries(r.data.modules.map(m => [m.key, m.enabled])) })).catch(() => toast.error('Could not load modules'));
  }, [api, tenant]);
  if (!tenant) return null;
  const mod = (key, v) => setD(x => ({ ...x, modules: x.modules.map(m => (m.key === key ? { ...m, enabled: v } : m)) }));
  const tr = (k, v) => setD(x => ({ ...x, training: k === 'officers_only' ? { ...x.training, entry_mode: v ? 'officers' : 'members' } : { ...x.training, [k]: v } }));
  const on = (key) => d.modules.find(m => m.key === key)?.enabled;
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/platform/tenants/${tenant.id}/modules`, { enabled: Object.fromEntries(d.modules.filter(m => m.enabled !== d.initial[m.key]).map(m => [m.key, m.enabled])), training: d.training, documents: d.documents });
      toast.success(`Modules saved for ${tenant.name}`); onClose();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Could not save'); }
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" data-testid="tenant-modules-dialog">
        <DialogHeader><DialogTitle>Modules · {tenant.name}</DialogTitle>
          <DialogDescription>Turned-off modules stay on the department's hub, locked.</DialogDescription></DialogHeader>
        {!d ? <p className="text-sm text-muted-foreground">Loading…</p> : <>
          <div className="divide-y rounded-lg border px-3" data-testid="tenant-modules-list">{d.modules.map(m => { const I = moduleIcon(m.icon); return (
            <Row key={m.key} checked={m.enabled} onChange={v => mod(m.key, v)} testId={`tenant-module-${m.key}`}
              label={<span className="flex items-center gap-2"><I className="h-4 w-4 text-red-400" />{m.name}</span>} sub={m.status === 'coming_soon' ? 'Coming soon — locked for everyone until it goes live' : null} />); })}</div>
          {on('training') && <div className="rounded-lg border px-3 py-1" data-testid="tenant-training-settings"><p className="pt-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Training</p>
            {TRAINING.map(([k, l]) => <Row key={k} label={l} testId={`tenant-training-${k}`} checked={k === 'officers_only' ? d.training.entry_mode === 'officers' : !!d.training[k]} onChange={v => tr(k, v)} />)}</div>}
          {on('documents') && <div className="rounded-lg border px-3 py-1" data-testid="tenant-documents-settings"><p className="pt-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Document Center</p>
            <Row label={'"Read and understood" sign-off'} checked={d.documents.ack_enabled} onChange={v => setD(x => ({ ...x, documents: { ack_enabled: v } }))} testId="tenant-documents-ack" /></div>}
          <p className="text-[11px] text-slate-400">Training staff, document tabs and document managers are set by the department's admin inside each module.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} data-testid="tenant-modules-cancel">Cancel</Button><Button onClick={save} disabled={busy} data-testid="tenant-modules-save">{busy ? 'Saving…' : 'Save'}</Button></div>
        </>}
      </DialogContent>
    </Dialog>
  );
};
