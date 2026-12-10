import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Textarea } from '../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const CODE_LABELS = { REG: 'Hours on duty', OT: 'Overtime', VAC: 'Vacation', SICK: 'Sick', HOL: 'Holiday' };
const MODES = [
  { v: 'file', l: 'Download file (payroll imports it)' },
  { v: 'sftp', l: 'UKG SFTP upload (automatic)' },
  { v: 'api', l: 'UKG API connection (automatic)' },
];

const Field = ({ label, children }) => <div className="space-y-1"><Label className="text-xs">{label}</Label>{children}</div>;

// Super Admin › tenant: optional UKG TeleStaff payroll connection
export const PayrollIntegrationDialog = ({ tenant, onClose }) => {
  const { api } = useAuth();
  const [view, setView] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [secrets, setSecrets] = useState({});
  const [busy, setBusy] = useState('');
  const base = tenant ? `/tenants/${tenant.id}/payroll-integration` : '';

  useEffect(() => {
    if (!tenant) return;
    setView(null); setSecrets({});
    api.get(base).then(r => { setView(r.data); setCfg(r.data.config); }).catch(() => toast.error('Could not load payroll settings'));
  }, [tenant]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setCfg(c => ({ ...c, [k]: v }));
  const setIn = (grp, k, v) => setCfg(c => ({ ...c, [grp]: { ...(c[grp] || {}), [k]: v } }));
  const run = async (key, fn) => { setBusy(key); try { await fn(); } catch (e) { toast.error(e.response?.data?.detail || 'Something went wrong'); } finally { setBusy(''); } };

  const save = () => run('save', async () => {
    const r = await api.put(base, { ...cfg, ...secrets });
    setView(r.data); setCfg(r.data.config); setSecrets({});
    toast.success(cfg.enabled ? 'Payroll connection saved and on' : 'Payroll connection saved (off)');
  });
  const test = () => run('test', async () => { const r = await api.post(`${base}/test`); (r.data.ok ? toast.success : toast.error)(r.data.message); });
  const sync = () => run('sync', async () => { const r = await api.post(`${base}/sync`); setView(r.data); toast.success(`${r.data.queued} change(s) · ${r.data.status}`); });
  const download = (path, name) => run(path, async () => {
    const r = await api.get(`${base}/${path}`, { responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = name; a.click(); URL.revokeObjectURL(a.href);
    if (path === 'pending') setView((await api.get(base)).data);
  });
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = ymd(new Date());
  const monthAgo = ymd(new Date(Date.now() - 30 * 864e5));

  return (
    <Dialog open={!!tenant} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="payroll-dialog">
        <DialogHeader>
          <DialogTitle>Payroll connection · {tenant?.name}</DialogTitle>
          <DialogDescription>Optional. Sends hours on duty, overtime and holiday / vacation / sick time to UKG TeleStaff as entries change. Members are matched by payroll number, or by Payroll System ID when one is set in Personnel.</DialogDescription>
        </DialogHeader>
        {!cfg ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="space-y-5">
            <label className="flex items-center gap-3 cursor-pointer">
              <Switch checked={!!cfg.enabled} onCheckedChange={(v) => set('enabled', v)} data-testid="payroll-enabled" />
              <span className="text-sm font-medium">Use a payroll connection for this department</span>
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Payroll / scheduling system">
                <Select value={cfg.system} onValueChange={(v) => set('system', v)}>
                  <SelectTrigger data-testid="payroll-system"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="ukg_telestaff">UKG TeleStaff (Kronos)</SelectItem></SelectContent>
                </Select>
              </Field>
              <Field label="How entries get there">
                <Select value={cfg.delivery} onValueChange={(v) => set('delivery', v)}>
                  <SelectTrigger data-testid="payroll-delivery"><SelectValue /></SelectTrigger>
                  <SelectContent>{MODES.map(m => <SelectItem key={m.v} value={m.v} data-testid={`payroll-delivery-${m.v}`}>{m.l}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>

            {cfg.delivery === 'sftp' && (
              <div className="grid sm:grid-cols-2 gap-3 rounded-md border p-3" data-testid="payroll-sftp">
                <Field label="SFTP host (from UKG)"><Input value={cfg.sftp?.host || ''} onChange={(e) => setIn('sftp', 'host', e.target.value)} data-testid="payroll-sftp-host" /></Field>
                <Field label="Port"><Input value={cfg.sftp?.port || 22} onChange={(e) => setIn('sftp', 'port', +e.target.value.replace(/\D/g, '') || 22)} data-testid="payroll-sftp-port" /></Field>
                <Field label="Username"><Input value={cfg.sftp?.username || ''} onChange={(e) => setIn('sftp', 'username', e.target.value)} data-testid="payroll-sftp-user" /></Field>
                <Field label="Inbound folder"><Input value={cfg.sftp?.directory || ''} onChange={(e) => setIn('sftp', 'directory', e.target.value)} placeholder="/inbound" data-testid="payroll-sftp-dir" /></Field>
                <Field label={`Password ${view.secrets_set.sftp_password ? '(saved — type to replace)' : ''}`}><Input type="password" value={secrets.sftp_password || ''} onChange={(e) => setSecrets(s => ({ ...s, sftp_password: e.target.value }))} data-testid="payroll-sftp-pass" /></Field>
                <Field label={`Private key ${view.secrets_set.sftp_private_key ? '(saved — paste to replace)' : '(if UKG uses key login)'}`}><Textarea rows={2} value={secrets.sftp_private_key || ''} onChange={(e) => setSecrets(s => ({ ...s, sftp_private_key: e.target.value }))} className="font-mono text-[10px]" data-testid="payroll-sftp-key" /></Field>
              </div>
            )}
            {cfg.delivery === 'api' && (
              <div className="grid sm:grid-cols-2 gap-3 rounded-md border p-3" data-testid="payroll-api">
                <Field label="TeleStaff API address"><Input value={cfg.api?.base_url || ''} onChange={(e) => setIn('api', 'base_url', e.target.value)} placeholder="https://…" data-testid="payroll-api-base" /></Field>
                <Field label="Sign-in (token) address"><Input value={cfg.api?.token_url || ''} onChange={(e) => setIn('api', 'token_url', e.target.value)} placeholder="https://…" data-testid="payroll-api-token" /></Field>
                <Field label="Client ID"><Input value={cfg.api?.client_id || ''} onChange={(e) => setIn('api', 'client_id', e.target.value)} data-testid="payroll-api-client" /></Field>
                <Field label={`Client secret ${view.secrets_set.api_client_secret ? '(saved — type to replace)' : ''}`}><Input type="password" value={secrets.api_client_secret || ''} onChange={(e) => setSecrets(s => ({ ...s, api_client_secret: e.target.value }))} data-testid="payroll-api-secret" /></Field>
                <Field label="Time-entry path (from UKG)"><Input value={cfg.api?.write_path || ''} onChange={(e) => setIn('api', 'write_path', e.target.value)} placeholder="/api/…" data-testid="payroll-api-path" /></Field>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-sm font-semibold">Pay codes in TeleStaff</p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {Object.keys(CODE_LABELS).map(k => (
                  <Field key={k} label={CODE_LABELS[k]}><Input value={cfg.codes?.[k] || ''} onChange={(e) => setIn('codes', k, e.target.value)} className="font-mono" data-testid={`payroll-code-${k}`} /></Field>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">Use the exact work codes the department's TeleStaff administrator gives you. Changing a code re-sends recent lines with the new code.</p>
            </div>

            <div className="rounded-md border p-3 text-xs space-y-1" data-testid="payroll-status">
              <p><strong>Waiting:</strong> {view.counts.queued + view.counts.ready} · <strong>Sent:</strong> {view.counts.sent} · <strong className={view.counts.failed ? 'text-red-500' : ''}>Failed:</strong> {view.counts.failed}</p>
              {view.log.slice(0, 4).map((l, i) => (
                <p key={i} className={l.ok ? 'text-muted-foreground' : 'text-red-500'}>{new Date(l.at).toLocaleString()} · {l.count} line(s) · {l.mode}{l.ok ? ` · ${l.ref || 'ok'}` : ` · ${l.error}`}</p>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={test} disabled={!!busy || cfg.delivery === 'file'} data-testid="payroll-test">{busy === 'test' ? 'Testing…' : 'Test connection'}</Button>
              <Button variant="outline" size="sm" onClick={sync} disabled={!!busy || !view.config.enabled} data-testid="payroll-sync">{busy === 'sync' ? 'Sending…' : 'Send changes now'}</Button>
              <Button variant="outline" size="sm" onClick={() => download('pending', 'telestaff_changes.csv')} disabled={!!busy || !view.config.enabled} data-testid="payroll-download-pending">Download new changes</Button>
              <Button variant="outline" size="sm" onClick={() => download(`export?start=${monthAgo}&end=${today}`, `telestaff_${monthAgo}_${today}.csv`)} disabled={!!busy} data-testid="payroll-export">Export last 30 days</Button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} data-testid="payroll-close">Close</Button>
          <Button onClick={save} disabled={!cfg || !!busy} data-testid="payroll-save">{busy === 'save' ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
