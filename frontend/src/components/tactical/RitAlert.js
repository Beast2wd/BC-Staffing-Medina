import { useEffect, useRef } from 'react';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';
import { playTones } from '../../utils/audioContext';
import { elapsedSec, fmtClock, chime } from './tacticalUtils';

// Chief's RIT air-clock call-outs on every device showing the board — one per team: entry, every 5 minutes, expiry, exit.
const spoken = new Set();
let chain = Promise.resolve(); // one call-out at a time when several teams hit a mark together
const expiredTone = () => playTones([[988, 0, 0.25], [988, 0.3, 0.25], [988, 0.6, 0.25], [740, 0.9, 0.6]], 0.4);
const minutes = (n) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

export const RitAlert = ({ incident, settings }) => {
  const audio = useChiefAudio();
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch };
  const teams = incident.mayday?.active ? incident.mayday.rit_teams || [] : [];
  const callouts = settings?.rit_callouts_enabled !== false;
  const sig = teams.map(t => `${t.n}:${t.deployed_at}:${t.out_at || ''}:${t.air_min || 0}`).join('|');

  useEffect(() => {
    if (!sig) return undefined;
    const say = (key, line, tone, delay = 900) => {
      if (spoken.has(key)) return;
      spoken.add(key);
      live.current.prefetch(line);
      chain = chain.then(() => new Promise((resolve) => {
        const release = holdMic(); tone();
        setTimeout(() => live.current.speak(line).finally(() => { release(); resolve(); }), delay);
      }));
    };
    const tick = () => {
      for (const t of teams) {
        const k = `${t.n}:${t.deployed_at}`;
        if (t.out_at) {
          say(`${k}:out`, `Chief. RIT ${t.n} out, after ${minutes(Math.max(1, Math.round(elapsedSec(t.deployed_at, t.out_at) / 60)))} in.`, chime, 700);
          continue;
        }
        const inMin = Math.floor(elapsedSec(t.deployed_at) / 60);
        const air = t.air_min || null;
        if (inMin === 0) { say(`${k}:go`, `Chief. RIT ${t.n} deployed. Entry at ${fmtClock(t.deployed_at)}. ${air ? `${air} minute air clock started.` : 'Air clock is off.'}`, chime); continue; }
        if (air && inMin === air) { say(`${k}:exp`, `Chief. RIT ${t.n} air clock expired. RIT ${t.n}, ${minutes(air)} in. Relieve or rotate RIT ${t.n} now.`, expiredTone); continue; }
        if (!callouts || inMin % 5 !== 0) continue;
        if (air && inMin > air) say(`${k}:${inMin}`, `Chief. RIT ${t.n}, ${minutes(inMin)} in. Air clock expired ${minutes(inMin - air)} ago.`, expiredTone);
        else say(`${k}:${inMin}`, `Chief. RIT ${t.n}, ${minutes(inMin)} in.${air ? ` ${minutes(air - inMin)} of air left.` : ''}`, chime);
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, [sig, callouts]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
};
