import { useEffect, useRef } from 'react';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';
import { chime, elapsedSec } from './tacticalUtils';

const EVERY_MIN = 5;
const spoken = new Set();
const ITEMS = ['turnover', 'debrief', 'docs'];

// Hazmat: once Decontamination is stamped, Chief reminds the IC every 5 minutes to run termination until all three items are checked.
export const TerminationPrompt = ({ incident, viewOnly }) => {
  const audio = useChiefAudio();
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch };
  const decon = (incident.benchmarks || []).find(b => b.key === 'decon');
  const terminated = (incident.benchmarks || []).some(b => b.key === 'terminate');
  const t = incident.hazmat?.termination || {};
  const open = ITEMS.filter(k => !t[k]);
  const active = incident.status === 'active' && !!decon && !terminated && open.length > 0 && !viewOnly;
  const openKey = open.join(',');
  useEffect(() => {
    if (!active) return undefined;
    const words = { turnover: 'the turnover briefing', debrief: 'the crew debrief', docs: 'documentation' };
    const line = `Chief. Decon is complete. Run termination: ${open.map(k => words[k]).join(', ')} still open.`;
    const tick = () => {
      const mins = Math.floor(elapsedSec(decon.at) / 60);
      const key = `${incident.id}:term:${Math.floor(mins / EVERY_MIN)}`;
      if (mins % EVERY_MIN !== 0 || spoken.has(key)) return;
      spoken.add(key);
      const release = holdMic(); live.current.prefetch(line); chime();
      setTimeout(() => live.current.speak(line).finally(release), 900);
    };
    tick();
    const tm = setInterval(tick, 10000);
    return () => clearInterval(tm);
  }, [active, decon?.at, incident.id, openKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};
