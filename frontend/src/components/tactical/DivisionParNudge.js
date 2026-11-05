import { useEffect, useRef } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { Button } from '../ui/button';
import { chime } from './tacticalUtils';
import { useChiefAudio } from '../chief/useChiefAudio';

// Division officer's device (Division view): when a PAR starts, buzz + chime + Chief line and keep a banner up until their companies have answered.
export const DivisionParNudge = ({ incident, focused, onAnswer }) => {
  const audio = useChiefAudio();
  const speak = useRef(audio.speak); speak.current = audio.speak;
  const run = (incident.par_runs || []).find(r => !r.completed_at) || null;
  const mine = run && focused ? run.units.filter(u => u.group_id === focused.id || u.division_id === focused.id) : [];
  const pending = mine.filter(u => u.status === 'pending').length;
  const show = !!run && mine.length > 0 && pending > 0;
  const nudged = useRef(null);  // run id already buzzed on this device; null until first render settles
  useEffect(() => {
    if (nudged.current === null) { nudged.current = run?.id || ''; return; }  // a PAR already open when the view loads shows the banner without buzzing
    if (!run || !show || nudged.current === run.id) return;
    nudged.current = run.id;
    if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 400]);
    chime();
    setTimeout(() => speak.current(`Chief. PAR. ${focused.name}, answer for your ${mine.length === 1 ? 'company' : 'companies'}.`).catch(() => {}), 650);
  }, [run, show, focused, mine.length]);
  if (!show) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-fuchsia-500 bg-fuchsia-950/40 px-3 py-2 animate-pulse" data-testid="division-par-nudge" data-pending={pending}>
      <ClipboardCheck className="h-5 w-5 shrink-0 text-fuchsia-300" />
      <div className="min-w-0 flex-1 text-sm leading-tight">
        <span className="font-heading uppercase tracking-wide text-fuchsia-200">PAR — {focused.name}</span>
        <span className="block text-xs text-fuchsia-100/80">{pending} of {mine.length} {mine.length === 1 ? 'company' : 'companies'} not yet accounted for. Answer for your division so Accountability can move on.</span>
      </div>
      <Button onClick={onAnswer} className="h-10 font-heading uppercase tracking-wider bg-fuchsia-700 hover:bg-fuchsia-600" data-testid="division-par-answer-btn"><ClipboardCheck className="h-4 w-4 mr-2" /> Answer PAR</Button>
    </div>
  );
};
