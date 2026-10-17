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
  zone_hot: { label: 'Hot zone', group: 'Hazmat', hint: 'Tap to place the exclusion zone — pinch or − / + to size it' },
  zone_warm: { label: 'Warm zone', group: 'Hazmat', hint: 'Tap to place the decon corridor zone — pinch or − / + to size it' },
  zone_cold: { label: 'Cold zone', group: 'Hazmat', hint: 'Tap to place the support zone — pinch or − / + to size it' },
  decon: { label: 'Decon', group: 'Hazmat', hint: 'Tap to place the decon corridor — rotate to line it up' },
  cp: { label: 'CP', group: 'Hazmat', hint: 'Tap to place the command post (upwind / uphill)', editable: true, max: 12 },
  plume: { label: 'Plume', group: 'Hazmat', hint: 'Tap the release point and drag downwind — wedge and isolation ring scale from the ERG protective-action distance' },
  vehicle: { label: 'Vehicle', group: 'MVC', hint: 'Tap to place a vehicle — type its # (V1), rotate to match its resting position', editable: true, max: 6 },
  block: { label: 'Blocking rig', group: 'MVC', hint: 'Tap to place the blocking apparatus — type the unit (E10), rotate to angle it', editable: true, max: 8 },
  cones: { label: 'Cones', group: 'MVC', hint: 'Tap to place a cone taper — rotate to run it upstream' },
  patient: { label: 'Patient', group: 'MVC', hint: 'Tap to mark a patient — type P1 / P2', editable: true, max: 4 },
  lz: { label: 'LZ', group: 'MVC', hint: 'Tap to mark the helicopter landing zone' },
  tools: { label: 'Tool stage', group: 'MVC', hint: 'Tap to place the tool staging tarp' },
};
export const STAMP_GROUPS = ['Structure', 'Units', 'Sides', 'Exposures', 'Hazards', 'Hazmat', 'MVC', 'Text'].map(g => [g, Object.keys(STAMPS).filter(k => STAMPS[k].group === g)]);
export const DEFAULT_LABEL = { engine: 'E', truck: 'T', command: 'IC', rescue: 'R', medic: 'M', brush: 'BR', text: 'TEXT', cp: 'CP', vehicle: 'V1', block: 'BLOCK', patient: 'P1' };
const ZONE_STYLE = { zone_hot: ['rgba(220,38,38,0.16)', '#dc2626', 'HOT'], zone_warm: ['rgba(245,158,11,0.18)', '#d97706', 'WARM'], zone_cold: ['rgba(22,163,74,0.16)', '#16a34a', 'COLD'] };
const UNIT_COLORS = { engine: ['#dc2626', '#7f1d1d'], truck: ['#dc2626', '#7f1d1d'], command: ['#16a34a', '#14532d'], rescue: ['#1d4ed8', '#1e3a8a'], medic: ['#0e7490', '#164e63'], brush: ['#65a30d', '#365314'] };

const text = (c, t, x, y, px, color = '#fff') => { c.fillStyle = color; c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y); };

// Labelled unit box; widens to fit the text. Records half-extents on the stamp for hit testing.
const unitBox = (c, st, fill, stroke) => {
  const s = st.s ?? 60;
  const t = (st.label || '').trim() || DEFAULT_LABEL[st.kind];
  const px = t.length > 2 ? s * 0.42 : s * 0.55;
  c.font = `bold ${px}px sans-serif`;
  const hw = Math.max(s * 0.8, c.measureText(t).width / 2 + s * 0.25), hh = s * 0.4;
  st.w = hw; st.h = hh;
  c.fillStyle = fill; c.strokeStyle = stroke;
  c.beginPath(); c.roundRect(-hw, -hh, hw * 2, hh * 2, 8); c.fill(); c.stroke();
  text(c, t, 0, 0, px);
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

// Everything is drawn in the stamp's local frame: origin at (x, y), rotated by `rot` radians.
export const drawStamp = (c, st) => {
  const { kind, s = 60 } = st;
  c.save(); c.globalCompositeOperation = 'source-over'; c.lineWidth = 4;
  c.translate(st.x, st.y); c.rotate(st.rot || 0);
  st.w = s * 0.6; st.h = s * 0.6; // default hit extents; shapes below override
  if (UNIT_COLORS[kind]) unitBox(c, st, ...UNIT_COLORS[kind]);
  else if (kind === 'building') { // rectangular footprint (bw/bh half extents); only its edge is grabbable so you can still draw inside it
    const bw = st.bw ?? s * 1.4, bh = st.bh ?? s * 1.4;
    st.w = bw; st.h = bh; st.ring = 22;
    c.fillStyle = 'rgba(148,163,184,0.18)'; c.strokeStyle = '#1f2937'; c.lineWidth = 6;
    c.fillRect(-bw, -bh, bw * 2, bh * 2); c.strokeRect(-bw, -bh, bw * 2, bh * 2);
    const t = (st.label || '').trim();
    if (t) text(c, t, 0, 0, Math.min(Math.min(bw, bh) * 0.3, (bw * 1.8) / Math.max(1, t.length * 0.6)), '#1f2937');
  } else if (ZONE_STYLE[kind]) { // hazmat control zone: dashed ring, label on the rim so the centre stays readable; only the rim is grabbable
    const [fill, stroke, t] = ZONE_STYLE[kind], r = s * 1.6;
    st.w = r; st.h = r; st.ring = 24;
    c.fillStyle = fill; c.strokeStyle = stroke; c.lineWidth = 5; c.setLineDash([14, 8]);
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
    text(c, t, 0, -r + s * 0.32, s * 0.4, stroke);
  } else if (kind === 'plume') { // downwind plume wedge (+x = downwind): isolation ring at the release point, day wedge inside the night wedge, lengths proportional to ERG distances
    const L = s * 3.6, half = (30 * Math.PI) / 180;
    const prot = st.protectFt || 528, day = st.dayFt || prot, iso = st.isolateFt || prot / 5;
    const Ld = L * Math.min(1, day / prot), r = Math.max(s * 0.28, Math.min(L * 0.6, L * (iso / prot)));
    st.w = L; st.h = L * 0.55;
    const wedge = (len, fill, stroke, dash) => { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, len, -half, half); c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = stroke; c.lineWidth = 4; c.setLineDash(dash); c.stroke(); c.setLineDash([]); };
    wedge(L, 'rgba(249,115,22,0.16)', '#ea580c', [12, 8]);
    if (Ld < L - 2) wedge(Ld, 'rgba(249,115,22,0.22)', '#c2410c', []);
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fillStyle = 'rgba(220,38,38,0.25)'; c.fill(); c.strokeStyle = '#dc2626'; c.lineWidth = 4; c.setLineDash([8, 6]); c.stroke(); c.setLineDash([]);
    c.strokeStyle = '#1e3a8a'; c.fillStyle = '#1e3a8a'; c.lineWidth = 5; // wind arrow along the centreline
    c.beginPath(); c.moveTo(-s * 1.1, 0); c.lineTo(-s * 0.2 - r, 0); c.stroke();
    c.beginPath(); c.moveTo(-r - 2, 0); c.lineTo(-r - 18, -9); c.lineTo(-r - 18, 9); c.closePath(); c.fill();
    const flip = Math.cos(st.rot || 0) < 0; // keep labels upright when the plume points left
    const lbl = (t, x, y, px, color) => { c.save(); c.translate(x, y); if (flip) c.rotate(Math.PI); text(c, t, 0, 0, px, color); c.restore(); };
    lbl('WIND', -s * 0.65 - r / 2, -16, s * 0.3, '#1e3a8a');
    lbl(`ISO ${st.isolate || ''}`.trim(), 0, r + s * 0.22, s * 0.3, '#991b1b');
    lbl(st.product ? st.product.split(' · ')[0].slice(0, 28) : 'PLUME', L * 0.55, -s * 0.3, s * 0.32, '#7c2d12');
    lbl(st.day ? `PAD ${st.day} day / ${st.night || st.day} night` : 'PROTECTIVE ACTION ZONE', L * 0.55, s * 0.1, s * 0.3, '#9a3412');
  } else if (kind === 'decon') { // decon corridor: arrow-through box, warm-zone colours
    const w = s * 1.5, h = s * 0.55;
    st.w = w; st.h = h;
    c.fillStyle = 'rgba(245,158,11,0.3)'; c.strokeStyle = '#b45309'; c.lineWidth = 4;
    c.fillRect(-w, -h, w * 2, h * 2); c.strokeRect(-w, -h, w * 2, h * 2);
    c.beginPath(); c.moveTo(-w + 10, 0); c.lineTo(w - 14, 0); c.stroke();
    c.beginPath(); c.moveTo(w - 4, 0); c.lineTo(w - 18, -8); c.lineTo(w - 18, 8); c.closePath(); c.fillStyle = '#b45309'; c.fill();
    text(c, 'DECON', 0, -h - s * 0.22, s * 0.34, '#92400e');
  } else if (kind === 'cp') { // command post flag box
    const t = (st.label || '').trim() || 'CP', px = s * 0.45;
    c.font = `bold ${px}px sans-serif`;
    const hw = Math.max(s * 0.6, c.measureText(t).width / 2 + s * 0.22), hh = s * 0.38;
    st.w = hw; st.h = hh;
    c.fillStyle = '#065f46'; c.strokeStyle = '#ecfdf5';
    c.beginPath(); c.roundRect(-hw, -hh, hw * 2, hh * 2, 6); c.fill(); c.stroke();
    text(c, t, 0, 0, px);
  } else if (kind === 'vehicle') { // car footprint seen from above: body, cabin, windshield line; label on the hood
    const w = s * 1.1, h = s * 0.55, t = (st.label || '').trim() || DEFAULT_LABEL.vehicle;
    st.w = w; st.h = h;
    c.fillStyle = '#e2e8f0'; c.strokeStyle = '#1e293b'; c.lineWidth = 4;
    c.beginPath(); c.roundRect(-w, -h, w * 2, h * 2, h * 0.5); c.fill(); c.stroke();
    c.fillStyle = '#94a3b8'; c.beginPath(); c.roundRect(-w * 0.35, -h * 0.8, w * 0.95, h * 1.6, 8); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(-w * 0.35, -h * 0.8); c.lineTo(-w * 0.15, -h * 0.8); c.lineTo(-w * 0.15, h * 0.8); c.lineTo(-w * 0.35, h * 0.8); c.stroke();
    text(c, t, -w * 0.62, 0, s * 0.3, '#0f172a');
  } else if (kind === 'block') { // blocking apparatus: long rig box with red / white chevrons on the rear
    const w = s * 1.6, h = s * 0.5, t = (st.label || '').trim() || DEFAULT_LABEL.block;
    st.w = w; st.h = h;
    c.fillStyle = '#b91c1c'; c.strokeStyle = '#450a0a'; c.lineWidth = 4;
    c.beginPath(); c.roundRect(-w, -h, w * 2, h * 2, 6); c.fill(); c.stroke();
    c.save(); c.beginPath(); c.rect(w * 0.55, -h, w * 0.45, h * 2); c.clip();
    c.strokeStyle = '#fde047'; c.lineWidth = 6;
    for (let i = -3; i < 4; i++) { c.beginPath(); c.moveTo(w * 0.55 + i * 14, -h); c.lineTo(w * 0.55 + i * 14 + h * 2, h); c.stroke(); }
    c.restore();
    text(c, t, -w * 0.2, 0, s * 0.36);
  } else if (kind === 'cones') { // cone taper running along +x
    st.w = s * 1.5; st.h = s * 0.45;
    for (let i = 0; i < 4; i++) {
      const x = -s * 1.2 + i * s * 0.8, y = -s * 0.3 + i * s * 0.2;
      c.fillStyle = '#f97316'; c.strokeStyle = '#7c2d12'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(x, y - s * 0.28); c.lineTo(x + s * 0.2, y + s * 0.18); c.lineTo(x - s * 0.2, y + s * 0.18); c.closePath(); c.fill(); c.stroke();
    }
  } else if (kind === 'patient') { // patient marker: pink disc with P# label
    const t = (st.label || '').trim() || DEFAULT_LABEL.patient;
    st.w = s * 0.5; st.h = s * 0.5;
    c.fillStyle = '#f43f5e'; c.strokeStyle = '#fff'; c.lineWidth = 4;
    c.beginPath(); c.arc(0, 0, s * 0.45, 0, Math.PI * 2); c.fill(); c.stroke();
    text(c, t, 0, 0, s * 0.4);
  } else if (kind === 'lz') { // landing zone: green ring with H
    st.w = s * 0.8; st.h = s * 0.8;
    c.fillStyle = 'rgba(22,163,74,0.2)'; c.strokeStyle = '#15803d'; c.lineWidth = 6; c.setLineDash([10, 6]);
    c.beginPath(); c.arc(0, 0, s * 0.75, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
    text(c, 'H', 0, 0, s * 0.9, '#14532d');
    text(c, 'LZ', 0, s * 0.95, s * 0.3, '#14532d');
  } else if (kind === 'tools') { // tool staging tarp
    const w = s * 0.9, h = s * 0.6;
    st.w = w; st.h = h;
    c.fillStyle = 'rgba(37,99,235,0.3)'; c.strokeStyle = '#1d4ed8'; c.lineWidth = 4;
    c.fillRect(-w, -h, w * 2, h * 2); c.strokeRect(-w, -h, w * 2, h * 2);
    text(c, 'TOOLS', 0, 0, s * 0.34, '#1e3a8a');
  } else if (kind === 'text') { // free text with a white halo so it reads over photos and lines
    const t = (st.label || '').trim() || DEFAULT_LABEL.text, px = s * 0.5;
    c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    st.w = Math.max(s * 0.4, c.measureText(t).width / 2 + 6); st.h = px * 0.7;
    c.lineJoin = 'round'; c.lineWidth = px * 0.25; c.strokeStyle = 'rgba(255,255,255,0.9)'; c.strokeText(t, 0, 0);
    c.fillStyle = st.color || '#111111'; c.fillText(t, 0, 0);
  } else if (kind.startsWith('side_')) {
    c.fillStyle = '#1f2937'; c.strokeStyle = '#f8fafc';
    c.beginPath(); c.roundRect(-s * 0.45, -s * 0.45, s * 0.9, s * 0.9, 6); c.fill(); c.stroke();
    text(c, kind.slice(5).toUpperCase(), 0, s * 0.02, s * 0.62);
  } else if (kind.startsWith('exp_')) {
    st.w = s * 0.9; st.h = s * 0.6;
    c.fillStyle = 'rgba(249,115,22,0.25)'; c.strokeStyle = '#ea580c'; c.setLineDash([10, 6]);
    c.strokeRect(-s * 0.9, -s * 0.6, s * 1.8, s * 1.2); c.fillRect(-s * 0.9, -s * 0.6, s * 1.8, s * 1.2); c.setLineDash([]);
    text(c, `${kind.slice(4).toUpperCase()} EXP`, 0, 0, s * 0.4, '#9a3412');
  } else if (kind === 'fire') {
    flame(c, 0, 0, s * 1.1, '#dc2626', '#7f1d1d');
    flame(c, 0, s * 0.18, s * 0.6, '#facc15', null);
  } else if (kind === 'hydrant') {
    c.fillStyle = '#facc15'; c.strokeStyle = '#854d0e';
    c.beginPath(); c.arc(0, 0, s * 0.42, 0, Math.PI * 2); c.fill(); c.stroke();
    text(c, 'H', 0, 0, s * 0.55, '#1c1917');
  } else if (kind === 'hazard') {
    c.fillStyle = '#f59e0b'; c.strokeStyle = '#78350f';
    c.beginPath(); c.moveTo(0, -s * 0.5); c.lineTo(s * 0.55, s * 0.42); c.lineTo(-s * 0.55, s * 0.42); c.closePath(); c.fill(); c.stroke();
    text(c, '!', 0, s * 0.1, s * 0.55, '#1c1917');
  } else if (kind === 'wind') {
    const dx = st.dx ?? 1, dy = st.dy ?? 0, len = Math.max(s * 2, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    c.rotate(ang); c.strokeStyle = '#2563eb'; c.fillStyle = '#2563eb'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(len - 24, 0); c.stroke();
    c.beginPath(); c.moveTo(len, 0); c.lineTo(len - 30, -16); c.lineTo(len - 30, 16); c.closePath(); c.fill();
    c.rotate(-ang); text(c, 'WIND', 0, -22, s * 0.38, '#1e3a8a');
  }
  c.restore();
};

export const HANDLE = 26; // half-size of a building corner handle, in canvas px

// World point → stamp-local coordinates (undo position and rotation).
export const toLocal = (st, p) => {
  const dx = p.x - st.x, dy = p.y - st.y, r = -(st.rot || 0), cs = Math.cos(r), sn = Math.sin(r);
  return { x: dx * cs - dy * sn, y: dx * sn + dy * cs };
};
export const toWorld = (st, l) => {
  const r = st.rot || 0, cs = Math.cos(r), sn = Math.sin(r);
  return { x: st.x + l.x * cs - l.y * sn, y: st.y + l.x * sn + l.y * cs };
};

// Dashed outline around the selected stamp, plus corner handles on a building (screen only — skipped when exporting).
export const drawSelection = (c, st) => {
  const w = (st.w || st.s) + 10, h = (st.h || st.s) + 10;
  c.save(); c.translate(st.x, st.y); c.rotate(st.rot || 0);
  c.setLineDash([8, 6]); c.lineWidth = 3; c.strokeStyle = '#0ea5e9';
  c.strokeRect(-w, -h, w * 2, h * 2);
  if (st.kind === 'building') {
    c.setLineDash([]); c.fillStyle = '#0ea5e9'; c.strokeStyle = '#fff'; c.lineWidth = 3;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { c.beginPath(); c.rect(sx * st.w - HANDLE / 2, sy * st.h - HANDLE / 2, HANDLE, HANDLE); c.fill(); c.stroke(); }
  }
  c.restore();
};

// Which corner handle of a selected building is under p, as { sx, sy } signs — or null.
export const hitCorner = (st, p) => {
  if (st.kind !== 'building') return null;
  const l = toLocal(st, p);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) if (Math.abs(l.x - sx * st.w) <= HANDLE && Math.abs(l.y - sy * st.h) <= HANDLE) return { sx, sy };
  return null;
};

// Topmost placed stamp under point p — used to drag it or (for unit stamps) edit its label.
export const hitStamp = (strokes, p) => {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (!s.kind) continue;
    const l = toLocal(s, p), dx = Math.abs(l.x), dy = Math.abs(l.y), w = s.w || s.s, h = s.h || s.s;
    if (dx > w || dy > h) continue;
    if (s.ring && dx < w - s.ring && dy < h - s.ring) continue; // inside a building: let the pen draw
    return s;
  }
  return null;
};
