import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page } from 'react-pdf';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { ArrowLeft, Loader2, Printer, FileText, Check, Search, ExternalLink, Share2, Lock, Unlock, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { fmtClock } from './tacticalUtils';
import { SharedFormViewer } from '../personnel/SharedFormViewer';
import { IcsAttachments } from './IcsAttachments';

const MAP_BOX = [38, 259, 573, 670]; // ICS 201 page 1 box 4 "Map/Sketch" in PDF points (x0, y0, x1, y1) — mirrors backend MAP_BOX
import './IrpgPhone';

// FEMA / NIMS ICS forms: real AcroForm fields rendered live by pdf.js; values auto-save per incident.
export const FormPicker = ({ forms, saved, onPick }) => {
  const [q, setQ] = useState('');
  const list = forms.filter(f => !q || `${f.code} ${f.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3" data-testid="ics-picker">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a form (214, radio plan, medical…)" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm" data-testid="ics-search" />
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3" data-testid="ics-picker-list">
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

// urls: { pdf, values (GET/PUT), filled } · works for incident-bound, personal and shared forms
// patch: send only the fields this editor changed · poll: refetch every few seconds and merge other editors' entries
export const FormViewer = ({ form, urls, locked, lockedReason, onToggleLock, onBack, onPopout, onShare, api, fullPage, patch, poll, hazmat }) => {
  const [file, setFile] = useState(null);
  const [pages, setPages] = useState(0);
  const [values, setValues] = useState(null);
  const [status, setStatus] = useState('');
  const [meta, setMeta] = useState(null);
  const [mapUrl, setMapUrl] = useState(null);
  const [width, setWidth] = useState(null);
  const wrap = useRef(null);
  const timer = useRef(null);
  const loaded = useRef(false);
  const dirty = useRef(new Set());
  const isLocked = !!locked || !!meta?.locked || !!meta?.board_locked;
  useEffect(() => {
    if (loaded.current) return undefined;
    loaded.current = true;
    Promise.all([api.get(urls.pdf, { responseType: 'blob' }), api.get(urls.values)])
      .then(([pdf, vals]) => { setFile(pdf.data); setValues(vals.data.values || {}); setMeta(vals.data); })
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
      const keys = [...dirty.current]; dirty.current.clear();
      const body = patch ? { values: Object.fromEntries(keys.map(k => [k, next[k] ?? ''])), patch: true } : { values: next };
      try { const r = await api.put(urls.values, body); setStatus('saved'); if (r.data?.updated_by) setMeta(m => ({ ...m, ...r.data })); }
      catch (e) { setStatus('error'); keys.forEach(k => dirty.current.add(k)); toast.error(e?.response?.data?.detail || 'Save failed'); }
    }, 700);
  }, [api, urls, patch]);
  // pdf.js names every widget input after its field; one delegated listener catches typing on every page
  const onInput = (e) => {
    const el = e.target; const name = el.getAttribute('name') || el.dataset.fieldName;
    if (!name || isLocked) return;
    let v = el.value;
    if (el.type === 'checkbox') v = el.checked ? (el.getAttribute('exportvalue') || el.value || 'On') : '';
    if (el.type === 'radio') v = el.checked ? el.value : null;
    if (v === null) return;
    dirty.current.add(name);
    setValues(prev => { const next = { ...prev, [name]: v }; persist(next); return next; });
  };
  // Restore saved values into freshly rendered annotation layers (never touch the field being typed in)
  const hydrate = useCallback(() => {
    if (!values || !wrap.current) return;
    wrap.current.querySelectorAll('.annotationLayer input, .annotationLayer textarea, .annotationLayer select').forEach(el => {
      const name = el.getAttribute('name'); if (!name || el === document.activeElement) return;
      if (!(name in values) && (!poll || el.type === 'checkbox' || el.type === 'radio')) return;
      const v = name in values ? values[name] : '';
      if (el.type === 'checkbox') el.checked = !!v && v !== 'Off';
      else if (el.type === 'radio') el.checked = el.value === v;
      else if (el.value !== v) el.value = v;
      el.disabled = isLocked;
    });
  }, [values, isLocked, poll]);
  // Shared forms: pull other editors' entries every few seconds; keep what this editor has typed but not yet saved
  useEffect(() => {
    if (!poll || !values) return undefined;
    const id = setInterval(async () => {
      try {
        const r = await api.get(urls.values);
        setMeta(r.data);
        const remote = r.data.values || {};
        setValues(prev => { const next = { ...remote }; dirty.current.forEach(k => { if (k in prev) next[k] = prev[k]; }); return JSON.stringify(next) === JSON.stringify(prev) ? prev : next; });
      } catch { /* keep local */ }
    }, 5000);
    return () => clearInterval(id);
  }, [poll, api, urls, !!values]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { hydrate(); }, [hydrate]);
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
    <div className={`space-y-2 ${fullPage ? '' : 'flex min-h-0 flex-1 flex-col'}`} data-testid="ics-viewer">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} data-testid="ics-back"><ArrowLeft className="h-4 w-4 mr-1" /> All forms</Button>
        <p className="font-heading uppercase tracking-wide">ICS {form.code} <span className="text-muted-foreground font-sans normal-case tracking-normal text-sm">· {form.title}</span></p>
        <span className="ml-auto text-xs text-muted-foreground" data-testid="ics-save-status">{status === 'saving' ? 'Saving…' : status === 'saved' ? <span className="inline-flex items-center gap-1 text-emerald-400"><Check className="h-3 w-3" /> Saved</span> : status === 'error' ? <span className="text-red-400">Not saved</span> : isLocked ? <span className="inline-flex items-center gap-1 text-amber-300"><Lock className="h-3 w-3" /> {meta?.locked ? `Locked by ${meta.lock?.by || 'an officer'} at ${fmtClock(meta.lock?.at)}` : lockedReason || 'Worksheet locked — read only'}</span> : 'Auto-saves as you type'}</span>
        {poll && meta?.updated_by && !isLocked && <span className="text-xs text-sky-300" data-testid="ics-last-edited">Last edited by {meta.updated_by} at {fmtClock(meta.updated_at)}</span>}
        {onToggleLock && !locked && <Button size="sm" variant="outline" onClick={async () => { const r = await onToggleLock(); if (r) setMeta(m => ({ ...m, ...r })); }} title={meta?.locked ? 'Unlock so people can edit again' : 'Lock this form so nobody can change it'} className={meta?.locked ? 'border-amber-500/60 text-amber-300' : ''} data-testid="ics-lock-toggle">{meta?.locked ? <><Unlock className="h-4 w-4 mr-1" /> Unlock</> : <><Lock className="h-4 w-4 mr-1" /> Lock</>}</Button>}
        {onShare && <Button size="sm" variant="outline" onClick={onShare} title="Move this form to Shared ICS Forms so others can add to it" data-testid="ics-share"><Share2 className="h-4 w-4 mr-1" /> Share</Button>}
        {onPopout && <Button size="sm" variant="outline" onClick={onPopout} title="Open this form in its own window" data-testid="ics-popout"><ExternalLink className="h-4 w-4 mr-1" /> New window</Button>}
        <Button size="sm" variant="outline" onClick={openFilled} title="Opens the filled PDF in a new tab — print or save from there" data-testid="ics-export"><Printer className="h-4 w-4 mr-1" /> Print / PDF</Button>
      </div>
      {form.code === '201' && urls.attachments && <IcsAttachments api={api} baseUrl={urls.attachments} locked={isLocked} onMapChange={setMapUrl} hazmat={hazmat} />}
      <div ref={wrap} onInput={onInput} onChange={onInput} className={`ics-pdf overflow-auto rounded-md bg-zinc-300 p-1 ${fullPage ? 'h-[calc(100vh-120px)]' : 'min-h-[260px] flex-1'}`} data-testid="ics-pdf">
        {!file || !values || !width ? <div className="flex h-64 items-center justify-center text-zinc-600"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <Document key={form.code} file={file} onLoadSuccess={onDocLoad} loading={<div className="flex h-64 items-center justify-center text-zinc-600"><Loader2 className="h-6 w-6 animate-spin" /></div>}>
            {Array.from({ length: pages }, (_, i) => (
              <div key={i} className="relative mb-1">
                <Page pageNumber={i + 1} width={width} renderForms renderTextLayer={false} onRenderAnnotationLayerSuccess={() => setTimeout(hydrate, 50)} className="shadow" />
                {i === 0 && mapUrl && form.code === '201' && (
                  <img src={mapUrl} alt="Map / sketch" data-testid="ics-map-overlay" className="pointer-events-none absolute z-10 bg-white object-contain"
                    style={{ left: (MAP_BOX[0] + 3) * (width / 612), top: (792 - MAP_BOX[3] + 3) * (width / 612), width: (MAP_BOX[2] - MAP_BOX[0] - 6) * (width / 612), height: (MAP_BOX[3] - MAP_BOX[1] - 6) * (width / 612) }} />
                )}
              </div>
            ))}
          </Document>
        )}
      </div>
    </div>
  );
};

// Second window so the IC can keep the board up (iPad: opens a new tab — drag it into Split View)
export const openWindow = (incidentId, code) => window.open(`/command/ics?incident=${incidentId}${code ? `&form=${code}` : ''}`, `ics-${incidentId}`, 'noopener,width=1100,height=900');

// A locked worksheet is sealed: no ICS form on it can be opened or changed until the IC (or an admin) unlocks it.
const LockedNotice = ({ incident }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-6 py-10 text-center" data-testid="ics-locked-notice">
    <Lock className="h-8 w-8 text-amber-400" />
    <p className="font-heading text-xl uppercase tracking-wide text-amber-200">Worksheet locked</p>
    <p className="max-w-md text-sm text-muted-foreground">Incident #{incident.number} is locked, so its ICS forms are closed along with the rest of the worksheet. Unlock the worksheet on the command board to work on them again. Filled forms remain available in the After-Action Report.</p>
  </div>
);

// Shared ICS forms tagged to this board — open/edit in place with the same live merge as the Shared page
const BoardSharedForms = ({ forms, onOpen }) => forms.length ? (
  <div className="space-y-1.5 border-t border-zinc-800 pt-3" data-testid="ics-board-shared">
    <p className="font-heading text-sm uppercase tracking-wide text-sky-300 flex items-center gap-1"><Users className="h-4 w-4" /> Shared for this incident</p>
    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
      {forms.map(d => (
        <button key={d.id} type="button" onClick={() => onOpen(d)} data-testid={`ics-board-shared-${d.id}`} className="flex items-start gap-2 rounded-md border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-left transition-colors hover:border-sky-400">
          {d.locked ? <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" /> : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />}
          <span className="min-w-0"><span className="font-heading uppercase tracking-wide">ICS {d.code}</span><span className="block truncate text-xs text-muted-foreground">{d.title}</span>
            <span className="block text-[10px] text-sky-300">{d.filled} fields · shared by {d.created_by} · {d.updated_by} {fmtClock(d.updated_at)}{d.locked ? ' · locked' : ''}</span></span>
        </button>
      ))}
    </div>
  </div>
) : null;

// Picker + viewer; used by the dialog on the board and by the stand-alone /command/ics window. initialForm may change while open (Chief: "open ICS 214").
export const IcsFormsPanel = ({ incident, fullPage, initialForm }) => {
  const { api } = useAuth();
  const [forms, setForms] = useState([]);
  const [saved, setSaved] = useState({});
  const [shared, setShared] = useState([]);
  const [form, setForm] = useState(null);
  const [sharedDoc, setSharedDoc] = useState(null);
  useEffect(() => {
    api.get('/tactical/ics-forms').then(r => setForms(r.data)).catch(() => {});
    api.get(`/tactical/incidents/${incident.id}/ics-forms`).then(r => setSaved(Object.fromEntries(r.data.map(d => [d.code, d])))).catch(() => {});
    api.get(`/tactical/incidents/${incident.id}/shared-ics-forms`).then(r => setShared(r.data)).catch(() => {});
  }, [api, incident.id, form, sharedDoc]);
  const applied = useRef(null); // apply each initialForm once, so "All forms" isn't undone when the lists refetch
  useEffect(() => { if (initialForm && forms.length && applied.current !== initialForm) { const f = forms.find(x => x.code === initialForm); if (f) { applied.current = initialForm; setForm(f); } } }, [initialForm, forms]);
  const base = form ? `/tactical/incidents/${incident.id}/ics-forms/${form.code}` : '';
  const urls = useMemo(() => form ? { pdf: `/tactical/ics-forms/${form.code}/pdf`, values: base, filled: `${base}/filled.pdf`, attachments: `/tactical/ics-attachments/incident/${incident.id}` } : null, [form, base, incident.id]);
  if (incident.locked) return <LockedNotice incident={incident} />;
  if (sharedDoc) return <SharedFormViewer docId={sharedDoc.id} onBack={() => setSharedDoc(null)} fullPage={fullPage} />;
  if (form) return <FormViewer form={form} urls={urls} locked={!!incident.locked} onBack={() => setForm(null)} onPopout={fullPage ? null : () => openWindow(incident.id, form.code)} api={api} fullPage={fullPage} hazmat={incident.hazmat} />;
  return <div className="space-y-3"><FormPicker forms={forms} saved={saved} onPick={setForm} /><BoardSharedForms forms={shared} onOpen={setSharedDoc} /></div>;
};

export const IcsFormsDialog = ({ open, onOpenChange, incident, initialForm }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="top-2 flex max-h-[calc(100dvh-1rem)] max-w-5xl translate-y-0 flex-col gap-3 overflow-y-auto data-[state=open]:slide-in-from-top-0 data-[state=closed]:slide-out-to-top-0" data-testid="ics-dialog">
      <div className="flex items-center gap-3 pr-8">
        <DialogTitle className="font-heading uppercase tracking-wide">ICS Forms</DialogTitle>
      </div>
      <DialogDescription className="sr-only">Fillable ICS forms for incident #{incident.number}. Entries save to this incident.</DialogDescription>
      {open && <IcsFormsPanel incident={incident} initialForm={initialForm} />}
    </DialogContent>
  </Dialog>
);
