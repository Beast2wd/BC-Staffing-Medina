import { useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const wakeWordSupported = !!Recognition;

// Best-effort wake word ("Chief") using the browser's speech recognition. Paused while `paused` is true (e.g. dialog open / recording).
export const useWakeWord = (enabled, paused, onWake) => {
  const [active, setActive] = useState(false);
  const recRef = useRef(null);
  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;

  useEffect(() => {
    if (!enabled || paused || !Recognition) { setActive(false); return undefined; }
    let stopped = false;
    let restartTimer = null;
    const rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const text = (e.results[i][0]?.transcript || '').toLowerCase();
        if (/\bchief\b/.test(text)) { onWakeRef.current?.(); return; }
      }
    };
    rec.onstart = () => setActive(true);
    rec.onend = () => { setActive(false); if (!stopped) restartTimer = setTimeout(() => { try { rec.start(); } catch { /* already started */ } }, 400); };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopped = true; setActive(false); } };
    try { rec.start(); } catch { /* ignore */ }
    recRef.current = rec;
    return () => { stopped = true; clearTimeout(restartTimer); try { rec.onend = null; rec.stop(); } catch { /* ignore */ } recRef.current = null; setActive(false); };
  }, [enabled, paused]);

  return { active };
};
