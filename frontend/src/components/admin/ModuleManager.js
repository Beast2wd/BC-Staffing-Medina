import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { MODULE_ICONS, moduleIcon } from '../hub/moduleIcons';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

const BLANK = { name: '', description: '', icon: 'layout-grid', link: '', status: 'coming_soon', available_to: 'all', tenant_ids: [] };
const err = (e, f) => { const d = e?.response?.data?.detail; return Array.isArray(d) ? d[0]?.msg?.replace('Value error, ', '') : d || f; };

const ModuleForm = ({ value, tenants, onChange }) => {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const toggleTenant = (id) => set('tenant_ids', value.tenant_ids.includes(id) ? value.tenant_ids.filter(x => x !== id) : [...value.tenant_ids, id]);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label className="text-xs">Name</Label><Input value={value.name} onChange={e => set('name', e.target.value)} data-testid="module-form-name" /></div>
      <div className="space-y-1"><Label className="text-xs">Icon</Label>
        <Select value={value.icon} onValueChange={v => set('icon', v)}>
          <SelectTrigger data-testid="module-form-icon"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.keys(MODULE_ICONS).map(k => { const I = MODULE_ICONS[k]; return <SelectItem key={k} value={k} data-testid={`module-icon-${k}`}><span className="flex items-center gap-2"><I className="h-4 w-4" />{k}</span></SelectItem>; })}</SelectContent>
        </Select></div>
      <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Short description</Label><Input value={value.description} onChange={e => set('description', e.target.value)} data-testid="module-form-description" /></div>
      <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Opens</Label><Input value={value.link} placeholder="/dashboard  or  https://training.example.com" onChange={e => set('link', e.target.value)} data-testid="module-form-link" />
        <p className="text-[11px] text-muted-foreground">A page in this app (starts with /) or an outside https:// address, which opens in a new tab.</p></div>
      <div className="space-y-1"><Label className="text-xs">Status</Label>
        <Select value={value.status} onValueChange={v => set('status', v)}>
          <SelectTrigger data-testid="module-form-status"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="live" data-testid="module-status-live">Live — can be opened</SelectItem><SelectItem value="coming_soon" data-testid="module-status-coming-soon">Coming soon — shown locked</SelectItem></SelectContent>
        </Select></div>
      <div className="space-y-1"><Label className="text-xs">Departments</Label>
        <Select value={value.available_to} onValueChange={v => set('available_to', v)}>
          <SelectTrigger data-testid="module-form-available"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all" data-testid="module-available-all">All departments</SelectItem><SelectItem value="selected" data-testid="module-available-selected">Only selected departments</SelectItem></SelectContent>
        </Select></div>
      {value.available_to === 'selected' && (
        <div className="sm:col-span-2 grid gap-2 rounded-md border p-3 sm:grid-cols-2" data-testid="module-form-tenants">
          {tenants.map(t => <label key={t.id} className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox checked={value.tenant_ids.includes(t.id)} onCheckedChange={() => toggleTenant(t.id)} data-testid={`module-tenant-${t.subdomain}`} />{t.name}</label>)}
          <p className="sm:col-span-2 text-[11px] text-muted-foreground">Other departments still see the tile, locked.</p>
        </div>)}
    </div>
  );
};

// Super Admin: the products shown on every member's module hub
export const ModuleManagerDialog = ({ open, onClose, tenants }) => {
  const { api } = useAuth();
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = () => api.get('/platform/modules').then(r => setList(r.data)).catch(() => toast.error('Could not load modules'));
  useEffect(() => { if (open) { load(); setEdit(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const payload = (m) => ({ name: m.name, description: m.description || '', icon: m.icon, link: m.link || '', status: m.status, available_to: m.available_to || 'all', tenant_ids: m.tenant_ids || [], order: m.order || 0 });
  const save = async () => {
    try {
      if (edit.id) await api.put(`/platform/modules/${edit.id}`, payload(edit)); else await api.post('/platform/modules', payload(edit));
      toast.success('Module saved'); setEdit(null); load();
    } catch (e) { toast.error(err(e, 'Could not save module')); }
  };
  const remove = async (m) => {
    if (!window.confirm(`Remove "${m.name}" from the hub?`)) return;
    try { await api.delete(`/platform/modules/${m.id}`); toast.success('Module removed'); load(); } catch (e) { toast.error(err(e, 'Could not remove module')); }
  };
  const move = async (i, d) => {
    const a = list[i], b = list[i + d];
    if (!b) return;
    try { await Promise.all([api.put(`/platform/modules/${a.id}`, { ...payload(a), order: i + d }), api.put(`/platform/modules/${b.id}`, { ...payload(b), order: i })]); }
    catch (e) { toast.error(err(e, 'Could not reorder modules')); }
    load();
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85dvh] overflow-y-auto" data-testid="module-manager-dialog">
        <DialogHeader><DialogTitle>Module hub</DialogTitle><DialogDescription>Every member sees these tiles after signing in. Locked tiles show but can't be opened.</DialogDescription></DialogHeader>
        {edit ? (
          <div className="space-y-4">
            <ModuleForm value={edit} tenants={tenants} onChange={setEdit} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setEdit(null)} data-testid="module-form-cancel">Cancel</Button><Button onClick={save} disabled={!edit.name.trim()} data-testid="module-form-save">Save module</Button></div>
          </div>
        ) : (
          <div className="space-y-2">
            {list.map((m, i) => { const I = moduleIcon(m.icon); return (
              <div key={m.id} className="flex items-center gap-3 rounded-md border p-2.5" data-testid={`module-row-${m.key}`}>
                <I className="h-5 w-5 shrink-0 text-red-400" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{m.status === 'live' ? 'Live' : 'Coming soon'} · {m.available_to === 'selected' ? `${(m.tenant_ids || []).length} department(s)` : 'All departments'}{m.link ? ` · ${m.link}` : ''}</p></div>
                <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} data-testid={`module-up-${m.key}`}><ArrowUp className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" disabled={i === list.length - 1} onClick={() => move(i, 1)} data-testid={`module-down-${m.key}`}><ArrowDown className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEdit({ ...BLANK, ...m })} data-testid={`module-edit-${m.key}`}><Pencil className="h-4 w-4" /></Button>
                {!m.builtin && <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400" onClick={() => remove(m)} data-testid={`module-delete-${m.key}`}><Trash2 className="h-4 w-4" /></Button>}
              </div>); })}
            <Button variant="outline" className="w-full" onClick={() => setEdit({ ...BLANK })} data-testid="module-add-btn"><Plus className="mr-2 h-4 w-4" />Add module</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
