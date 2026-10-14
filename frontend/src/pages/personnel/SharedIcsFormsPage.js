import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Loader2, Plus, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { FormPicker } from '../../components/tactical/IcsFormsDialog';
import { SharedFormViewer } from '../../components/personnel/SharedFormViewer';
import { MyFormRow } from '../../components/personnel/MyFormRow';
import { ShareFormDialog } from '../../components/personnel/ShareFormDialog';
import { fmtClock } from '../../components/tactical/tacticalUtils';
import { deleteWithUndo } from '../../utils/undoDelete';

// Personnel → Shared ICS Forms: department-wide forms tagged to an incident; anyone can open and add to them.
export default function SharedIcsFormsPage() {
  const { api } = useAuth();
  const [params, setParams] = useSearchParams();
  const docId = params.get('doc');
  const [list, setList] = useState(null);
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState(null);
  const [forms, setForms] = useState([]);
  const load = useCallback(() => api.get('/tactical/shared-ics-forms').then(r => setList(r.data)).catch(() => setList([])), [api]);
  useEffect(() => {
    if (docId) return;
    load();
    api.get('/tactical/ics-forms-catalog').then(r => setForms(r.data)).catch(() => {});
  }, [api, docId, load]);
  const groups = useMemo(() => {
    const m = new Map();
    (list || []).forEach(d => { const k = d.incident_label || 'Unassigned'; if (!m.has(k)) m.set(k, []); m.get(k).push(d); });
    return [...m.entries()];
  }, [list]);
  const create = async (tag) => {
    try { const r = await api.post('/tactical/shared-ics-forms', { code: pending.code, ...tag }); setPending(null); setParams({ doc: r.data.id }); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not create the shared form'); throw e; }
  };
  const remove = (d) => {
    setList(l => l.filter(x => x.id !== d.id));
    deleteWithUndo({ api, path: `/tactical/shared-ics-forms/${d.id}`, label: `ICS ${d.code} deleted`, onUndo: load });
  };
  return (
    <div className="min-h-screen bg-background" data-testid="shared-ics-forms-page">
      <Navbar />
      <main className="mx-auto max-w-[1100px] px-3 py-4 md:px-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-sky-400 font-semibold">Personnel</p>
            <h1 className="font-heading text-3xl md:text-4xl uppercase tracking-wide leading-none">Shared ICS Forms</h1>
          </div>
          {!docId && <Button onClick={() => setPicking(p => !p)} className="ml-auto bg-sky-600 hover:bg-sky-500 font-heading uppercase tracking-wider" data-testid="shared-new-btn"><Plus className="mr-1 h-4 w-4" /> {picking ? 'Back to list' : 'New shared form'}</Button>}
        </div>
        {docId && <SharedFormViewer docId={docId} onBack={() => setParams({})} />}
        {!docId && picking && <FormPicker forms={forms} saved={{}} onPick={(f) => setPending(f)} />}
        {!docId && !picking && (
          !list ? <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : (
            <div className="space-y-6" data-testid="shared-forms-list">
              {list.length === 0 && <p className="text-sm text-muted-foreground">Nothing shared yet — start one above, or open a form under <Link to="/personnel/my-ics-forms" className="underline">My ICS Forms</Link> and tap Share.</p>}
              {list.length > 0 && <p className="text-xs text-muted-foreground">Anyone in the department can open a form and add to it. Swipe left (or hover) to delete one you shared.</p>}
              {groups.map(([label, docs]) => (
                <section key={label} className="space-y-2" data-testid={`shared-group-${label}`}>
                  <h2 className="font-heading text-lg uppercase tracking-wide text-muted-foreground">{label}</h2>
                  {docs.map(d => (
                    <MyFormRow key={d.id} doc={d} testPrefix="shared-form" accent={d.locked ? 'text-amber-400' : 'text-sky-300'} onOpen={(x) => setParams({ doc: x.id })} onDelete={d.can_delete ? remove : null}
                      subtitle={`${d.filled} fields · last edited by ${d.updated_by} at ${fmtClock(d.updated_at)} · shared by ${d.created_by}${d.locked ? ` · LOCKED by ${d.lock?.by || 'officer'}` : ''}`}
                      action={d.locked ? <Lock className="h-4 w-4 shrink-0 text-amber-400" data-testid={`shared-form-locked-${d.id}`} /> : null} />
                  ))}
                </section>
              ))}
            </div>
          )
        )}
      </main>
      <ShareFormDialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }} title={pending ? `Share ICS ${pending.code}` : ''} onSubmit={create} />
    </div>
  );
}
