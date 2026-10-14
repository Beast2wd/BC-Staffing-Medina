import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { FileText, Trash2, Loader2, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { FormPicker, FormViewer } from '../../components/tactical/IcsFormsDialog';
import { fmtClock } from '../../components/tactical/tacticalUtils';

const PersonalViewer = ({ docId, api, onBack }) => {
  const [doc, setDoc] = useState(null);
  useEffect(() => { api.get(`/tactical/personal-ics-forms/${docId}`).then(r => setDoc(r.data)).catch(() => toast.error('Form not found')); }, [api, docId]);
  const urls = useMemo(() => doc ? { pdf: `/tactical/ics-forms-catalog/${doc.code}/pdf`, values: `/tactical/personal-ics-forms/${docId}`, filled: `/tactical/personal-ics-forms/${docId}/filled.pdf` } : null, [doc, docId]);
  if (!doc) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return <FormViewer form={{ code: doc.code, title: doc.title }} urls={urls} onBack={onBack} api={api} fullPage />;
};

// Personnel → ICS Forms (mode 'all': pick a blank form) · My ICS Forms (mode 'mine': forms I've filled)
export default function PersonalIcsFormsPage({ mode }) {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const docId = params.get('doc');
  const [forms, setForms] = useState([]);
  const [mine, setMine] = useState(null);
  useEffect(() => {
    if (mode === 'all') api.get('/tactical/ics-forms-catalog').then(r => setForms(r.data)).catch(() => {});
    if (mode === 'mine' && !docId) api.get('/tactical/personal-ics-forms').then(r => setMine(r.data)).catch(() => setMine({ personal: [], incidents: [] }));
  }, [api, mode, docId]);
  const start = async (f) => {
    try { const r = await api.post('/tactical/personal-ics-forms', { code: f.code }); navigate(`/personnel/my-ics-forms?doc=${r.data.id}`); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not open the form'); }
  };
  const remove = async (d) => {
    if (!window.confirm(`Delete your ICS ${d.code}? This cannot be undone.`)) return;
    await api.delete(`/tactical/personal-ics-forms/${d.id}`); setMine(m => ({ ...m, personal: m.personal.filter(x => x.id !== d.id) }));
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
        {mode === 'mine' && docId && <PersonalViewer docId={docId} api={api} onBack={() => setParams({})} />}
        {mode === 'mine' && !docId && (
          !mine ? <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : (
            <div className="space-y-5">
              <section className="space-y-2" data-testid="my-personal-forms">
                <h2 className="font-heading text-lg uppercase tracking-wide text-muted-foreground">My forms</h2>
                {mine.personal.length === 0 && <p className="text-sm text-muted-foreground">Nothing saved yet — <Link to="/personnel/ics-forms" className="underline">start a form</Link>.</p>}
                {mine.personal.map(d => (
                  <div key={d.id} className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-card px-4 py-3" data-testid={`my-form-${d.id}`}>
                    <FileText className="h-5 w-5 text-sky-400 shrink-0" />
                    <button type="button" onClick={() => setParams({ doc: d.id })} className="min-w-0 flex-1 text-left" data-testid={`my-form-open-${d.id}`}>
                      <p className="font-heading text-lg uppercase tracking-wide">ICS {d.code} <span className="font-sans normal-case tracking-normal text-sm text-muted-foreground">· {d.title}</span></p>
                      <p className="text-xs text-muted-foreground">{d.filled} fields · updated {fmtClock(d.updated_at)}</p>
                    </button>
                    <Button variant="ghost" size="icon" onClick={() => remove(d)} className="text-muted-foreground hover:text-red-400" data-testid={`my-form-delete-${d.id}`}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </section>
              {mine.incidents.length > 0 && (
                <section className="space-y-2" data-testid="my-incident-forms">
                  <h2 className="font-heading text-lg uppercase tracking-wide text-muted-foreground">Filled on incidents</h2>
                  {mine.incidents.map(d => (
                    <a key={`${d.incident_id}-${d.code}`} href={`/command/ics?incident=${d.incident_id}&form=${d.code}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-card px-4 py-3 hover:border-sky-500/60" data-testid={`my-incident-form-${d.incident_id}-${d.code}`}>
                      <FileText className="h-5 w-5 text-emerald-400 shrink-0" />
                      <span className="min-w-0 flex-1"><span className="font-heading text-lg uppercase tracking-wide">ICS {d.code}</span><span className="block text-xs text-muted-foreground">#{d.incident?.number} · {d.incident?.address} · {d.filled} fields · {fmtClock(d.updated_at)}</span></span>
                      <ExternalLink className="h-4 w-4 text-muted-foreground" />
                    </a>
                  ))}
                </section>
              )}
            </div>
          )
        )}
      </main>
    </div>
  );
}
