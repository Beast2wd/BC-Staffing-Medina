import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { CheckCircle2, Download, ExternalLink, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDisplayDate } from '../../utils/dateUtils';
import { toast } from 'sonner';

const inline = (t) => t === 'application/pdf' || t?.startsWith('image/') || t === 'text/plain';

// Read a document on any device, then confirm "Read and understood"
export const DocumentViewer = ({ doc, onClose, onAcked }) => {
  const { api } = useAuth();
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!doc) return undefined;
    let u = null;
    setUrl(null);
    api.get(`/documents/${doc.id}/file`, { responseType: 'blob' }).then(r => { u = URL.createObjectURL(new Blob([r.data], { type: doc.content_type })); setUrl(u); })
      .catch(() => toast.error('Could not open the document'));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [doc, api]);
  const ack = async () => {
    setBusy(true);
    try { const r = await api.post(`/documents/${doc.id}/ack`); toast.success('Signed: read and understood'); onAcked(doc.id, r.data.at); } catch (e) { toast.error(e?.response?.data?.detail || 'Could not sign'); }
    setBusy(false);
  };
  if (!doc) return null;
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex h-[88dvh] max-w-5xl flex-col gap-3 p-4 sm:p-6" data-testid="document-viewer">
        <DialogHeader><DialogTitle className="pr-6">{doc.number ? `${doc.number} · ` : ''}{doc.title}</DialogTitle>
          <p className="text-xs text-muted-foreground">{[doc.category, `Version ${doc.version}`, doc.effective_date && `Effective ${formatDisplayDate(doc.effective_date)}`].filter(Boolean).join(' · ')}</p></DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/30">
          {!url ? <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            : doc.content_type.startsWith('image/') ? <img src={url} alt={doc.title} className="h-full w-full object-contain" data-testid="document-image" />
            : inline(doc.content_type) ? <iframe src={url} title={doc.title} className="h-full w-full bg-white" data-testid="document-frame" />
            : <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground"><p>This file type opens in its own app.</p>
                <Button asChild data-testid="document-download-main"><a href={url} download={doc.file_name}><Download className="mr-2 h-4 w-4" />Download {doc.file_name}</a></Button></div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">{url && <><Button asChild variant="outline" size="sm" data-testid="document-open-tab"><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Open full screen</a></Button>
            <Button asChild variant="outline" size="sm" data-testid="document-download"><a href={url} download={doc.file_name}><Download className="mr-1.5 h-4 w-4" />Download</a></Button></>}</div>
          {doc.requires_ack && doc.can_ack && (doc.my_ack_at
            ? <span className="flex items-center gap-1.5 text-sm text-emerald-400" data-testid="document-acked"><CheckCircle2 className="h-4 w-4" />Read and understood on {new Date(doc.my_ack_at).toLocaleDateString()}</span>
            : <Button onClick={ack} disabled={busy || !url} className="bg-emerald-600 hover:bg-emerald-700" data-testid="document-ack-btn"><CheckCircle2 className="mr-1.5 h-4 w-4" />I have read and understood this</Button>)}
        </div>
      </DialogContent>
    </Dialog>
  );
};
