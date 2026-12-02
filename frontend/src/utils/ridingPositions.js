// Riding seats are stored as A/B/C/D; the department chooses how they read on screen
export const RIDING_CODES = ['A', 'B', 'C', 'D'];

export const RIDING_PRESETS = {
  letters: { label: 'Letters (A, B, C, D)', names: { A: 'A', B: 'B', C: 'C', D: 'D' } },
  officer_engineer: { label: 'Officer, Engineer, Firefighter 1, Firefighter 2', names: { A: 'Officer', B: 'Engineer', C: 'Firefighter 1', D: 'Firefighter 2' } },
  officer_ff: { label: 'Officer, Firefighter 1, Firefighter 2, Engineer', names: { A: 'Officer', B: 'Firefighter 1', C: 'Firefighter 2', D: 'Engineer' } },
  custom: { label: 'Custom names', names: { A: 'A', B: 'B', C: 'C', D: 'D' } },
};

let active = { mode: 'letters', custom: {} };

export const setRidingPositions = (cfg) => { active = { mode: 'letters', custom: {}, ...(cfg || {}) }; };
export const getRidingPositions = () => active;

export const ridingNames = (cfg = active) => {
  const base = (RIDING_PRESETS[cfg.mode] || RIDING_PRESETS.letters).names;
  if (cfg.mode !== 'custom') return base;
  return Object.fromEntries(RIDING_CODES.map(c => [c, (cfg.custom?.[c] || '').trim() || c]));
};

// "Officer" for seat A when names are on; the letter itself when off
export const posLabel = (code) => (code && ridingNames()[code]) || code || '';

// "Seat B" with letters, just "Engineer" with names
export const seatText = (code) => (active.mode === 'letters' ? `Seat ${code}` : posLabel(code));
