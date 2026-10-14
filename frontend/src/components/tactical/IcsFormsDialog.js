import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page } from 'react-pdf';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { ArrowLeft, Loader2, Printer, FileText, Check, Search, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import './IrpgPhone';

// FIRESCOPE ICS forms: real AcroForm fields rendered live by pdf.js; values auto-save per incident.
export const FormPicker = ({ forms, saved, onPick }) => {
  const [q, setQ] = useState('');
  const list = forms.filter(f => !q || `${f.code} ${f.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3" data-testid="ics-picker">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a form (214, radio plan, medical…)" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm" data-testid="ics-search" />
      </div>
      <div className="grid max-h-[62vh] gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {list.map(f => {
          const s = saved[f.code];
          return (
            <button key={f.code} type="button" onClick={() => onPick(f)} data-testid={`ics-form-${f.code}`}
              className={`flex items-start gap-2 rounded-md border px-3 py-2 text-left transition-colors hover:border-red-500/60 ${s ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-zinc-800 bg-zinc-900/60'}`}>
              <FileText className={`mt-0.5 h-4 w-4 shrink-0 ${s ? 'text-emerald-400' : 'text-muted-foreground'}`} />
              <span className="min-w-0"><span className="font-heading uppercase tracking-wide">ICS {f.code}</span><span className="block truncate text-xs text-muted-foreground">{f.title}</span>
                {s && <span className="block text-[10px] text-emerald-400" data-testid={`ics-form-saved-${f.code}`}>{s.filled} fields · {s.updated_by}</span>}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// urls: { pdf, values (GET/PUT), filled } · works for incident-bound and personal forms
export const FormViewer = ({ form, urls, locked, onBack, onPopout, api, fullPage }) => {
  const [file, setFile] = useState(null);
  const [pages, setPages] = useState(0);
  const [values, setValues] = useState(null);
  const [status, setStatus] = useState('');
  const [width, setWidth] = useState(null);
  const wrap = useRef(null);
  const timer = useRef(null);
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return undefined;
    loaded.current = true;
    Promise.all([api.get(urls.pdf, { responseType: 'blob' }), api.get(urls.values)])
      .then(([pdf, vals]) => { setFile(pdf.data); setValues(vals.data.values || {}); })
      .catch(() => toast.error('Could not load this ICS form'));
    const measure = () => setWidth(Math.max(320, Math.min(1000, (wrap.current?.clientWidth || window.innerWidth) - 12)));
    measure();
    window.addEventListener('orientationchange', measure);
    return () => window.removeEventListener('orientationchange', measure);
  }, [api, urls, form.code]);
  const persist = useCallback((next) => {
    clearTimeout(timer.current);
    setStatus('saving');
    timer.current = setTimeout(async () => {
      try { await api.put(urls.values, { values: next }); setStatus('saved'); } catch (e) { setStatus('error'); toast.error(e?.response?.data?.detail || 'Save failed'); }
    }, 700);
  }, [api, urls]);
  // pdf.js names every widget input after its field; one delegated listener catches typing on every page
  const onInput = (e) => {
    const el = e.target; const name = el.getAttribute('name') || el.dataset.fieldName;
    if (!name || locked) return;
    let v = el.value;
    if (el.type === 'checkbox') v = el.checked ? (el.getAttribute('exportvalue') || el.value || 'On') : '';
    if (el.type === 'radio') v = el.checked ? el.value : null;
    if (v === null) return;
    setValues(prev => { const next = { ...prev, [name]: v }; persist(next); return next; });
  };
  // Restore saved values into freshly rendered annotation layers
  const hydrate = useCallback(() => {
    if (!values || !wrap.current) return;
    wrap.current.querySelectorAll('.annotationLayer input, .annotationLayer textarea, .annotationLayer select').forEach(el => {
      const name = el.getAttribute('name'); if (!name || !(name in values)) return;
      const v = values[name];
      if (el.type === 'checkbox') el.checked = !!v && v !== 'Off';
      else if (el.type === 'radio') el.checked = el.value === v;
      else if (el.value !== v) el.value = v;
      if (locked) el.disabled = true;
    });
  }, [values, locked]);
  // Push saved values into pdf.js' annotation storage before any page renders, so the widgets paint with them
  const onDocLoad = async (pdf) => {
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const annots = await (await pdf.getPage(i)).getAnnotations();
        annots.forEach(a => {
          if (a.subtype !== 'Widget' || !a.fieldName || !(a.fieldName in values)) return;
          const v = values[a.fieldName];
          if (a.checkBox) pdf.annotationStorage.setValue(a.id, { value: !!v && v !== 'Off' });
          else if (a.radioButton) pdf.annotationStorage.setValue(a.id, { value: a.buttonValue === v });
          else pdf.annotationStorage.setValue(a.id, { value: v });
        });
      }
    } catch { /* fall back to DOM hydrate */ }
    setPages(pdf.numPages);
  };
  const openFilled = async () => {
    const win = window.open('', '_blank');
    if (win) win.document.write('<title>ICS ' + form.code + '</title><p style="font:14px sans-serif;padding:24px">Building your filled ICS ' + form.code + ' PDF…</p>');
    try {
      const r = await api.get(urls.filled, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
      if (win && safari) win.location.href = url; // Safari/iPad: native PDF viewer with share/print
      else if (win) { win.document.open(); win.document.write(`<!doctype html><title>ICS ${form.code}</title><body style="margin:0"><iframe src="${url}" style="border:0;width:100vw;height:100vh" title="ICS ${form.code}"></iframe></body>`); win.document.close(); }
      else { const a = document.createElement('a'); a.href = url; a.download = `ICS-${form.code}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch { if (win) win.close(); toast.error('Could not build the filled PDF'); }
  };
  return (
    <div className="space-y-2" data-testid="ics-viewer">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} data-testid="ics-back"><ArrowLeft className="h-4 w-4 mr-1" /> All forms</Button>
        <p className="font-heading uppercase tracking-wide">ICS {form.code} <span className="text-muted-foreground font-sans normal-case tracking-normal text-sm">· {form.title}</span></p>
        <span className="ml-auto text-xs text-muted-foreground" data-testid="ics-save-status">{status === 'saving' ? 'Saving…' : status === 'saved' ? <span className="inline-flex items-center gap-1 text-emerald-400"><Check className="h-3 w-3" /> Saved</span> : status === 'error' ? <span className="text-red-400">Not saved</span> : locked ? 'Worksheet locked — read only' : 'Auto-saves as you type'}</span>
        {onPopout && <Button size="sm" variant="outline" onClick={onPopout} title="Open this form in its own window" data-testid="ics-popout"><ExternalLink className="h-4 w-4 mr-1" /> New window</Button>}
        <Button size="sm" variant="outline" onClick={openFilled} title="Opens the filled PDF in a new tab — print or save from there" data-testid="ics-export"><Printer className="h-4 w-4 mr-1" /> Print / PDF</Button>
      </div>
      <div ref={wrap} onInput={onInput} onChange={onInput} className={`ics-pdf overflow-auto rounded-md bg-zinc-300 p-1 ${fullPage ? 'h-[calc(100vh-120px)]' : 'max-h-[70vh]'}`} data-testid="ics-pdf">
        {!file || !values || !width ? <div className="flex h-64 items-center justify-center text-zinc-600"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <Document key={form.code} file={file} onLoadSuccess={onDocLoad} loading={<div className="flex h-64 items-center justify-center text-zinc-600"><Loader2 className="h-6 w-6 animate-spin" /></div>}>
            {Array.from({ length: pages }, (_, i) => (
              <Page key={i} pageNumber={i + 1} width={width} renderForms renderTextLayer={false} onRenderAnnotationLayerSuccess={() => setTimeout(hydrate, 50)} className="mb-1 shadow" />
            ))}
          </Document>
        )}
      </div>
    </div>
  );
};

// Second window so the IC can keep the board up (iPad: opens a new tab — drag it into Split View)
export const openWindow = (incidentId, code) => window.open(`/command/ics?incident=${incidentId}${code ? `&form=${code}` : ''}`, `ics-${incidentId}`, 'noopener,width=1100,height=900');

// Picker + viewer; used by the dialog on the board and by the stand-alone /command/ics window
export const IcsFormsPanel = ({ incident, fullPage, initialForm }) => {
  const { api } = useAuth();
  const [forms, setForms] = useState([]);
  const [saved, setSaved] = useState({});
  const [form, setForm] = useState(null);
  useEffect(() => {
    api.get('/tactical/ics-forms').then(r => { setForms(r.data); if (initialForm && !form) { const f = r.data.find(x => x.code === initialForm); if (f) setForm(f); } }).catch(() => {});
    api.get(`/tactical/incidents/${incident.id}/ics-forms`).then(r => setSaved(Object.fromEntries(r.data.map(d => [d.code, d])))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, incident.id, form, initialForm]);
  const base = form ? `/tactical/incidents/${incident.id}/ics-forms/${form.code}` : '';
  const urls = useMemo(() => form ? { pdf: `/tactical/ics-forms/${form.code}/pdf`, values: base, filled: `${base}/filled.pdf` } : null, [form, base]);
  return form ? <FormViewer form={form} urls={urls} locked={!!incident.locked} onBack={() => setForm(null)} onPopout={fullPage ? null : () => openWindow(incident.id, form.code)} api={api} fullPage={fullPage} /> : <FormPicker forms={forms} saved={saved} onPick={setForm} />;
};

export const IcsFormsDialog = ({ open, onOpenChange, incident }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-5xl" data-testid="ics-dialog">
      <div className="flex items-center gap-3 pr-8">
        <DialogTitle className="font-heading uppercase tracking-wide">ICS Forms</DialogTitle>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => { openWindow(incident.id); onOpenChange(false); }} data-testid="ics-open-window"><ExternalLink className="h-4 w-4 mr-1" /> Open in new window</Button>
      </div>
      <DialogDescription className="sr-only">Fillable ICS forms for incident #{incident.number}. Entries save to this incident.</DialogDescription>
      {open && <IcsFormsPanel incident={incident} />}
    </DialogContent>
  </Dialog>
);
