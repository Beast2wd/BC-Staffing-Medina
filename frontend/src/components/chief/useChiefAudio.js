import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { pickMimeType, blobToFile } from './chiefUtils';
import { markMicGranted } from './micPermission';

const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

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
  const audioRef = useRef(null);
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
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return () => {};
    const ctx = new Ctx();
    ctx.resume?.().catch(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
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
    return () => { clearInterval(tick); ctx.close().catch(() => {}); setLevel(0); setVoiceState('idle'); };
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

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) { audioRef.current.pause(); if (audioRef.current.src.startsWith('blob:')) URL.revokeObjectURL(audioRef.current.src); audioRef.current.removeAttribute('src'); }
    setSpeaking(false);
  }, []);

  // One persistent <audio> element, unlocked on the first tap/click so Safari/Chrome let Chief talk after a
  // voice-only launch (autoplay rules). The same element is then reused for every spoken reply.
  const player = () => {
    if (!audioRef.current) { audioRef.current = new Audio(); audioRef.current.preload = 'auto'; }
    return audioRef.current;
  };
  useEffect(() => {
    const unlock = () => {
      const a = player();
      if (a.src && !a.paused) return;
      a.muted = true; a.src = SILENT_WAV;
      a.play().then(() => { a.pause(); a.muted = false; }).catch(() => { a.muted = false; });
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // Resolves when playback ends (or immediately on failure) so callers can chain "listen for confirm".
  const speak = useCallback(async (text) => {
    if (!text) return;
    stopSpeaking();
    try {
      const { data } = await api.post('/voice-command/speak', { text }, { responseType: 'blob' });
      const a = player();
      a.muted = false;
      a.src = URL.createObjectURL(data);
      setSpeaking(true);
      await new Promise((resolve) => {
        a.onended = resolve; a.onerror = resolve;
        a.play().catch(() => { toast.message('Tap the speaker icon to hear Chief', { description: 'The browser needs one tap before it can play audio.' }); resolve(); });
      });
    } catch { /* speech is best-effort */ }
    setSpeaking(false);
  }, [api, stopSpeaking]);

  const transcribe = useCallback(async (blob) => {
    const fd = new FormData();
    fd.append('audio', blobToFile(blob));
    const { data } = await api.post('/voice-command/transcribe', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    return data.transcript || '';
  }, [api]);

  useEffect(() => () => { cancelRecording(); stopSpeaking(); }, [cancelRecording, stopSpeaking]);

  const micError = () => toast.error('Microphone access is needed for Chief. Allow the mic and try again.');

  return { supported, recording, speaking, level, voiceState, record, stop, cancelRecording, speak, stopSpeaking, transcribe, micError };
};
