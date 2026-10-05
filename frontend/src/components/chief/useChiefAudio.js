import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { pickMimeType, blobToFile } from './chiefUtils';

// Mic recording + Chief talk-back playback shared by the dialog and the wake-word launcher.
export const useChiefAudio = () => {
  const { api } = useAuth();
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const audioRef = useRef(null);
  const [speaking, setSpeaking] = useState(false);
  const [recording, setRecording] = useState(false);
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined';

  const stopTracks = () => { recRef.current?.stream?.getTracks().forEach(t => t.stop()); };

  // Resolves with the recorded Blob when stop() is called (or maxMs elapses).
  const record = useCallback(async (maxMs = 30000) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = pickMimeType();
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    chunksRef.current = [];
    recRef.current = rec;
    setRecording(true);
    return new Promise((resolve) => {
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => { stopTracks(); setRecording(false); recRef.current = null; resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })); };
      rec.start(250);
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, maxMs);
    });
  }, []);

  const stop = useCallback(() => { if (recRef.current?.state === 'recording') recRef.current.stop(); }, []);
  const cancelRecording = useCallback(() => { if (recRef.current) { recRef.current.onstop = () => { stopTracks(); setRecording(false); }; if (recRef.current.state === 'recording') recRef.current.stop(); recRef.current = null; } }, []);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) { audioRef.current.pause(); URL.revokeObjectURL(audioRef.current.src); audioRef.current = null; }
    setSpeaking(false);
  }, []);

  // Resolves when playback ends (or immediately on failure) so callers can chain "listen for confirm".
  const speak = useCallback(async (text) => {
    if (!text) return;
    stopSpeaking();
    try {
      const { data } = await api.post('/voice-command/speak', { text }, { responseType: 'blob' });
      const audio = new Audio(URL.createObjectURL(data));
      audioRef.current = audio;
      setSpeaking(true);
      await new Promise((resolve) => { audio.onended = resolve; audio.onerror = resolve; audio.play().catch(resolve); });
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

  return { supported, recording, speaking, record, stop, cancelRecording, speak, stopSpeaking, transcribe, micError };
};
