import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { Mic, Square, Loader2, ArrowRight, Check, Pencil, RotateCcw, AlertTriangle, Volume2, VolumeX } from 'lucide-react';
import { tourRangeFrom } from '../../utils/tourUtils';

const EXAMPLES = [
  '“Chief, move Castillo from Station 15 to Ladder 10, seat B, for minimum staffing.”',
  '“Chief, detail Lopez to Station 20 for the whole tour, covering a vacancy.”',
  '“Chief, return Castillo home.”',
];

// Voice-ordered personnel moves. Always confirms before anything is recorded.
export const ChiefVoiceButton = ({ date, onConfirm, onEdit }) => {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | recording | processing | review | saving
  const [result, setResult] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [talksBack, setTalksBack] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const audioRef = useRef(null);
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined';

  const stopTracks = () => { recRef.current?.stream?.getTracks().forEach(t => t.stop()); };
  const stopSpeaking = () => { if (audioRef.current) { audioRef.current.pause(); URL.revokeObjectURL(audioRef.current.src); audioRef.current = null; } setSpeaking(false); };
  const reset = () => { clearInterval(timerRef.current); stopSpeaking(); setSeconds(0); setResult(null); setPhase('idle'); };
  useEffect(() => () => { clearInterval(timerRef.current); stopTracks(); stopSpeaking(); }, []);
  useEffect(() => { if (open) api.get('/users/me/preferences').then(r => setTalksBack(!!r.data.chief_talks_back)).catch(() => setTalksBack(false)); }, [open, api]);

  // Chief talks back: read the proposal (or the clarification) aloud when the user enabled it in Settings
  const speak = async (text) => {
    if (!text) return;
    stopSpeaking();
    try {
      const { data } = await api.post('/voice-command/speak', { text }, { responseType: 'blob' });
      const audio = new Audio(URL.createObjectURL(data));
      audioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      setSpeaking(true);
      await audio.play();
    } catch { setSpeaking(false); }
  };
  const spokenText = (r) => r?.proposal?.spoken || r?.clarification || r?.error || '';

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => { stopTracks(); submit(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })); };
      recRef.current = rec;
      rec.start(250);
      setResult(null); setSeconds(0); setPhase('recording');
      timerRef.current = setInterval(() => setSeconds(s => { if (s >= 29) { stopRecording(); } return s + 1; }), 1000);
    } catch (e) {
      toast.error('Microphone access is needed for Chief. Allow the mic and try again.');
    }
  };
  const stopRecording = () => { clearInterval(timerRef.current); if (recRef.current?.state === 'recording') recRef.current.stop(); };

  const submit = async (blob) => {
    setPhase('processing');
    try {
      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('webm') ? 'webm' : 'wav';
      const fd = new FormData();
      fd.append('date', date);
      fd.append('audio', new File([blob], `chief.${ext}`, { type: blob.type }));
      const { data } = await api.post('/voice-command/parse', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setResult(data); setPhase('review');
      if (talksBack) speak(spokenText(data));
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Chief could not process that. Try again.');
      setPhase('idle');
    }
  };

  const confirm = async () => {
    stopSpeaking();
    setPhase('saving');
    try { await onConfirm(result.proposal); setOpen(false); reset(); }
    catch { setPhase('review'); }
  };
  const edit = () => { onEdit(result.proposal); setOpen(false); reset(); };

  const p = result?.proposal;
  const tour = tourRangeFrom(date);

  return (
    <>
      <Button variant="outline" onClick={() => { setOpen(true); reset(); }} className="gap-2 border-teal-500/60 text-teal-600 dark:text-teal-400 hover:bg-teal-500/10" data-testid="chief-voice-btn">
        <Mic className="h-4 w-4" /> Chief
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!o) { stopRecording(); stopTracks(); reset(); } setOpen(o); }}>
        <DialogContent className="max-w-md" data-testid="chief-dialog">
          <DialogHeader>
            <DialogTitle className="font-heading uppercase flex items-center gap-2"><Volume2 className="h-5 w-5 text-teal-500" /> Chief — voice orders</DialogTitle>
            <DialogDescription>Say who, where, and why. Nothing is recorded until you confirm.</DialogDescription>
          </DialogHeader>

          {!supported && <p className="text-sm text-red-500" data-testid="chief-unsupported">This browser can't record audio. Use Safari on iPad or Chrome/Edge on desktop.</p>}

          {(phase === 'idle' || phase === 'recording' || phase === 'processing') && (
            <div className="flex flex-col items-center gap-4 py-2">
              <button
                type="button"
                disabled={!supported || phase === 'processing'}
                onClick={phase === 'recording' ? stopRecording : startRecording}
                className={`relative h-24 w-24 rounded-full flex items-center justify-center text-white transition-colors ${phase === 'recording' ? 'bg-red-600 animate-pulse' : 'bg-teal-600 hover:bg-teal-500'} disabled:opacity-50`}
                data-testid="chief-record-btn"
              >
                {phase === 'processing' ? <Loader2 className="h-9 w-9 animate-spin" /> : phase === 'recording' ? <Square className="h-8 w-8" /> : <Mic className="h-9 w-9" />}
              </button>
              <p className="text-sm font-medium" data-testid="chief-status">
                {phase === 'recording' ? `Listening… ${seconds}s — tap to finish` : phase === 'processing' ? 'Working on it…' : 'Tap, give the order, tap again'}
              </p>
              {phase === 'idle' && (
                <ul className="text-xs text-muted-foreground space-y-1 w-full">
                  {EXAMPLES.map(e => <li key={e}>{e}</li>)}
                </ul>
              )}
            </div>
          )}

          {(phase === 'review' || phase === 'saving') && result && (
            <div className="space-y-3">
              <div className="flex items-start gap-2">
                <div className="flex-1 rounded-md bg-muted/40 p-3 text-sm italic" data-testid="chief-transcript">“{result.transcript || '…'}”</div>
                <button
                  type="button"
                  onClick={() => (speaking ? stopSpeaking() : speak(spokenText(result)))}
                  className={`h-9 w-9 shrink-0 rounded-md border flex items-center justify-center transition-colors ${speaking ? 'border-teal-500 bg-teal-500/15 text-teal-500' : 'text-muted-foreground hover:bg-muted/40'}`}
                  title={speaking ? 'Stop' : talksBack ? 'Read it again' : 'Read aloud (turn on “Chief Talks Back” in Settings to hear this automatically)'}
                  data-testid="chief-speak-btn"
                >
                  {speaking ? <Square className="h-4 w-4" /> : talksBack ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
              </div>
              {p ? (
                <>
                  <div className="rounded-md border border-teal-500/40 bg-teal-500/5 p-3 space-y-2" data-testid="chief-proposal">
                    <div className="flex items-center justify-between">
                      <Badge className={p.action === 'return' ? 'bg-blue-500' : p.action === 'reroute' ? 'bg-amber-500' : 'bg-teal-600'}>{p.action === 'return' ? 'Return home' : p.action === 'reroute' ? 'Re-route' : 'Fill-In / Detail'}</Badge>
                      {p.action !== 'return' && <Badge variant="outline">{p.in_battalion ? 'In battalion' : 'Out of battalion'}</Badge>}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex-1"><p className="font-medium">{p.rank} {p.personnel_name}</p><p className="text-xs text-muted-foreground">from {p.from_label}</p></div>
                      <ArrowRight className="h-5 w-5 text-muted-foreground" />
                      <div className="flex-1 text-right"><p className="font-medium">{p.to_label}</p><p className="text-xs text-muted-foreground">{p.apparatus_name ? `${p.apparatus_name}${p.position ? ' · Seat ' + p.position : ''}` : p.action === 'return' ? 'Home station' : 'Unassigned (seat later)'}</p></div>
                    </div>
                    {p.action !== 'return' && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Reason: <span className="text-foreground">{p.reason}</span></span>
                        <span>Duration: <span className="text-foreground">{p.duration === 'tour' ? `Whole tour (through ${tour.end})` : 'This shift'}</span></span>
                      </div>
                    )}
                    {p.notes && <p className="text-xs text-muted-foreground">Notes: <span className="text-foreground">{p.notes}</span></p>}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={confirm} disabled={phase === 'saving'} className="col-span-2" data-testid="chief-confirm-btn">
                      {phase === 'saving' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Check className="h-4 w-4 mr-2" />} Confirm & record
                    </Button>
                    <Button variant="outline" onClick={edit} data-testid="chief-edit-btn"><Pencil className="h-4 w-4 mr-2" /> Edit details</Button>
                    <Button variant="ghost" onClick={reset} data-testid="chief-retry-btn"><RotateCcw className="h-4 w-4 mr-2" /> Try again</Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm" data-testid="chief-clarification">
                    <AlertTriangle className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />
                    <span>{result.clarification || result.error || "I couldn't work out that order."}</span>
                  </div>
                  <Button variant="outline" onClick={reset} className="w-full" data-testid="chief-retry-btn"><RotateCcw className="h-4 w-4 mr-2" /> Try again</Button>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
