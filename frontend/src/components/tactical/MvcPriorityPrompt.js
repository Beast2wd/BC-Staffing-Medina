import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { MVC_BENCHMARKS, isMvc } from './BenchmarksBar';

// After a benchmark is stamped on an MVC board, Chief™ suggests the next operational priority ("Stabilized — move to Patient Access?").
const NEXT = { sizeup: 'Hazard Control', stabilized: 'Patient Access', access: 'Disentanglement', disentangle: 'Patient Care', extricated: 'Transport' };
const ORDER = ['Scene Safety', 'Hazard Control', 'Stabilization', 'Patient Access', 'Disentanglement', 'Patient Care', 'Transport'];
const LABEL = Object.fromEntries(MVC_BENCHMARKS.map(([k, l]) => [k, l]));

export const MvcPriorityPrompt = ({ incident, act }) => {
  const { api } = useAuth();
  const seen = useRef(null); // benchmark keys already on the board when we first looked
  const talks = useRef(false);
  const audio = useRef(null);
  useEffect(() => { api.get('/users/me/preferences').then(r => { talks.current = !!r.data.chief_talks_back; }).catch(() => {}); }, [api]);
  const say = async (text) => {
    if (!talks.current) return;
    try {
      const { data } = await api.post('/voice-command/speak', { text }, { responseType: 'blob' });
      audio.current = audio.current || new Audio(); audio.current.src = URL.createObjectURL(data); await audio.current.play().catch(() => {});
    } catch { /* best effort */ }
  };
  useEffect(() => {
    if (!isMvc(incident)) return;
    const keys = new Set((incident.benchmarks || []).map(b => b.key));
    if (!seen.current) { seen.current = keys; return; }
    const fresh = [...keys].filter(k => !seen.current.has(k) && NEXT[k]);
    seen.current = keys;
    if (!fresh.length || incident.status !== 'active') return;
    const k = fresh[fresh.length - 1], next = NEXT[k];
    if (ORDER.indexOf(incident.priority_focus) >= ORDER.indexOf(next)) return; // IC is already there or further along
    const line = `${LABEL[k]} — move to ${next}?`;
    toast(`Chief: ${line}`, {
      id: `mvc-priority-${k}`, duration: 20000, description: `Current priority: ${incident.priority_focus || 'none set'}`,
      action: { label: `Set ${next}`, onClick: () => act('post', '/priority', { priority: next }) },
      cancel: { label: 'Not now' },
    });
    say(line);
  }, [incident, act]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};
