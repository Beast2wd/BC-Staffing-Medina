import { useEffect, useRef, useState } from 'react';
import { Eraser, Pen, Undo2, Trash2, Save, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';

const COLORS = [['#111111', 'Black'], ['#dc2626', 'Red'], ['#2563eb', 'Blue'], ['#16a34a', 'Green'], ['#ea580c', 'Orange']];
const W = 1600, H = 1100; // landscape, letter-ish aspect — exported as the map page

// Finger / Apple Pencil / mouse sketch pad for the ICS 201 map. Saves a PNG through onSave(blob).
export const SketchPad = ({ open, onOpenChange, onSave, background }) => {
  const canvas = useRef(null);
  const ctx = useRef(null);
  const strokes = useRef([]);
  const cur = useRef(null);
  const [color, setColor] = useState('#111111');
  const [size, setSize] = useState(4);
  const [eraser, setEraser] = useState(false);
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState(0);
  const [hasBg, setHasBg] = useState(false);
  const bg = useRef(null);

  const redraw = () => {
    const c = ctx.current; if (!c) return;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
    if (bg.current) c.drawImage(bg.current, 0, 0, W, H);
    else { c.strokeStyle = '#e5e7eb'; c.lineWidth = 1; for (let x = 100; x < W; x += 100) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (let y = 100; y < H; y += 100) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } }
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const s of strokes.current) paint(c, s);
    c.restore();
  };
  const paint = (c, s) => {
    if (s.pts.length < 1) return;
    c.globalCompositeOperation = s.eraser ? 'destination-out' : 'source-over';
    c.strokeStyle = s.color; c.lineWidth = s.eraser ? s.size * 6 : s.size;
    c.beginPath(); c.moveTo(s.pts[0].x, s.pts[0].y);
    for (let i = 1; i < s.pts.length; i++) c.lineTo(s.pts[i].x, s.pts[i].y);
    if (s.pts.length === 1) c.lineTo(s.pts[0].x + 0.1, s.pts[0].y);
    c.stroke(); c.globalCompositeOperation = 'source-over';
  };
  useEffect(() => {
    if (!open) return undefined;
    strokes.current = []; setCount(0); bg.current = null; setHasBg(false); cur.current = null;
    if (background) { const img = new Image(); img.onload = () => { bg.current = img; setHasBg(true); redraw(); }; img.src = background; }
    redraw();
    return undefined;
  }, [open, background]); // eslint-disable-line react-hooks/exhaustive-deps
  // Dialog content mounts a tick after `open` flips, so the 2D context is set up from the ref callback, not the effect
  const setCanvas = (el) => {
    canvas.current = el;
    if (!el) { ctx.current = null; return; }
    if (el.width !== W) { el.width = W; el.height = H; }
    ctx.current = el.getContext('2d'); redraw();
  };

  const pos = (e) => { const r = canvas.current.getBoundingClientRect(); return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) }; };
  const down = (e) => {
    if (!ctx.current) return;
    if (e.pointerType === 'touch' && cur.current?.pen) return; // palm while the Pencil is drawing
    e.preventDefault(); canvas.current.setPointerCapture(e.pointerId);
    const pressure = e.pointerType === 'pen' && e.pressure ? 0.6 + e.pressure : 1;
    cur.current = { color, size: size * pressure, eraser, pts: [pos(e)], pen: e.pointerType === 'pen', id: e.pointerId };
    strokes.current.push(cur.current); redraw();
  };
  const move = (e) => {
    const s = cur.current; if (!s || s.id !== e.pointerId || !ctx.current) return;
    e.preventDefault();
    const evs = e.nativeEvent.getCoalescedEvents?.() || [e];
    for (const ev of evs) s.pts.push(pos(ev));
    const c = ctx.current; c.lineCap = 'round'; c.lineJoin = 'round'; paint(c, { ...s, pts: s.pts.slice(-Math.max(2, evs.length + 1)) });
  };
  const up = (e) => { if (cur.current?.id === e.pointerId) { cur.current = null; setCount(strokes.current.length); } };
  const undo = () => { strokes.current.pop(); setCount(strokes.current.length); redraw(); };
  const clear = () => { strokes.current = []; setCount(0); redraw(); };
  const save = () => {
    setSaving(true);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const oc = out.getContext('2d'); oc.fillStyle = '#ffffff'; oc.fillRect(0, 0, W, H); oc.drawImage(canvas.current, 0, 0); // flatten erased holes to white
    out.toBlob(async (blob) => { try { await onSave(blob); onOpenChange(false); } finally { setSaving(false); } }, 'image/png');
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[96vw] sm:max-w-5xl p-3 sm:p-4" data-testid="sketch-pad">
        <DialogHeader className="space-y-0.5">
          <DialogTitle className="font-heading uppercase tracking-wide">Map / Sketch</DialogTitle>
          <DialogDescription className="text-xs">Draw with a finger, Apple Pencil or mouse. Saved as a photo on this ICS 201 and printed with the form.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2" data-testid="sketch-tools">
          {COLORS.map(([c, name]) => <button key={c} type="button" title={name} onClick={() => { setColor(c); setEraser(false); }} className={`h-8 w-8 rounded-full border-2 ${color === c && !eraser ? 'border-white scale-110' : 'border-zinc-700'}`} style={{ background: c }} data-testid={`sketch-color-${name.toLowerCase()}`} />)}
          <span className="mx-1 h-6 w-px bg-zinc-700" />
          {[[3, 'Thin'], [6, 'Medium'], [12, 'Thick']].map(([s, n]) => <button key={s} type="button" title={n} onClick={() => setSize(s)} className={`flex h-8 w-8 items-center justify-center rounded-md border ${size === s ? 'border-sky-400 bg-sky-500/20' : 'border-zinc-700'}`} data-testid={`sketch-size-${n.toLowerCase()}`}><span className="rounded-full bg-current" style={{ width: s + 2, height: s + 2 }} /></button>)}
          <Button type="button" size="sm" variant={eraser ? 'default' : 'outline'} onClick={() => setEraser(v => !v)} className="gap-1" data-testid="sketch-eraser">{eraser ? <Pen className="h-4 w-4" /> : <Eraser className="h-4 w-4" />} {eraser ? 'Pen' : 'Eraser'}</Button>
          <Button type="button" size="sm" variant="outline" onClick={undo} disabled={!count} className="gap-1" data-testid="sketch-undo"><Undo2 className="h-4 w-4" /> Undo</Button>
          <Button type="button" size="sm" variant="outline" onClick={clear} disabled={!count} className="gap-1 text-red-300" data-testid="sketch-clear"><Trash2 className="h-4 w-4" /> Clear</Button>
          <Button type="button" size="sm" onClick={save} disabled={saving || (!count && !hasBg)} className="ml-auto gap-1 bg-sky-700 hover:bg-sky-600" data-testid="sketch-save">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save to form</Button>
        </div>
        <div className="overflow-hidden rounded-md border border-zinc-700 bg-white">
          <canvas ref={setCanvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
            style={{ width: '100%', aspectRatio: `${W} / ${H}`, touchAction: 'none', display: 'block', cursor: 'crosshair' }} data-testid="sketch-canvas" />
        </div>
      </DialogContent>
    </Dialog>
  );
};
