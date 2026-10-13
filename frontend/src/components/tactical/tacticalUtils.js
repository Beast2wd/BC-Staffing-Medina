export const fmtClock = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
export const fmtClockSec = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

export const elapsedSec = (fromIso, toIso) => fromIso ? Math.max(0, Math.floor(((toIso ? new Date(toIso) : new Date()) - new Date(fromIso)) / 1000)) : 0;

export const fmtElapsed = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const fmtMinutes = (sec) => `${Math.floor(sec / 60)} min`;

export const unitLabel = (u) => `${u.agency ? u.agency + ' ' : ''}${u.name}`;

export const STRATEGY_STYLE = {
  offensive: 'bg-red-600 text-white border-red-500',
  defensive: 'bg-amber-500 text-black border-amber-400',
  transitional: 'bg-sky-600 text-white border-sky-500',
};

export const TIMELINE_ICON_COLOR = {
  tapout: 'text-red-500', timer: 'text-amber-400', strategy: 'text-sky-400', assign: 'text-emerald-400',
  par: 'text-fuchsia-400', note: 'text-zinc-300', group: 'text-violet-400', unit: 'text-emerald-300', alarm: 'text-orange-400', command: 'text-yellow-300', board: 'text-zinc-400',
};

// Short chime for PAR prompts (no asset needed)
export const chime = () => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.16);
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18);
    });
  } catch { /* no audio */ }
};
