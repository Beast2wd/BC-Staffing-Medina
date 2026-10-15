import { useEffect, useRef, useState } from 'react';
import { Eraser, Pen, Undo2, Trash2, Save, Loader2, ArrowLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { STAMPS, STAMP_GROUPS, DEFAULT_LABEL, drawStamp, hitStamp } from './sketchStamps';

const previewStamp = (el, kind) => { const c = el.getContext('2d'); c.clearRect(0, 0, 28, 28); drawStamp(c, { kind, x: 14, y: 14, s: kind === 'wind' ? 8 : kind.startsWith('exp_') ? 12 : 16, dx: 10, dy: 0 }); };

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
  const [stamp, setStamp] = useState(null);
  const [label, setLabel] = useState('');
  const [editing, setEditing] = useState(null); // placed Engine/Truck/Command stamp whose label is being typed
  const [leaving, setLeaving] = useState(false);
  const drag = useRef(null); // { st, ox, oy, moved, id } while a placed stamp is being moved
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
    if (s.kind) { drawStamp(c, s); return; }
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
    strokes.current = []; setCount(0); bg.current = null; setHasBg(false); cur.current = null; setEditing(null); setLabel('');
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
    const p = pos(e);
    if (stamp) { // tap-to-place symbol; the wind arrow follows the drag for direction
      cur.current = { kind: stamp, x: p.x, y: p.y, dx: 1, dy: 0, s: size >= 12 ? 84 : size >= 6 ? 64 : 48, id: e.pointerId, stamp: true, label: STAMPS[stamp].editable ? label : undefined };
      strokes.current.push(cur.current); redraw();
      setEditing(STAMPS[stamp].editable ? cur.current : null);
      return;
    }
    if (!eraser) { // press a placed stamp: drag to move it, tap to edit a unit label
      const hit = hitStamp(strokes.current, p);
      if (hit) { drag.current = { st: hit, ox: p.x - hit.x, oy: p.y - hit.y, moved: false, id: e.pointerId }; cur.current = null; return; }
    }
    setEditing(null);
    const pressure = e.pointerType === 'pen' && e.pressure ? 0.6 + e.pressure : 1;
    cur.current = { color, size: size * pressure, eraser, pts: [p], pen: e.pointerType === 'pen', id: e.pointerId };
    strokes.current.push(cur.current); redraw();
  };
  const move = (e) => {
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      e.preventDefault(); const p = pos(e);
      const nx = p.x - d.ox, ny = p.y - d.oy;
      if (!d.moved && Math.hypot(nx - d.st.x, ny - d.st.y) < 6) return;
      d.moved = true; d.st.x = nx; d.st.y = ny; redraw(); return;
    }
    const s = cur.current; if (!s || s.id !== e.pointerId || !ctx.current) return;
    e.preventDefault();
    if (s.stamp) { if (s.kind === 'wind') { const p = pos(e); s.dx = p.x - s.x; s.dy = p.y - s.y; redraw(); } return; }
    const evs = e.nativeEvent.getCoalescedEvents?.() || [e];
    for (const ev of evs) s.pts.push(pos(ev));
    const c = ctx.current; c.lineCap = 'round'; c.lineJoin = 'round'; paint(c, { ...s, pts: s.pts.slice(-Math.max(2, evs.length + 1)) });
  };
  const up = (e) => {
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      drag.current = null;
      if (!d.moved && STAMPS[d.st.kind]?.editable) { setEditing(d.st); setLabel(d.st.label || ''); }
      return;
    }
    if (cur.current?.id === e.pointerId) { cur.current = null; setCount(strokes.current.length); }
  };
  const back = () => { if (count) setLeaving(true); else onOpenChange(false); };
  const undo = () => { const s = strokes.current.pop(); if (s === editing) setEditing(null); setCount(strokes.current.length); redraw(); };
  const clear = () => { strokes.current = []; setCount(0); setEditing(null); redraw(); };
  const onLabel = (v) => { const t = v.slice(0, 10).toUpperCase(); setLabel(t); if (editing) { editing.label = t; redraw(); } };
  const pickStamp = (k) => { setStamp(s => s === k ? null : k); setEraser(false); setEditing(null); if (!STAMPS[k].editable) setLabel(''); };
  const showLabel = editing || (stamp && STAMPS[stamp].editable);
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
          <div className="flex items-center gap-3 pr-8">
            <Button type="button" size="sm" variant="outline" onClick={back} className="gap-1.5" data-testid="sketch-back"><ArrowLeft className="h-4 w-4" /> Back to form</Button>
            <DialogTitle className="font-heading uppercase tracking-wide">Map / Sketch</DialogTitle>
          </div>
          <DialogDescription className="text-xs">Draw with a finger, Apple Pencil or mouse. Saved as a photo on this ICS 201 and printed with the form.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2" data-testid="sketch-tools">
          {COLORS.map(([c, name]) => <button key={c} type="button" title={name} onClick={() => { setColor(c); setEraser(false); setStamp(null); setEditing(null); }} className={`h-8 w-8 rounded-full border-2 ${color === c && !eraser && !stamp ? 'border-white scale-110' : 'border-zinc-700'}`} style={{ background: c }} data-testid={`sketch-color-${name.toLowerCase()}`} />)}
          <span className="mx-1 h-6 w-px bg-zinc-700" />
          {[[3, 'Thin'], [6, 'Medium'], [12, 'Thick']].map(([s, n]) => <button key={s} type="button" title={n} onClick={() => setSize(s)} className={`flex h-8 w-8 items-center justify-center rounded-md border ${size === s ? 'border-sky-400 bg-sky-500/20' : 'border-zinc-700'}`} data-testid={`sketch-size-${n.toLowerCase()}`}><span className="rounded-full bg-current" style={{ width: s + 2, height: s + 2 }} /></button>)}
          <Button type="button" size="sm" variant={eraser ? 'default' : 'outline'} onClick={() => { setEraser(v => !v); setStamp(null); setEditing(null); }} className="gap-1" data-testid="sketch-eraser">{eraser ? <Pen className="h-4 w-4" /> : <Eraser className="h-4 w-4" />} {eraser ? 'Pen' : 'Eraser'}</Button>
          <Button type="button" size="sm" variant="outline" onClick={undo} disabled={!count} className="gap-1" data-testid="sketch-undo"><Undo2 className="h-4 w-4" /> Undo</Button>
          <Button type="button" size="sm" variant="outline" onClick={clear} disabled={!count} className="gap-1 text-red-300" data-testid="sketch-clear"><Trash2 className="h-4 w-4" /> Clear</Button>
          <Button type="button" size="sm" onClick={save} disabled={saving || (!count && !hasBg)} className="ml-auto gap-1 bg-sky-700 hover:bg-sky-600" data-testid="sketch-save">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save to form</Button>
        </div>
        <div className="flex flex-col gap-1.5" data-testid="sketch-stamps">
          {STAMP_GROUPS.map(([g, keys]) => (
            <div key={g} className="flex flex-wrap items-center gap-1.5" data-testid={`sketch-stamp-group-${g.toLowerCase()}`}>
              <span className="w-[72px] shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">{g}</span>
              {keys.map(k => (
                <button key={k} type="button" title={STAMPS[k].hint} onClick={() => pickStamp(k)}
                  className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${stamp === k ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`sketch-stamp-${k}`}>
                  <canvas ref={el => el && previewStamp(el, k)} width={28} height={28} className="h-5 w-5" /> {STAMPS[k].label}
                </button>
              ))}
            </div>
          ))}
          <div className="flex min-h-7 flex-wrap items-center gap-2 pl-[72px]">
              {showLabel && (
                <label className="flex items-center gap-1.5 text-xs text-sky-200">
                  <span className="whitespace-nowrap">{editing ? `Label for placed ${STAMPS[editing.kind].label}` : 'Unit #'}</span>
                  <Input value={label} onChange={e => onLabel(e.target.value)} placeholder={DEFAULT_LABEL[(editing || { kind: stamp }).kind]} maxLength={10}
                    className="h-7 w-28 bg-zinc-900 text-xs uppercase" autoCapitalize="characters" data-testid="sketch-stamp-label" />
                  {editing && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditing(null)} data-testid="sketch-stamp-label-done">Done</Button>}
                </label>
              )}
              {stamp && <span className="text-[11px] text-sky-300" data-testid="sketch-stamp-hint">{STAMPS[stamp].hint} · size follows the pen width</span>}
              {!stamp && !editing && <span className="text-[11px] text-muted-foreground">Pick a stamp and tap the map · drag a placed stamp to move it · tap a unit stamp to change its label</span>}
            </div>
        </div>
        <div className="overflow-hidden rounded-md border border-zinc-700 bg-white">
          <canvas ref={setCanvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
            style={{ width: '100%', aspectRatio: `${W} / ${H}`, touchAction: 'none', display: 'block', cursor: 'crosshair' }} data-testid="sketch-canvas" />
        </div>
        <AlertDialog open={leaving} onOpenChange={setLeaving}>
          <AlertDialogContent data-testid="sketch-leave-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
              <AlertDialogDescription>This sketch hasn't been saved to the form yet. Go back and lose it, or stay and tap "Save to form".</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel data-testid="sketch-leave-stay">Stay</AlertDialogCancel>
              <AlertDialogAction onClick={() => { setLeaving(false); onOpenChange(false); }} className="bg-red-600 hover:bg-red-500" data-testid="sketch-leave-discard">Discard & go back</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
};
