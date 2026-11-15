import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ListChecks, Plus, Trash2, ArrowUp, ArrowDown, Loader2, Pencil } from 'lucide-react';

const APPLIES = [{ k: 'pack', l: 'SCBA pack (default for packs)' }, { k: 'cylinder', l: 'SCBA cylinder (default for cylinders)' }, { k: 'any', l: 'Any equipment' }];
const STEP_KINDS = [{ k: 'check', l: 'Pass / Fail' }, { k: 'psi', l: 'PSI range' }, { k: 'date', l: 'Date (hydro, due…)' }, { k: 'number', l: 'Number' }];

const TemplateForm = ({ tmpl, api, onDone, onCancel }) => {
  const [f, setF] = useState(tmpl ? { ...tmpl, steps: tmpl.steps.map(s => ({ ...s })) } : { name: '', applies_to: 'any', steps: [{ text: '', detail: '', kind: 'check', requires_note: false }] });
  const [saving, setSaving] = useState(false);
  const setStep = (i, patch) => setF({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, ...patch } : s) });
  const move = (i, d) => { const s = [...f.steps]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x); setF({ ...f, steps: s }); };
  const save = async () => {
    if (!f.name.trim()) { toast.error('Name the inspection'); return; }
    setSaving(true);
    try { tmpl ? await api.put(`/truck-checks/inspections/${tmpl.id}`, f) : await api.post('/truck-checks/inspections', f); toast.success('Inspection saved'); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setSaving(false); }
  };
  return (
    <div className="space-y-3 rounded-lg border border-dashed p-3" data-testid="inspection-form">
      <div className="grid gap-2 sm:grid-cols-3">
        <Input placeholder="Inspection name (e.g. SCBA Pack — shift inspection)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="sm:col-span-2" data-testid="inspection-name" />
        <Select value={f.applies_to} onValueChange={(v) => setF({ ...f, applies_to: v })}><SelectTrigger data-testid="inspection-applies"><SelectValue /></SelectTrigger><SelectContent>{APPLIES.map(a => <SelectItem key={a.k} value={a.k}>{a.l}</SelectItem>)}</SelectContent></Select>
      </div>
      <div className="space-y-2">
        {f.steps.map((s, i) => (
          <div key={s.id || i} className="grid gap-1.5 rounded-md border bg-background p-2 sm:grid-cols-[1fr_auto]" data-testid={`inspection-step-${i}`}>
            <div className="space-y-1.5">
              <Input placeholder={`Step ${i + 1} — what to check`} value={s.text} onChange={(e) => setStep(i, { text: e.target.value })} className="h-9" data-testid={`inspection-step-text-${i}`} />
              <Input placeholder="Detail / what to look for (optional)" value={s.detail || ''} onChange={(e) => setStep(i, { detail: e.target.value })} className="h-8 text-xs" />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Select value={s.kind} onValueChange={(v) => setStep(i, { kind: v })}><SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger><SelectContent>{STEP_KINDS.map(k => <SelectItem key={k.k} value={k.k}>{k.l}</SelectItem>)}</SelectContent></Select>
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground"><input type="checkbox" checked={!!s.requires_note} onChange={(e) => setStep(i, { requires_note: e.target.checked })} /> note always</label>
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === f.steps.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
              <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => setF({ ...f, steps: f.steps.filter((_, j) => j !== i) })} data-testid={`inspection-step-del-${i}`}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setF({ ...f, steps: [...f.steps, { text: '', detail: '', kind: 'check', requires_note: false }] })} data-testid="inspection-add-step"><Plus className="mr-1 h-3.5 w-3.5" /> Add step</Button>
      </div>
      <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button><Button size="sm" onClick={save} disabled={saving} data-testid="inspection-save">{saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Save inspection</Button></div>
    </div>
  );
};

// Admin: step-by-step inspections attached to SCBA packs / cylinders / any equipment item
export const InspectionTemplatesEditor = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null); // 'new' | template
  const load = () => api.get('/truck-checks/inspections').then(r => setData(r.data)).catch(() => {});
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const del = async (t) => { if (!window.confirm(`Delete "${t.name}"? Items using it fall back to no steps (or the department default for SCBA).`)) return; await api.delete(`/truck-checks/inspections/${t.id}`); load(); };
  const reseed = async () => { try { const r = await api.post('/truck-checks/inspections/seed'); toast.success(r.data.added.length ? `Restored: ${r.data.added.join(', ')}` : 'Starter inspections already present'); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not restore'); } };
  if (!data) return null;
  return (
    <div className="rounded-lg border p-3" data-testid="inspection-templates">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-medium"><ListChecks className="h-4 w-4 text-red-500" /> Equipment inspections</span>
        <span className="text-xs text-muted-foreground">Step lists crews work through for SCBA packs, cylinders or any equipment item. Attach them per item in a rig's Edit setup.</span>
        <span className="ml-auto flex gap-1"><Button size="sm" variant="ghost" onClick={reseed} data-testid="inspection-reseed">Restore starters</Button><Button size="sm" onClick={() => setEditing('new')} data-testid="inspection-new"><Plus className="mr-1 h-3.5 w-3.5" /> New inspection</Button></span>
      </div>
      <ul className="mt-2 divide-y">
        {data.templates.map(t => (
          <li key={t.id} className="py-2 text-sm" data-testid={`inspection-${t.id}`}>
            {editing?.id === t.id ? <TemplateForm tmpl={t} api={api} onDone={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} /> : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t.name}</span>
                <span className="rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{APPLIES.find(a => a.k === t.applies_to)?.l.split(' (')[0]}{data.defaults[t.applies_to] === t.id ? ' · default' : ''}</span>
                <span className="text-xs text-muted-foreground">{t.steps.length} step{t.steps.length === 1 ? '' : 's'}</span>
                <span className="ml-auto flex gap-1"><Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditing(t)} data-testid={`inspection-edit-${t.id}`}><Pencil className="h-3.5 w-3.5" /></Button><Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => del(t)} data-testid={`inspection-delete-${t.id}`}><Trash2 className="h-3.5 w-3.5" /></Button></span>
              </div>
            )}
          </li>
        ))}
        {editing === 'new' && <li className="py-2"><TemplateForm api={api} onDone={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} /></li>}
      </ul>
    </div>
  );
};
