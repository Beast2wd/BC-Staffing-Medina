import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Progress } from '../ui/progress';
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, ImageUp, LayoutGrid, Rocket } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { RosterImport } from './RosterImport';
import { TenantModulesDialog } from './TenantModules';
import { toast } from 'sonner';

const STEPS = [['branding', 'Logo & name'], ['structure', 'Stations & shifts'], ['modules', 'Modules'], ['roster', 'Roster'], ['golive', 'Go-live checklist']];

const Checklist = ({ status, only }) => (
  <div className="divide-y rounded-lg border" data-testid="setup-checklist">
    {status.items.filter(i => !only || i.step === only).map(i => (
      <div key={i.key} className="flex items-center gap-3 px-3 py-2.5" data-testid={`setup-item-${i.key}`}>
        {i.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" /> : <Circle className="h-5 w-5 shrink-0 text-slate-500" />}
        <span className="flex-1 text-sm">{i.label}{!i.required && <span className="text-xs text-slate-500"> · optional</span>}</span>
        <span className={`text-xs ${i.done ? 'text-slate-400' : 'text-amber-400'}`}>{i.detail}</span>
      </div>))}
  </div>
);

const Branding = ({ tenant, onSaved }) => {
  const { api } = useAuth();
  const ref = useRef(null);
  const [name, setName] = useState('');
  const [show, setShow] = useState(true);
  useEffect(() => { api.get(`/tenants/${tenant.id}/email-branding`).then(r => { setName(r.data.display_name || r.data.tenant_name?.replace(/ BC Staffing$/, '') || ''); setShow(r.data.show_logo); }); }, [api, tenant]);
  const logo = (f) => {
    if (!f) return;
    if (f.size > 1024 * 1024) return toast.error('Logo must be under 1 MB');
    const rd = new FileReader();
    rd.onload = async () => { try { await api.put(`/platform/tenants/${tenant.id}/logo`, { data_url: rd.result }); toast.success('Logo uploaded'); onSaved(); } catch (e) { toast.error(e?.response?.data?.detail || 'Upload failed'); } };
    rd.readAsDataURL(f);
  };
  const saveName = async () => { try { await api.put(`/tenants/${tenant.id}/email-branding`, { display_name: name, show_logo: show }); toast.success('Name saved'); onSaved(); } catch { toast.error('Could not save'); } };
  return (
    <div className="space-y-4">
      <div className="space-y-2"><Label>Department logo</Label><input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => logo(e.target.files?.[0])} data-testid="setup-logo-file" />
        <Button variant="outline" onClick={() => ref.current?.click()} data-testid="setup-logo-btn"><ImageUp className="mr-1.5 h-4 w-4" />Upload logo (PNG, JPG or WebP, under 1 MB)</Button></div>
      <div className="space-y-2"><Label>Name shown on the hub and in emails</Label>
        <div className="flex gap-2"><Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Medina County Fire/EMS" data-testid="setup-display-name" /><Button onClick={saveName} disabled={!name.trim()} data-testid="setup-display-name-save">Save</Button></div></div>
    </div>
  );
};

// Super Admin: guided setup for one department, from logo to roster, with a live go-live checklist
export const TenantSetupWizard = ({ tenant, startStep = 0, onClose }) => {
  const { api } = useAuth();
  const [step, setStep] = useState(startStep);
  const [status, setStatus] = useState(null);
  const [modulesOpen, setModulesOpen] = useState(false);
  const load = useCallback(() => api.get(`/platform/tenants/${tenant.id}/setup-status`).then(r => setStatus(r.data)).catch(() => {}), [api, tenant]);
  useEffect(() => { load(); }, [load]);
  const [key] = STEPS[step];
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-5xl max-h-[88dvh] overflow-y-auto [&>*]:min-w-0" data-testid="tenant-setup-wizard">
        <DialogHeader><DialogTitle>Set up {tenant.name}</DialogTitle>
          <DialogDescription>{status ? `${status.done} of ${status.required} required steps done` : 'Loading…'}{status?.ready && ' — ready to go live'}</DialogDescription></DialogHeader>
        {status && <Progress value={status.percent} className="h-2" data-testid="setup-progress" />}
        <div className="flex flex-wrap gap-1.5">{STEPS.map(([k, l], i) => (
          <Button key={k} size="sm" variant={i === step ? 'default' : 'outline'} className="rounded-full" onClick={() => setStep(i)} data-testid={`setup-step-${k}`}>{i + 1}. {l}</Button>))}</div>
        <div className="min-h-[240px] min-w-0 space-y-4">
          {key === 'branding' && <Branding tenant={tenant} onSaved={load} />}
          {key === 'structure' && <p className="text-sm text-slate-400">Stations, apparatus and the shift rotation were set when the department was created. To change them, use the tenant's <b>Shift schedule</b> and <b>Features</b> buttons on the tenants list, or have their admin edit Stations in Settings.</p>}
          {key === 'modules' && <div className="space-y-3"><p className="text-sm text-slate-400">Choose which modules this department uses and their Training and Document Center defaults.</p>
            <Button onClick={() => setModulesOpen(true)} data-testid="setup-open-modules"><LayoutGrid className="mr-1.5 h-4 w-4" />Open module settings</Button></div>}
          {key === 'roster' && <RosterImport tenantId={tenant.id} onDone={load} />}
          {status && key !== 'golive' && <Checklist status={status} only={key} />}
          {status && key === 'golive' && <><Checklist status={status} />
            {status.ready && <p className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300" data-testid="setup-ready"><Rocket className="h-4 w-4" />Everything required is done. Members can sign in with their payroll # and the temporary password <b>changeme123</b>.</p>}</>}
        </div>
        <div className="flex justify-between border-t pt-3">
          <Button variant="outline" onClick={() => (step ? setStep(step - 1) : onClose())} data-testid="setup-back">{step ? <><ChevronLeft className="mr-1 h-4 w-4" />Back</> : 'Close'}</Button>
          {step < STEPS.length - 1 ? <Button onClick={() => setStep(step + 1)} data-testid="setup-next">Next<ChevronRight className="ml-1 h-4 w-4" /></Button> : <Button onClick={onClose} data-testid="setup-done">Done</Button>}
        </div>
        {modulesOpen && <TenantModulesDialog tenant={tenant} onClose={() => { setModulesOpen(false); load(); }} />}
      </DialogContent>
    </Dialog>
  );
};
