import { useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../ui/select';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePersonnel } from '../common/PersonPicker';
import { formatDisplayDate } from '../../utils/dateUtils';
import { toast } from 'sonner';

const OTHER = '__other__';
const BADGE = { expired: 'bg-red-500/15 text-red-400', expiring: 'bg-amber-500/15 text-amber-400', active: 'bg-emerald-500/15 text-emerald-400' };
const label = (c) => c.status === 'expired' ? 'Expired' : c.status === 'expiring' ? (c.days_left === 0 ? 'Expires today' : `${c.days_left} days left`) : c.expires_on ? 'Current' : 'No expiration';
const errMsg = (e, f) => { const d = e?.response?.data?.detail; return Array.isArray(d) ? d[0]?.msg : d || f; };

const CertDialog = ({ cert, cfg, onClose, onSaved }) => {
  const { api } = useAuth();
  const people = usePersonnel();
  const known = Object.values(cfg.cert_catalog).flat();
  const [f, setF] = useState({ personnel_id: cert.personnel_id || cfg.me?.id || '', name: cert.name || '', number: cert.number || '', agency: cert.agency || '', issued_on: cert.issued_on || '', expires_on: cert.expires_on || '' });
  const [pick, setPick] = useState(!cert.name || known.includes(cert.name) ? cert.name || '' : OTHER);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    try {
      if (cert.id) await api.put(`/training/certifications/${cert.id}`, f); else await api.post('/training/certifications', f);
      toast.success('Certification saved'); onSaved(); onClose();
    } catch (e) { toast.error(errMsg(e, 'Could not save certification')); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg" data-testid="cert-dialog">
        <DialogHeader><DialogTitle>{cert.id ? 'Edit certification' : 'Add certification'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {cfg.can_manage && !cert.id && <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Member</Label>
            <Select value={f.personnel_id} onValueChange={v => set('personnel_id', v)}><SelectTrigger data-testid="cert-member"><SelectValue placeholder="Choose member" /></SelectTrigger>
              <SelectContent>{people.map(p => <SelectItem key={p.id} value={p.id}>{p.name}{p.payroll_number ? ` · #${p.payroll_number}` : ''}</SelectItem>)}</SelectContent></Select></div>}
          <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Certification</Label>
            <Select value={pick} onValueChange={v => { setPick(v); set('name', v === OTHER ? '' : v); }}><SelectTrigger data-testid="cert-name-select"><SelectValue placeholder="Choose certification" /></SelectTrigger>
              <SelectContent>{Object.entries(cfg.cert_catalog).map(([g, list]) => <SelectGroup key={g}><SelectLabel>{g}</SelectLabel>{list.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectGroup>)}
                <SelectItem value={OTHER} data-testid="cert-name-other">Other…</SelectItem></SelectContent></Select>
            {pick === OTHER && <Input className="mt-2" value={f.name} onChange={e => set('name', e.target.value)} placeholder="Certification name" data-testid="cert-name-input" />}</div>
          <div className="space-y-1"><Label className="text-xs">Certificate #</Label><Input value={f.number} onChange={e => set('number', e.target.value)} data-testid="cert-number" /></div>
          <div className="space-y-1"><Label className="text-xs">Issuing agency</Label><Input value={f.agency} onChange={e => set('agency', e.target.value)} placeholder="e.g. TCFP, DSHS, NREMT" data-testid="cert-agency" /></div>
          <div className="space-y-1"><Label className="text-xs">Issued</Label><Input type="date" value={f.issued_on} onChange={e => set('issued_on', e.target.value)} data-testid="cert-issued" /></div>
          <div className="space-y-1"><Label className="text-xs">Expires</Label><Input type="date" value={f.expires_on} onChange={e => set('expires_on', e.target.value)} data-testid="cert-expires" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} data-testid="cert-cancel">Cancel</Button><Button onClick={save} disabled={!f.name.trim() || !f.personnel_id} data-testid="cert-save">Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// Certifications with expiration status; members manage their own, officers everyone's
export const CertsPanel = ({ certs, cfg, showName, onChanged, forPersonnelId }) => {
  const { api } = useAuth();
  const [edit, setEdit] = useState(null);
  const mine = (c) => c.personnel_id === cfg.me?.id;
  const canEdit = (c) => cfg.can_self_log && (cfg.can_manage || mine(c));
  const remove = async (c) => {
    if (!window.confirm(`Remove ${c.name}${showName ? ` for ${c.personnel_name}` : ''}?`)) return;
    try { await api.delete(`/training/certifications/${c.id}`); toast.success('Removed'); onChanged(); } catch (e) { toast.error(errMsg(e, 'Could not remove')); }
  };
  return (
    <div className="space-y-3" data-testid="certs-panel">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{cfg.cert_reminders ? 'Email reminders go out 90, 60 and 30 days before a certification expires, and on the day.' : 'Expiration email reminders are turned off for the department.'}</p>
        {cfg.can_self_log && (cfg.me || cfg.can_manage) && <Button size="sm" onClick={() => setEdit(forPersonnelId ? { personnel_id: forPersonnelId } : {})} data-testid="cert-add-btn"><Plus className="mr-1.5 h-4 w-4" />Add</Button>}
      </div>
      {!certs.length ? <p className="py-10 text-center text-sm text-muted-foreground" data-testid="certs-empty">No certifications on file.</p> : (
        <div className="divide-y rounded-lg border">
          {certs.map(c => (
            <div key={c.id} className="flex items-center gap-3 p-3" data-testid={`cert-row-${c.id}`}>
              <div className="min-w-0 flex-1"><p className="font-medium">{c.name}{showName && <span className="text-muted-foreground"> · {c.personnel_name}</span>}</p>
                <p className="text-xs text-muted-foreground">{[c.number && `#${c.number}`, c.agency, c.issued_on && `Issued ${formatDisplayDate(c.issued_on)}`, c.expires_on && `Expires ${formatDisplayDate(c.expires_on)}`].filter(Boolean).join(' · ')}</p></div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${BADGE[c.status]}`} data-testid={`cert-status-${c.id}`}>{label(c)}</span>
              {canEdit(c) && <><Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEdit(c)} data-testid={`cert-edit-${c.id}`}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-400" onClick={() => remove(c)} data-testid={`cert-delete-${c.id}`}><Trash2 className="h-4 w-4" /></Button></>}
            </div>))}
        </div>)}
      {edit && <CertDialog cert={edit} cfg={cfg} onClose={() => setEdit(null)} onSaved={onChanged} />}
    </div>
  );
};
