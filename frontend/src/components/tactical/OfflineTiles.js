import { useEffect, useRef, useState } from 'react';
import { Download, HardDriveDownload, Trash2, WifiOff, X, Check } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import { cacheStats, clearMeta, clearTileCache, downloadArea, estimateMB, readMeta, tileUrls, writeMeta } from './tileCache';

const RADII = [[8, '5 mi'], [16, '10 mi'], [32, '20 mi']];
const DETAIL = [[14, 'Standard (z10–14)'], [15, 'Detailed (z10–15)'], [16, 'Max (z10–16)']];
const zoomsTo = (max) => Array.from({ length: max - 9 }, (_, i) => 10 + i);

// IC pre-downloads topo + aerial tiles around the incident so the map still draws with no signal.
export const OfflineTiles = ({ incidentId, center }) => {
  const [open, setOpen] = useState(false);
  const [radius, setRadius] = useState(16);
  const [maxZ, setMaxZ] = useState(15);
  const [keys, setKeys] = useState({ topo: true, imagery: true });
  const [prog, setProg] = useState(null);
  const [stats, setStats] = useState(null);
  const [meta, setMeta] = useState(() => readMeta(incidentId));
  const abort = useRef(null);
  const picked = Object.keys(keys).filter(k => keys[k]);
  const count = center ? tileUrls(center, radius, zoomsTo(maxZ), picked).length : 0;
  useEffect(() => { if (open) cacheStats().then(setStats); }, [open, prog]);

  const run = async () => {
    if (!center) { toast.message('Set the incident address first', { description: 'The download area is centered on the incident.' }); return; }
    abort.current = new AbortController();
    setProg({ done: 0, total: count, failed: 0 });
    const r = await downloadArea({ center, radiusKm: radius, zooms: zoomsTo(maxZ), keys: picked, onProgress: setProg, signal: abort.current.signal });
    if (abort.current.signal.aborted) { setProg(null); return; }
    const m = { center, radiusKm: radius, maxZ, keys: picked, tiles: r.total - r.failed, failed: r.failed, at: new Date().toISOString() };
    writeMeta(incidentId, m); setMeta(m); setProg(null);
    toast.success('Offline map ready', { description: `${m.tiles} tiles saved${r.failed ? ` · ${r.failed} failed (try again for the gaps)` : ''}` });
  };
  const wipe = async () => { await clearTileCache(); clearMeta(incidentId); setMeta(null); setStats(await cacheStats()); toast.message('Offline tiles removed'); };
  const pct = prog ? Math.round(prog.done / Math.max(1, prog.total) * 100) : 0;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="map-offline-btn" data-ready={meta ? '1' : '0'} title="Download map tiles for offline use"
        className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors ${meta ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`}>
        {meta ? <Check className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />} Offline{meta ? ' ready' : ''}
      </button>
      <Dialog open={open} onOpenChange={(o) => { if (!o && prog) return; setOpen(o); }}>
        <DialogContent className="max-w-md" data-testid="map-offline-dialog">
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl uppercase tracking-wide flex items-center gap-2"><HardDriveDownload className="h-6 w-6 text-emerald-400" /> Offline map tiles</DialogTitle>
            <DialogDescription>Saves USGS topo and aerial tiles around the incident on this device. Do it at the station or wherever you still have signal — the map then draws with no coverage. Crew dots and perimeters still need a connection.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">Area around the incident</p>
              <div className="flex gap-1">{RADII.map(([km, l]) => <button key={km} type="button" onClick={() => setRadius(km)} disabled={!!prog} className={`rounded-md border px-3 py-1.5 ${radius === km ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100' : 'border-zinc-700'}`} data-testid={`offline-radius-${km}`}>{l}</button>)}</div>
            </div>
            <div>
              <p className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">Detail</p>
              <div className="flex gap-1">{DETAIL.map(([z, l]) => <button key={z} type="button" onClick={() => setMaxZ(z)} disabled={!!prog} className={`rounded-md border px-3 py-1.5 text-xs ${maxZ === z ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100' : 'border-zinc-700'}`} data-testid={`offline-zoom-${z}`}>{l}</button>)}</div>
            </div>
            <div className="flex gap-1">
              {[['topo', 'Topo'], ['imagery', 'Aerial']].map(([k, l]) => <button key={k} type="button" onClick={() => setKeys(s => ({ ...s, [k]: !s[k] }))} disabled={!!prog} className={`rounded-md border px-3 py-1.5 ${keys[k] ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100' : 'border-zinc-700 text-muted-foreground'}`} data-testid={`offline-layer-${k}`}>{keys[k] ? '✓ ' : ''}{l}</button>)}
            </div>
            <p className="rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-2 tabular-nums" data-testid="offline-estimate">{center ? <>≈ <b>{count.toLocaleString()}</b> tiles · about <b>{estimateMB(count)} MB</b></> : 'No incident coordinates yet — set the address on the header to enable the download.'}</p>
            {prog && (
              <div data-testid="offline-progress">
                <div className="h-2 w-full overflow-hidden rounded bg-zinc-800"><div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${pct}%` }} /></div>
                <p className="mt-1 text-xs text-muted-foreground">{prog.done.toLocaleString()} / {prog.total.toLocaleString()} tiles{prog.failed ? ` · ${prog.failed} failed` : ''}</p>
              </div>
            )}
            {meta && !prog && <p className="text-xs text-emerald-300" data-testid="offline-meta">Saved {meta.tiles.toLocaleString()} tiles · {RADII.find(([k]) => k === meta.radiusKm)?.[1] || `${meta.radiusKm} km`} · {meta.keys.join(' + ')} · {new Date(meta.at).toLocaleString()}</p>}
            {stats && <p className="text-[11px] text-muted-foreground" data-testid="offline-stats">On this device: {stats.tiles.toLocaleString()} tiles cached{stats.usageMB ? ` · ${stats.usageMB} MB used of ${stats.quotaMB} MB` : ''}</p>}
          </div>
          <div className="flex gap-2">
            {prog
              ? <Button variant="outline" onClick={() => abort.current?.abort()} className="flex-1" data-testid="offline-cancel"><X className="h-4 w-4 mr-2" /> Stop</Button>
              : <Button onClick={run} disabled={!center || !picked.length} className="flex-1 bg-emerald-700 hover:bg-emerald-600" data-testid="offline-download"><Download className="h-4 w-4 mr-2" /> {meta ? 'Update offline tiles' : 'Download for offline'}</Button>}
            {!prog && stats?.tiles > 0 && <Button variant="ghost" onClick={wipe} data-testid="offline-clear"><Trash2 className="h-4 w-4" /></Button>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
