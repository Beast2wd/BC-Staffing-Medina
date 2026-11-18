import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { Wind, Loader2, Check, Search } from 'lucide-react';
import { PsiWheel } from '../../components/PsiWheel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';

export const fillLabel = (f) => f?.psi ? `${f.psi} psi` : `${f?.psi_band} psi`;
const bandOf = (psi) => psi >= 4300 ? '4500-4300' : psi >= 4000 ? '4200-4000' : '<4000';

// Quick "topped off" entry: pick a cylinder from the SCBA inventory (this rig's first), choose the PSI range, save
export const AirFillDialog = ({ api, open, onClose, rig, onDone }) => {
  const [inv, setInv] = useState(null);
  const [q, setQ] = useState('');
  const [cyl, setCyl] = useState(null);
  const [psi, setPsi] = useState(null);       // exact PSI (typed or wheel) — overrides the band
  const [note, setNote] = useState('');
  const [stationId, setStationId] = useState('');   // where the fill is being done
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!open) return; setCyl(null); setQ(''); setNote(''); setPsi(null); setStationId(rig?.station_id || ''); api.get('/truck-checks/cylinders').then(r => setInv(r.data)).catch(() => toast.error('Could not load the SCBA inventory')); }, [open, api]);
  const list = useMemo(() => {
    if (!inv) return [];
    const inService = inv.cylinders.filter(c => c.status === 'in_service');
    const onRig = (c) => rig && c.station_id === rig.station_id && c.apparatus_name === rig.apparatus_name;
    const f = q.trim().toLowerCase();
    return inService.filter(c => !f || c.serial.toLowerCase().includes(f) || (c.asset_number || '').toLowerCase().includes(f) || (c.apparatus_name || '').toLowerCase().includes(f))
      .sort((a, b) => (onRig(b) - onRig(a)) || a.serial.localeCompare(b.serial)).slice(0, 60).map(c => ({ ...c, onRig: onRig(c) }));
  }, [inv, q, rig]);
  const stations = useMemo(() => [...new Map((inv?.rigs || []).map(r => [r.station_id, r])).values()].sort((a, b) => String(a.station_number).localeCompare(String(b.station_number), undefined, { numeric: true })), [inv]);
  const pickCyl = (c) => { setCyl(c); if (!rig && !stationId && c.station_id) setStationId(c.station_id); };
  const save = async () => {
    if (!cyl) { toast.error('Pick the cylinder you filled'); return; }
    if (psi == null || psi < 1 || psi > 6000) { toast.error('Enter the PSI it was filled to (1–6000)'); return; }
    if (!stationId) { toast.error('Pick the station where you filled it'); return; }
    setSaving(true);
    try {
      await api.post('/truck-checks/air-fills', { cylinder_id: cyl.id, psi, station_id: stationId, apparatus_name: rig?.apparatus_name, note });
      toast.success(`Logged — cylinder ${cyl.serial} filled to ${psi} psi`); onDone?.(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not log the fill'); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg" data-testid="air-fill-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><Wind className="h-5 w-5 text-sky-500" /> Air fill{rig ? ` · ${rig.apparatus_name}` : ''}</DialogTitle></DialogHeader>
        {!inv ? <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin" /></div> : inv.cylinders.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="air-fill-empty">No cylinders in the SCBA inventory yet.{inv.is_admin ? ' Add serial numbers under Admin Settings → Apparatus Checks → SCBA cylinder inventory.' : ' Ask an admin to add the cylinder serial numbers.'}</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div>
              <Label className="text-xs">Cylinder (serial / asset)</Label>
              <div className="relative mt-1"><Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input placeholder="Search serial or asset…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 pl-8" data-testid="air-fill-search" /></div>
              <ul className="mt-1 max-h-56 divide-y overflow-y-auto rounded-lg border" data-testid="air-fill-list">
                {list.map(c => (
                  <li key={c.id}><button type="button" onClick={() => pickCyl(c)} className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted ${cyl?.id === c.id ? 'bg-sky-500/10' : ''}`} data-testid={`air-fill-cyl-${c.id}`}>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${cyl?.id === c.id ? 'border-sky-500 bg-sky-500 text-white' : ''}`}>{cyl?.id === c.id && <Check className="h-3 w-3" />}</span>
                    <span className="font-mono font-semibold">{c.serial}</span>{c.duration_min && <span className="rounded bg-sky-500/15 px-1 text-[10px] font-bold text-sky-700 dark:text-sky-300">{c.duration_min} min</span>}{c.asset_number && <span className="text-xs text-muted-foreground">asset {c.asset_number}</span>}{c.hydro_flag && <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400" data-testid={`air-fill-hydro-${c.id}`}>{c.hydro_days < 0 ? 'hydro overdue' : `hydro ${c.hydro_days}d`}</span>}
                    <span className="ml-auto text-xs text-muted-foreground">{c.onRig ? <b className="text-sky-600 dark:text-sky-300">this rig</b> : c.apparatus_name ? `Sta ${c.station_number ?? ''} · ${c.apparatus_name}` : 'spare / station'}</span>
                  </button></li>
                ))}
                {list.length === 0 && <li className="px-3 py-3 text-center text-xs text-muted-foreground">No in-service cylinder matches</li>}
              </ul>
            </div>
            <div>
              <Label className="text-xs">Filled at station</Label>
              <Select value={stationId} onValueChange={setStationId}><SelectTrigger className="mt-1 h-10" data-testid="air-fill-station"><SelectValue placeholder="Pick the station where you're filling" /></SelectTrigger>
                <SelectContent>{stations.map(s => <SelectItem key={s.station_id} value={s.station_id} data-testid={`air-fill-station-${s.station_id}`}>Station {s.station_number}</SelectItem>)}</SelectContent></Select>
            </div>
            <div>
              <Label className="text-xs">Filled to</Label>
              <div className="mt-1 flex items-center gap-3 rounded-lg border p-2" data-testid="air-fill-exact">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Input type="number" inputMode="numeric" min={1} max={6000} step={50} placeholder="PSI, e.g. 4350" value={psi ?? ''} onChange={(e) => setPsi(e.target.value === '' ? null : Number(e.target.value))} className={`h-11 w-40 font-mono text-lg ${psi != null && psi < 4000 ? 'border-red-500/60 text-red-600' : ''}`} data-testid="air-fill-psi" />
                    <span className="text-sm text-muted-foreground">psi</span>
                    {psi != null && <button type="button" onClick={() => setPsi(null)} className="text-xs text-muted-foreground underline" data-testid="air-fill-psi-clear">clear</button>}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{psi != null ? (psi < 4000 ? 'Below 4000 psi — logged as a partial fill' : `Logged as ${psi} psi (${bandOf(psi)} range)`) : 'Type the gauge reading or spin the wheel.'}</p>
                </div>
                <PsiWheel value={psi != null ? Math.round(psi / 50) * 50 : null} onChange={setPsi} testId="air-fill-wheel" />
              </div>
            </div>
            <Input placeholder="Note (optional — e.g. after structure fire, cascade at Sta 11)" value={note} onChange={(e) => setNote(e.target.value)} className="h-9" data-testid="air-fill-note" />
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving || !cyl || psi == null || !stationId} className="bg-sky-600 hover:bg-sky-700" data-testid="air-fill-save">{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wind className="mr-2 h-4 w-4" />} Log fill</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
