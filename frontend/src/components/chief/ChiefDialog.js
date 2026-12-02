import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { Mic, Square, Loader2, ArrowRight, Check, Pencil, RotateCcw, AlertTriangle, Volume2, VolumeX, Ear, MessageCircleQuestion, CalendarOff, Clock, Radio, Thermometer, Flame, Share2 } from 'lucide-react';
import { useChiefAudio } from './useChiefAudio';
import { executeOrder, matchVoiceAnswer, weatherWidgetLocation, classifyFollowUp, proposalFromClarification } from './chiefUtils';
import { seatText } from '../../utils/ridingPositions';

const EXAMPLES = [
  '“Hey Chief, move Castillo from Station 15 to Ladder 10, seat B, for minimum staffing.”',
  '“Hey Chief, move Lopez to Engine 20 and Smith to Medic 20.”',
  '“Hey Chief, Castillo called in sick today.” · “Put Lopez on 12-hour overtime at Station 20.”',
  '“Hey Chief, who’s short today?” · “What’s the weather?” · “How do I return someone home?”',
];
const LISTEN_SECONDS = 6;
const FOLLOW_SECONDS = 10;
const TYPE_BADGE = {
  fill_in: ['Fill-In / Detail', 'bg-teal-600'], reroute: ['Re-route', 'bg-amber-500'], return: ['Return home', 'bg-blue-500'],
  leave: ['Leave', 'bg-rose-500'], overtime: ['Overtime', 'bg-indigo-500'],
};

const OrderCard = ({ o, result }) => {
  const tactical = o.type?.startsWith('tactical_');
  const share = o.type === 'ics_share';
  const [label, color] = tactical ? ['Fireground', 'bg-red-600'] : share ? ['ICS Form', 'bg-sky-600'] : (TYPE_BADGE[o.type] || ['Order', 'bg-muted']);
  const Icon = tactical ? Flame : share ? Share2 : o.type === 'leave' ? CalendarOff : o.type === 'overtime' ? Clock : ArrowRight;
  const summaryOnly = tactical || share || o.type === 'leave' || o.type === 'overtime';
  return (
    <div className={`rounded-md border p-3 space-y-1.5 ${result?.error ? 'border-red-500/50 bg-red-500/5' : result ? 'border-green-500/50 bg-green-500/5' : tactical ? 'border-red-500/40 bg-red-500/5' : 'border-teal-500/40 bg-teal-500/5'}`} data-testid="chief-order-card">
      <div className="flex items-center justify-between gap-2">
        <Badge className={color}>{label}</Badge>
        <div className="flex items-center gap-1.5">
          {!summaryOnly && o.type !== 'return' && <Badge variant="outline">{o.in_battalion ? 'In battalion' : 'Out of battalion'}</Badge>}
          {!tactical && !share && <Badge variant="outline">{o.date}</Badge>}
        </div>
      </div>
      {summaryOnly ? (
        <div className="flex items-center gap-2"><Icon className={`h-4 w-4 shrink-0 ${tactical ? 'text-red-500' : 'text-muted-foreground'}`} /><p className="font-medium text-sm">{o.summary}</p></div>
      ) : (
        <div className="flex items-center gap-3">
          <div className="flex-1"><p className="font-medium">{o.rank} {o.personnel_name}</p><p className="text-xs text-muted-foreground">from {o.from_label}</p></div>
          <ArrowRight className="h-5 w-5 text-muted-foreground" />
          <div className="flex-1 text-right"><p className="font-medium">{o.to_label}</p><p className="text-xs text-muted-foreground">{o.apparatus_name ? `${o.apparatus_name}${o.position ? ' · ' + seatText(o.position) : ''}` : o.type === 'return' ? 'Home station' : 'Unassigned (seat later)'}</p></div>
        </div>
      )}
      {!summaryOnly && o.type !== 'return' && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Reason: <span className="text-foreground">{o.reason}</span></span>
          <span>Duration: <span className="text-foreground">{o.duration === 'tour' ? 'Whole tour' : 'This shift'}</span></span>
        </div>
      )}
      {o.notes && <p className="text-xs text-muted-foreground">Notes: <span className="text-foreground">{o.notes}</span></p>}
      {result?.error && <p className="text-xs text-red-500" data-testid="chief-order-error">{result.error}</p>}
      {result && !result.error && <p className="text-xs text-green-600 dark:text-green-400">Recorded{result.warning ? ` — ${result.warning}` : ''}</p>}
      {result?.announce && <p className="text-xs text-amber-300" data-testid="chief-order-announce">{result.announce}</p>}
    </div>
  );
};

// Shared Chief flow. Props: open, onOpenChange, date, page, onExecuted(), onEditOrder?(order) (single staffing move → prefilled popup), autoStart
export const ChiefDialog = ({ open, onOpenChange, date, page, onExecuted, onEditOrder, autoStart = false, initialCommand = '' }) => {
  const { api } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [talksBack, setTalksBackState] = useState(false);
  const talksBackRef = useRef(false);
  const setTalksBack = (v) => { talksBackRef.current = v; setTalksBackState(v); };
  const [sensitivity, setSensitivity] = useState('normal');
  const audio = useChiefAudio(sensitivity);
  const [phase, setPhase] = useState('idle'); // idle | recording | processing | review | listening | followup | saving | done
  const [followMode, setFollowMode] = useState('next'); // clarify | next
  const [result, setResult] = useState(null);
  const [results, setResults] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [listenLeft, setListenLeft] = useState(0);
  const [heard, setHeard] = useState('');
  const timerRef = useRef(null);
  const aliveRef = useRef(true);
  const phaseRef = useRef('idle');
  const setPhaseSafe = (p) => { phaseRef.current = p; setPhase(p); };

  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; clearInterval(timerRef.current); }; }, []);
  useEffect(() => {
    if (!open) return;
    reset();
    api.get('/users/me/preferences').then(r => { setTalksBack(!!r.data.chief_talks_back); setSensitivity(r.data.chief_mic_sensitivity || 'normal'); }).catch(() => setTalksBack(false))
      .finally(() => { if (!aliveRef.current) return; if (initialCommand) submit(null, initialCommand); else if (autoStart) startRecording(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reset = () => { clearInterval(timerRef.current); audio.cancelRecording(); audio.stopSpeaking(); setSeconds(0); setListenLeft(0); setHeard(''); setResult(null); setResults(null); setPhaseSafe('idle'); };
  const close = () => { reset(); onOpenChange(false); };

  const startRecording = async () => {
    if (!audio.supported) return;
    try {
      setResult(null); setResults(null); setSeconds(0); setPhaseSafe('recording');
      timerRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
      const blob = await audio.record({ maxMs: 30000, silenceMs: 1500, graceMs: 7000 });
      clearInterval(timerRef.current);
      if (phaseRef.current === 'recording') await submit(blob);
    } catch { clearInterval(timerRef.current); audio.micError(); setPhaseSafe('idle'); }
  };

  const submit = async (blob, transcript = null) => {
    setPhaseSafe('processing');
    try {
      const fd = new FormData();
      fd.append('date', date);
      fd.append('page', page || '');
      if ((page || '').startsWith('/command/tactical')) { const iid = new URLSearchParams(window.location.search).get('id'); if (iid) fd.append('incident_id', iid); }
      if ((page || '').startsWith('/personnel/my-ics-forms')) { const doc = new URLSearchParams(window.location.search).get('doc'); if (doc) fd.append('form_id', doc); } // "share this form …"
      const loc = weatherWidgetLocation();
      if (loc) { fd.append('latitude', loc.latitude); fd.append('longitude', loc.longitude); }
      if (transcript) fd.append('transcript', transcript);
      else fd.append('audio', new File([blob], blob.type.includes('mp4') ? 'chief.m4a' : 'chief.webm', { type: blob.type }));
      const { data } = await api.post('/voice-command/parse', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (!aliveRef.current) return;
      if (classifyFollowUp(data.transcript) === 'close') { if (talksBackRef.current) audio.speak('Closing out.'); close(); return; }
      setResult(data); setPhaseSafe('review');
      if (data.orders?.length && data.orders.every(o => o.type === 'tactical_irpg' || o.type === 'tactical_ics')) { confirm(data); return; } // read-only lookup: no confirmation needed
      if (data.intent === 'report') { openReport(data); return; }
      // Answers are always read aloud (hands-free); order read-back follows the Talks Back setting
      if (data.intent === 'question' || talksBackRef.current) await audio.speak(data.spoken);
      if (!aliveRef.current || phaseRef.current !== 'review') return;
      if (data.orders?.length) listenForAnswer(data);
      else listenFollowUp(data.intent === 'unknown' ? 'clarify' : 'next', data); // hands-free: keep the mic open for the next order
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Chief could not process that. Try again.');
      setPhaseSafe('idle');
    }
  };
  const dailyBrief = () => submit(null, 'Chief, give me the daily briefing.');

  // Report requests: say what we're doing, then hand off to the Reports page (URL-driven; it auto-generates, reads the summary, prints/exports)
  const openReport = (data) => {
    const r = data.report || {};
    const current = new URLSearchParams(location.search);
    const params = new URLSearchParams();
    const type = r.type || (location.pathname === '/reports' ? current.get('type') : null) || 'daily';
    params.set('type', type);
    if (r.start_date) params.set('start', r.start_date); else if (current.get('start')) params.set('start', current.get('start'));
    if (r.end_date) params.set('end', r.end_date); else if (current.get('end')) params.set('end', current.get('end'));
    params.set('auto', '1'); params.set('say', '1');
    if (r.action && r.action !== 'show') params.set('action', r.action);
    params.set('v', String(Date.now()));
    audio.speak(data.spoken);
    navigate(`/reports?${params.toString()}`);
    onOpenChange(false);
    setTimeout(reset, 300);
  };

  // Voice confirm: after the card is shown (and read back), listen briefly for confirm / cancel / edit.
  const listenForAnswer = async (data) => {
    setPhaseSafe('listening'); setHeard(''); setListenLeft(LISTEN_SECONDS);
    timerRef.current = setInterval(() => setListenLeft(s => Math.max(0, s - 1)), 1000);
    try {
      const blob = await audio.record({ maxMs: LISTEN_SECONDS * 1000, silenceMs: 900, graceMs: LISTEN_SECONDS * 1000 });
      clearInterval(timerRef.current);
      if (!aliveRef.current || phaseRef.current !== 'listening') return;
      let text = '';
      if (blob.size > 500) { try { text = await audio.transcribe(blob); } catch { text = ''; } }
      if (!aliveRef.current || phaseRef.current !== 'listening') return;
      setHeard(text);
      const answer = matchVoiceAnswer(text);
      if (answer === 'confirm') { confirm(data, true); return; }
      if (answer === 'cancel') { cancel(data, true); return; }
      if (answer === 'edit' && onEditOrder && data.orders.length === 1 && ['fill_in', 'reroute', 'return'].includes(data.orders[0].type)) { edit(data); return; }
      setPhaseSafe('review');
      if (text) toast.message(`Heard “${text}” — tap Confirm or Cancel.`);
    } catch { clearInterval(timerRef.current); if (aliveRef.current) setPhaseSafe('review'); }
  };

  const logOutcome = (data, outcome, res, byVoice = false) =>
    api.post(`/voice-command/log/${data.log_id}/outcome`, { outcome, results: res, confirmed_by_voice: byVoice }).catch(() => {});

  // Hands-free follow-up. 'clarify' = Chief asked a question / didn't catch it; 'next' = an order was recorded or a question answered.
  // Say the next order, "confirm" (accept Chief's suggestion), "try again" (reopen mic) or "close out" (dismiss).
  const listenFollowUp = async (mode, data = result) => {
    if (!audio.supported || !aliveRef.current) return;
    const fallback = mode === 'next' && data?.orders?.length ? 'done' : 'review';
    setFollowMode(mode); setPhaseSafe('followup'); setHeard(''); setListenLeft(FOLLOW_SECONDS);
    timerRef.current = setInterval(() => setListenLeft(s => Math.max(0, s - 1)), 1000);
    try {
      const blob = await audio.record({ maxMs: 25000, silenceMs: 1200, graceMs: FOLLOW_SECONDS * 1000 });
      clearInterval(timerRef.current);
      if (!aliveRef.current || phaseRef.current !== 'followup') return;
      let text = '';
      if (blob.size > 500) { try { text = await audio.transcribe(blob); } catch { text = ''; } }
      if (!aliveRef.current || phaseRef.current !== 'followup') return;
      const kind = classifyFollowUp(text);
      if (!kind) { setPhaseSafe(fallback); return; }
      setHeard(text);
      if (kind === 'close') { if (talksBackRef.current) audio.speak('Closing out.'); close(); return; }
      if (kind === 'retry') { startRecording(); return; }
      if (kind === 'confirm') {
        const proposal = mode === 'clarify' ? proposalFromClarification(data?.clarification) : null;
        if (proposal) { submit(null, `Yes. ${proposal}.`); return; }
        if (mode === 'next') { setPhaseSafe(fallback); return; }
        startRecording(); return;
      }
      submit(null, text);
    } catch { clearInterval(timerRef.current); if (aliveRef.current) setPhaseSafe(fallback); }
  };

  const confirm = async (data = result, byVoice = false) => {
    audio.cancelRecording(); audio.stopSpeaking(); clearInterval(timerRef.current);
    setPhaseSafe('saving');
    const res = [];
    for (const o of data.orders) {
      try { res.push({ summary: o.summary, ...(await executeOrder(api, o)) }); }
      catch (e) { res.push({ summary: o.summary, error: e.response?.data?.detail || 'Failed' }); }
    }
    const failed = res.filter(r => r.error).length;
    setResults(res);
    await logOutcome(data, failed === 0 ? 'confirmed' : failed === res.length ? 'failed' : 'partial', res, byVoice);
    if (res.length && res.every(r => r.lookup)) { if (talksBackRef.current) audio.speak(res[0].summary.replace(/^Open/, 'Opening')); const go = res.find(r => r.navigate_to && !r.error); if (go) navigate(go.navigate_to); close(); return; } // IRPG / ICS lookup: get out of the way
    if (failed === 0) toast.success(res.length === 1 ? res[0].summary : `${res.length} orders recorded`);
    else toast.error(`${failed} of ${res.length} orders could not be recorded`);
    res.filter(r => r.warning).forEach(r => toast.warning(r.warning, { duration: 8000, icon: <AlertTriangle className="h-4 w-4" /> }));
    onExecuted?.();
    const go = res.find(r => r.navigate_to && !r.error);
    if (go) { const target = go.navigate_to + (go.open ? `&open=${go.open}` : ''); if (!window.location.pathname.startsWith('/command/tactical') || go.open || !window.location.search.includes(go.record_id)) navigate(target); }
    const announce = res.filter(r => r.announce && !r.error).map(r => r.announce).join(' ');
    if (announce) await audio.speak(announce + (talksBackRef.current ? '' : ' Next order, or say close out.'));
    if (!aliveRef.current || phaseRef.current !== 'saving') return;
    if (talksBackRef.current) await audio.speak(failed === 0 ? 'Order recorded — next order, or say close out.' : `${failed} order${failed > 1 ? 's' : ''} could not be recorded. Check the card.`);
    if (!aliveRef.current || phaseRef.current !== 'saving') return;
    setPhaseSafe('done');
    listenFollowUp('next', data);
  };

  const cancel = (data = result, byVoice = false) => { logOutcome(data, 'cancelled', [], byVoice); if (talksBackRef.current && byVoice) audio.speak('Cancelled.'); reset(); };
  const edit = (data = result) => { logOutcome(data, 'edited', []); onEditOrder(data.orders[0]); close(); };

  const canEdit = result?.orders?.length === 1 && onEditOrder && ['fill_in', 'reroute', 'return'].includes(result.orders[0].type);
  const stopListeningToReview = () => { audio.cancelRecording(); clearInterval(timerRef.current); setPhaseSafe('review'); };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); else onOpenChange(true); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto" data-testid="chief-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase flex items-center gap-2"><Volume2 className="h-5 w-5 text-teal-500" /> Chief<sup className="text-[10px] font-normal normal-case ml-0.5">™</sup></DialogTitle>
          {(page || '').startsWith('/command/tactical') && new URLSearchParams(window.location.search).get('id') ? (
            <DialogDescription data-testid="chief-fireground-mode"><span className="font-semibold text-red-400">Fireground mode</span> — orders apply to this incident only: “assign Engine 10 to fire attack”, “run a PAR”, “water on the fire”, “go defensive”, “mayday Engine 15”, “Engine 11 assume command”, “open ICS 214”, “cancel weather checks”, “cancel PAR checks”, “tap out”, “terminate command”. Nothing happens until you confirm. Say “close out” to dismiss.</DialogDescription>
          ) : (
            <DialogDescription>Say “Hey Chief…” on any page, or tap the Chief button. Say who, where, and why — or ask a staffing question. {(page || '').startsWith('/personnel/my-ics-forms') && window.location.search.includes('doc=') ? 'With this form open you can also say “share this form to the Main Street MVC”. ' : ''}Chief stops listening when you pause. Nothing is recorded until you confirm (say “confirm” or tap).</DialogDescription>
          )}
        </DialogHeader>

        {!audio.supported && <p className="text-sm text-red-500" data-testid="chief-unsupported">This browser can't record audio. Use Safari on iPad or Chrome/Edge on desktop.</p>}

        {(phase === 'idle' || phase === 'recording' || phase === 'processing') && (
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="relative h-28 w-28 flex items-center justify-center">
              {phase === 'recording' && (
                <span aria-hidden className="absolute inset-0 rounded-full bg-red-500/30 transition-transform duration-100" style={{ transform: `scale(${0.85 + audio.level * 0.45})` }} data-testid="chief-level-ring" />
              )}
              <button type="button" disabled={!audio.supported || phase === 'processing'} onClick={phase === 'recording' ? audio.stop : startRecording}
                className={`relative h-24 w-24 rounded-full flex items-center justify-center text-white transition-colors ${phase === 'recording' ? (audio.voiceState === 'finishing' ? 'bg-amber-500' : 'bg-red-600') : 'bg-teal-600 hover:bg-teal-500'} disabled:opacity-50`}
                data-testid="chief-record-btn">
                {phase === 'processing' ? <Loader2 className="h-9 w-9 animate-spin" /> : phase === 'recording' ? <Square className="h-8 w-8" /> : <Mic className="h-9 w-9" />}
              </button>
            </div>
            <p className="text-sm font-medium text-center" data-testid="chief-status">
              {phase === 'recording'
                ? (audio.voiceState === 'finishing' ? 'Finishing…' : audio.voiceState === 'hearing' ? `Listening… ${seconds}s — pause when you're done` : `Go ahead… ${seconds}s`)
                : phase === 'processing' ? 'Working on it…' : 'Tap once and give the order — Chief stops when you pause'}
            </p>
            {phase === 'recording' && <p className="text-xs text-muted-foreground -mt-2">Tap the button to end early.</p>}
            {phase === 'idle' && (
              <>
                <Button variant="outline" size="sm" onClick={dailyBrief} className="gap-2 border-teal-500/50 text-teal-600 dark:text-teal-400" data-testid="chief-daily-brief-btn">
                  <Radio className="h-4 w-4" /> Daily briefing
                </Button>
                <ul className="text-xs text-muted-foreground space-y-1 w-full">{EXAMPLES.map(e => <li key={e}>{e}</li>)}</ul>
              </>
            )}
          </div>
        )}

        {['review', 'listening', 'followup', 'saving', 'done'].includes(phase) && result && (
          <div className="space-y-3">
            <div className="flex items-start gap-2">
              <div className="flex-1 rounded-md bg-muted/40 p-3 text-sm italic" data-testid="chief-transcript">“{result.transcript || '…'}”</div>
              <button type="button" onClick={() => (audio.speaking ? audio.stopSpeaking() : audio.speak(result.spoken))}
                className={`h-9 w-9 shrink-0 rounded-md border flex items-center justify-center transition-colors ${audio.speaking ? 'border-teal-500 bg-teal-500/15 text-teal-500' : 'text-muted-foreground hover:bg-muted/40'}`}
                title={audio.speaking ? 'Stop' : talksBack ? 'Read it again' : 'Read aloud (turn on “Chief Talks Back” in Settings to hear this automatically)'} data-testid="chief-speak-btn">
                {audio.speaking ? <Square className="h-4 w-4" /> : talksBack ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            </div>

            {result.heat_safety && (
              <div className={`rounded-md border p-3 flex gap-2 text-sm ${['danger', 'extreme'].includes(result.heat_safety.level) ? 'border-red-500/60 bg-red-500/10' : 'border-orange-500/60 bg-orange-500/10'}`} data-testid="chief-heat-safety">
                <Thermometer className={`h-4 w-4 mt-0.5 shrink-0 ${['danger', 'extreme'].includes(result.heat_safety.level) ? 'text-red-500' : 'text-orange-500'}`} />
                <div>
                  <p className="font-heading uppercase tracking-wide text-xs">Heat Safety — {result.heat_safety.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {result.heat_safety.feels_like != null && <>Feels like {result.heat_safety.feels_like}° in {result.heat_safety.place}</>}
                    {result.heat_safety.forecast_high != null && <> · Forecast high {result.heat_safety.forecast_high}°{result.heat_safety.forecast_label ? ` (${result.heat_safety.forecast_label})` : ''}</>}
                  </p>
                </div>
              </div>
            )}

            {result.intent === 'question' && (
              <div className="rounded-md border border-sky-500/40 bg-sky-500/5 p-3 flex gap-2 text-sm" data-testid="chief-answer">
                <MessageCircleQuestion className="h-4 w-4 mt-0.5 text-sky-500 shrink-0" /><span>{result.answer}</span>
              </div>
            )}

            {result.orders?.length > 0 && (
              <div className="space-y-2" data-testid="chief-proposal">
                {result.orders.length > 1 && <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{result.orders.length} orders</p>}
                {result.orders.map((o, i) => <OrderCard key={i} o={o} result={results?.[i]} />)}
              </div>
            )}

            {result.intent === 'unknown' && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm" data-testid="chief-clarification">
                <AlertTriangle className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" /><span>{result.clarification || result.error || "I couldn't work out that order."}</span>
              </div>
            )}

            {phase === 'listening' && (
              <button type="button" onClick={stopListeningToReview} className="w-full flex items-center justify-center gap-2 rounded-md border border-teal-500/50 bg-teal-500/10 p-2 text-sm text-teal-600 dark:text-teal-400" data-testid="chief-listening">
                <Ear className="h-4 w-4 animate-pulse" /> Listening for “confirm” or “cancel”… {listenLeft}s <span className="text-xs text-muted-foreground">(stops when you pause · tap to skip)</span>
              </button>
            )}
            {phase === 'followup' && (
              <button type="button" onClick={() => { audio.cancelRecording(); clearInterval(timerRef.current); setPhaseSafe(followMode === 'next' && result.orders?.length ? 'done' : 'review'); }} className="w-full flex items-center justify-center gap-2 rounded-md border border-teal-500/50 bg-teal-500/10 p-2 text-sm text-teal-600 dark:text-teal-400" data-testid="chief-followup-listening">
                <Ear className="h-4 w-4 animate-pulse" /> {followMode === 'clarify' ? 'Listening — say the order again, “confirm”, or “close out”…' : 'Listening for your next order — or say “close out”…'} {listenLeft}s <span className="text-xs text-muted-foreground">(tap to stop)</span>
              </button>
            )}
            {heard && (phase === 'review' || phase === 'done') && <p className="text-xs text-muted-foreground" data-testid="chief-heard">Heard: “{heard}”</p>}

            {result.orders?.length > 0 && phase !== 'done' && phase !== 'followup' && (
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => confirm()} disabled={phase === 'saving'} className="col-span-2" data-testid="chief-confirm-btn">
                  {phase === 'saving' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Check className="h-4 w-4 mr-2" />} Confirm & record{result.orders.length > 1 ? ` (${result.orders.length})` : ''}
                </Button>
                {canEdit && <Button variant="outline" onClick={() => edit()} disabled={phase === 'saving'} data-testid="chief-edit-btn"><Pencil className="h-4 w-4 mr-2" /> Edit details</Button>}
                <Button variant="ghost" onClick={() => cancel()} disabled={phase === 'saving'} className={canEdit ? '' : 'col-span-2'} data-testid="chief-cancel-btn"><RotateCcw className="h-4 w-4 mr-2" /> Cancel</Button>
              </div>
            )}
            {(phase === 'done' || phase === 'followup' || !result.orders?.length) && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => { reset(); startRecording(); }} data-testid="chief-retry-btn"><Mic className="h-4 w-4 mr-2" /> {result.orders?.length ? 'New order' : 'Try again'}</Button>
                <Button variant="ghost" onClick={close} data-testid="chief-close-btn">Close</Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
