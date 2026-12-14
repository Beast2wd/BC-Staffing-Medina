import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../components/layout/Navbar';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { CheckCircle2, CircleAlert, ClipboardCheck, FileText, FolderOpen, MoreVertical, Plus, Search, Settings2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DocumentViewer } from '../components/documents/DocumentViewer';
import { DocumentForm } from '../components/documents/DocumentForm';
import { AckStatusDialog, DocSettingsDialog } from '../components/documents/DocDialogs';
import { SignoffTrackerDialog } from '../components/documents/SignoffTracker';
import { formatDisplayDate } from '../utils/dateUtils';
import { toast } from 'sonner';

const DocRow = ({ d, cfg, onOpen, onAction }) => (
  <div className="group flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-red-500/40" data-testid={`doc-row-${d.id}`}>
    <button type="button" onClick={() => onOpen(d)} className="flex min-w-0 flex-1 items-center gap-3 text-left" data-testid={`doc-open-${d.id}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-600/10 text-red-400"><FileText className="h-5 w-5" /></span>
      <span className="min-w-0"><span className="block truncate font-medium">{d.number ? `${d.number} · ` : ''}{d.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{[d.category, `v${d.version}`, d.effective_date && `Effective ${formatDisplayDate(d.effective_date)}`, d.requires_ack && d.due_date && `Sign by ${formatDisplayDate(d.due_date)}`, d.description].filter(Boolean).join(' · ')}</span></span>
    </button>
    {d.requires_ack && d.can_ack && (d.my_ack_at
      ? <span className="hidden items-center gap-1 text-xs text-emerald-400 sm:flex" data-testid={`doc-signed-${d.id}`}><CheckCircle2 className="h-4 w-4" />Signed</span>
      : <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-400" data-testid={`doc-needs-sign-${d.id}`}><CircleAlert className="h-3.5 w-3.5" />Sign-off needed</span>)}
    {cfg.can_manage && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" data-testid={`doc-menu-${d.id}`}><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onAction('edit', d)} className="text-[15px]" data-testid={`doc-edit-${d.id}`}>Edit details</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAction('version', d)} className="text-[15px]" data-testid={`doc-version-${d.id}`}>Upload new version</DropdownMenuItem>
        {d.requires_ack && <DropdownMenuItem onClick={() => onAction('acks', d)} className="text-[15px]" data-testid={`doc-acks-${d.id}`}>Who has signed</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => onAction('remove', d)} className="text-[15px] text-red-500" data-testid={`doc-remove-${d.id}`}>Remove</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>}
  </div>
);

// Document Center: SOGs, policies and department documents
export default function DocumentCenterPage() {
  const { api } = useAuth();
  const [params, setParams] = useSearchParams();
  const [cfg, setCfg] = useState(null);
  const [blocked, setBlocked] = useState('');
  const [docs, setDocs] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const [onlyUnsigned, setOnlyUnsigned] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [form, setForm] = useState(null);
  const [acks, setAcks] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);

  const load = useCallback(() => {
    api.get('/documents/config').then(r => setCfg(r.data)).catch(e => setBlocked(e?.response?.data?.detail || 'Document Center could not be loaded'));
    api.get('/documents').then(r => setDocs(r.data)).catch(() => setDocs([]));
  }, [api]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (cfg && cat !== 'All' && !cfg.categories.includes(cat)) setCat('All'); }, [cfg, cat]);
  useEffect(() => { const id = params.get('doc'); if (id && docs) setViewing(docs.find(d => d.id === id) || null); }, [params, docs]);

  const shown = useMemo(() => (docs || []).filter(d => (cat === 'All' || d.category === cat) && (!onlyUnsigned || (d.requires_ack && !d.my_ack_at))
    && (!q.trim() || [d.title, d.number, d.description].some(x => (x || '').toLowerCase().includes(q.trim().toLowerCase())))), [docs, cat, q, onlyUnsigned]);
  const pending = (docs || []).filter(d => d.requires_ack && d.can_ack && !d.my_ack_at).length;
  const close = () => { setViewing(null); if (params.get('doc')) setParams({}); };
  const acked = (id, at) => { setDocs(ds => ds.map(d => d.id === id ? { ...d, my_ack_at: at } : d)); setViewing(v => v && { ...v, my_ack_at: at }); };
  const action = async (kind, d) => {
    if (kind === 'acks') return setAcks(d);
    if (kind !== 'remove') return setForm({ mode: kind, doc: d });
    if (!window.confirm(`Remove "${d.title}" from the Document Center?`)) return;
    try { await api.delete(`/documents/${d.id}`); toast.success('Document removed'); load(); } catch (e) { toast.error(e?.response?.data?.detail || 'Could not remove'); }
  };
  if (!cfg) return <div className="min-h-screen bg-background"><Navbar />{blocked && <p className="mx-auto max-w-md py-16 text-center text-sm text-muted-foreground" data-testid="module-off-note">{blocked}<br /><Link to="/hub" className="mt-3 inline-block text-red-400 hover:underline" data-testid="module-off-back">Back to modules</Link></p>}</div>;

  return (
    <div className="min-h-screen bg-background" data-testid="document-center-page">
      <Navbar />
      <main className="container mx-auto max-w-5xl px-4 py-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-600/15 text-red-400"><FolderOpen className="h-6 w-6" /></span>
            <div><h1 className="font-heading text-3xl font-bold uppercase tracking-wider sm:text-4xl">Document Center</h1><p className="text-sm text-muted-foreground">SOGs, policies and department documents</p></div></div>
          <div className="flex gap-2">
            {cfg.is_admin && <Button variant="outline" onClick={() => setSettingsOpen(true)} data-testid="doc-settings-btn"><Settings2 className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Settings</span></Button>}
            {cfg.can_manage && cfg.ack_enabled && <Button variant="outline" onClick={() => setTrackerOpen(true)} data-testid="doc-tracker-btn"><ClipboardCheck className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Sign-off tracker</span></Button>}
            {cfg.can_manage && <Button onClick={() => setForm({ mode: 'new' })} data-testid="doc-upload-btn"><Plus className="mr-1.5 h-4 w-4" />Upload</Button>}
          </div>
        </div>
        {cfg.ack_enabled && pending > 0 && <button type="button" onClick={() => setOnlyUnsigned(v => !v)} className="mb-4 flex w-full items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-left text-sm text-amber-200" data-testid="doc-pending-banner">
          <CircleAlert className="h-4 w-4 shrink-0" />{pending} document{pending === 1 ? '' : 's'} waiting for your "Read and understood" sign-off. {onlyUnsigned ? 'Show all' : 'Show them'}</button>}
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1"><Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search title, number or description" className="pl-8" data-testid="doc-search" /></div>
        </div>
        <div className="mb-5 flex flex-wrap gap-1.5">{['All', ...cfg.categories].map(c => (
          <Button key={c} size="sm" variant={cat === c ? 'default' : 'outline'} className="rounded-full" onClick={() => setCat(c)} data-testid={`doc-filter-${c}`}>{c}</Button>))}</div>
        <div className="space-y-2" data-testid="doc-list">
          {docs === null ? <p className="text-sm text-muted-foreground">Loading…</p>
            : !shown.length ? <p className="py-12 text-center text-sm text-muted-foreground" data-testid="doc-empty">{docs.length ? 'No documents match.' : 'No documents posted yet.'}</p>
            : shown.map(d => <DocRow key={d.id} d={d} cfg={cfg} onOpen={setViewing} onAction={action} />)}
        </div>
      </main>
      {viewing && <DocumentViewer doc={viewing} onClose={close} onAcked={acked} />}
      {form && <DocumentForm mode={form.mode} doc={form.doc} cfg={cfg} onClose={() => setForm(null)} onSaved={load} />}
      {trackerOpen && <SignoffTrackerDialog onClose={() => setTrackerOpen(false)} onOpenAcks={setAcks} />}
      {acks && <AckStatusDialog doc={acks} onClose={() => setAcks(null)} />}
      {settingsOpen && <DocSettingsDialog cfg={cfg} onClose={() => setSettingsOpen(false)} onSaved={load} />}
    </div>
  );
}
