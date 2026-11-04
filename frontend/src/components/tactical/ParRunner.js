import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Check, X, Users, ClipboardCheck, History, CheckCheck, RotateCcw } from 'lucide-react';
import { fmtClock, elapsedSec, fmtElapsed } from './tacticalUtils';
import { useChiefAudio } from '../chief/useChiefAudio';
import { useAuth } from '../../context/AuthContext';

const useTick = (on) => { const [, s] = useState(0); useEffect(() => { if (!on) return undefined; const t = setInterval(() => s(n => n + 1), 1000); return () => clearInterval(t); }, [on]); };

// IC's device: when someone else (accountability officer on their own device) completes a PAR, Chief reads the result.
export const ParResultAnnouncer = ({ incident }) => {
  const { user } = useAuth();
  const audio = useChiefAudio();
  const speak = useRef(audio.speak); speak.current = audio.speak;
  const seen = useRef(null);
  const done = (incident.par_runs || []).filter(r => r.completed_at);
  const last = done[done.length - 1];
  useEffect(() => {
    if (seen.current === null) { seen.current = last?.id || ''; return; }
    if (!last || last.id === seen.current) return;
    seen.current = last.id;
    if (last.completed_by && last.completed_by === user?.name) return;  // this device completed it
    const missed = last.missed || [];
    const line = missed.length ? `Chief. PAR incomplete. ${missed.join(', ')} ${missed.length === 1 ? 'is' : 'are'} missing.` : `Chief. PAR complete. All ${last.units.length} ${last.units.length === 1 ? 'company' : 'companies'} accounted for.`;
    speak.current(line).catch(() => {});
  }, [last, user]);
  return null;
};

// Per-unit PAR check: every unit on scene gets a tile — tap ✓ when it reports, ✗ if it doesn't answer. Complete flags the missing.
export const ParRunner = ({ open, onOpenChange, incident, act, viewOnly = false }) => {
  const runs = incident.par_runs || [];
  const run = runs.find(r => !r.completed_at) || null;
  const history = runs.filter(r => r.completed_at).slice().reverse();
  useTick(open && !!run);

  useEffect(() => { if (open && !run && !viewOnly && incident.status === 'active') act('post', '/par/start'); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = (uid, status) => act('post', `/par/${run.id}/unit/${uid}`, { status });
  const complete = async () => { await act('post', `/par/${run.id}/complete`); onOpenChange(false); };
  const ok = run ? run.units.filter(u => u.status === 'ok').length : 0;
  const pending = run ? run.units.filter(u => u.status === 'pending').length : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="par-runner">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl uppercase tracking-wide flex items-center gap-2"><ClipboardCheck className="h-6 w-6 text-fuchsia-400" /> PAR — Personnel Accountability</DialogTitle>
          <DialogDescription>{run ? <>Started {fmtClock(run.started_at)} · <span className="tabular-nums">{fmtElapsed(elapsedSec(run.started_at))}</span> · {ok}/{run.units.length} accounted · {pending} pending</> : 'No units on scene to account for.'}</DialogDescription>
        </DialogHeader>
        {run && run.units.length > 0 && (
          <div className="flex gap-2" data-testid="par-bulk">
            <Button variant="outline" size="sm" onClick={() => act('post', `/par/${run.id}/mark-all`, { status: 'ok' })} className="border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/10" data-testid="par-select-all"><CheckCheck className="h-4 w-4 mr-1" /> Select all — accounted</Button>
            <Button variant="outline" size="sm" onClick={() => act('post', `/par/${run.id}/mark-all`, { status: 'pending' })} data-testid="par-deselect-all"><RotateCcw className="h-4 w-4 mr-1" /> Deselect all</Button>
          </div>
        )}
        {run && (
          <div className="grid gap-2 sm:grid-cols-2" data-testid="par-units">
            {run.units.map(u => (
              <div key={u.unit_id} data-testid={`par-unit-${u.unit_id}`} data-status={u.status}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${u.status === 'ok' ? 'border-emerald-500/70 bg-emerald-500/10' : u.status === 'missed' ? 'border-red-500 bg-red-500/15 animate-pulse' : 'border-zinc-700 bg-zinc-900/60'}`}>
                <div className="min-w-0">
                  <p className="font-heading text-lg uppercase tracking-wide leading-none truncate">{u.name}</p>
                  <p className="text-xs text-muted-foreground truncate"><Users className="inline h-3 w-3" /> {u.crew_count} · {u.group || 'on scene'}{u.at ? ` · ${fmtClock(u.at)}${u.by ? ` · ${u.by}` : ''}` : ''}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="icon" variant={u.status === 'ok' ? 'default' : 'outline'} className={`h-10 w-10 ${u.status === 'ok' ? 'bg-emerald-600 hover:bg-emerald-500' : ''}`} onClick={() => mark(u.unit_id, u.status === 'ok' ? 'pending' : 'ok')} data-testid={`par-ok-${u.unit_id}`}><Check className="h-5 w-5" /></Button>
                  <Button size="icon" variant={u.status === 'missed' ? 'default' : 'outline'} className={`h-10 w-10 ${u.status === 'missed' ? 'bg-red-600 hover:bg-red-500' : ''}`} onClick={() => mark(u.unit_id, u.status === 'missed' ? 'pending' : 'missed')} data-testid={`par-missed-${u.unit_id}`}><X className="h-5 w-5" /></Button>
                </div>
              </div>
            ))}
            {run.units.length === 0 && <p className="text-sm text-muted-foreground sm:col-span-2">Nothing on the board yet — assign units first.</p>}
          </div>
        )}
        {run && (
          <Button onClick={complete} className={`h-12 font-heading uppercase tracking-wider ${pending ? 'bg-zinc-700 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-500'}`} data-testid="par-complete-btn">
            {pending ? `Complete PAR — ${pending} unanswered will be flagged MISSING` : 'Complete PAR — all accounted for'}
          </Button>
        )}
        {history.length > 0 && (
          <div className="space-y-1 border-t border-zinc-800 pt-3" data-testid="par-history">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1"><History className="h-3 w-3" /> PAR history</p>
            {history.slice(0, 6).map(r => (
              <p key={r.id} className={`text-sm ${r.result === 'missed' ? 'text-red-300' : 'text-emerald-300'}`} data-testid={`par-history-${r.id}`}>
                {fmtClock(r.completed_at)} — {r.units.length - (r.missed || []).length}/{r.units.length} accounted{r.missed?.length ? ` · MISSING ${r.missed.join(', ')}` : ''} · {r.started_by}
              </p>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
