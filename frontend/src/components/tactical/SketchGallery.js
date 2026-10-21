import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { PenTool, Trash2, Maximize2, FileText, Star, Images, Camera, Upload, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { openSketchWindow, sketchChannel } from './sketchWindow';
import { fmtClock } from './tacticalUtils';

// Strip of every sketch / photo / PDF on the incident: reopen (sketch window), view, make it box 4, delete.
export const SketchGallery = ({ open, onOpenChange, base, items, mapId, locked, un, title, onChanged }) => {
  const { api } = useAuth();
  const [thumbs, setThumbs] = useState({});
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [askMap, setAskMap] = useState(null); // freshly captured photo: "make it box 4?"
  const camRef = useRef(null), fileRef = useRef(null);
  // Camera / file upload straight into the incident's ICS 201 attachments. First image becomes box 4; otherwise ask.
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await api.post(base, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      sketchChannel()?.postMessage({ base }); onChanged?.();
      if (!mapId) {
        const ok = await api.post(`${base}/${r.data.id}/map`).then(() => true).catch(() => false);
        sketchChannel()?.postMessage({ base }); onChanged?.();
        toast.success(ok ? `${r.data.name} added — it prints in box 4 of the ICS 201` : `${r.data.name} added — tap Box 4 on it to use it in the ICS 201`);
      }
      else { toast.success(`${r.data.name} added to the incident`); setAskMap(r.data); }
    } catch (e) { toast.error(e?.response?.data?.detail || 'Upload failed'); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!open) return;
    (items || []).filter(a => a.content_type.startsWith('image/') && !thumbs[a.id]).forEach(a => {
      api.get(`${base}/${a.id}`, { responseType: 'blob' }).then(r => setThumbs(t => ({ ...t, [a.id]: URL.createObjectURL(r.data) }))).catch(() => {});
    });
  }, [open, items, base, api]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = async (a) => {
    const r = await api.get(`${base}/${a.id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const reopen = (a) => { onOpenChange(false); openSketchWindow({ base, att: a.editable ? a.id : undefined, bg: a.editable ? undefined : a.id, un, mode: 'board', title }); };
  const makeMap = async (a) => { await api.post(`${base}/${a.id}/map`); sketchChannel()?.postMessage({ base }); onChanged?.(); toast.success(`${a.name} is now box 4 of the ICS 201`); };
  const remove = async () => {
    const a = del; setDel(null);
    try { await api.delete(`${base}/${a.id}`); sketchChannel()?.postMessage({ base }); onChanged?.(); toast.success(`${a.name} deleted`); }
    catch { toast.error('Could not delete'); }
  };
  const pics = (items || []).filter(a => a.content_type !== 'application/pdf'), pdfs = (items || []).filter(a => a.content_type === 'application/pdf');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-[96vw] overflow-y-auto sm:max-w-4xl" data-testid="sketch-gallery">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wide"><Images className="h-5 w-5 text-emerald-400" /> Sketches &amp; photos</DialogTitle>
          <DialogDescription className="text-xs">Everything attached to this incident's ICS 201. The starred one prints in box 4. Reopen a sketch to keep drawing, or draw on a photo.</DialogDescription>
        </DialogHeader>
        {!locked && (
          <div className="flex flex-wrap items-center gap-2" data-testid="sketch-gallery-actions">
            <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} data-testid="sketch-gallery-camera-input" />
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} data-testid="sketch-gallery-file-input" />
            <Button size="sm" disabled={busy} onClick={() => camRef.current?.click()} className="gap-1.5 bg-emerald-700 hover:bg-emerald-600" data-testid="sketch-gallery-camera">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} Take photo</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="gap-1.5" data-testid="sketch-gallery-upload"><Upload className="h-4 w-4" /> Upload photo / PDF</Button>
            <span className="text-[10px] text-muted-foreground">Photos drop straight onto this incident and show up in the strip.</span>
          </div>
        )}
        {!pics.length && !pdfs.length && <p className="py-6 text-center text-sm text-muted-foreground" data-testid="sketch-gallery-empty">Nothing here yet — take a photo, upload one, or tap Sketch on the board to draw the scene.</p>}
        {pics.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="sketch-gallery-grid">
            {pics.map(a => (
              <div key={a.id} className={`group relative overflow-hidden rounded-lg border ${a.id === mapId ? 'border-amber-400' : 'border-zinc-700'} bg-zinc-900`} data-testid={`sketch-gallery-item-${a.id}`} data-editable={a.editable ? 'true' : 'false'}>
                <button type="button" onClick={() => view(a)} className="block w-full" title="View full size" data-testid={`sketch-gallery-view-${a.id}`}>
                  {thumbs[a.id] ? <img src={thumbs[a.id]} alt={a.name} className="h-36 w-full object-cover" /> : <div className="flex h-36 items-center justify-center text-xs text-muted-foreground">Loading…</div>}
                </button>
                {a.id === mapId && <span className="absolute left-1 top-1 inline-flex items-center gap-1 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-black" data-testid={`sketch-gallery-map-${a.id}`}><Star className="h-3 w-3" /> Box 4</span>}
                {a.editable && <span className="absolute right-1 top-1 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] uppercase text-white">Sketch</span>}
                <div className="space-y-1 p-2 text-xs">
                  <p className="truncate font-medium" title={a.name}>{a.name}</p>
                  <p className="text-[10px] text-muted-foreground">{a.uploaded_at ? fmtClock(a.uploaded_at) : ''}{a.uploaded_by ? ` · ${a.uploaded_by}` : ''}</p>
                  <div className="flex flex-wrap gap-1">
                    {!locked && <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" onClick={() => reopen(a)} data-testid={`sketch-gallery-reopen-${a.id}`}><PenTool className="h-3 w-3" /> {a.editable ? 'Reopen' : 'Draw on it'}</Button>}
                    <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[11px]" onClick={() => view(a)} data-testid={`sketch-gallery-open-${a.id}`}><Maximize2 className="h-3 w-3" /> View</Button>
                    {!locked && a.id !== mapId && <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[11px] text-amber-200" onClick={() => makeMap(a)} title="Use in box 4 of the ICS 201" data-testid={`sketch-gallery-usemap-${a.id}`}><Star className="h-3 w-3" /> Box 4</Button>}
                    {!locked && <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-[11px] text-red-300 hover:text-red-200" onClick={() => setDel(a)} data-testid={`sketch-gallery-delete-${a.id}`}><Trash2 className="h-3 w-3" /></Button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {pdfs.length > 0 && (
          <div className="space-y-1" data-testid="sketch-gallery-pdfs">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">PDF attachments</p>
            {pdfs.map(a => <div key={a.id} className="flex items-center gap-2 rounded-md border border-zinc-800 px-2 py-1 text-xs"><FileText className="h-4 w-4 text-zinc-400" /><span className="truncate">{a.name}</span><Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-[11px]" onClick={() => view(a)}>View</Button>{!locked && <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-red-300" onClick={() => setDel(a)} data-testid={`sketch-gallery-delete-${a.id}`}><Trash2 className="h-3 w-3" /></Button>}</div>)}
          </div>
        )}
        <AlertDialog open={!!askMap} onOpenChange={(o) => !o && setAskMap(null)}>
          <AlertDialogContent data-testid="sketch-gallery-askmap-dialog">
            <AlertDialogHeader><AlertDialogTitle>Make this box 4?</AlertDialogTitle><AlertDialogDescription>{askMap?.name} was added to the incident. Use it as the map / sketch that prints in box 4 of the ICS 201, replacing the current one?</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel data-testid="sketch-gallery-askmap-no">Keep current box 4</AlertDialogCancel><AlertDialogAction onClick={() => { const a = askMap; setAskMap(null); makeMap(a); }} className="bg-amber-500 text-black hover:bg-amber-400" data-testid="sketch-gallery-askmap-yes">Yes, use it in box 4</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
          <AlertDialogContent data-testid="sketch-gallery-delete-dialog">
            <AlertDialogHeader><AlertDialogTitle>Delete {del?.name}?</AlertDialogTitle><AlertDialogDescription>{del?.id === mapId ? 'This is the box 4 image for the ICS 201 — the next remaining image will be used instead.' : 'It will be removed from the incident and from the ICS 201 printout.'}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel data-testid="sketch-gallery-delete-cancel">Keep</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-red-600 hover:bg-red-500" data-testid="sketch-gallery-delete-confirm">Delete</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
};
