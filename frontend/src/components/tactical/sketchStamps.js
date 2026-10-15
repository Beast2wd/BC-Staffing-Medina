// Tap-to-place map symbols for the ICS 201 sketch pad. Each draws itself centred on (x, y) at base size `s`.
const SIDES = ['A', 'B', 'C', 'D'];
export const STAMPS = {
  engine: { label: 'Engine', group: 'Units', hint: 'Tap to place — type a unit # (e.g. E10)', editable: true },
  truck: { label: 'Truck', group: 'Units', hint: 'Tap to place — type a unit # (e.g. T12)', editable: true },
  command: { label: 'Command', group: 'Units', hint: 'Tap to place — type a label (e.g. BC1 IC)', editable: true },
  rescue: { label: 'Rescue', group: 'Units', hint: 'Tap to place — type a unit # (e.g. R10)', editable: true },
  medic: { label: 'Medic', group: 'Units', hint: 'Tap to place — type a unit # (e.g. M12)', editable: true },
  brush: { label: 'Brush', group: 'Units', hint: 'Tap to place — type a unit # (e.g. BR20)', editable: true },
  ...Object.fromEntries(SIDES.map(l => [`side_${l.toLowerCase()}`, { label: l, group: 'Sides', hint: `Tap to mark side ${l}` }])),
  ...Object.fromEntries(SIDES.map(l => [`exp_${l.toLowerCase()}`, { label: `${l} Exp`, group: 'Exposures', hint: `Tap to place the ${l} exposure` }])),
  fire: { label: 'Fire', group: 'Hazards', hint: 'Tap to mark the seat of fire' },
  hazard: { label: 'Hazard', group: 'Hazards', hint: 'Tap to place' },
  hydrant: { label: 'Hydrant', group: 'Hazards', hint: 'Tap to place' },
  wind: { label: 'Wind', group: 'Hazards', hint: 'Drag in the direction the wind is blowing' },
  text: { label: 'Text', group: 'Text', hint: 'Tap where the text goes, then type a street name or note', editable: true, max: 40 },
  building: { label: 'Building', group: 'Structure', hint: 'Tap to place a building footprint — pinch or − / + to size it, grab its edge to move it', editable: true, max: 20 },
};
export const STAMP_GROUPS = ['Structure', 'Units', 'Sides', 'Exposures', 'Hazards', 'Text'].map(g => [g, Object.keys(STAMPS).filter(k => STAMPS[k].group === g)]);
export const DEFAULT_LABEL = { engine: 'E', truck: 'T', command: 'IC', rescue: 'R', medic: 'M', brush: 'BR', text: 'TEXT' };
const UNIT_COLORS = { engine: ['#dc2626', '#7f1d1d'], truck: ['#dc2626', '#7f1d1d'], command: ['#16a34a', '#14532d'], rescue: ['#1d4ed8', '#1e3a8a'], medic: ['#0e7490', '#164e63'], brush: ['#65a30d', '#365314'] };

const text = (c, t, x, y, px, color = '#fff') => { c.fillStyle = color; c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y); };

// Labelled unit box; widens to fit the text. Records half-extents on the stamp for hit testing.
const unitBox = (c, st, fill, stroke) => {
  const { x, y } = st, s = st.s ?? 60;
  const t = (st.label || '').trim() || DEFAULT_LABEL[st.kind];
  const px = t.length > 2 ? s * 0.42 : s * 0.55;
  c.font = `bold ${px}px sans-serif`;
  const hw = Math.max(s * 0.8, c.measureText(t).width / 2 + s * 0.25), hh = s * 0.4;
  st.w = hw; st.h = hh;
  c.fillStyle = fill; c.strokeStyle = stroke;
  c.beginPath(); c.roundRect(x - hw, y - hh, hw * 2, hh * 2, 8); c.fill(); c.stroke();
  text(c, t, x, y, px);
};

const flame = (c, x, y, s, fill, stroke) => {
  c.fillStyle = fill; c.strokeStyle = stroke;
  c.beginPath();
  c.moveTo(x, y + s * 0.55);
  c.bezierCurveTo(x - s * 0.7, y + s * 0.55, x - s * 0.6, y - s * 0.1, x - s * 0.25, y - s * 0.2);
  c.bezierCurveTo(x - s * 0.3, y + s * 0.05, x - s * 0.05, y + s * 0.05, x - s * 0.05, y - s * 0.15);
  c.bezierCurveTo(x - s * 0.05, y - s * 0.4, x + s * 0.15, y - s * 0.5, x + s * 0.05, y - s * 0.7);
  c.bezierCurveTo(x + s * 0.5, y - s * 0.45, x + s * 0.4, y - s * 0.05, x + s * 0.3, y + s * 0.05);
  c.bezierCurveTo(x + s * 0.65, y + s * 0.05, x + s * 0.7, y + s * 0.55, x, y + s * 0.55);
  c.closePath(); c.fill(); if (stroke) c.stroke();
};

export const drawStamp = (c, st) => {
  const { kind, x, y, s = 60 } = st;
  c.save(); c.globalCompositeOperation = 'source-over'; c.lineWidth = 4;
  st.w = s * 0.6; st.h = s * 0.6; // default hit extents; unit boxes override
  if (UNIT_COLORS[kind]) unitBox(c, st, ...UNIT_COLORS[kind]);
  else if (kind === 'building') { // square footprint; only its edge is grabbable so you can still draw inside it
    const half = s * 1.4;
    st.w = half; st.h = half; st.ring = 22;
    c.fillStyle = 'rgba(148,163,184,0.18)'; c.strokeStyle = '#1f2937'; c.lineWidth = 6;
    c.fillRect(x - half, y - half, half * 2, half * 2); c.strokeRect(x - half, y - half, half * 2, half * 2);
    const t = (st.label || '').trim();
    if (t) text(c, t, x, y, Math.min(s * 0.4, (half * 1.8) / Math.max(1, t.length * 0.6)), '#1f2937');
  } else if (kind === 'text') { // free text with a white halo so it reads over photos and lines
    const t = (st.label || '').trim() || DEFAULT_LABEL.text, px = s * 0.5;
    c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    st.w = Math.max(s * 0.4, c.measureText(t).width / 2 + 6); st.h = px * 0.7;
    c.lineJoin = 'round'; c.lineWidth = px * 0.25; c.strokeStyle = 'rgba(255,255,255,0.9)'; c.strokeText(t, x, y);
    c.fillStyle = st.color || '#111111'; c.fillText(t, x, y);
  } else if (kind.startsWith('side_')) {
    c.fillStyle = '#1f2937'; c.strokeStyle = '#f8fafc';
    c.beginPath(); c.roundRect(x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9, 6); c.fill(); c.stroke();
    text(c, kind.slice(5).toUpperCase(), x, y + s * 0.02, s * 0.62);
  } else if (kind.startsWith('exp_')) {
    st.w = s * 0.9; st.h = s * 0.6;
    c.fillStyle = 'rgba(249,115,22,0.25)'; c.strokeStyle = '#ea580c'; c.setLineDash([10, 6]);
    c.strokeRect(x - s * 0.9, y - s * 0.6, s * 1.8, s * 1.2); c.fillRect(x - s * 0.9, y - s * 0.6, s * 1.8, s * 1.2); c.setLineDash([]);
    text(c, `${kind.slice(4).toUpperCase()} EXP`, x, y, s * 0.4, '#9a3412');
  } else if (kind === 'fire') {
    flame(c, x, y, s * 1.1, '#dc2626', '#7f1d1d');
    flame(c, x, y + s * 0.18, s * 0.6, '#facc15', null);
  } else if (kind === 'hydrant') {
    c.fillStyle = '#facc15'; c.strokeStyle = '#854d0e';
    c.beginPath(); c.arc(x, y, s * 0.42, 0, Math.PI * 2); c.fill(); c.stroke();
    text(c, 'H', x, y, s * 0.55, '#1c1917');
  } else if (kind === 'hazard') {
    c.fillStyle = '#f59e0b'; c.strokeStyle = '#78350f';
    c.beginPath(); c.moveTo(x, y - s * 0.5); c.lineTo(x + s * 0.55, y + s * 0.42); c.lineTo(x - s * 0.55, y + s * 0.42); c.closePath(); c.fill(); c.stroke();
    text(c, '!', x, y + s * 0.1, s * 0.55, '#1c1917');
  } else if (kind === 'wind') {
    const dx = st.dx ?? 1, dy = st.dy ?? 0, len = Math.max(s * 2, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    c.translate(x, y); c.rotate(ang); c.strokeStyle = '#2563eb'; c.fillStyle = '#2563eb'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(len - 24, 0); c.stroke();
    c.beginPath(); c.moveTo(len, 0); c.lineTo(len - 30, -16); c.lineTo(len - 30, 16); c.closePath(); c.fill();
    c.rotate(-ang); text(c, 'WIND', 0, -22, s * 0.38, '#1e3a8a');
  }
  c.restore();
};

// Dashed outline around the selected stamp (screen only — skipped when exporting).
export const drawSelection = (c, st) => {
  const w = (st.w || st.s) + 10, h = (st.h || st.s) + 10;
  c.save(); c.setLineDash([8, 6]); c.lineWidth = 3; c.strokeStyle = '#0ea5e9';
  c.strokeRect(st.x - w, st.y - h, w * 2, h * 2); c.restore();
};

// Topmost placed stamp under point p — used to drag it or (for unit stamps) edit its label.
export const hitStamp = (strokes, p) => {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (!s.kind) continue;
    const dx = Math.abs(p.x - s.x), dy = Math.abs(p.y - s.y), w = s.w || s.s, h = s.h || s.s;
    if (dx > w || dy > h) continue;
    if (s.ring && dx < w - s.ring && dy < h - s.ring) continue; // inside a building: let the pen draw
    return s;
  }
  return null;
};
