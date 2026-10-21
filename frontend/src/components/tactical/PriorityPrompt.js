import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { MVC_BENCHMARKS, HAZMAT_BENCHMARKS, isMvc, isHazmat } from './BenchmarksBar';

// After a benchmark is stamped on an MVC or Hazmat board, Chief™ suggests the next operational priority ("Stabilized — move to Patient Access?").
const BOARDS = {
  mvc: { order: ['Scene Safety', 'Hazard Control', 'Stabilization', 'Patient Access', 'Disentanglement', 'Patient Care', 'Transport'], next: { sizeup: 'Hazard Control', stabilized: 'Patient Access', access: 'Disentanglement', disentangle: 'Patient Care', extricated: 'Transport' }, label: Object.fromEntries(MVC_BENCHMARKS.map(([k, l]) => [k, l])) },
  hazmat: { order: ['Isolate', 'Identify', 'Protect', 'Contain', 'Decon'], next: { isolate: 'Identify', identify: 'Protect', assess: 'Protect', ppe: 'Contain', notify: 'Contain', control: 'Decon' }, label: Object.fromEntries(HAZMAT_BENCHMARKS.map(([k, l]) => [k, l])) },
};
export const boardKind = (inc) => (isMvc(inc) ? 'mvc' : isHazmat(inc) ? 'hazmat' : null);

export const PriorityPrompt = ({ incident, act }) => {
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
    const b = BOARDS[boardKind(incident)];
    if (!b) return;
    const keys = new Set((incident.benchmarks || []).map(x => x.key));
    if (!seen.current) { seen.current = keys; return; }
    const fresh = [...keys].filter(k => !seen.current.has(k) && b.next[k]);
    seen.current = keys;
    if (!fresh.length || incident.status !== 'active') return;
    const k = fresh[fresh.length - 1], next = b.next[k];
    if (b.order.indexOf(incident.priority_focus) >= b.order.indexOf(next)) return; // IC is already there or further along
    const line = `${b.label[k]} — move to ${next}?`;
    toast(`Chief: ${line}`, {
      id: `priority-${k}`, duration: 20000, description: `Current priority: ${incident.priority_focus || 'none set'}`,
      action: { label: `Set ${next}`, onClick: () => act('post', '/priority', { priority: next }) },
      cancel: { label: 'Not now' },
    });
    say(line);
  }, [incident, act]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};
