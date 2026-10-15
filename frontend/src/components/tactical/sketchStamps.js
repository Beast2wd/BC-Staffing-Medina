// Tap-to-place map symbols for the ICS 201 sketch pad. Each draws itself centred on (x, y) at base size `s`.
export const STAMPS = {
  engine: { label: 'Engine', hint: 'Tap to place (red E)' },
  truck: { label: 'Truck', hint: 'Tap to place (red T)' },
  hydrant: { label: 'Hydrant', hint: 'Tap to place' },
  hazard: { label: 'Hazard', hint: 'Tap to place' },
  exposure: { label: 'Exposure', hint: 'Tap to place' },
  wind: { label: 'Wind', hint: 'Drag in the direction the wind is blowing' },
  command: { label: 'Command', hint: 'Tap to place' },
};

const text = (c, t, x, y, px, color = '#fff') => { c.fillStyle = color; c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y); };

export const drawStamp = (c, st) => {
  const { kind, x, y, s = 60 } = st;
  c.save(); c.globalCompositeOperation = 'source-over'; c.lineWidth = 4;
  if (kind === 'engine' || kind === 'truck') {
    c.fillStyle = '#dc2626'; c.strokeStyle = '#7f1d1d';
    c.beginPath(); c.roundRect(x - s * 0.8, y - s * 0.4, s * 1.6, s * 0.8, 8); c.fill(); c.stroke();
    text(c, kind === 'engine' ? 'E' : 'T', x, y, s * 0.6);
  } else if (kind === 'hydrant') {
    c.fillStyle = '#facc15'; c.strokeStyle = '#854d0e';
    c.beginPath(); c.arc(x, y, s * 0.42, 0, Math.PI * 2); c.fill(); c.stroke();
    text(c, 'H', x, y, s * 0.55, '#1c1917');
  } else if (kind === 'hazard') {
    c.fillStyle = '#f59e0b'; c.strokeStyle = '#78350f';
    c.beginPath(); c.moveTo(x, y - s * 0.5); c.lineTo(x + s * 0.55, y + s * 0.42); c.lineTo(x - s * 0.55, y + s * 0.42); c.closePath(); c.fill(); c.stroke();
    text(c, '!', x, y + s * 0.1, s * 0.55, '#1c1917');
  } else if (kind === 'exposure') {
    c.fillStyle = 'rgba(249,115,22,0.25)'; c.strokeStyle = '#ea580c'; c.setLineDash([10, 6]);
    c.strokeRect(x - s * 0.9, y - s * 0.6, s * 1.8, s * 1.2); c.fillRect(x - s * 0.9, y - s * 0.6, s * 1.8, s * 1.2); c.setLineDash([]);
    text(c, 'EXP', x, y, s * 0.42, '#9a3412');
  } else if (kind === 'command') {
    c.fillStyle = '#16a34a'; c.strokeStyle = '#14532d';
    c.beginPath(); c.roundRect(x - s * 0.9, y - s * 0.4, s * 1.8, s * 0.8, 8); c.fill(); c.stroke();
    text(c, 'IC', x, y, s * 0.55);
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
