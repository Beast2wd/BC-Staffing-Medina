import { useEffect, useRef } from 'react';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';
import { playTones } from '../../utils/audioContext';
import { elapsedSec, fmtClock, chime } from './tacticalUtils';

// Chief's RIT air-clock call-outs on every device showing the board: entry, every 5 minutes, expiry, exit.
const spoken = new Set();
const expiredTone = () => playTones([[988, 0, 0.25], [988, 0.3, 0.25], [988, 0.6, 0.25], [740, 0.9, 0.6]], 0.4);
const minutes = (n) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

export const RitAlert = ({ incident, settings }) => {
  const audio = useChiefAudio();
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch };
  const m = incident.mayday?.active ? incident.mayday : null;
  const r = m?.rit;
  const deployedAt = r?.deployed_at || null;
  const outAt = r?.out_at || null;
  const airMin = r?.air_min || null;
  const callouts = settings?.rit_callouts_enabled !== false;
  const crews = (r?.units || []).join(', ');

  useEffect(() => {
    if (!deployedAt || outAt) return undefined;
    const say = (key, line, tone) => {
      if (spoken.has(key)) return;
      spoken.add(key);
      const release = holdMic(); live.current.prefetch(line); tone();
      setTimeout(() => live.current.speak(line).finally(release), 900);
    };
    const tick = () => {
      const inMin = Math.floor(elapsedSec(deployedAt) / 60);
      if (inMin === 0) { say(`${deployedAt}:go`, `Chief. RIT deployed${crews ? `, ${crews}` : ''}. Entry at ${fmtClock(deployedAt)}. ${airMin ? `${airMin} minute air clock started.` : 'Air clock is off.'}`, chime); return; }
      if (airMin && inMin === airMin) { say(`${deployedAt}:exp`, `Chief. RIT air clock expired. RIT ${minutes(airMin)} in. Relieve or rotate RIT now.`, expiredTone); return; }
      if (!callouts || inMin % 5 !== 0) return;
      if (airMin && inMin > airMin) say(`${deployedAt}:${inMin}`, `Chief. RIT ${minutes(inMin)} in. Air clock expired ${minutes(inMin - airMin)} ago.`, expiredTone);
      else say(`${deployedAt}:${inMin}`, `Chief. RIT ${minutes(inMin)} in.${airMin ? ` ${minutes(airMin - inMin)} of air left.` : ''}`, chime);
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, [deployedAt, outAt, airMin, callouts, crews]);

  useEffect(() => {
    if (!deployedAt || !outAt || spoken.has(`${deployedAt}:out`)) return;
    spoken.add(`${deployedAt}:out`);
    const line = `Chief. RIT out${crews ? `, ${crews}` : ''}, after ${minutes(Math.max(1, Math.round(elapsedSec(deployedAt, outAt) / 60)))} in.`;
    const release = holdMic(); live.current.prefetch(line); chime();
    setTimeout(() => live.current.speak(line).finally(release), 700);
  }, [deployedAt, outAt, crews]);

  return null;
};
