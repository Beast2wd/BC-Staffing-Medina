import { useRef, useState } from 'react';
import { Paperclip, FileText, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';

const SPECIAL = ['bereavement', 'military', 'maternity'];
const fmtSize = (n) => n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

// Optional supporting documents (orders / service confirmation) on a special-leave request. Never required — members may email the BC instead.
export const RequestDocuments = ({ r, api, canEdit, onDone }) => {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  if (r.type !== 'leave' || !SPECIAL.includes(r.leave_type)) return null;
  const docs = r.documents || [];
  const closed = ['denied', 'cancelled'].includes(r.status);
  const open = async (d) => {
    try {
      const res = await api.get(`/requests/${r.id}/documents/${d.id}`, { responseType: 'blob' });
      window.open(URL.createObjectURL(res.data), '_blank', 'noopener');
    } catch { toast.error('Could not open the document'); }
  };
  const upload = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      await api.post(`/requests/${r.id}/documents`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success('Document attached'); onDone?.();
    } catch (err) { toast.error(err.response?.data?.detail || 'Upload failed'); } finally { setBusy(false); }
  };
  const remove = async (d) => {
    try { await api.delete(`/requests/${r.id}/documents/${d.id}`); toast.success('Document removed'); onDone?.(); } catch (err) { toast.error(err.response?.data?.detail || 'Could not remove'); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={`request-docs-${r.id}`}>
      {docs.map(d => (
        <span key={d.id} className="inline-flex items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-0.5 text-xs" data-testid={`request-doc-${d.id}`}>
          <button type="button" className="inline-flex items-center gap-1 underline-offset-2 hover:underline" onClick={() => open(d)} data-testid={`request-doc-open-${d.id}`}><FileText className="h-3 w-3" /> {d.name} <span className="text-muted-foreground">({fmtSize(d.size)})</span></button>
          {canEdit && !closed && <button type="button" aria-label="Remove document" className="text-muted-foreground hover:text-red-400" onClick={() => remove(d)} data-testid={`request-doc-remove-${d.id}`}><X className="h-3 w-3" /></button>}
        </span>
      ))}
      {canEdit && !closed && docs.length < 3 && (
        <>
          <input ref={input} type="file" accept="application/pdf,image/*" className="hidden" onChange={upload} data-testid={`request-doc-input-${r.id}`} />
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => input.current?.click()} data-testid={`request-doc-add-${r.id}`}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Paperclip className="mr-1 h-3 w-3" />} {docs.length ? 'Add document' : 'Attach orders / confirmation (optional)'}
          </Button>
        </>
      )}
      {!docs.length && !canEdit && <span className="text-xs text-muted-foreground" data-testid={`request-doc-none-${r.id}`}>No document attached — member may email it to their Battalion Chief if requested.</span>}
    </div>
  );
};
