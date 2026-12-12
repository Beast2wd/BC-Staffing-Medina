import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';

const Row = ({ label, hint, children }) => (
  <div className="space-y-1"><Label className="text-xs">{label}</Label>{children}{hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}</div>
);
const Toggle = ({ checked, onChange, label, hint, testId }) => (
  <label className="flex items-start gap-3 cursor-pointer">
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testId} />
    <span><span className="block text-sm font-medium">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
  </label>
);

// Super Admin › tenant: single sign-on with the department's Okta / Microsoft Entra / Google Workspace / other OIDC
export const SsoSettingsDialog = ({ tenant, onClose }) => {
  const { api } = useAuth();
  const [view, setView] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    setView(null); setSecret('');
    api.get(`/tenants/${tenant.id}/sso`).then(r => { setView(r.data); setCfg({ ...r.data.config, domainsText: (r.data.config.email_domains || []).join(', ') }); })
      .catch(() => toast.error('Could not load single sign-on settings'));
  }, [tenant]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setCfg(c => ({ ...c, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const { domainsText, ...rest } = cfg;
      const r = await api.put(`/tenants/${tenant.id}/sso`, { ...rest, email_domains: domainsText.split(/[,\s]+/).filter(Boolean), client_secret: secret || null });
      setView(r.data); setCfg({ ...r.data.config, domainsText: r.data.config.email_domains.join(', ') }); setSecret('');
      toast.success(r.data.config.enabled ? 'Single sign-on is on' : 'Single sign-on saved (off)');
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not save');
    } finally {
      setBusy(false);
    }
  };
  const p = cfg?.provider;

  return (
    <Dialog open={!!tenant} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" data-testid="sso-dialog">
        <DialogHeader>
          <DialogTitle>Single sign-on · {tenant?.name}</DialogTitle>
          <DialogDescription>Members sign in with the department's own Okta, Microsoft Entra or Google Workspace account. The department's IT registers BC Staffing 360 once in their system using the redirect address below.</DialogDescription>
        </DialogHeader>
        {!cfg ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="space-y-4">
            <Toggle checked={!!cfg.enabled} onChange={(v) => set('enabled', v)} label="Use single sign-on for this department" testId="sso-enabled" />
            <Row label="Sign-in provider">
              <Select value={p} onValueChange={(v) => set('provider', v)}>
                <SelectTrigger data-testid="sso-provider"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(view.providers).map(([k, l]) => <SelectItem key={k} value={k} data-testid={`sso-provider-${k}`}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </Row>
            <Row label="Redirect address to give the department's IT" hint="Add this exact address to the app registration in Okta / Entra / Google.">
              <div className="flex gap-2">
                <Input readOnly value={view.redirect_uri} className="font-mono text-xs" data-testid="sso-redirect-uri" />
                <Button type="button" variant="outline" size="icon" onClick={() => { Promise.resolve(navigator.clipboard?.writeText(view.redirect_uri)).then(() => toast.success('Copied')).catch(() => toast.error('Copy blocked by the browser — select the address and copy it')); }} data-testid="sso-copy-redirect"><Copy className="h-4 w-4" /></Button>
              </div>
            </Row>
            {p === 'entra' && <Row label="Directory (tenant) ID" hint="Entra admin center › Overview"><Input value={cfg.entra_tenant_id || ''} onChange={(e) => set('entra_tenant_id', e.target.value)} data-testid="sso-entra-tenant" /></Row>}
            {(p === 'okta' || p === 'oidc') && <Row label="Issuer address" hint={p === 'okta' ? 'e.g. https://county.okta.com/oauth2/default' : 'The provider’s https issuer or discovery address'}><Input value={cfg.issuer || ''} onChange={(e) => set('issuer', e.target.value)} placeholder="https://…" data-testid="sso-issuer" /></Row>}
            <div className="grid sm:grid-cols-2 gap-3">
              <Row label="Client (application) ID"><Input value={cfg.client_id || ''} onChange={(e) => set('client_id', e.target.value)} data-testid="sso-client-id" /></Row>
              <Row label={`Client secret ${view.secret_set ? '(saved — type to replace)' : ''}`}><Input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} data-testid="sso-client-secret" /></Row>
            </div>
            <Row label="Department email domains" hint="Members typing an email at these domains are sent to this department's sign-in. Comma-separated.">
              <Input value={cfg.domainsText} onChange={(e) => set('domainsText', e.target.value)} placeholder="medinacountyesd1.org" data-testid="sso-domains" />
            </Row>
            <Toggle checked={!!cfg.required} onChange={(v) => set('required', v)} label="Require single sign-on" hint="Payroll-number + password sign-in is turned off for this department's members (Super Admin can still sign in)." testId="sso-required" />
            <Toggle checked={cfg.auto_create !== false} onChange={(v) => set('auto_create', v)} label="Create accounts for new people automatically" hint="Matched by email first (account, then Personnel email). Someone new gets a basic Firefighter account flagged in Security Activity for the admin to review." testId="sso-auto-create" />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} data-testid="sso-close">Close</Button>
          <Button onClick={save} disabled={!cfg || busy} data-testid="sso-save">{busy ? 'Checking…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
