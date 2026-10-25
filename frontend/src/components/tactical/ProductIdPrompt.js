import { useEffect, useRef } from 'react';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';
import { chime, elapsedSec } from './tacticalUtils';

const EVERY_MIN = 5;
const spoken = new Set();

// Hazmat: until a product is on the board, Chief reminds the IC every 5 minutes (board runners only, not live viewers).
export const ProductIdPrompt = ({ incident, viewOnly }) => {
  const audio = useChiefAudio();
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch };
  const identified = !!incident.hazmat?.material?.product;
  const start = incident.started_at || incident.created_at;
  const active = incident.status === 'active' && !identified && !viewOnly;
  useEffect(() => {
    if (!active) return undefined;
    const line = 'Chief. Hazmat product not yet identified. Identify the product and pull the E R G guide.';
    const tick = () => {
      const mins = Math.floor(elapsedSec(start) / 60);
      const key = `${incident.id}:${Math.floor(mins / EVERY_MIN)}`;
      if (mins < EVERY_MIN || mins % EVERY_MIN !== 0 || spoken.has(key)) return;
      spoken.add(key);
      const release = holdMic(); live.current.prefetch(line); chime();
      setTimeout(() => live.current.speak(line).finally(release), 900);
    };
    tick();
    const t = setInterval(tick, 10000);
    return () => clearInterval(t);
  }, [active, start, incident.id]);
  return null;
};
