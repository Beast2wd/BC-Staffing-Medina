import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Loader2, ExternalLink, Share2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { FormPicker, FormViewer } from '../../components/tactical/IcsFormsDialog';
import { MyFormRow } from '../../components/personnel/MyFormRow';
import { ShareFormDialog } from '../../components/personnel/ShareFormDialog';
import { fmtClock } from '../../components/tactical/tacticalUtils';
import { deleteWithUndo } from '../../utils/undoDelete';

const PersonalViewer = ({ docId, api, onBack, onShare }) => {
  const [doc, setDoc] = useState(null);
  useEffect(() => { api.get(`/tactical/personal-ics-forms/${docId}`).then(r => setDoc(r.data)).catch(() => toast.error('Form not found')); }, [api, docId]);
  const urls = useMemo(() => doc ? { pdf: `/tactical/ics-forms-catalog/${doc.code}/pdf`, values: `/tactical/personal-ics-forms/${docId}`, filled: `/tactical/personal-ics-forms/${docId}/filled.pdf`, attachments: `/tactical/ics-attachments/personal/${docId}` } : null, [doc, docId]);
  if (!doc) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return <FormViewer form={{ code: doc.code, title: doc.title }} urls={urls} onBack={onBack} onShare={() => onShare(doc)} api={api} fullPage />;
};

// Personnel → ICS Forms (mode 'all': pick a blank form) · My ICS Forms (mode 'mine': forms I've filled)
export default function PersonalIcsFormsPage({ mode }) {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const docId = params.get('doc');
  const [forms, setForms] = useState([]);
  const [mine, setMine] = useState(null);
  const [sharing, setSharing] = useState(null);
  useEffect(() => {
    if (mode === 'all') api.get('/tactical/ics-forms-catalog').then(r => setForms(r.data)).catch(() => {});
    if (mode === 'mine' && !docId) api.get('/tactical/personal-ics-forms').then(r => setMine(r.data)).catch(() => setMine({ personal: [], incidents: [] }));
  }, [api, mode, docId]);
  const start = async (f) => {
    try { const r = await api.post('/tactical/personal-ics-forms', { code: f.code }); navigate(`/personnel/my-ics-forms?doc=${r.data.id}`); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not open the form'); }
  };
  const reload = useCallback(() => api.get('/tactical/personal-ics-forms').then(r => setMine(r.data)).catch(() => {}), [api]);
  const remove = (d) => {
    setMine(m => ({ ...m, personal: m.personal.filter(x => x.id !== d.id) }));
    deleteWithUndo({ api, path: `/tactical/personal-ics-forms/${d.id}`, label: `ICS ${d.code} deleted`, onUndo: reload });
  };
  const removeIncidentForm = (d) => {
    setMine(m => ({ ...m, incidents: m.incidents.filter(x => !(x.incident_id === d.incident_id && x.code === d.code)) }));
    deleteWithUndo({ api, path: `/tactical/incidents/${d.incident_id}/ics-forms/${d.code}`, label: `ICS ${d.code} removed from incident #${d.incident?.number}`, onUndo: reload });
  };
  // Move one of my forms to Shared ICS Forms (values carry over; the personal copy is removed)
  const share = async (tag) => {
    try { const r = await api.post('/tactical/shared-ics-forms', { from_personal_id: sharing.id, ...tag }); toast.success(`ICS ${sharing.code} shared`); setSharing(null); navigate(`/personnel/shared-ics-forms?doc=${r.data.id}`); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not share the form'); throw e; }
  };
  return (
    <div className="min-h-screen bg-background" data-testid={mode === 'all' ? 'ics-forms-page' : 'my-ics-forms-page'}>
      <Navbar />
      <main className="mx-auto max-w-[1100px] px-3 py-4 md:px-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-sky-400 font-semibold">Personnel</p>
            <h1 className="font-heading text-3xl md:text-4xl uppercase tracking-wide leading-none">{mode === 'all' ? 'ICS Forms' : 'My ICS Forms'}</h1>
          </div>
          <Link to={mode === 'all' ? '/personnel/my-ics-forms' : '/personnel/ics-forms'} className="ml-auto text-sm text-muted-foreground hover:text-foreground" data-testid="ics-switch-link">{mode === 'all' ? 'My ICS Forms →' : '+ Start a new form'}</Link>
        </div>
        {mode === 'all' && <FormPicker forms={forms} saved={{}} onPick={start} />}
        {mode === 'mine' && docId && <PersonalViewer docId={docId} api={api} onBack={() => setParams({})} onShare={setSharing} />}
        {mode === 'mine' && !docId && (
          !mine ? <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : (
            <div className="space-y-5">
              <section className="space-y-2" data-testid="my-personal-forms">
                <h2 className="font-heading text-lg uppercase tracking-wide text-muted-foreground">My forms</h2>
                {mine.personal.length === 0 && <p className="text-sm text-muted-foreground">Nothing saved yet — <Link to="/personnel/ics-forms" className="underline">start a form</Link>.</p>}
                {mine.personal.length > 0 && <p className="text-xs text-muted-foreground">Swipe left on a form (or hover) to delete it. Tap Share to move it to <Link to="/personnel/shared-ics-forms" className="underline">Shared ICS Forms</Link> so others can add to it.</p>}
                {mine.personal.map(d => (
                  <MyFormRow key={d.id} doc={d} onOpen={(x) => setParams({ doc: x.id })} onDelete={remove}
                    action={<Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setSharing(d); }} className="shrink-0 gap-1" data-testid={`my-form-share-${d.id}`}><Share2 className="h-4 w-4" /><span className="hidden sm:inline">Share</span></Button>} />
                ))}
              </section>
              {mine.incidents.length > 0 && (
                <section className="space-y-2" data-testid="my-incident-forms">
                  <h2 className="font-heading text-lg uppercase tracking-wide text-muted-foreground">Filled on incidents</h2>
                  <p className="text-xs text-muted-foreground">Tap to open on the board · swipe left (or hover) to delete the form from that incident.</p>
                  {mine.incidents.map(d => (
                    <MyFormRow key={`${d.incident_id}-${d.code}`} doc={{ ...d, id: `${d.incident_id}-${d.code}`, incident_label: `#${d.incident?.number} · ${d.incident?.address || 'Incident'}` }} testPrefix="my-incident-form" accent="text-emerald-400"
                      subtitle={`#${d.incident?.number} · ${d.incident?.address || 'Incident'} · ${d.filled} fields · ${fmtClock(d.updated_at)}${d.incident?.locked ? ' · worksheet locked' : ''}`}
                      onOpen={() => d.incident?.locked ? toast.error('That worksheet is locked — its ICS forms are closed') : window.open(`/command/ics?incident=${d.incident_id}&form=${d.code}`, '_blank', 'noopener')} onDelete={d.incident?.locked ? null : removeIncidentForm}
                      confirmText={`ICS ${d.code} will be removed from incident #${d.incident?.number} — it disappears from that command board's ICS forms and its After-Action Report too. This cannot be undone.`}
                      action={d.incident?.locked ? <Lock className="h-4 w-4 shrink-0 text-amber-400" data-testid={`my-incident-form-locked-${d.incident_id}-${d.code}`} /> : <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" />} />
                  ))}
                </section>
              )}
            </div>
          )
        )}
      </main>
      <ShareFormDialog open={!!sharing} onOpenChange={(o) => { if (!o) setSharing(null); }} title={sharing ? `Share ICS ${sharing.code}` : ''} onSubmit={share} />
    </div>
  );
}
