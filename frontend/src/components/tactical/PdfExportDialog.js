import { useEffect, useRef, useState } from 'react';
import { Printer, Download, Share2, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';

const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Filled-PDF hand-off: Print, Save (Files on iPad / Downloads on a computer), Share, or open in a tab.
export const PdfExportDialog = ({ file, name, onClose }) => {
  const [url, setUrl] = useState(null);
  const frame = useRef(null);
  useEffect(() => {
    if (!file) { setUrl(null); return undefined; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const canShare = (() => { try { return !!file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }); } catch { return false; } })();
  const save = () => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast.success(IOS ? 'Saved — check the Downloads folder in Files' : `Downloading ${name}`); };
  const share = async () => { try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e?.name !== 'AbortError') toast.error('Sharing is not available here'); } };
  const print = () => {
    if (IOS) { if (canShare) { share(); return; } window.open(url, '_blank'); return; } // iPad: Print lives in the share sheet / PDF viewer
    const w = frame.current?.contentWindow;
    if (w) { try { w.focus(); w.print(); return; } catch { /* fall through */ } }
    window.open(url, '_blank');
  };
  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg" data-testid="pdf-export-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide">{name} is ready</DialogTitle>
          <DialogDescription className="text-xs">Filled form with any map / sketch attachments. Choose what to do with it.</DialogDescription>
        </DialogHeader>
        {!url ? <div className="flex h-24 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div> : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button onClick={print} className="h-12 justify-start gap-3 bg-sky-700 hover:bg-sky-600" data-testid="pdf-print"><Printer className="h-5 w-5" /><span className="text-left leading-tight">Print<span className="block text-[11px] font-normal opacity-80">{IOS ? 'Opens the share sheet — pick Print' : 'Send to a printer'}</span></span></Button>
            <Button variant="outline" onClick={save} className="h-12 justify-start gap-3" data-testid="pdf-save"><Download className="h-5 w-5" /><span className="text-left leading-tight">{IOS ? 'Save to Files' : 'Save / Download'}<span className="block text-[11px] font-normal opacity-70">{IOS ? 'Downloads folder in the Files app' : 'Save as… to your computer'}</span></span></Button>
            {canShare && <Button variant="outline" onClick={share} className="h-12 justify-start gap-3" data-testid="pdf-share"><Share2 className="h-5 w-5" /><span className="text-left leading-tight">Share…<span className="block text-[11px] font-normal opacity-70">AirDrop, Mail, Messages, Files</span></span></Button>}
            <Button variant="outline" onClick={() => window.open(url, '_blank')} className="h-12 justify-start gap-3" data-testid="pdf-open"><ExternalLink className="h-5 w-5" /><span className="text-left leading-tight">Open in a new tab<span className="block text-[11px] font-normal opacity-70">View the full PDF</span></span></Button>
          </div>
        )}
        {url && !IOS && <iframe ref={frame} src={url} title={name} className="h-0 w-0 border-0" aria-hidden="true" />}
      </DialogContent>
    </Dialog>
  );
};
