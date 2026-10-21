import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../context/AuthContext';
import { SketchPad } from '../../components/tactical/SketchPad';
import { plumeFrom } from '../../components/tactical/IcsAttachments';
import { sketchChannel } from '../../components/tactical/sketchWindow';

// Stand-alone sketch window (/command/sketch?base=…&att=…&bg=…&un=…&mode=board|form). Saves back to the ICS 201 attachments of the
// incident / personal / shared form in `base`; the opener tab is told to refresh through a BroadcastChannel.
export default function SketchWindowPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { api } = useAuth();
  const base = params.get('base') || '';
  const mode = params.get('mode') || 'form';
  const [state, setState] = useState(null); // { initial?, background?, replace? }
  const [plume, setPlume] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { document.title = mode === 'board' ? 'Incident sketch' : 'ICS 201 map / sketch'; }, [mode]);
  useEffect(() => {
    if (!base.startsWith('/tactical/ics-attachments/')) { setErr('No form or incident selected'); return; }
    const att = params.get('att'), bg = params.get('bg');
    (async () => {
      try {
        if (att) { const r = await api.get(`${base}/${att}/sketch`); setState({ initial: r.data.strokes, replace: att }); }
        else if (bg) { const r = await api.get(`${base}/${bg}`, { responseType: 'blob' }); setState({ background: URL.createObjectURL(r.data), replace: bg }); }
        else setState({});
      } catch { setErr('Could not load this sketch — it may have been removed.'); }
    })();
    const un = params.get('un');
    if (un) api.get(`/tactical/erg/${un}`).then(r => setPlume(plumeFrom(r.data))).catch(() => {});
  }, [api, base]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { window.close(); setTimeout(() => navigate(params.get('back') || '/command/tactical'), 250); };
  // Discard: a cleared sketch that was already saved is deleted from the incident so the board / ICS 201 no longer lists it.
  const discard = async ({ empty }) => {
    if (empty && state?.replace) {
      try { await api.delete(`${base}/${state.replace}`); sketchChannel()?.postMessage({ base }); } catch { /* already gone */ }
    }
    close();
  };
  const save = async (blob, strokes) => {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/[^0-9]/g, '');
    const fd = new FormData();
    fd.append('file', new File([blob], `${mode === 'board' ? 'Board sketch' : 'Sketch'} ${stamp}.png`, { type: 'image/png' }));
    if (!state?.background) fd.append('sketch', JSON.stringify({ v: 1, strokes }));
    try {
      const list = await api.get(base).catch(() => ({ data: {} }));
      const mapId = list.data?.map_id || null;
      const r = await api.post(base, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (state?.replace) await api.delete(`${base}/${state.replace}`).catch(() => {});
      if (!mapId || mapId === state?.replace) await api.post(`${base}/${r.data.id}/map`).catch(() => {});
      setState(s => ({ ...s, replace: r.data.id }));
      sketchChannel()?.postMessage({ base });
      toast.success('Sketch saved — it fills box 4 of the ICS 201. Keep drawing or go back.');
    } catch (e) { toast.error(e?.response?.data?.detail || 'Could not save the sketch'); throw e; }
  };
  if (err) return <div className="flex h-dvh flex-col items-center justify-center gap-3 p-6 text-sm text-red-400" data-testid="sketch-window-error">{err}<Button variant="outline" onClick={close} data-testid="sketch-window-close">Close this window</Button></div>;
  if (!state) return <div className="flex h-dvh items-center justify-center" data-testid="sketch-window-loading"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const board = mode === 'board';
  return (
    <SketchPad open standalone onOpenChange={(o) => !o && close()} onDiscard={discard} onSave={save} initial={state.initial} background={state.background} plume={plume}
      fileName={`${board ? 'incident-sketch' : 'ics-201-sketch'}-${new Date().toISOString().slice(0, 10)}`}
      backLabel={board ? 'Back to board' : 'Back to ICS form'} title={params.get('title') || (board ? 'Incident sketch' : 'ICS 201 map / sketch')} saveLabel={board ? 'Save sketch' : 'Save to form'}
      description={`Draw with a finger, Apple Pencil or mouse — every stamp is available. "${board ? 'Save sketch' : 'Save to form'}" stores it on the ${board ? 'incident (box 4 of the ICS 201)' : 'ICS 201'}; "Save to device" sends the PNG to Files / Photos / Downloads. Switch tabs to see the ${board ? 'board' : 'form'} and come back any time.`} />
  );
}
