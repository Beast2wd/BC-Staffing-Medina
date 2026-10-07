import { useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const wakeWordSupported = !!Recognition;
const WAKE = /\b(hey|hay|ok|okay|yo)?\s*chief\b/i;

// Best-effort "Hey Chief" wake word using the browser's speech recognition.
// onWake({ command }) — `command` is whatever was said after the wake word in the same breath (may be '').
// Paused while `paused` is true (dialog open / recording). Safari needs a user gesture for the first start,
// so we also (re)arm on the next tap/click anywhere when recognition isn't running.
export const useWakeWord = (enabled, paused, onWake) => {
  const [active, setActive] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;

  useEffect(() => {
    if (!enabled || paused || !Recognition) { setActive(false); return undefined; }
    let stopped = false, running = false, fired = false;
    let restartTimer = null, fireTimer = null, pendingCmd = '';
    const rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    const fire = () => {
      if (fired || stopped) return;
      fired = true;
      clearTimeout(fireTimer);
      const command = pendingCmd.trim();
      try { rec.onend = null; rec.stop(); } catch { /* ignore */ }
      setActive(false);
      onWakeRef.current?.({ command: command.split(/\s+/).length >= 3 ? command : '' });
    };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const res = e.results[i];
        const text = (res[0]?.transcript || '').trim();
        const m = WAKE.exec(text);
        if (!m) continue;
        pendingCmd = text.slice(m.index + m[0].length).replace(/^[,.\s]+/, '');
        if (res.isFinal) fire();
        else { clearTimeout(fireTimer); fireTimer = setTimeout(fire, 1200); }
      }
    };
    rec.onstart = () => { running = true; setActive(true); setBlocked(false); };
    rec.onend = () => { running = false; setActive(false); if (!stopped && !fired) restartTimer = setTimeout(start, 500); };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { setBlocked(true); running = false; }
    };
    const start = () => { if (stopped || running) return; try { rec.start(); } catch { /* already started */ } };
    // Safari: the first start must come from a gesture; retry on the next tap if it didn't take.
    const onGesture = () => { if (!running && !stopped) start(); };
    start();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    return () => {
      stopped = true; clearTimeout(restartTimer); clearTimeout(fireTimer);
      window.removeEventListener('pointerdown', onGesture);
      try { rec.onend = null; rec.stop(); } catch { /* ignore */ }
      setActive(false);
    };
  }, [enabled, paused]);

  return { active, blocked, supported: wakeWordSupported };
};
