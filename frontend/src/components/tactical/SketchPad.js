import { useEffect, useRef, useState } from 'react';
import { Eraser, Pen, Undo2, Trash2, Save, Loader2, ArrowLeft, X, Plus, Minus, RotateCcw, RotateCw, Download } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { STAMPS, STAMP_GROUPS, DEFAULT_LABEL, drawStamp, drawSelection, hitStamp, hitCorner, toLocal, toWorld } from './sketchStamps';

const previewStamp = (el, kind) => { const c = el.getContext('2d'); c.clearRect(0, 0, 28, 28); drawStamp(c, { kind, x: 14, y: 14, s: kind === 'wind' ? 8 : kind === 'plume' ? 3.4 : kind === 'building' || kind.startsWith('zone_') ? 7 : kind === 'decon' ? 8 : kind.startsWith('exp_') ? 12 : kind === 'text' ? 30 : 16, dx: 10, dy: 0, label: kind === 'text' ? 'Aa' : undefined }); };
const LABEL_CAPTION = { text: 'Text', building: 'Name', cp: 'Label' };
const LABEL_HINT = { text: 'Street name or note', building: 'Optional (e.g. Residence, Bldg 2)', cp: 'e.g. CP / BC1', vehicle: 'V1', block: 'E10', patient: 'P1' };

const COLORS = [['#111111', 'Black'], ['#dc2626', 'Red'], ['#2563eb', 'Blue'], ['#16a34a', 'Green'], ['#ea580c', 'Orange']];
const W = 1600, H = 1100; // landscape, letter-ish aspect — exported as the map page

// Finger / Apple Pencil / mouse sketch pad for the ICS 201 map. Saves a PNG through onSave(blob). `standalone` fills its own browser window.
export const SketchPad = ({ open, onOpenChange, onSave, onDiscard, background, initial, plume, standalone = false, fileName = 'sketch', backLabel = 'Back to ICS form', title = 'Map / Sketch', description = 'Draw with a finger, Apple Pencil or mouse. Saved as a photo on this ICS 201 and printed with the form.', saveLabel = 'Save to form' }) => {
  const canvas = useRef(null);
  const ctx = useRef(null);
  const strokes = useRef([]);
  const cur = useRef(null);
  const [color, setColor] = useState('#111111');
  const [size, setSize] = useState(4);
  const [eraser, setEraser] = useState(false);
  const [stamp, setStamp] = useState(null);
  const [label, setLabel] = useState('');
  const [editing, setEditingState] = useState(null); // selected placed stamp (label edit / remove)
  const sel = useRef(null);
  const setEditing = (s) => { sel.current = s; setEditingState(s); };
  const [leaving, setLeaving] = useState(false);
  const [, bump] = useState(0);
  const drag = useRef(null); // { st, ox, oy, moved, id } while a placed stamp is being moved
  const hold = useRef(null); // long-press timer on a previously placed stamp
  const pinch = useRef(null); // { st, d0, s0, a0, r0, bw0, bh0 } two-finger resize + rotate of the selected stamp
  const corner = useRef(null); // { st, sx, sy, id } dragging a building corner handle
  const pointers = useRef(new Map());
  const pop = useRef(null); // stamp drawn slightly enlarged while it's being moved / pinched
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState(0);
  const [hasBg, setHasBg] = useState(false);
  const bg = useRef(null);
  const snapshot = useRef('[]'); // strokes as last loaded / saved — the leave prompt only fires when they differ
  const serialize = () => JSON.stringify(strokes.current.map(({ id, pen, w, h, ring, ...rest }) => rest)); // drop per-session fields; keep strokes, stamps, labels, size, rotation
  const isDirty = () => serialize() !== snapshot.current;
  useEffect(() => {
    if (!standalone) return undefined;
    const guard = (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [standalone]); // eslint-disable-line react-hooks/exhaustive-deps

  const redraw = (forExport = false) => {
    const c = ctx.current; if (!c) return;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
    if (bg.current) c.drawImage(bg.current, 0, 0, W, H);
    else { c.strokeStyle = '#e5e7eb'; c.lineWidth = 1; for (let x = 100; x < W; x += 100) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (let y = 100; y < H; y += 100) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } }
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const s of strokes.current) paint(c, !forExport && s === pop.current ? { ...s, s: s.s * 1.15 } : s);
    if (!forExport && sel.current && strokes.current.includes(sel.current)) drawSelection(c, sel.current);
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
    strokes.current = Array.isArray(initial) ? initial.map(s => ({ ...s, pts: s.pts ? s.pts.map(p => ({ ...p })) : undefined })) : []; setCount(strokes.current.length); setStamp(null); setEraser(false); bg.current = null; setHasBg(false); cur.current = null; setEditing(null); setLabel(''); clearHold(); drag.current = null; pinch.current = null; corner.current = null; pop.current = null; pointers.current.clear();
    if (background) { const img = new Image(); img.onload = () => { bg.current = img; setHasBg(true); redraw(); }; img.src = background; }
    snapshot.current = serialize();
    redraw();
    return undefined;
  }, [open, background, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  // Dialog content mounts a tick after `open` flips, so the 2D context is set up from the ref callback, not the effect
  const setCanvas = (el) => {
    canvas.current = el;
    if (!el) { ctx.current = null; return; }
    if (el.width !== W) { el.width = W; el.height = H; }
    ctx.current = el.getContext('2d'); redraw();
  };

  const pos = (e) => { const r = canvas.current.getBoundingClientRect(); return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) }; };
  const S_MIN = 24, S_MAX = 260;
  const startDrag = (st, p, id) => { drag.current = { st, ox: p.x - st.x, oy: p.y - st.y, moved: false, id }; pop.current = st; cur.current = null; redraw(); };
  const popStamp = (st, p, id) => { // long-press: the stamp "pops" so you know it can be moved
    setEditing(st); setLabel(st.label || ''); startDrag(st, p, id); drag.current.moved = true; navigator.vibrate?.(15);
  };
  const clearHold = () => { if (hold.current) { clearTimeout(hold.current.t); hold.current = null; } };
  const place = (p, id) => {
    const fresh = editing ? '' : label; // typing after a placement edits that stamp; the next tap starts a new blank one
    const s = size >= 12 ? 84 : size >= 6 ? 64 : 48;
    cur.current = { kind: stamp, x: p.x, y: p.y, dx: 1, dy: 0, s, rot: 0, id, stamp: true, label: STAMPS[stamp].editable ? fresh : undefined, color: stamp === 'text' ? color : undefined, ...(stamp === 'building' ? { bw: s * 1.4, bh: s * 1.4 } : {}), ...(stamp === 'plume' && plume ? plume : {}) };
    strokes.current.push(cur.current);
    setLabel(fresh); setEditing(cur.current); redraw();
  };
  const down = (e) => {
    if (!ctx.current) return;
    if (e.pointerType === 'touch' && cur.current?.pen) return; // palm while the Pencil is drawing
    e.preventDefault(); canvas.current.setPointerCapture(e.pointerId);
    const p = pos(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) { // second finger → pinch / twist the selected stamp (or the stamp under the first finger)
      const [a, b] = [...pointers.current.values()];
      const other = [...pointers.current.keys()].find(id => id !== e.pointerId);
      let target = editing || drag.current?.st || hold.current?.hit || null;
      if (!target && !eraser) target = hitStamp(strokes.current, a) || hitStamp(strokes.current, b);
      if (target) {
        if (cur.current && !cur.current.stamp && cur.current.id === other) strokes.current = strokes.current.filter(s => s !== cur.current); // first finger had started a pen dot — drop it
        pinch.current = { st: target, d0: Math.hypot(a.x - b.x, a.y - b.y), s0: target.s, a0: Math.atan2(b.y - a.y, b.x - a.x), r0: target.rot || 0, bw0: target.bw, bh0: target.bh };
        drag.current = null; corner.current = null; clearHold(); cur.current = null; pop.current = target;
        if (target !== editing) { setEditing(target); setLabel(target.label || ''); }
        redraw();
        return;
      }
    }
    if (editing && !eraser) { // corner handle of the selected building → stretch it
      const hc = hitCorner(editing, p);
      if (hc) { corner.current = { st: editing, ...hc, id: e.pointerId }; cur.current = null; return; }
    }
    const hit = eraser ? null : hitStamp(strokes.current, p);
    if (stamp) {
      if (hit && hit === editing) { startDrag(hit, p, e.pointerId); return; } // the stamp just placed stays movable
      if (hit) { hold.current = { id: e.pointerId, p, hit, t: setTimeout(() => { hold.current = null; popStamp(hit, p, e.pointerId); }, 380) }; return; }
      place(p, e.pointerId); return;
    }
    if (hit) { startDrag(hit, p, e.pointerId); return; }
    setEditing(null);
    const pressure = e.pointerType === 'pen' && e.pressure ? 0.6 + e.pressure : 1;
    cur.current = { color, size: size * pressure, eraser, pts: [p], pen: e.pointerType === 'pen', id: e.pointerId };
    strokes.current.push(cur.current); redraw();
  };
  const move = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, pos(e));
    const pz = pinch.current;
    if (pz) {
      e.preventDefault();
      if (pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        const k = Math.min(S_MAX, Math.max(S_MIN, pz.s0 * Math.hypot(a.x - b.x, a.y - b.y) / pz.d0)) / pz.s0;
        pz.st.s = pz.s0 * k; if (pz.bw0) { pz.st.bw = pz.bw0 * k; pz.st.bh = pz.bh0 * k; }
        pz.st.rot = pz.r0 + (Math.atan2(b.y - a.y, b.x - a.x) - pz.a0);
        redraw();
      }
      return;
    }
    const cn = corner.current;
    if (cn && cn.id === e.pointerId) { // drag a corner: the opposite corner stays put
      e.preventDefault();
      const st = cn.st, lp = toLocal(st, pos(e)), oc = { x: -cn.sx * st.w, y: -cn.sy * st.h };
      const bw = Math.max(30, Math.abs(lp.x - oc.x) / 2), bh = Math.max(30, Math.abs(lp.y - oc.y) / 2);
      const centre = toWorld(st, { x: (lp.x + oc.x) / 2, y: (lp.y + oc.y) / 2 });
      st.x = centre.x; st.y = centre.y; st.bw = bw; st.bh = bh; redraw(); return;
    }
    const h = hold.current;
    if (h && h.id === e.pointerId) { // moved before the long press fired → it was a placement after all
      const p = pos(e);
      if (Math.hypot(p.x - h.p.x, p.y - h.p.y) < 8) return;
      clearHold(); place(h.p, e.pointerId);
    }
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      e.preventDefault(); const p = pos(e);
      const nx = p.x - d.ox, ny = p.y - d.oy;
      if (!d.moved && Math.hypot(nx - d.st.x, ny - d.st.y) < 6) return;
      d.moved = true; d.st.x = nx; d.st.y = ny; redraw(); return;
    }
    const s = cur.current; if (!s || s.id !== e.pointerId || !ctx.current) return;
    e.preventDefault();
    if (s.stamp) { const p = pos(e); if (s.kind === 'wind') { s.dx = p.x - s.x; s.dy = p.y - s.y; redraw(); } else if (s.kind === 'plume' && Math.hypot(p.x - s.x, p.y - s.y) > 12) { s.rot = Math.atan2(p.y - s.y, p.x - s.x); redraw(); } return; }
    const evs = e.nativeEvent.getCoalescedEvents?.() || [e];
    for (const ev of evs) s.pts.push(pos(ev));
    const c = ctx.current; c.lineCap = 'round'; c.lineJoin = 'round'; paint(c, { ...s, pts: s.pts.slice(-Math.max(2, evs.length + 1)) });
  };
  const up = (e) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) { snap(pinch.current.st); pinch.current = null; pop.current = null; redraw(); bump(n => n + 1); } return; }
    if (corner.current?.id === e.pointerId) { snap(corner.current.st); corner.current = null; redraw(); return; }
    const h = hold.current;
    if (h && h.id === e.pointerId) { clearHold(); place(h.p, e.pointerId); cur.current = null; setStamp(null); setCount(strokes.current.length); return; } // quick tap → new stamp; tool goes back to the pen (one stamp per legend tap)
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      drag.current = null; pop.current = null;
      setEditing(d.st); setLabel(d.st.label || ''); // tapping or moving a stamp selects it (resize / rotate / label)
      redraw(); return;
    }
    if (cur.current?.id === e.pointerId) { if (cur.current.stamp) setStamp(null); cur.current = null; setCount(strokes.current.length); } // a placed stamp stays selected (move / resize / rotate); the next tap on empty canvas draws
  };
  // Tidy up after a gesture: rotation within 6° of 0/90/180/270 snaps square; a building within 8% of square becomes square.
  const snap = (st) => {
    const q = Math.PI / 2, r = st.rot || 0, near = Math.round(r / q) * q;
    if (Math.abs(r - near) < (6 * Math.PI) / 180) st.rot = ((near % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (st.bw && st.bh && Math.abs(st.bw - st.bh) / Math.max(st.bw, st.bh) < 0.08) { const m = (st.bw + st.bh) / 2; st.bw = m; st.bh = m; }
  };
  const resize = (f) => { if (!editing) return; const ns = Math.min(S_MAX, Math.max(S_MIN, Math.round(editing.s * f))), k = ns / editing.s; editing.s = ns; if (editing.bw) { editing.bw *= k; editing.bh *= k; } redraw(); bump(n => n + 1); };
  const rotate = (deg) => { if (!editing) return; editing.rot = (editing.rot || 0) + deg * Math.PI / 180; snap(editing); redraw(); };
  const back = () => { if (isDirty()) setLeaving(true); else onOpenChange(false); };
  const undo = () => { const s = strokes.current.pop(); if (s === editing) setEditing(null); setCount(strokes.current.length); redraw(); };
  const clear = () => { strokes.current = []; setCount(0); setEditing(null); redraw(); };
  const removeStamp = () => { strokes.current = strokes.current.filter(s => s !== editing); setEditing(null); setCount(strokes.current.length); redraw(); };
  const editKind = editing ? editing.kind : stamp;
  const labelMax = (editKind && STAMPS[editKind].max) || 10;
  const onLabel = (v) => { const t = LABEL_CAPTION[editKind] ? v.slice(0, labelMax) : v.slice(0, labelMax).toUpperCase(); setLabel(t); if (editing) { editing.label = t; redraw(); } };
  const pickStamp = (k) => { setStamp(s => s === k ? null : k); setEraser(false); setEditing(null); setLabel(''); redraw(); };
  const showLabel = editKind && STAMPS[editKind].editable;
  const done = () => { setEditing(null); setLabel(''); redraw(); };
  const flatten = () => {
    redraw(true);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const oc = out.getContext('2d'); oc.fillStyle = '#ffffff'; oc.fillRect(0, 0, W, H); oc.drawImage(canvas.current, 0, 0); // flatten erased holes to white
    return out;
  };
  const save = () => {
    setSaving(true);
    const out = flatten();
    const data = JSON.parse(serialize());
    out.toBlob(async (blob) => { try { await onSave(blob, data); snapshot.current = serialize(); if (!standalone) onOpenChange(false); } catch { /* toast shown by caller */ } finally { setSaving(false); redraw(); } }, 'image/png');
  };
  // Save to device: iOS/iPadOS share sheet (Save to Files / Photos / AirDrop); desktop browsers download the PNG.
  const [exporting, setExporting] = useState(false);
  const download = () => {
    setExporting(true);
    flatten().toBlob(async (blob) => {
      try {
        const name = `${fileName}.png`, file = new File([blob], name, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
        const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      } finally { setExporting(false); redraw(); }
    }, 'image/png');
  };
  const header = (
    <>
      <div className="flex items-center gap-3 pr-8">
        <Button type="button" size="sm" variant="outline" onClick={back} className="gap-1.5" data-testid="sketch-back"><ArrowLeft className="h-4 w-4" /> {backLabel}</Button>
        {standalone ? <h1 className="font-heading text-lg uppercase tracking-wide" data-testid="sketch-title">{title}</h1> : <DialogTitle className="font-heading uppercase tracking-wide">{title}</DialogTitle>}
      </div>
      {standalone ? <p className="text-xs text-muted-foreground">{description}</p> : <DialogDescription className="text-xs">{description}</DialogDescription>}
    </>
  );
  const body = (
    <>
        {standalone ? <div className="space-y-0.5">{header}</div> : <DialogHeader className="space-y-0.5">{header}</DialogHeader>}
        <div className="flex flex-wrap items-center gap-2" data-testid="sketch-tools">
          {COLORS.map(([c, name]) => <button key={c} type="button" title={name} onClick={() => { setColor(c); setEraser(false); setStamp(null); setEditing(null); redraw(); }} className={`h-8 w-8 rounded-full border-2 ${color === c && !eraser && !stamp ? 'border-white scale-110' : 'border-zinc-700'}`} style={{ background: c }} data-testid={`sketch-color-${name.toLowerCase()}`} />)}
          <span className="mx-1 h-6 w-px bg-zinc-700" />
          {[[3, 'Thin'], [6, 'Medium'], [12, 'Thick']].map(([s, n]) => <button key={s} type="button" title={n} onClick={() => setSize(s)} className={`flex h-8 w-8 items-center justify-center rounded-md border ${size === s ? 'border-sky-400 bg-sky-500/20' : 'border-zinc-700'}`} data-testid={`sketch-size-${n.toLowerCase()}`}><span className="rounded-full bg-current" style={{ width: s + 2, height: s + 2 }} /></button>)}
          <Button type="button" size="sm" variant={eraser ? 'default' : 'outline'} onClick={() => { setEraser(v => !v); setStamp(null); setEditing(null); redraw(); }} className="gap-1" data-testid="sketch-eraser">{eraser ? <Pen className="h-4 w-4" /> : <Eraser className="h-4 w-4" />} {eraser ? 'Pen' : 'Eraser'}</Button>
          <Button type="button" size="sm" variant="outline" onClick={undo} disabled={!count} className="gap-1" data-testid="sketch-undo"><Undo2 className="h-4 w-4" /> Undo</Button>
          <Button type="button" size="sm" variant="outline" onClick={clear} disabled={!count} className="gap-1 text-red-300" data-testid="sketch-clear"><Trash2 className="h-4 w-4" /> Clear</Button>
          <Button type="button" size="sm" variant="outline" onClick={download} disabled={exporting || (!count && !hasBg)} className="ml-auto gap-1 border-emerald-500/60 text-emerald-200" title="Save the PNG to this device (iPad: Save to Files / Photos)" data-testid="sketch-download">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save to device</Button>
          <Button type="button" size="sm" onClick={save} disabled={saving || (!count && !hasBg)} className="gap-1 bg-sky-700 hover:bg-sky-600" data-testid="sketch-save">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {saveLabel}</Button>
        </div>
        <div className={standalone ? 'flex flex-wrap items-center gap-x-1.5 gap-y-1' : 'flex flex-col gap-1.5'} data-testid="sketch-stamps">
          {STAMP_GROUPS.map(([g, keys]) => (
            <div key={g} className={`flex flex-wrap items-center gap-1.5 ${standalone ? 'mr-2' : ''}`} data-testid={`sketch-stamp-group-${g.toLowerCase()}`}>
              <span className={`${standalone ? 'w-auto' : 'w-[72px]'} shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground`}>{g}</span>
              {keys.map(k => (
                <button key={k} type="button" title={STAMPS[k].hint} onClick={() => pickStamp(k)}
                  className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${stamp === k ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`sketch-stamp-${k}`}>
                  <canvas ref={el => el && previewStamp(el, k)} width={28} height={28} className="h-5 w-5" /> {STAMPS[k].label}
                </button>
              ))}
            </div>
          ))}
          <div className={`flex min-h-7 flex-wrap items-center gap-2 ${standalone ? 'basis-full' : 'pl-[72px]'}`}>
              {editing && <span className="text-xs text-sky-200" data-testid="sketch-selected">{STAMPS[editing.kind].label} selected <span className="text-[10px] text-muted-foreground">— drag to move · pinch or +/− to size · two fingers to turn · tap a legend stamp to place another</span></span>}
              {showLabel && (
                <label className="flex items-center gap-1.5 text-xs text-sky-200">
                  <span className="whitespace-nowrap">{LABEL_CAPTION[editKind] || 'Unit #'}</span>
                  <Input value={label} onChange={e => onLabel(e.target.value)} placeholder={LABEL_HINT[editKind] || DEFAULT_LABEL[editKind]} maxLength={labelMax}
                    className={`h-7 bg-zinc-900 text-xs ${LABEL_CAPTION[editKind] ? 'w-56' : 'w-28 uppercase'}`} autoCapitalize={LABEL_CAPTION[editKind] ? 'sentences' : 'characters'} data-testid="sketch-stamp-label" />
                </label>
              )}
              {editing && (
                <span className="flex items-center gap-1" data-testid="sketch-stamp-size">
                  <Button type="button" size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => resize(1 / 1.2)} disabled={editing.s <= S_MIN} title="Smaller" data-testid="sketch-stamp-smaller"><Minus className="h-3.5 w-3.5" /></Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => resize(1.2)} disabled={editing.s >= S_MAX} title="Bigger" data-testid="sketch-stamp-bigger"><Plus className="h-3.5 w-3.5" /></Button>
                  <Button type="button" size="sm" variant="outline" className="ml-1 h-7 w-7 p-0" onClick={() => rotate(-15)} title="Rotate left 15°" data-testid="sketch-stamp-rotate-left"><RotateCcw className="h-3.5 w-3.5" /></Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => rotate(15)} title="Rotate right 15°" data-testid="sketch-stamp-rotate-right"><RotateCw className="h-3.5 w-3.5" /></Button>
                </span>
              )}
              {editing && <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs text-red-300" onClick={removeStamp} data-testid="sketch-stamp-remove"><X className="h-3.5 w-3.5" /> Remove</Button>}
              {editing && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={done} data-testid="sketch-stamp-label-done">Done</Button>}
              {!editing && stamp && <span className="text-[11px] text-sky-300" data-testid="sketch-stamp-hint">{STAMPS[stamp].hint}{stamp === 'plume' && plume?.day ? ` · ${plume.product?.split(' · ')[0] || ''}: isolate ${plume.isolate}, protect ${plume.day} day / ${plume.night} night` : stamp === 'plume' ? ' · no ERG distances on this board yet — wedge uses generic proportions' : ''} · size follows the pen width</span>}
              {!stamp && !editing && <span className="text-[11px] text-muted-foreground">Pick a stamp and tap the map · drag a stamp to move it · hold an older stamp until it pops to move it · pinch to resize, twist two fingers to rotate · drag a building's corners to stretch it</span>}
            </div>
        </div>
        <div className={`flex justify-center overflow-hidden rounded-md border border-zinc-700 ${standalone ? 'min-h-0 flex-1 bg-zinc-800' : 'bg-white'}`}>
          <canvas ref={setCanvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} onContextMenu={e => e.preventDefault()}
            style={standalone ? { maxHeight: '100%', maxWidth: '100%', aspectRatio: `${W} / ${H}`, height: '100%', minHeight: 220, touchAction: 'none', display: 'block', cursor: 'crosshair', WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none' }
              : { height: 'min(calc(100dvh - 400px), calc(min(96vw, 1024px) * 0.66))', minHeight: 220, maxWidth: '100%', touchAction: 'none', display: 'block', cursor: 'crosshair', WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none' }} data-testid="sketch-canvas" />
        </div>
        <AlertDialog open={leaving} onOpenChange={setLeaving}>
          <AlertDialogContent data-testid="sketch-leave-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
              <AlertDialogDescription>{!count && !hasBg ? 'You cleared this sketch. Discarding removes the saved sketch from the incident.' : `This sketch hasn't been saved yet. Go back and lose it, or stay and tap "${saveLabel}".`}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel data-testid="sketch-leave-stay">Stay</AlertDialogCancel>
              <AlertDialogAction onClick={() => { setLeaving(false); const empty = !count && !hasBg; snapshot.current = serialize(); if (onDiscard) onDiscard({ empty }); else onOpenChange(false); }} className="bg-red-600 hover:bg-red-500" data-testid="sketch-leave-discard">{!count && !hasBg ? 'Delete sketch & go back' : 'Discard & go back'}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
    </>
  );
  if (standalone) return <div className="flex h-dvh flex-col gap-2 bg-background p-2 sm:p-3" data-testid="sketch-pad" data-standalone="true">{body}</div>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-2 max-h-[calc(100dvh-1rem)] max-w-[96vw] translate-y-0 gap-3 overflow-y-auto p-3 sm:max-w-5xl sm:p-4 data-[state=open]:slide-in-from-top-0 data-[state=closed]:slide-out-to-top-0" data-testid="sketch-pad">
        {body}
      </DialogContent>
    </Dialog>
  );
};
