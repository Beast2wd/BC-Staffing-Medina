import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, Copy, Check } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { toast } from 'sonner';

export const divisionLink = (incidentId, groupId) => `${window.location.origin}/command/tactical?id=${incidentId}&focus=${groupId}`;

// IC shows this QR; a company officer scans it and lands straight in that division's view (login first if needed).
export const DivisionQr = ({ incidentId, group }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = divisionLink(incidentId, group.id);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast.message(url); }
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded p-0.5 text-muted-foreground hover:text-sky-400" title={`QR link — ${group.name} view`} data-testid={`group-qr-${group.id}`}><QrCode className="h-3.5 w-3.5" /></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm" data-testid={`group-qr-dialog-${group.id}`}>
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl uppercase tracking-wide">{group.name}</DialogTitle>
            <DialogDescription>Scan with the division officer's phone or tablet — it opens this incident in {group.name} view (they sign in first if they aren't already).</DialogDescription>
          </DialogHeader>
          <div className="mx-auto rounded-xl bg-white p-4" data-testid={`group-qr-code-${group.id}`}>
            <QRCodeSVG value={url} size={240} level="M" includeMargin={false} />
          </div>
          <p className="break-all text-center text-[11px] text-muted-foreground" data-testid={`group-qr-url-${group.id}`}>{url}</p>
          <Button variant="outline" onClick={copy} data-testid={`group-qr-copy-${group.id}`}>{copied ? <><Check className="h-4 w-4 mr-2 text-emerald-400" /> Copied</> : <><Copy className="h-4 w-4 mr-2" /> Copy link</>}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
};
