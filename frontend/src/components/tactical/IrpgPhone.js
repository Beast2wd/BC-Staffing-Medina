import { useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { ChevronLeft, ChevronRight, X, Loader2, ZoomIn, ZoomOut, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

const PAGE_W = 350;
// Printed IRPG page N = PDF page N + 16 (Jan 2025 edition). Back covers carry the 10 & 18 and the briefing checklist.
export const IRPG_JUMPS = [['LCES', 21], ['10 & 18', 140], ['Fire Behavior', 49], ['Medical / IWI', 136], ['Briefing', 139], ['Risk Mgmt', 17]];
let textIndex = null; // [{page, text}] — built once per session

// NWCG Incident Response Pocket Guide (PMS 461) shown inside an iPhone-style frame on the brush board.
// Voice/other callers pass a target: a jump label ("LCES", "10 and 18"), a page number, or search words.
const resolveJump = (target) => {
  const t = (target || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]/g, ' ').trim();
  if (!t) return null;
  const n = t.match(/^(?:page\s*)?(\d{1,3})$/); if (n) return { page: parseInt(n[1], 10) };
  if (/\blces\b|lookouts|escape route|safety zone/.test(t)) return { page: 21 };
  if (/10\s*(and)?\s*18|standard (firefighting )?orders|watch ?out/.test(t)) return { page: 140 };
  if (/fire behavior|fire environment|fuel|weather|hauling/.test(t)) return { page: 49 };
  if (/medical|iwi|incident within|injur|emergency/.test(t)) return { page: 136 };
  if (/briefing/.test(t)) return { page: 139 };
  if (/risk/.test(t)) return { page: 17 };
  return { search: target };
};

export const IrpgPhone = ({ open, onOpenChange, target }) => {
  const { api } = useAuth();
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState('');
  const [zoom, setZoom] = useState(1);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [indexing, setIndexing] = useState(0);
  const pdfRef = useRef(null);
  const buildIndex = async () => {
    if (textIndex || !pdfRef.current) return textIndex;
    const pdf = pdfRef.current; const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      out.push({ page: i, text: tc.items.map(it => it.str).join(' ').replace(/\s+/g, ' ') });
      if (i % 10 === 0) setIndexing(i);
    }
    textIndex = out; setIndexing(0); return out;
  };
  const runSearch = async (raw) => {
    const term = raw.trim().toLowerCase();
    if (term.length < 2) { setHits(null); return; }
    const idx = await buildIndex();
    const found = idx.filter(p => p.text.toLowerCase().includes(term)).slice(0, 40).map(p => { const i = p.text.toLowerCase().indexOf(term); return { page: p.page, snippet: p.text.slice(Math.max(0, i - 40), i + 60) }; });
    setHits(found);
    if (found.length) setPage(found[0].page); // land on the first hit right away (voice flow)
  };
  // Apply a voice target once the document is ready
  useEffect(() => {
    if (!open || !target || !pages) return;
    const r = resolveJump(target);
    if (!r) return;
    if (r.page) { setHits(null); go(r.page); } else { setQ(r.search); runSearch(r.search); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target, pages]);
  const search = (e) => { e?.preventDefault(); runSearch(q); };
  const touch = useRef(null);
  useEffect(() => {
    if (!open || file) return;
    api.get('/tactical/irpg', { responseType: 'blob' }).then(r => setFile(r.data)).catch(() => setErr('Could not load the IRPG. Check your connection and try again.'));
  }, [open, file, api]);
  const go = (n) => setPage(Math.min(Math.max(1, n), pages || 1));
  const onTouchStart = (e) => { touch.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(page + (dx < 0 ? 1 : -1)); };
  useEffect(() => {
    if (!open) return;
    const key = (e) => { if (e.key === 'ArrowRight') go(page + 1); if (e.key === 'ArrowLeft') go(page - 1); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px] border-0 bg-transparent p-0 shadow-none [&>button]:hidden" data-testid="irpg-dialog">
        <DialogTitle className="sr-only">IRPG — Incident Response Pocket Guide</DialogTitle>
        <DialogDescription className="sr-only">NWCG PMS 461 shown page by page. Swipe or use the arrows.</DialogDescription>
        <div className="mx-auto w-[400px] rounded-[54px] border-[10px] border-zinc-900 bg-black shadow-2xl shadow-black/70 ring-1 ring-zinc-700" data-testid="irpg-phone">
          <div className="relative flex h-[780px] flex-col overflow-hidden rounded-[44px] bg-zinc-950">
            <div className="absolute left-1/2 top-2 z-10 h-7 w-28 -translate-x-1/2 rounded-full bg-black" aria-hidden />
            <div className="flex items-center justify-between px-6 pt-3 text-[11px] text-zinc-300">
              <span className="font-semibold tabular-nums">{new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
              <span className="text-zinc-500">IRPG · PMS 461</span>
            </div>
            <div className="flex items-center justify-between px-4 pb-2 pt-2">
              <p className="inline-flex items-center gap-2 font-heading uppercase tracking-wide text-orange-400"><img src="/irpg-icon.png" alt="" className="h-7 w-7" /> IRPG</p>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setZoom(z => z >= 1.8 ? 1 : +(z + 0.4).toFixed(1))} className="rounded-full bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700" title="Zoom" data-testid="irpg-zoom">{zoom >= 1.8 ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}</button>
                <button type="button" onClick={() => onOpenChange(false)} className="rounded-full bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700" data-testid="irpg-close"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="flex gap-1.5 overflow-x-auto px-3 pb-2" data-testid="irpg-jumps">
              {IRPG_JUMPS.map(([label, p]) => <button key={label} type="button" onClick={() => { setHits(null); go(p); }} className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-heading uppercase tracking-wide ${page === p ? 'border-orange-500 bg-orange-500/20 text-orange-200' : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'}`} data-testid={`irpg-jump-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>{label}</button>)}
            </div>
            <form onSubmit={search} className="flex items-center gap-1.5 px-3 pb-2" data-testid="irpg-search-form">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input value={q} onChange={e => { setQ(e.target.value); if (!e.target.value) setHits(null); }} placeholder="Search the IRPG…" className="h-8 w-full rounded-full border border-zinc-700 bg-zinc-900 pl-7 pr-2 text-xs text-zinc-100 placeholder:text-zinc-500" data-testid="irpg-search" />
              </div>
              <button type="submit" className="h-8 rounded-full bg-zinc-800 px-3 text-xs text-zinc-200 hover:bg-zinc-700" data-testid="irpg-search-go">{indexing ? `${indexing}/${pages}` : 'Find'}</button>
            </form>
            {hits && (
              <div className="max-h-56 overflow-y-auto border-y border-zinc-800 bg-zinc-900/95 text-xs" data-testid="irpg-hits">
                {hits.length === 0 && <p className="px-3 py-2 text-zinc-400">No pages mention “{q}”.</p>}
                {hits.map(h => <button key={h.page} type="button" onClick={() => { go(h.page); setHits(null); }} className="block w-full border-b border-zinc-800 px-3 py-1.5 text-left hover:bg-zinc-800" data-testid={`irpg-hit-${h.page}`}><span className="font-semibold text-orange-300 mr-2">p.{h.page}</span><span className="text-zinc-300">…{h.snippet}…</span></button>)}
              </div>
            )}
            <div className="flex-1 overflow-auto bg-white" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} data-testid="irpg-page-area">
              {err && <p className="p-6 text-sm text-red-600" data-testid="irpg-error">{err}</p>}
              {!err && !file && <div className="flex h-full items-center justify-center text-zinc-500"><Loader2 className="h-6 w-6 animate-spin" /></div>}
              {file && (
                <Document file={file} onLoadSuccess={(pdf) => { pdfRef.current = pdf; setPages(pdf.numPages); }} onLoadError={() => setErr('This PDF could not be opened.')} loading={<div className="flex h-full items-center justify-center text-zinc-500 py-20"><Loader2 className="h-6 w-6 animate-spin" /></div>}>
                  <Page pageNumber={page} width={PAGE_W * zoom} renderTextLayer={false} renderAnnotationLayer={false} loading={<div className="h-[500px]" />} />
                </Document>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950 px-4 py-3">
              <button type="button" onClick={() => go(page - 1)} disabled={page <= 1} className="rounded-full bg-zinc-800 p-2 text-zinc-200 disabled:opacity-40" data-testid="irpg-prev"><ChevronLeft className="h-5 w-5" /></button>
              <form className="flex items-center gap-1 text-xs text-zinc-300" onSubmit={(e) => { e.preventDefault(); if (jump) { go(parseInt(jump, 10) || 1); setJump(''); } }}>
                <span data-testid="irpg-page-label">Page {page}{pages ? ` / ${pages}` : ''}</span>
                <input value={jump} onChange={e => setJump(e.target.value.replace(/\D/g, ''))} placeholder="go to" inputMode="numeric" className="ml-2 h-7 w-14 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-center text-xs" data-testid="irpg-jump" />
              </form>
              <button type="button" onClick={() => go(page + 1)} disabled={pages > 0 && page >= pages} className="rounded-full bg-zinc-800 p-2 text-zinc-200 disabled:opacity-40" data-testid="irpg-next"><ChevronRight className="h-5 w-5" /></button>
            </div>
            <div className="mx-auto mb-2 h-1.5 w-32 rounded-full bg-zinc-600" aria-hidden />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
