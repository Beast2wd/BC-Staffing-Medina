import { useEffect, useRef } from 'react';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';
import { playTones } from '../../utils/audioContext';

// Chief calls the Mayday (and the all-clear) out loud on every device showing this board — officers and watchers alike.
const announced = new Set();  // per browser session: declared_at / cleared_at already spoken
const maydayTone = () => playTones([[660, 0, 0.35], [880, 0.35, 0.35], [660, 0.7, 0.35], [880, 1.05, 0.35], [660, 1.4, 0.35], [880, 1.75, 0.5]], 0.4);
const clearTone = () => playTones([[523, 0, 0.2], [659, 0.2, 0.2], [784, 0.4, 0.35]], 0.3);

const maydayLine = (m) => {
  const whom = [m.unit_name, m.member].filter(Boolean).join(', ') || 'unknown unit';
  const parts = [`Mayday. Mayday. Mayday. ${whom}.`];
  if (m.last_group) parts.push(`Last assigned ${m.last_group}.`);
  if (m.notes) parts.push(`${m.notes}.`);
  parts.push(m.rit_units?.length ? `RIT activated — ${m.rit_units.join(', ')} deploying.` : m.rit_group_id ? 'RIT activated — no companies staged in RIT. Assign a RIT now.' : 'No RIT group on the board. Assign a RIT now.');
  return parts.join(' ');
};

export const MaydayAlert = ({ incident }) => {
  const audio = useChiefAudio();
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch };
  const m = incident.mayday;
  const activeKey = m?.active ? `mayday:${m.declared_at}` : null;
  const last = (incident.mayday_history || [])[incident.mayday_history?.length - 1];
  const clearedKey = !m?.active && last?.cleared_at ? `clear:${last.cleared_at}` : null;
  const clearedLine = last ? `Mayday cleared. ${last.unit_name || last.member || 'The crew'} is accounted for${last.resolution ? ` — ${last.resolution}` : ''}.${last.par_company ? ` ${last.par_company} PAR complete.` : ''} Resume operations.` : '';

  useEffect(() => {
    if (!activeKey || announced.has(activeKey)) return;
    announced.add(activeKey);
    const line = maydayLine(m);
    const release = holdMic(); live.current.prefetch(line); maydayTone();
    setTimeout(() => live.current.speak(line).finally(release), 2300);
  }, [activeKey, m]);

  useEffect(() => {
    // only speak the all-clear if this device heard (or saw) the mayday
    if (!clearedKey || announced.has(clearedKey) || !announced.has(`mayday:${last?.declared_at}`)) return;
    announced.add(clearedKey);
    const release = holdMic(); live.current.prefetch(clearedLine); clearTone();
    setTimeout(() => live.current.speak(clearedLine).finally(release), 900);
  }, [clearedKey, clearedLine, last]);

  return null;
};
