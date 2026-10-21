import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Mic } from 'lucide-react';
import { useChiefAudio } from '../chief/useChiefAudio';
import { classifyFollowUp } from '../chief/chiefUtils';
import { queryMicPermission } from '../chief/micPermission';
import { useAuth } from '../../context/AuthContext';
import { MVC_BENCHMARKS, HAZMAT_BENCHMARKS, isMvc, isHazmat } from './BenchmarksBar';

// After a benchmark is stamped on an MVC or Hazmat board, Chief™ suggests the next operational priority ("Stabilized — move to Patient Access?").
// The IC can tap "Set …" or, when Chief talks back and the mic is already allowed, just answer "yes" / "no".
const BOARDS = {
  mvc: { order: ['Scene Safety', 'Hazard Control', 'Stabilization', 'Patient Access', 'Disentanglement', 'Patient Care', 'Transport'], next: { sizeup: 'Hazard Control', stabilized: 'Patient Access', access: 'Disentanglement', disentangle: 'Patient Care', extricated: 'Transport' }, label: Object.fromEntries(MVC_BENCHMARKS.map(([k, l]) => [k, l])) },
  hazmat: { order: ['Isolate', 'Identify', 'Protect', 'Contain', 'Decon'], next: { isolate: 'Identify', identify: 'Protect', assess: 'Protect', ppe: 'Contain', notify: 'Contain', control: 'Decon' }, label: Object.fromEntries(HAZMAT_BENCHMARKS.map(([k, l]) => [k, l])) },
};
export const boardKind = (inc) => (isMvc(inc) ? 'mvc' : isHazmat(inc) ? 'hazmat' : null);

export const PriorityPrompt = ({ incident, act }) => {
  const { api } = useAuth();
  const audio = useChiefAudio();
  const seen = useRef(null); // benchmark keys already on the board when we first looked
  const talks = useRef(false);
  const busy = useRef(false);
  const [listening, setListening] = useState(null); // text of the prompt we are listening for
  useEffect(() => { api.get('/users/me/preferences').then(r => { talks.current = !!r.data.chief_talks_back; }).catch(() => {}); }, [api]);

  // Speak the suggestion, then listen ~6 s for "yes" / "no". Only when Chief talks back and the mic was already granted (no surprise permission prompts).
  const askByVoice = async (line, next, k) => {
    if (!talks.current || !audio.supported || busy.current) return;
    const perm = await queryMicPermission().catch(() => ({ state: 'unknown' }));
    if (perm.state !== 'granted') return;
    busy.current = true;
    try {
      await audio.speak(line);
      setListening(next);
      const blob = await audio.record({ maxMs: 7000, silenceMs: 1200, graceMs: 5000 });
      setListening(null);
      if (!blob || blob.size < 800) return;
      const text = await audio.transcribe(blob);
      const kind = classifyFollowUp(text);
      if (kind === 'confirm' || /\b(set it|move|go to|make it)\b/i.test(text)) {
        toast.dismiss(`priority-${k}`);
        if (await act('post', '/priority', { priority: next })) audio.speak(`${next}.`);
      } else if (kind === 'retry' || /\b(no|not now|hold|stay|negative)\b/i.test(text)) {
        toast.dismiss(`priority-${k}`);
        audio.speak('Holding.');
      }
    } catch { /* voice answer is best-effort; the toast buttons still work */ }
    finally { busy.current = false; setListening(null); }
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
      id: `priority-${k}`, duration: 20000, description: `Current priority: ${incident.priority_focus || 'none set'}${talks.current ? ' · say "yes" or "no"' : ''}`,
      action: { label: `Set ${next}`, onClick: () => act('post', '/priority', { priority: next }) },
      cancel: { label: 'Not now' },
    });
    askByVoice(line, next, k);
  }, [incident, act]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!listening) return null;
  return (
    <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-sky-400/60 bg-zinc-900/95 px-4 py-2 text-xs text-sky-100 shadow-lg backdrop-blur" data-testid="priority-voice-listening">
      <span className="inline-flex items-center gap-2"><Mic className="h-3.5 w-3.5 animate-pulse text-sky-300" /> Chief is listening — say <b>yes</b> to set {listening}, or <b>no</b></span>
    </div>
  );
};
