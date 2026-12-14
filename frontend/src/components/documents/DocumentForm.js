import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Switch } from '../ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const ACCEPT = '.pdf,.doc,.docx,.xlsx,.pptx,.txt,image/*';
const errMsg = (e, f) => { const d = e?.response?.data?.detail; return Array.isArray(d) ? d[0]?.msg : d || f; };
const Sw = ({ checked, onChange, label, testId }) => <label className="flex cursor-pointer items-center gap-3 text-sm"><Switch checked={checked} onCheckedChange={onChange} data-testid={testId} />{label}</label>;

// Upload a new document, edit its details, or post a new version (mode: 'new' | 'edit' | 'version')
export const DocumentForm = ({ mode, doc, cfg, onClose, onSaved }) => {
  const { api } = useAuth();
  const [f, setF] = useState({ title: doc?.title || '', category: doc?.category || cfg.categories[0], number: doc?.number || '', description: doc?.description || '', effective_date: doc?.effective_date || '', due_date: doc?.due_date || '', requires_ack: doc?.requires_ack ?? true });
  const [file, setFile] = useState(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const tooBig = file && file.size > cfg.max_mb * 1024 * 1024;

  const save = async () => {
    setBusy(true);
    try {
      if (mode === 'edit') await api.put(`/documents/${doc.id}`, f);
      else {
        const fd = new FormData();
        fd.append('file', file); fd.append('notify', notify);
        if (mode === 'new') Object.entries(f).forEach(([k, v]) => fd.append(k, v));
        await api.post(mode === 'new' ? '/documents' : `/documents/${doc.id}/file`, fd);
      }
      toast.success(mode === 'version' ? 'New version posted' : 'Document saved'); onSaved(); onClose();
    } catch (e) { toast.error(errMsg(e, 'Could not save the document')); }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85dvh] overflow-y-auto" data-testid="document-form">
        <DialogHeader><DialogTitle>{mode === 'new' ? 'Upload document' : mode === 'edit' ? 'Edit document' : `New version of ${doc.title}`}</DialogTitle>
          {mode === 'version' && <DialogDescription>Earlier sign-offs won't count for the new version; members confirm again.</DialogDescription>}</DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {mode !== 'version' && <>
            <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Title</Label><Input value={f.title} onChange={e => set('title', e.target.value)} data-testid="doc-title" /></div>
            <div className="space-y-1"><Label className="text-xs">Category</Label>
              <Select value={f.category} onValueChange={v => set('category', v)}><SelectTrigger data-testid="doc-category"><SelectValue /></SelectTrigger>
                <SelectContent>{cfg.categories.map(c => <SelectItem key={c} value={c} data-testid={`doc-category-${c}`}>{c}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label className="text-xs">Number</Label><Input value={f.number} onChange={e => set('number', e.target.value)} placeholder="e.g. SOG 104.2" data-testid="doc-number" /></div>
            <div className="space-y-1"><Label className="text-xs">Effective date</Label><Input type="date" value={f.effective_date} onChange={e => set('effective_date', e.target.value)} data-testid="doc-effective" /></div>
            <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Description</Label><Textarea rows={2} value={f.description} onChange={e => set('description', e.target.value)} data-testid="doc-description" /></div>
            {cfg.ack_enabled && f.requires_ack && <div className="space-y-1"><Label className="text-xs">Sign-off due date (optional)</Label><Input type="date" value={f.due_date} onChange={e => set('due_date', e.target.value)} data-testid="doc-due-date" /></div>}
            {cfg.ack_enabled && <div className="sm:col-span-2"><Sw checked={f.requires_ack} onChange={v => set('requires_ack', v)} label="Members must sign 'Read and understood'" testId="doc-requires-ack" /></div>}
          </>}
          {mode !== 'edit' && <>
            <div className="space-y-1 sm:col-span-2"><Label className="text-xs">File (PDF, Word, Excel, PowerPoint, text or photo · {cfg.max_mb} MB max)</Label>
              <Input type="file" accept={ACCEPT} onChange={e => setFile(e.target.files?.[0] || null)} data-testid="doc-file" />
              {tooBig && <p className="text-xs text-red-400">That file is over {cfg.max_mb} MB.</p>}</div>
            <div className="sm:col-span-2"><Sw checked={notify} onChange={setNotify} label="Notify all members by email" testId="doc-notify" /></div>
          </>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} data-testid="doc-cancel">Cancel</Button>
          <Button onClick={save} disabled={busy || (mode !== 'version' && !f.title.trim()) || (mode !== 'edit' && (!file || tooBig))} data-testid="doc-save">{busy ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
