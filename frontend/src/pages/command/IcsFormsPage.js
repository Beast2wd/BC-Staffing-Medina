import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { IcsFormsPanel } from '../../components/tactical/IcsFormsDialog';

// Stand-alone ICS forms window (/command/ics?incident=…&form=…) so the IC keeps the tactical board open in the other window.
export default function IcsFormsPage() {
  const [params] = useSearchParams();
  const { api } = useAuth();
  const incidentId = params.get('incident');
  const [incident, setIncident] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!incidentId) { setErr('No incident selected'); return; }
    api.get(`/tactical/incidents/${incidentId}`).then(r => setIncident(r.data)).catch(() => setErr('Incident not found'));
  }, [api, incidentId]);
  useEffect(() => { document.title = incident ? `ICS Forms · #${incident.number}` : 'ICS Forms'; }, [incident]);
  return (
    <div className="min-h-screen bg-background p-3 md:p-4" data-testid="ics-page">
      <div className="mx-auto max-w-[1100px] space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-sky-400 font-semibold">ICS Forms — FIRESCOPE</p>
            <h1 className="font-heading text-2xl md:text-3xl uppercase tracking-wide leading-none" data-testid="ics-page-title">{incident ? `#${incident.number} · ${incident.address || 'Incident'}` : 'Loading…'}</h1>
          </div>
          {incident && <Link to={`/command/tactical?id=${incident.id}`} className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="ics-page-board-link"><ArrowLeft className="h-4 w-4" /> Tactical board</Link>}
        </div>
        {err && <p className="text-sm text-red-400" data-testid="ics-page-error">{err}</p>}
        {!err && !incident && <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
        {incident && <IcsFormsPanel incident={incident} fullPage initialForm={params.get('form')} />}
      </div>
    </div>
  );
}
