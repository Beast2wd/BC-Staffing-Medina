import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { pickMimeType, blobToFile } from './chiefUtils';
import { markMicGranted } from './micPermission';
import { getSharedAudioContext } from '../../utils/audioContext';

const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

// Global "Chief is talking" signal so the wake-word listener can release the microphone while he speaks.
// iOS drops the speaker to the quiet "voice call" audio route whenever the mic is open — that's why Chief
// sounded low even at full volume. Closing recognition first lets iOS switch back to full media playback.
const speakListeners = new Set();
let speakingNow = 0;
const notifySpeaking = (on) => { speakingNow = Math.max(0, speakingNow + (on ? 1 : -1)); speakListeners.forEach(cb => cb(speakingNow > 0)); };
export const onChiefSpeaking = (cb) => { speakListeners.add(cb); cb(speakingNow > 0); return () => speakListeners.delete(cb); };
// Release the wake-word mic *before* an announcement's beeps so iOS has re-routed audio by the time Chief talks.
export const holdMic = () => { notifySpeaking(true); let done = false; return () => { if (!done) { done = true; notifySpeaking(false); } }; };
// Chief voice volume (user preference, mirrored in localStorage so every hook instance picks it up instantly).
export const CHIEF_VOLUMES = { normal: 1.3, loud: 1.9, bay: 2.8 };
const volumeKey = () => { try { return localStorage.getItem('chief_voice_volume') || 'loud'; } catch { return 'loud'; } };
export const setChiefVolume = (level) => { if (CHIEF_VOLUMES[level]) { try { localStorage.setItem('chief_voice_volume', level); } catch { /* private mode */ } } };
export const getChiefVolume = () => (CHIEF_VOLUMES[volumeKey()] ? volumeKey() : 'loud');
// Spoken TTS cache (text -> mp3 bytes) so repeated lines (PAR due, nags, prompts) start instantly.
const ttsCache = new Map();
const cacheTts = (text, buf) => { if (ttsCache.size > 24) ttsCache.delete(ttsCache.keys().next().value); ttsCache.set(text, buf); };
// One shared audio engine for the whole session: a persistent <audio> element routed through gain + limiter
// (louder on tablet / phone speakers). It is unlocked by ANY tap anywhere in the app — including the tap that
// opens an incident — so Chief can talk the moment a board mounts with a PAR already due. If a line is asked
// for before the first tap, it is queued and plays on the next tap.
const engine = { audio: null, plain: null, ctx: null, gain: null, pending: null };
const player = () => {
  if (!engine.audio) { engine.audio = new Audio(); engine.audio.preload = 'auto'; }
  return engine.audio;
};
// Plain element for the fallback path: once `audio` is wired into the context it is silent whenever the context
// isn't running (iOS reports 'interrupted' after the mic was used), so the fallback must bypass the context.
const plainPlayer = () => {
  if (!engine.plain) { engine.plain = new Audio(); engine.plain.preload = 'auto'; }
  return engine.plain;
};
const chain = () => {
  if (engine.ctx) return engine;
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  try {
    const src = ctx.createMediaElementSource(player());
    const gain = ctx.createGain(); gain.gain.value = CHIEF_VOLUMES[getChiefVolume()];
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
    src.connect(gain); gain.connect(lim); lim.connect(ctx.destination);
    engine.ctx = ctx; engine.gain = gain;
  } catch { return null; }
  return engine;
};
const prime = (a) => {
  if (a.src && !a.paused) return;
  a.muted = true; a.src = SILENT_WAV;
  a.play().then(() => { a.pause(); a.muted = false; }).catch(() => { a.muted = false; });
};
const unlock = () => {
  chain()?.ctx.resume?.().then(() => { const run = engine.pending; engine.pending = null; run?.(); }).catch(() => {});
  prime(player()); prime(plainPlayer());
};
if (typeof window !== 'undefined') ['pointerdown', 'touchend', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));

// "13 minutes 7 seconds" — the way Chief reads any duration aloud.
export const sayDuration = (totalSec) => {
  const sec = Math.max(0, Math.round(totalSec || 0));
  const m = Math.floor(sec / 60), s2 = sec % 60;
  const parts = [];
  if (m) parts.push(`${m} ${m === 1 ? 'minute' : 'minutes'}`);
  if (s2 || !m) parts.push(`${s2} ${s2 === 1 ? 'second' : 'seconds'}`);
  return parts.join(' ');
};

// Mic sensitivity profiles: minimum speech threshold, noise-floor multiplier, and extra pause before auto-stop.
export const SENSITIVITY = {
  quiet:  { minThreshold: 0.008, floorMult: 2.0, pauseBonus: 0 },     // quiet office / station day room
  normal: { minThreshold: 0.012, floorMult: 2.5, pauseBonus: 0 },
  loud:   { minThreshold: 0.030, floorMult: 3.5, pauseBonus: 500 },   // apparatus bay / in the truck
};

// Mic recording + Chief talk-back playback shared by the dialog and the wake-word launcher.
export const useChiefAudio = (sensitivity = 'normal') => {
  const { api } = useAuth();
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const [speaking, setSpeaking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);          // 0..1 mic level for the meter
  const [voiceState, setVoiceState] = useState('idle'); // idle | waiting | hearing | finishing
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined';

  const stopTracks = () => { recRef.current?.stream?.getTracks().forEach(t => t.stop()); };

  // Watches the mic level and stops the recorder on its own after `silenceMs` of quiet following speech
  // (or after `graceMs` if nothing was said at all). Returns a cleanup function.
  const watchSilence = (stream, rec, { silenceMs, graceMs }) => {
    const prof = SENSITIVITY[sensitivity] || SENSITIVITY.normal;
    const ctx = getSharedAudioContext();  // never a private context: iOS mutes playback once a page has opened/closed a few
    if (!ctx) return () => {};
    ctx.resume?.().catch(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const micNode = ctx.createMediaStreamSource(stream);
    micNode.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const started = Date.now();
    let heard = false, lastVoice = 0, floor = 0.004, samples = 0;
    setVoiceState('waiting');
    const tick = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      if (samples < 4) { floor = Math.max(floor, rms); samples += 1; }   // first ~400 ms = room noise floor
      const threshold = Math.max(prof.minThreshold, floor * prof.floorMult);
      setLevel(Math.min(1, rms / 0.15));
      const now = Date.now();
      if (rms > threshold) { heard = true; lastVoice = now; setVoiceState('hearing'); }
      else if (heard) { setVoiceState(now - lastVoice > 400 ? 'finishing' : 'hearing'); }
      if ((heard && now - lastVoice > silenceMs + prof.pauseBonus) || (!heard && now - started > graceMs)) {
        if (rec.state === 'recording') rec.stop();
      }
    }, 100);
    return () => { clearInterval(tick); try { micNode.disconnect(); analyser.disconnect(); } catch { /* already gone */ } setLevel(0); setVoiceState('idle'); };
  };

  // Resolves with the recorded Blob when the speaker goes quiet, stop() is called, or maxMs elapses.
  const record = useCallback(async ({ maxMs = 30000, silenceMs = 1500, graceMs = 7000 } = {}) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    markMicGranted();
    const mimeType = pickMimeType();
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    chunksRef.current = [];
    recRef.current = rec;
    setRecording(true);
    const unwatch = watchSilence(stream, rec, { silenceMs, graceMs });
    return new Promise((resolve) => {
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => { unwatch(); stopTracks(); setRecording(false); recRef.current = null; resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })); };
      rec.start(250);
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, maxMs);
    });
  }, [sensitivity]);

  const stop = useCallback(() => { if (recRef.current?.state === 'recording') recRef.current.stop(); }, []);
  const cancelRecording = useCallback(() => { if (recRef.current) { recRef.current.onstop = () => { stopTracks(); setRecording(false); setLevel(0); setVoiceState('idle'); }; if (recRef.current.state === 'recording') recRef.current.stop(); recRef.current = null; } }, []);

  const srcNodeRef = useRef(null);
  const speakRef = useRef(null);
  const endRef = useRef(null);
  const stopSpeaking = useCallback(() => {
    [engine.audio, engine.plain].forEach(a => { if (a) { a.pause(); if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src); a.removeAttribute('src'); } });
    if (srcNodeRef.current) { try { srcNodeRef.current.onended = null; srcNodeRef.current.stop(); } catch { /* already stopped */ } srcNodeRef.current = null; }
    if (endRef.current) { const r = endRef.current; endRef.current = null; r(); }  // interrupted line still settles its promise
    setSpeaking(false);
  }, []);

  // Fetch (and cache) the spoken audio for a line without playing it — call it while the beeps play so speech starts right after.
  const fetchTts = useCallback((text) => {
    if (ttsCache.has(text)) return ttsCache.get(text);
    const p = api.post('/voice-command/speak', { text }, { responseType: 'arraybuffer' }).then(r => r.data);
    p.catch(() => ttsCache.delete(text));
    cacheTts(text, p);  // cache the in-flight promise so prefetch + speak share one request
    return p;
  }, [api]);
  const prefetch = useCallback((text) => { if (text) fetchTts(text).catch(() => {}); }, [fetchTts]);

  // Resolves when playback ends (or immediately on failure) so callers can chain "listen for confirm".
  // Plays through Web Audio with a short silent lead-in so iOS has switched off the mic route before the
  // first word (otherwise "Chief" gets clipped); falls back to the <audio> element if the context is locked.
  const speak = useCallback(async (text, { leadInMs = 450 } = {}) => {
    if (!text) return;
    stopSpeaking();
    notifySpeaking(true);
    window.dispatchEvent(new CustomEvent('chief-speak', { detail: text }));
    try {
      const bytes = await fetchTts(text);
      const b = chain();
      await b?.ctx.resume?.().catch(() => {});
      if (b && b.ctx.state !== 'running') { await new Promise(r => setTimeout(r, 250)); await b.ctx.resume?.().catch(() => {}); }  // iOS 'interrupted' after mic use
      if (b) b.gain.gain.value = CHIEF_VOLUMES[getChiefVolume()];
      setSpeaking(true);
      let played = false;
      if (b && b.ctx.state === 'running') {
        const buffer = await b.ctx.decodeAudioData(bytes.slice(0));
        played = await new Promise((resolve) => {
          const node = b.ctx.createBufferSource();
          endRef.current = () => resolve(true);
          node.buffer = buffer; node.connect(b.gain); node.onended = () => resolve(true);
          srcNodeRef.current = node;
          const t0 = b.ctx.currentTime;
          node.start(t0 + leadInMs / 1000);
          // Watchdog: if iOS interrupted the context (clock not advancing / state not running) the node is silent — bail to the plain element.
          setTimeout(() => {
            if (b.ctx.state !== 'running' || b.ctx.currentTime - t0 < 0.15) { try { node.onended = null; node.stop(); } catch { /* not started */ } resolve(false); }
          }, leadInMs + 400);
        });
        endRef.current = null; srcNodeRef.current = null;
      }
      if (!played) {
        const a = plainPlayer();
        if (!(b && b.ctx.state === 'running')) await new Promise(r => setTimeout(r, leadInMs));
        a.muted = false; a.volume = 1;
        a.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
        await new Promise((resolve) => {
          a.onended = resolve; a.onerror = resolve;
          a.play().catch(() => {
            // Locked until the first tap: queue this line so it plays on the next touch anywhere.
            engine.pending = () => speakRef.current(text, { leadInMs: 150 });
            toast.message('Tap anywhere to hear Chief', { description: 'The browser needs one tap before it can play audio.' });
            resolve();
          });
        });
      }
    } catch { /* speech is best-effort */ }
    setSpeaking(false);
    notifySpeaking(false);
  }, [fetchTts, stopSpeaking]);
  speakRef.current = speak;

  const transcribe = useCallback(async (blob) => {
    const fd = new FormData();
    fd.append('audio', blobToFile(blob));
    const { data } = await api.post('/voice-command/transcribe', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    return data.transcript || '';
  }, [api]);

  useEffect(() => () => { cancelRecording(); stopSpeaking(); }, [cancelRecording, stopSpeaking]);

  const micError = () => toast.error('Microphone access is needed for Chief. Allow the mic and try again.');

  return { supported, recording, speaking, level, voiceState, record, stop, cancelRecording, speak, prefetch, stopSpeaking, transcribe, micError };
};
