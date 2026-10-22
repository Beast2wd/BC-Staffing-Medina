import { useState } from 'react';
import { Button } from '../ui/button';
import { Printer, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';

const KINDS = {
  hazmat: { title: 'Hazmat worksheet', building: 'Building the hazmat tactical worksheet…', tone: 'border-yellow-500/50 text-yellow-200 hover:bg-yellow-500/10', tip: 'One-page hazmat tactical worksheet for the command post clipboard', testid: 'hz-print-worksheet' },
  mvc: { title: 'MVC worksheet', building: 'Building the extrication tactical worksheet…', tone: 'border-sky-500/50 text-sky-200 hover:bg-sky-500/10', tip: 'One-page extrication tactical worksheet for the command post clipboard', testid: 'mvc-print-worksheet' },
  structure: { title: 'Tactical worksheet', building: 'Building the structure fire tactical worksheet…', tone: 'border-red-500/60 text-red-200 hover:bg-red-500/10', tip: 'One-page structure fire tactical worksheet (with the ICS 201 sketch) for the command post clipboard', testid: 'structure-print-worksheet' },
  brush: { title: 'Brush worksheet', building: 'Building the brush / wildland tactical worksheet…', tone: 'border-orange-500/50 text-orange-200 hover:bg-orange-500/10', tip: 'One-page brush / wildland tactical worksheet for the command post clipboard', testid: 'brush-print-worksheet' },
};

// One-page worksheet PDF for the CP clipboard — opens in a new tab (Safari: native viewer with print / share / save).
export const PrintWorksheet = ({ incident, kind, big = false }) => {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const k = KINDS[kind];
  const open = async () => {
    const win = window.open('', '_blank');
    if (win) win.document.write(`<title>${k.title}</title><p style="font:14px sans-serif;padding:24px">${k.building}</p>`);
    setBusy(true);
    try {
      const r = await api.get(`/tactical/incidents/${incident.id}/${kind}/worksheet.pdf`, { params: { tz: -new Date().getTimezoneOffset() }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
      if (win && safari) win.location.href = url;
      else if (win) { win.document.open(); win.document.write(`<!doctype html><title>${k.title} #${incident.number}</title><body style="margin:0"><iframe src="${url}" style="border:0;width:100vw;height:100vh" title="${k.title}"></iframe></body>`); win.document.close(); }
      else { const a = document.createElement('a'); a.href = url; a.download = `${kind}-worksheet-${incident.number}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch { if (win) win.close(); toast.error('Could not build the worksheet PDF'); }
    finally { setBusy(false); }
  };
  if (big) return <Button size="sm" onClick={open} disabled={busy} className={`h-10 gap-2 bg-zinc-900 hover:bg-zinc-800 border font-heading uppercase tracking-wider ${k.tone}`} title={k.tip} data-testid={k.testid}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Print</Button>;
  return <Button size="sm" variant="outline" onClick={open} disabled={busy} className={`h-7 gap-1.5 text-xs ${k.tone}`} title={k.tip} data-testid={k.testid}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />} Print worksheet</Button>;
};
