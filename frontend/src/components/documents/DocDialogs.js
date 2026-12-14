import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Input } from '../ui/input';
import { Plus, Trash2 } from 'lucide-react';
import { Switch } from '../ui/switch';
import { PersonPicker } from '../common/PersonPicker';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

// Manager view: who has and hasn't signed the current version
export const AckStatusDialog = ({ doc, onClose }) => {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  const [show, setShow] = useState('unsigned');
  useEffect(() => { api.get(`/documents/${doc.id}/acks`).then(r => setD(r.data)).catch(() => toast.error('Could not load sign-offs')); }, [api, doc]);
  const rows = (d?.members || []).filter(m => show === 'all' || (show === 'signed' ? m.signed_at : !m.signed_at));
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" data-testid="ack-status-dialog">
        <DialogHeader><DialogTitle>Sign-offs · {doc.title}</DialogTitle>
          {d && <DialogDescription data-testid="ack-status-count">{d.signed} of {d.total} members signed version {d.version}</DialogDescription>}</DialogHeader>
        <div className="flex gap-1">{[['unsigned', 'Not signed'], ['signed', 'Signed'], ['all', 'All']].map(([k, l]) => (
          <Button key={k} size="sm" variant={show === k ? 'default' : 'outline'} onClick={() => setShow(k)} data-testid={`ack-filter-${k}`}>{l}</Button>))}</div>
        <div className="divide-y rounded-md border">{rows.map(m => (
          <div key={m.id} className="flex items-center justify-between px-3 py-2 text-sm" data-testid={`ack-row-${m.id}`}>
            <span>{m.name}<span className="text-xs text-muted-foreground"> {[m.rank, m.shift && `${m.shift} Shift`].filter(Boolean).join(' · ')}</span></span>
            <span className={`text-xs ${m.signed_at ? 'text-emerald-400' : 'text-amber-400'}`}>{m.signed_at ? new Date(m.signed_at).toLocaleDateString() : 'Not signed'}</span>
          </div>))}
          {d && !rows.length && <p className="p-4 text-center text-xs text-muted-foreground">Nobody here</p>}</div>
      </DialogContent>
    </Dialog>
  );
};

// Admin: rename, add or remove the Document Center tabs
const TabsEditor = ({ tabs, onChange }) => {
  const set = (i, name) => onChange(tabs.map((t, j) => (j === i ? { ...t, name } : t)));
  return (
    <div className="space-y-2" data-testid="doc-tabs-editor">
      {tabs.map((t, i) => (
        <div key={t.key} className="flex items-center gap-2">
          <Input value={t.name} maxLength={40} onChange={e => set(i, e.target.value)} className="h-9" data-testid={`doc-tab-name-${i}`} />
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground hover:text-red-400" disabled={tabs.length === 1}
            onClick={() => onChange(tabs.filter((_, j) => j !== i))} aria-label="Remove tab" data-testid={`doc-tab-remove-${i}`}><Trash2 className="h-4 w-4" /></Button>
        </div>))}
      <Button variant="outline" size="sm" disabled={tabs.length >= 20} onClick={() => onChange([...tabs, { key: `new-${Date.now()}`, name: '', original: null }])} data-testid="doc-tab-add"><Plus className="mr-1.5 h-4 w-4" />Add tab</Button>
    </div>
  );
};

// Admin: sign-off on/off, tabs and extra people allowed to manage documents
export const DocSettingsDialog = ({ cfg, onClose, onSaved }) => {
  const { api } = useAuth();
  const [ack, setAck] = useState(cfg.ack_enabled);
  const [ids, setIds] = useState(cfg.manager_ids);
  const [tabs, setTabs] = useState(cfg.categories.map(c => ({ key: c, name: c, original: c })));
  const save = async () => {
    try {
      await api.put('/documents/categories', { categories: tabs.map(t => ({ name: t.name.trim(), original: t.original })) });
      await api.put('/documents/settings', { ack_enabled: ack, manager_ids: ids });
      toast.success('Document Center settings saved'); onSaved(); onClose();
    } catch (e) { const d = e?.response?.data?.detail; toast.error((Array.isArray(d) ? d[0]?.msg : d) || 'Could not save settings'); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" data-testid="doc-settings-dialog">
        <DialogHeader><DialogTitle>Document Center settings</DialogTitle></DialogHeader>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
          <Switch checked={ack} onCheckedChange={setAck} data-testid="doc-setting-ack" />
          <span><span className="block font-medium">"Read and understood" sign-off</span><span className="block text-sm text-muted-foreground">When off, documents are reading only.</span></span>
        </label>
        <div className="space-y-2"><Label className="font-medium">Tabs</Label>
          <p className="text-sm text-muted-foreground">Rename, add or remove the tabs across the top. Renaming a tab keeps its documents in it.</p>
          <TabsEditor tabs={tabs} onChange={setTabs} /></div>
        <div className="space-y-2"><Label className="font-medium">Also allowed to manage documents</Label>
          <p className="text-sm text-muted-foreground">Admins, Deputy Chiefs and Battalion Chiefs can always upload. Add anyone else here.</p>
          <PersonPicker value={ids} onChange={setIds} testId="doc-managers-picker" /></div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} data-testid="doc-settings-cancel">Cancel</Button><Button onClick={save} data-testid="doc-settings-save">Save</Button></div>
      </DialogContent>
    </Dialog>
  );
};
