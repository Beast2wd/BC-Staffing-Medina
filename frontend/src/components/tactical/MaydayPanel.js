import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Siren, ShieldAlert, ClipboardCheck, CheckCircle2 } from 'lucide-react';
import { elapsedSec, fmtElapsed, fmtClock, unitLabel, chime } from './tacticalUtils';

const useTick = (on) => { const [, s] = useState(0); useEffect(() => { if (!on) return undefined; const t = setInterval(() => s(n => n + 1), 1000); return () => clearInterval(t); }, [on]); };

// One-tap MAYDAY: pick the unit (and member if known) → declares, activates RIT, and the board opens a PAR.
export const MaydayDialog = ({ open, onOpenChange, incident, act, onDeclared }) => {
  const [unitId, setUnitId] = useState('');
  const [member, setMember] = useState('');
  const [notes, setNotes] = useState('');
  const onScene = incident.units.filter(u => u.status === 'staging' || u.status === 'assigned' || u.status === 'command');
  const declare = async () => {
    const ok = await act('post', '/mayday', { unit_id: unitId || null, member: member || null, notes: notes || null });
    if (ok) { await act('post', '/par/start'); onOpenChange(false); onDeclared?.(); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-red-500" data-testid="mayday-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading text-3xl uppercase tracking-wide text-red-500 flex items-center gap-2"><Siren className="h-7 w-7" /> Declare Mayday</DialogTitle>
          <DialogDescription>Who is in trouble? RIT is activated and a PAR starts immediately. You can declare without a unit and fill it in after.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2" data-testid="mayday-unit-picker">
            {onScene.map(u => (
              <button key={u.id} type="button" onClick={() => setUnitId(unitId === u.id ? '' : u.id)} data-testid={`mayday-unit-${u.id}`}
                className={`rounded-lg border px-3 py-2 text-left ${unitId === u.id ? 'border-red-500 bg-red-500/20' : 'border-zinc-700 hover:border-zinc-500'}`}>
                <p className="font-heading text-lg uppercase tracking-wide leading-none">{unitLabel(u)}</p>
                <p className="text-xs text-muted-foreground truncate">{u.crew?.map(c => c.name).join(', ') || `${u.crew_count} crew`}</p>
              </button>
            ))}
            {onScene.length === 0 && <p className="col-span-2 text-sm text-muted-foreground">No units on the board yet.</p>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1"><Label>Member (optional)</Label><Input value={member} onChange={e => setMember(e.target.value)} placeholder="FF Lopez" data-testid="mayday-member-input" /></div>
            <div className="space-y-1"><Label>Last known / notes</Label><Input value={notes} onChange={e => setNotes(e.target.value)} placeholder="2nd floor, Charlie side" data-testid="mayday-notes-input" /></div>
          </div>
          <Button onClick={declare} className="w-full h-14 bg-red-600 hover:bg-red-500 font-heading text-xl uppercase tracking-widest" data-testid="mayday-confirm-btn"><Siren className="h-6 w-6 mr-2" /> MAYDAY · MAYDAY · MAYDAY</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// Numbered RIT teams on the Mayday banner: each team inside gets its own entry + air clock; "Deploy RIT n" adds the next team.
const TeamClock = ({ t, act }) => {
  const inSec = elapsedSec(t.deployed_at);
  const left = t.air_min ? t.air_min * 60 - inSec : null;
  const expired = left != null && left <= 0;
  return (
    <div className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${expired ? 'border-red-300 bg-red-600/50 animate-pulse' : 'border-amber-400/60 bg-black/30'}`} data-testid={`rit-clock-${t.n}`}>
      <div>
        <p className="font-heading uppercase tracking-wide text-amber-200 text-xs leading-none">RIT {t.n} in <span className="text-xl text-white tabular-nums" data-testid={`rit-clock-elapsed-${t.n}`}>{fmtElapsed(inSec)}</span></p>
        <p className="text-xs text-amber-100/90 mt-1" data-testid={`rit-clock-air-${t.n}`}>{left == null ? 'Air clock off' : expired ? `AIR CLOCK EXPIRED — ${Math.floor(-left / 60)} min over` : `${fmtElapsed(left)} air left of ${t.air_min} min`}</p>
      </div>
      <Button size="sm" variant="outline" onClick={() => act('post', '/mayday/rit/out', { team: t.n })} className="h-9 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/10 font-heading uppercase tracking-wider" data-testid={`rit-out-btn-${t.n}`}>RIT {t.n} out</Button>
    </div>
  );
};

export const RitClock = ({ m, act }) => {
  const teams = m.rit_teams || [];
  const inside = teams.filter(t => !t.out_at);
  const out = teams.filter(t => t.out_at);
  const next = Math.max(0, ...teams.map(t => t.n)) + 1;
  return (
    <div className="flex flex-col gap-2" data-testid="rit-teams">
      {inside.map(t => <TeamClock key={`${t.n}-${t.deployed_at}`} t={t} act={act} />)}
      <div className="flex items-center justify-between gap-2" data-testid="rit-clock-idle">
        <span className="text-xs text-amber-200/80" data-testid="rit-out-summary">
          {out.length ? out.map(t => `RIT ${t.n} out ${fmtClock(t.out_at)} (${Math.max(1, Math.round(elapsedSec(t.deployed_at, t.out_at) / 60))} min)`).join(' · ') : inside.length ? `${inside.length} team${inside.length > 1 ? 's' : ''} inside` : 'RIT not yet deployed'}
        </span>
        <Button size="sm" onClick={() => act('post', '/mayday/rit/deploy', { team: next })} className="h-9 bg-amber-600 hover:bg-amber-500 font-heading uppercase tracking-wider shrink-0" data-testid="rit-deploy-btn"><ShieldAlert className="h-4 w-4 mr-1" /> {inside.length ? `Deploy RIT ${next}` : 'RIT deployed'}</Button>
      </div>
    </div>
  );
};

// Accountability lock-in while a Mayday is active.
export const MaydayBanner = ({ incident, act, onRunPar }) => {
  const m = incident.mayday;
  useTick(!!m?.active);
  const [resolution, setResolution] = useState('');
  const alarmed = useRef(false);
  useEffect(() => { if (m?.active && !alarmed.current) { alarmed.current = true; chime(); setTimeout(chime, 600); } if (!m?.active) alarmed.current = false; }, [m?.active]);
  if (!m?.active) return null;
  const since = elapsedSec(m.declared_at);
  return (
    <div className="rounded-xl border-2 border-red-500 bg-red-950/60 p-4 shadow-[0_0_40px_rgba(239,68,68,0.35)] animate-[pulse_2s_ease-in-out_infinite]" data-testid="mayday-banner">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Siren className="h-10 w-10 text-red-400 shrink-0" />
          <div>
            <p className="font-heading text-4xl uppercase tracking-widest text-red-400 leading-none">MAYDAY <span className="text-2xl text-red-200 tabular-nums">{fmtElapsed(since)}</span></p>
            <p className="font-heading text-2xl uppercase tracking-wide mt-1" data-testid="mayday-unit-name">{m.unit_name || 'Unit not identified'}{m.member ? ` — ${m.member}` : ''}</p>
            <p className="text-sm text-red-100/90" data-testid="mayday-crew">
              {m.crew?.length ? <>Crew: <span className="font-semibold">{m.crew.map(c => `${c.rank ? c.rank + ' ' : ''}${c.name}`).join(', ')}</span></> : m.crew_count != null ? `${m.crew_count} on board` : 'Crew unknown'}
              {m.last_group && <> · Last assignment: <span className="font-semibold">{m.last_group}</span>{m.assigned_at ? ` since ${fmtClock(m.assigned_at)} (${Math.floor(elapsedSec(m.assigned_at) / 60)} min)` : ''}</>}
              {m.notes && <> · {m.notes}</>}
            </p>
            <p className="text-sm mt-1 flex items-center gap-1" data-testid="mayday-rit">
              <ShieldAlert className="h-4 w-4 text-amber-300" /> RIT {m.rit_group_id ? (m.rit_units?.length ? <>activated: <span className="font-semibold">{m.rit_units.join(', ')}</span></> : <span className="text-amber-300 font-semibold">activated — NO UNITS STAGED IN RIT</span>) : <span className="text-amber-300">no RIT group on board</span>} · declared {fmtClock(m.declared_at)} by {m.declared_by}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 min-w-[260px]">
          <RitClock m={m} act={act} />
          <Button onClick={onRunPar} className="bg-fuchsia-600 hover:bg-fuchsia-500 font-heading uppercase tracking-wider h-11" data-testid="mayday-par-btn"><ClipboardCheck className="h-4 w-4 mr-2" /> PAR all units</Button>
          <div className="flex gap-1">
            <Input value={resolution} onChange={e => setResolution(e.target.value)} placeholder="Resolution (member located…)" className="h-10 bg-black/30" data-testid="mayday-resolution-input" />
            <Button variant="outline" className="h-10 border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/10" onClick={() => act('post', '/mayday/clear', { resolution })} data-testid="mayday-clear-btn"><CheckCircle2 className="h-4 w-4 mr-1" /> Clear</Button>
          </div>
        </div>
      </div>
    </div>
  );
};
