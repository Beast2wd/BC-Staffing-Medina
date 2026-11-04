import { useEffect, useRef, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { Button } from '../ui/button';
import { PositionSlot } from './IcsPositions';
import { chime } from './tacticalUtils';
import { useChiefAudio } from '../chief/useChiefAudio';

// Gentle PAR-style nudge: 2nd alarm (or higher) with no Safety Officer on the board. One chime + Chief line per alarm level; "Not now" hides it until the alarm climbs again.
export const SafetyOfficerPrompt = ({ incident, act, disabled }) => {
  const audio = useChiefAudio();
  const [dismissedAt, setDismissedAt] = useState(0); // alarm level the IC dismissed at
  const announced = useRef(0);
  const level = incident.alarm_level || 1;
  const vacant = !incident.ics_positions?.safety;
  const show = incident.status === 'active' && level >= 2 && vacant && dismissedAt < level;
  const speak = useRef(audio.speak); speak.current = audio.speak;
  useEffect(() => {
    if (!show || disabled || announced.current >= level) return;
    announced.current = level;
    chime();
    setTimeout(() => speak.current(`Chief. Alarm ${level}. No Safety Officer assigned. Consider assigning a Safety Officer.`).catch(() => {}), 650);
  }, [show, level, disabled]);
  if (!show) return null;
  const units = (incident.units || []).filter(u => u.status !== 'released');
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/60 bg-amber-950/30 px-3 py-2" data-testid="safety-officer-prompt" data-alarm={level}>
      <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
      <div className="min-w-0 flex-1 text-sm leading-tight">
        <span className="font-heading uppercase tracking-wide text-amber-200">Alarm {level} — no Safety Officer</span>
        <span className="block text-xs text-amber-100/80">ICS expansion: a working incident at 2nd alarm should have a dedicated Safety Officer. Pick one from the board or type a name.</span>
      </div>
      {!disabled && <PositionSlot posKey="safety" label="Safety Officer" value={null} units={units} disabled={disabled} act={act} />}
      <Button variant="ghost" size="sm" onClick={() => setDismissedAt(level)} className="h-8 text-amber-200 hover:bg-amber-500/10" data-testid="safety-officer-prompt-dismiss"><X className="h-4 w-4 mr-1" /> Not now</Button>
    </div>
  );
};
