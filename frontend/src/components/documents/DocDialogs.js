import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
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

// Admin: sign-off on/off and extra people allowed to manage documents
export const DocSettingsDialog = ({ cfg, onClose, onSaved }) => {
  const { api } = useAuth();
  const [ack, setAck] = useState(cfg.ack_enabled);
  const [ids, setIds] = useState(cfg.manager_ids);
  const save = async () => {
    try { await api.put('/documents/settings', { ack_enabled: ack, manager_ids: ids }); toast.success('Document Center settings saved'); onSaved(); onClose(); }
    catch { toast.error('Could not save settings'); }
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" data-testid="doc-settings-dialog">
        <DialogHeader><DialogTitle>Document Center settings</DialogTitle></DialogHeader>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4">
          <Switch checked={ack} onCheckedChange={setAck} data-testid="doc-setting-ack" />
          <span><span className="block font-medium">"Read and understood" sign-off</span><span className="block text-sm text-muted-foreground">When off, documents are reading only.</span></span>
        </label>
        <div className="space-y-2"><Label className="font-medium">Also allowed to manage documents</Label>
          <p className="text-sm text-muted-foreground">Admins, Deputy Chiefs and Battalion Chiefs can always upload. Add anyone else here.</p>
          <PersonPicker value={ids} onChange={setIds} testId="doc-managers-picker" /></div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} data-testid="doc-settings-cancel">Cancel</Button><Button onClick={save} data-testid="doc-settings-save">Save</Button></div>
      </DialogContent>
    </Dialog>
  );
};
