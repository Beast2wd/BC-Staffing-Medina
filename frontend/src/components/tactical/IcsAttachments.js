import { useEffect, useRef, useState } from 'react';
import { Camera, FileImage, FileText, Loader2, Trash2, Upload, Map, PenTool, Star } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { SketchPad } from './SketchPad';
import { openSketchWindow, sketchChannel } from './sketchWindow';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { fmtClock } from './tacticalUtils';

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif';
const fmtSize = (n) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

// ICS 201 map / sketch attachments — a photo of the whiteboard sketch or a PDF site plan. Printed with the form.
// ERG distances → plume stamp parameters (feet) so the wedge and isolation ring draw to proportion.
const toFt = (t) => { const m = /([\d.]+)\s*(mi|ft|m|km)/i.exec(t || ''); if (!m) return null; const v = parseFloat(m[1]); return { mi: v * 5280, ft: v, m: v * 3.28, km: v * 3280 }[m[2].toLowerCase()]; };
export const plumeFrom = (erg) => {
  const d = erg?.distances; if (!d?.small) return null;
  const hwy = d.table3?.find(r => /highway/i.test(r.container)) || d.table3?.[0];
  const useT3 = /table 3/i.test(d.large?.day || '') && hwy;
  const day = useT3 ? hwy.day.moderate : d.large?.day || d.small.day, night = useT3 ? hwy.night.moderate : d.large?.night || d.small.night, isolate = useT3 ? hwy.isolate : d.large?.isolate || d.small.isolate;
  return { product: erg.names?.[0] ? `${erg.names[0]} · UN ${erg.un}` : `UN ${erg.un}`, isolate, day, night, isolateFt: toFt(isolate), dayFt: toFt(day), protectFt: Math.max(toFt(day) || 0, toFt(night) || 0) || null };
};

export const IcsAttachments = ({ api, baseUrl, locked, onMapChange, hazmat }) => {
  const [plume, setPlume] = useState(null);
  useEffect(() => { const un = hazmat?.material?.un; if (!un) { setPlume(null); return; } api.get(`/tactical/erg/${un}`).then(r => setPlume(plumeFrom(r.data))).catch(() => setPlume(null)); }, [api, hazmat?.material?.un]);
  const [items, setItems] = useState(null);
  const [mapId, setMapId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [sketch, setSketch] = useState(null); // { background?, initial?, replace? }
  const fileRef = useRef(null);
  const camRef = useRef(null);
  // chosen (or first) photo / sketch fills box 4 on page 1
  useEffect(() => { onMapChange?.(mapId ? thumbs[mapId] || null : null); }, [mapId, thumbs]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickAsMap = async (a) => {
    try { await api.post(`${baseUrl}/${a.id}/map`); setMapId(a.id); toast.success(`${a.name} now fills box 4`); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not set the map'); }
  };
  const load = () => api.get(baseUrl).then(r => { setItems(r.data.items); setMapId(r.data.map_id); }).catch(() => setItems([]));
  useEffect(() => { load(); }, [baseUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  // the stand-alone sketch window saves here — refresh when it tells us (or when this tab regains focus)
  useEffect(() => {
    const ch = sketchChannel(); const onMsg = (e) => { if (e.data?.base === baseUrl) load(); }; ch?.addEventListener('message', onMsg);
    window.addEventListener('focus', load);
    return () => { ch?.removeEventListener('message', onMsg); ch?.close(); window.removeEventListener('focus', load); };
  }, [baseUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sketching happens in its own browser window so the IC can flip between the form and the sketch; inline dialog only if the popup is blocked.
  const openSketch = (att, bgAtt, inline) => { if (!openSketchWindow({ base: baseUrl, att, bg: bgAtt, un: hazmat?.material?.un, mode: 'form' })) inline(); };
  useEffect(() => {
    (items || []).filter(a => a.content_type.startsWith('image/') && !thumbs[a.id]).forEach(a => {
      api.get(`${baseUrl}/${a.id}`, { responseType: 'blob' }).then(r => setThumbs(t => ({ ...t, [a.id]: URL.createObjectURL(r.data) }))).catch(() => {});
    });
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const upload = async (file, replaceId, sketchJson) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData(); fd.append('file', file); if (sketchJson) fd.append('sketch', sketchJson);
    try {
      const r = await api.post(baseUrl, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (replaceId) { await api.delete(`${baseUrl}/${replaceId}`).catch(() => {}); setItems(l => [...(l || []).filter(x => x.id !== replaceId), r.data]); if (replaceId === mapId) await api.post(`${baseUrl}/${r.data.id}/map`).catch(() => {}); }
      else setItems(l => [...(l || []), r.data]);
      load();
      toast.success(`${r.data.name} attached`);
    }
    catch (e) { toast.error(e?.response?.data?.detail || 'Upload failed'); throw e; }
    finally { setBusy(false); }
  };
  const saveSketch = async (blob, strokes) => {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/[^0-9]/g, '');
    // sketches on a blank grid stay editable (strokes + stamps kept); drawings over a photo are flattened
    await upload(new File([blob], `Sketch ${stamp}.png`, { type: 'image/png' }), sketch?.replace, sketch?.background ? null : JSON.stringify({ v: 1, strokes }));
  };
  const reopen = (a) => openSketch(a.id, null, async () => {
    try { const r = await api.get(`${baseUrl}/${a.id}/sketch`); setSketch({ initial: r.data.strokes, replace: a.id }); }
    catch { toast.error('Could not reopen this sketch'); }
  });
  const open = async (a) => {
    const r = await api.get(`${baseUrl}/${a.id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const remove = async (a) => {
    try { await api.delete(`${baseUrl}/${a.id}`); setItems(l => l.filter(x => x.id !== a.id)); toast.success('Attachment removed'); load(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not remove'); }
    setConfirm(null);
  };
  return (
    <div className="rounded-md border border-sky-500/40 bg-sky-500/5 p-3 space-y-2" data-testid="ics-attachments">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-heading text-sm uppercase tracking-wide text-sky-200 flex items-center gap-1.5"><Map className="h-4 w-4" /> Map / Sketch attachments</p>
        <span className="text-xs text-muted-foreground">The starred photo or sketch fills box 4 on page 1 · other files print as added pages · 10 MB each</span>
        {!locked && (
          <div className="ml-auto flex gap-2">
            <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { upload(e.target.files?.[0]).catch(() => {}); e.target.value = ''; }} data-testid="ics-attach-camera-input" />
            <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={e => { upload(e.target.files?.[0]).catch(() => {}); e.target.value = ''; }} data-testid="ics-attach-file-input" />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => openSketch(null, null, () => setSketch({}))} className="gap-1.5 border-sky-500/60 text-sky-200" title="Opens the sketch pad in its own window" data-testid="ics-attach-draw"><PenTool className="h-4 w-4" /> Draw sketch</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => camRef.current?.click()} className="gap-1.5 sm:hidden" data-testid="ics-attach-camera"><Camera className="h-4 w-4" /> Photo</Button>
            <Button size="sm" disabled={busy} onClick={() => fileRef.current?.click()} className="gap-1.5 bg-sky-700 hover:bg-sky-600" data-testid="ics-attach-upload">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Upload PDF / photo</Button>
          </div>
        )}
      </div>
      {items === null ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : items.length === 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="ics-attachments-empty">No sketch attached yet{locked ? '' : ' — draw one, snap a photo of the map sketch, or upload a PDF.'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="ics-attachments-list">
        {items.map((a, idx) => (
            <div key={a.id} className={`group relative overflow-hidden rounded-md border bg-zinc-900 ${a.id === mapId ? 'border-sky-400 ring-1 ring-sky-400/60' : 'border-zinc-700'}`} data-testid={`ics-attachment-${a.id}`}>
              {a.id === mapId && <span className="absolute bottom-12 left-1 z-10 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white" data-testid="ics-attachment-map-badge"><Star className="mr-0.5 inline h-3 w-3" /> Box 4 map</span>}
              <button type="button" onClick={() => open(a)} className="block w-full text-left" data-testid={`ics-attachment-open-${a.id}`}>
                {thumbs[a.id] ? <img src={thumbs[a.id]} alt={a.name} className="h-28 w-full object-cover" /> : (
                  <div className="flex h-28 w-full items-center justify-center text-muted-foreground">{a.content_type === 'application/pdf' ? <FileText className="h-10 w-10 text-red-300" /> : <FileImage className="h-10 w-10" />}</div>
                )}
                <div className="px-2 py-1.5">
                  <p className="truncate text-xs font-medium">{a.name}</p>
                  <p className="truncate text-[10px] text-muted-foreground">{fmtSize(a.size)} · {a.uploaded_by} · {fmtClock(a.uploaded_at)}</p>
                </div>
              </button>
              {!locked && <button type="button" onClick={() => setConfirm(a)} className="absolute right-1 top-1 rounded bg-black/70 p-1 text-red-300 hover:bg-red-600 hover:text-white" title="Remove" data-testid={`ics-attachment-delete-${a.id}`}><Trash2 className="h-4 w-4" /></button>}
              {!locked && thumbs[a.id] && (a.editable
                ? <button type="button" onClick={() => reopen(a)} className="absolute left-1 top-1 flex items-center gap-1 rounded bg-sky-700/90 px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white hover:bg-sky-600" title="Reopen this sketch — stamps stay movable" data-testid={`ics-attachment-reopen-${a.id}`}><PenTool className="h-3.5 w-3.5" /> Edit</button>
                : <button type="button" onClick={() => openSketch(null, a.id, () => setSketch({ background: thumbs[a.id], replace: a.id }))} className="absolute left-1 top-1 rounded bg-black/70 p-1 text-sky-200 hover:bg-sky-600 hover:text-white" title="Draw on this photo" data-testid={`ics-attachment-edit-${a.id}`}><PenTool className="h-4 w-4" /></button>)}
              {!locked && a.content_type !== 'application/pdf' && a.id !== mapId && <button type="button" onClick={() => pickAsMap(a)} className="absolute bottom-12 left-1 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-200 hover:bg-sky-600 hover:text-white" data-testid={`ics-attachment-use-map-${a.id}`}><Star className="mr-0.5 inline h-3 w-3" /> Use in box 4</button>}
            </div>
          ))}
        </div>
      )}
      <SketchPad open={!!sketch} onOpenChange={(o) => !o && setSketch(null)} onDiscard={async ({ empty }) => { if (empty && sketch?.replace && !sketch?.background) { await api.delete(`${baseUrl}/${sketch.replace}`).catch(() => {}); load(); } setSketch(null); }} onSave={saveSketch} background={sketch?.background} initial={sketch?.initial} plume={plume} />
      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent data-testid="ics-attachment-delete-dialog">
          <AlertDialogHeader><AlertDialogTitle>Remove {confirm?.name}?</AlertDialogTitle><AlertDialogDescription>It will no longer print with this ICS 201.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep</AlertDialogCancel><AlertDialogAction onClick={() => remove(confirm)} className="bg-red-600 hover:bg-red-500" data-testid="ics-attachment-delete-confirm">Remove</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
