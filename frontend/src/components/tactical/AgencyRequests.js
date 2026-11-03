import { Siren, Flame, HeartHandshake, Check } from 'lucide-react';
import { fmtClock } from './tacticalUtils';

const REQUESTS = [
  ['le_traffic', 'Law Enforcement', 'Traffic control', Siren],
  ['fire_marshal', 'Arson / Fire Marshal', 'Investigation', Flame],
  ['red_cross', 'Red Cross', 'If needed — displaced occupants', HeartHandshake],
];

// Outside-agency requests: tap once = REQUESTED (stamped), again = ON SCENE, again = clear. Each step logs to the timeline.
export const AgencyRequests = ({ incident, act }) => {
  const closed = incident.status !== 'active';
  const reqs = incident.agency_requests || {};
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="agency-requests">
      <span className="font-heading text-xs uppercase tracking-wider text-muted-foreground">Request</span>
      {REQUESTS.map(([key, label, sub, Icon]) => {
        const r = reqs[key];
        const onScene = r?.step === 'on_scene';
        const status = onScene ? `ON SCENE ${fmtClock(r.on_scene_at)}` : r ? `REQUESTED ${fmtClock(r.requested_at)} · ${r.by}` : sub;
        return (
          <button key={key} type="button" disabled={closed} onClick={() => act('post', `/requests/${key}/toggle`)} data-testid={`request-${key}`} data-step={r?.step || ''}
            title={onScene ? 'Tap to clear' : r ? 'Tap when they arrive on scene' : `Request ${label}`}
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors ${onScene ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200' : r ? 'border-amber-400/70 bg-amber-950/30 text-amber-100' : 'border-zinc-700 bg-zinc-900/60 text-zinc-300 hover:border-zinc-500'} disabled:opacity-70`}>
            {onScene ? <Check className="h-4 w-4 text-emerald-400" /> : <Icon className={`h-4 w-4 ${r ? 'text-amber-400 animate-pulse' : 'text-zinc-500'}`} />}
            <span className="leading-tight"><span className="block font-heading uppercase tracking-wide text-sm">{label}</span><span className="block text-[11px] tabular-nums opacity-80">{status}</span></span>
          </button>
        );
      })}
    </div>
  );
};
