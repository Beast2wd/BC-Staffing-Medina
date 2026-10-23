import { useEffect, useState } from 'react';
import { PenTool, Images } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { SketchPad } from './SketchPad';
import { plumeFrom } from './IcsAttachments';
import { openSketchWindow, sketchChannel } from './sketchWindow';
import { SketchGallery } from './SketchGallery';
import { useAuth } from '../../context/AuthContext';

// Incident sketch straight from the board (no ICS 201 needed). Opens in its own browser window so the IC can flip between the
// sketch and the board; saved to the incident's map / sketch attachments, so it also fills box 4 if the IC later prints a 201.
export const BoardSketch = ({ incident, viewOnly = false }) => {
  const { api } = useAuth();
  const base = `/tactical/ics-attachments/incident/${incident.id}`;
  const [items, setItems] = useState([]);
  const [mapId, setMapId] = useState(null);
  const [sketch, setSketch] = useState(null); // inline fallback when the popup is blocked: { initial?, replace? }
  const [plume, setPlume] = useState(null);
  const un = incident.hazmat?.material?.un;
  useEffect(() => { if (!un) { setPlume(null); return; } api.get(`/tactical/erg/${un}`).then(r => setPlume(plumeFrom(r.data))).catch(() => setPlume(null)); }, [api, un]);
  const load = () => api.get(base).then(r => { setItems(r.data.items || []); setMapId(r.data.map_id || null); }).catch(() => setItems([]));
  useEffect(() => {
    load();
    const ch = sketchChannel(); const onMsg = (e) => { if (e.data?.base === base) load(); }; ch?.addEventListener('message', onMsg);
    window.addEventListener('focus', load);
    return () => { ch?.removeEventListener('message', onMsg); ch?.close(); window.removeEventListener('focus', load); };
  }, [incident.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = [...items].reverse().find(a => a.editable);
  const open = async () => {
    if (viewOnly) { setGallery(true); return; }  // watchers open the gallery (read-only) instead of the pad
    if (incident.locked) { toast.error('Worksheet is locked — the sketch is read-only'); return; }
    if (openSketchWindow({ base, att: latest?.id, un, mode: 'board', title: `Incident sketch · #${incident.number}` })) return;
    if (!latest) { setSketch({}); return; }
    try { const r = await api.get(`${base}/${latest.id}/sketch`); setSketch({ initial: r.data.strokes, replace: latest.id }); } catch { setSketch({}); }
  };
  const save = async (blob, strokes) => {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/[^0-9]/g, '');
    const fd = new FormData(); fd.append('file', new File([blob], `Board sketch ${stamp}.png`, { type: 'image/png' })); fd.append('sketch', JSON.stringify({ v: 1, strokes }));
    try {
      const r = await api.post(base, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (sketch?.replace) await api.delete(`${base}/${sketch.replace}`).catch(() => {});
      if (!mapId || mapId === sketch?.replace) await api.post(`${base}/${r.data.id}/map`).catch(() => {});
      toast.success('Incident sketch saved — it prints in box 4 of the ICS 201');
      load();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Could not save the sketch'); throw e; }
  };
  const discard = async ({ empty }) => { if (empty && sketch?.replace) { await api.delete(`${base}/${sketch.replace}`).catch(() => {}); load(); } setSketch(null); };
  const count = items.filter(a => a.content_type !== 'application/pdf').length;
  const [gallery, setGallery] = useState(false);
  return (
    <>
      <Button size="sm" onClick={open} title={latest ? 'Reopen the incident sketch in its own window' : 'Draw an incident sketch in its own window'} className={`h-10 gap-2 bg-zinc-900 border font-heading uppercase tracking-wider ${incident.locked ? 'border-zinc-700 text-zinc-500' : 'hover:bg-zinc-800 border-emerald-500/60 text-emerald-200'}`} data-testid="board-sketch-btn" data-has-sketch={latest ? 'true' : 'false'}>
        <PenTool className="h-4 w-4" /> Sketch
        {count > 0 && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); setGallery(true); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setGallery(true); } }} title="All sketches & photos" className="rounded bg-emerald-700/70 px-1.5 text-[10px] text-white hover:bg-emerald-600" data-testid="board-sketch-count">{count}</span>}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setGallery(true)} title="All sketches & photos — take or upload a photo" className="h-10 px-2 text-emerald-200" data-testid="board-sketch-view"><Images className="h-4 w-4" /></Button>
      <SketchGallery open={gallery} onOpenChange={setGallery} base={base} items={items} mapId={mapId} locked={incident.locked || viewOnly} un={un} title={`Incident sketch · #${incident.number}`} onChanged={load} />
      <SketchPad open={!!sketch} onOpenChange={(o) => !o && setSketch(null)} onDiscard={discard} onSave={save} initial={sketch?.initial} plume={plume}
        backLabel="Back to board" title="Incident sketch" saveLabel="Save sketch" description="Draw the scene with a finger, Apple Pencil or mouse — every stamp is available. Saved on this incident and fills box 4 of the ICS 201 when printed." />
    </>
  );
};
