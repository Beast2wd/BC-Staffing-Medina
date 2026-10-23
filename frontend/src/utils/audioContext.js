// One AudioContext for the whole app. iOS Safari silently stops producing sound once a page has created a
// handful of contexts, so every chime, alert tone and Chief line must share this one. It is resumed on any
// tap / key anywhere (Safari only lets a context start inside a user gesture).
let ctx = null;

export const getSharedAudioContext = () => {
  if (ctx) return ctx;
  const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!Ctx) return null;
  try { ctx = new Ctx(); } catch { return null; }
  return ctx;
};

export const resumeSharedAudio = () => getSharedAudioContext()?.resume?.().catch(() => {}) || Promise.resolve();

if (typeof window !== 'undefined') {
  ['pointerdown', 'touchend', 'keydown'].forEach(ev => window.addEventListener(ev, () => { resumeSharedAudio(); }, { passive: true }));
}

// Short tone helper for alert sounds: freqs = [[hz, startSec, lengthSec], ...]
export const playTones = (steps, peak = 0.3) => {
  const c = getSharedAudioContext();
  if (!c) return;
  resumeSharedAudio();
  steps.forEach(([hz, at, len]) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, c.currentTime + at);
    g.gain.exponentialRampToValueAtTime(peak, c.currentTime + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + len - 0.02);
    o.connect(g); g.connect(c.destination);
    o.start(c.currentTime + at); o.stop(c.currentTime + at + len);
  });
};
