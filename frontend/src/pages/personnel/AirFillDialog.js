import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { toast } from 'sonner';
import { Loader2, Search, Plus, X, AlertTriangle } from 'lucide-react';
import { ScbaBottle } from '../../components/icons/ScbaBottle';
import { PsiWheel } from '../../components/PsiWheel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';

export const fillLabel = (f) => (f?.start_psi != null ? `${f.start_psi} → ` : '') + (f?.psi ? `${f.psi} psi` : `${f?.psi_band} psi`) + (f?.issue ? ' ⚠' : '');
const bandOf = (psi) => psi >= 4300 ? '4500-4300' : psi >= 4000 ? '4200-4000' : '<4000';
const PSI_OK = (v) => v != null && v >= 0 && v <= 6000;

// Batch air fill: pick one or more cylinders, record each bottle's starting PSI, one ending PSI (wheel or typed), issues → alert, station used to fill, notes
export const AirFillDialog = ({ api, open, onClose, rig, onDone, preselect }) => {
  const [inv, setInv] = useState(null);
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState(true);
  const [sel, setSel] = useState([]);             // [{...cyl, start: number|null}]
  const [psi, setPsi] = useState(null);           // ending PSI shared by every selected cylinder
  const [issue, setIssue] = useState(false);
  const [issueNote, setIssueNote] = useState('');
  const [note, setNote] = useState('');
  const [stationId, setStationId] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!open) return; setSel([]); setPicking(true); setQ(''); setNote(''); setPsi(null); setIssue(false); setIssueNote(''); setStationId(rig?.station_id || ''); api.get('/truck-checks/cylinders').then(r => { setInv(r.data); const pre = r.data.cylinders.filter(c => c.status === 'in_service' && (preselect || []).includes(c.id)); if (pre.length) { setSel(pre.map(c => ({ ...c, start: null }))); setPicking(false); } }).catch(() => toast.error('Could not load the SCBA inventory')); }, [open, api]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    if (!inv) return [];
    const onRig = (c) => rig && c.station_id === rig.station_id && c.apparatus_name === rig.apparatus_name;
    const f = q.trim().toLowerCase();
    return inv.cylinders.filter(c => c.status === 'in_service' && !sel.some(s => s.id === c.id)).filter(c => !f || c.serial.toLowerCase().includes(f) || (c.asset_number || '').toLowerCase().includes(f) || (c.apparatus_name || '').toLowerCase().includes(f))
      .sort((a, b) => (onRig(b) - onRig(a)) || a.serial.localeCompare(b.serial)).slice(0, 60).map(c => ({ ...c, onRig: onRig(c) }));
  }, [inv, q, rig, sel]);
  const stations = useMemo(() => [...new Map((inv?.rigs || []).map(r => [r.station_id, r])).values()].sort((a, b) => String(a.station_number).localeCompare(String(b.station_number), undefined, { numeric: true })), [inv]);
  const add = (c) => { setSel([...sel, { ...c, start: null }]); setPicking(false); setQ(''); if (!rig && !stationId && c.station_id) setStationId(c.station_id); };
  const setStart = (id, v) => setSel(sel.map(s => s.id === id ? { ...s, start: v === '' ? null : Number(v) } : s));
  const startsOk = sel.every(s => PSI_OK(s.start));
  const startOver = psi != null && sel.some(s => s.start != null && s.start > psi);
  const ready = sel.length > 0 && startsOk && !startOver && psi != null && psi >= 1 && psi <= 6000 && stationId && (!issue || issueNote.trim());
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post('/truck-checks/air-fills/batch', { lines: sel.map(s => ({ cylinder_id: s.id, start_psi: s.start })), psi, station_id: stationId, apparatus_name: rig?.apparatus_name, note, issue, issue_note: issueNote });
      toast.success(`Logged ${r.data.count} fill${r.data.count === 1 ? '' : 's'} to ${psi} psi${issue ? ' — equipment roster alerted' : ''}`); onDone?.(); onClose();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not log the fill'); } finally { setSaving(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto" data-testid="air-fill-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wider"><ScbaBottle className="h-5 w-5 text-sky-500" /> Log cylinder air fill{rig ? ` · ${rig.apparatus_name}` : ''}</DialogTitle></DialogHeader>
        {!inv ? <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin" /></div> : inv.cylinders.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="air-fill-empty">No cylinders in the SCBA inventory yet.{inv.is_admin ? ' Add serial numbers under Admin Settings → Apparatus Checks → SCBA cylinder inventory.' : ' Ask an admin to add the cylinder serial numbers.'}</p>
        ) : (
          <div className="space-y-4 text-sm">
            <section>
              <div className="flex items-center justify-between"><Label className="text-xs font-bold uppercase tracking-wider">Selected cylinders</Label>{!picking && <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => setPicking(true)} data-testid="air-fill-add-cyl"><Plus className="mr-1 h-3.5 w-3.5" /> Add cylinder</Button>}</div>
              {sel.length > 0 && (
                <div className="mt-1 overflow-hidden rounded-lg border" data-testid="air-fill-selected">
                  <table className="w-full"><thead className="bg-orange-500/90 text-left text-[10px] font-bold uppercase tracking-wider text-white"><tr><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Serial</th><th className="px-2 py-1.5">Asset</th><th className="px-2 py-1.5">Starting PSI</th><th className="w-8"></th></tr></thead>
                    <tbody className="divide-y">{sel.map(s => (
                      <tr key={s.id} data-testid={`air-fill-sel-${s.id}`}>
                        <td className="px-2 py-1.5 text-xs">Cylinder{s.duration_min ? ` · ${s.duration_min} min` : ''}</td>
                        <td className="px-2 py-1.5 font-mono font-semibold">{s.serial}</td>
                        <td className="px-2 py-1.5 text-xs text-muted-foreground">{s.asset_number || '—'}</td>
                        <td className="px-2 py-1.5"><Input type="number" inputMode="numeric" min={0} max={6000} step={50} placeholder="ex. 4000" value={s.start ?? ''} onChange={(e) => setStart(s.id, e.target.value)} className={`h-9 w-28 font-mono ${s.start != null && (!PSI_OK(s.start) || (psi != null && s.start > psi)) ? 'border-red-500 text-red-600' : s.start == null ? 'border-red-500/60' : ''}`} data-testid={`air-fill-start-${s.id}`} /></td>
                        <td className="px-1"><button type="button" onClick={() => setSel(sel.filter(x => x.id !== s.id))} className="text-muted-foreground hover:text-red-600" data-testid={`air-fill-remove-${s.id}`}><X className="h-4 w-4" /></button></td>
                      </tr>))}</tbody></table>
                </div>
              )}
              {picking && (
                <div className="mt-1">
                  <div className="relative"><Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input placeholder="Search serial or asset…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 pl-8" data-testid="air-fill-search" autoFocus={sel.length > 0} /></div>
                  <ul className="mt-1 max-h-48 divide-y overflow-y-auto rounded-lg border" data-testid="air-fill-list">
                    {list.map(c => (
                      <li key={c.id}><button type="button" onClick={() => add(c)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted" data-testid={`air-fill-cyl-${c.id}`}>
                        <Plus className="h-4 w-4 text-sky-500" /><span className="font-mono font-semibold">{c.serial}</span>{c.duration_min && <span className="rounded bg-sky-500/15 px-1 text-[10px] font-bold text-sky-700 dark:text-sky-300">{c.duration_min} min</span>}{c.asset_number && <span className="text-xs text-muted-foreground">asset {c.asset_number}</span>}{c.hydro_flag && <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400" data-testid={`air-fill-hydro-${c.id}`}>{c.hydro_days < 0 ? 'hydro overdue' : `hydro ${c.hydro_days}d`}</span>}
                        <span className="ml-auto text-xs text-muted-foreground">{c.onRig ? <b className="text-sky-600 dark:text-sky-300">this rig</b> : c.apparatus_name ? `Sta ${c.station_number ?? ''} · ${c.apparatus_name}` : 'spare / station'}</span>
                      </button></li>))}
                    {list.length === 0 && <li className="px-3 py-3 text-xs text-muted-foreground">No more in-service cylinders match.</li>}
                  </ul>
                </div>
              )}
            </section>

            <section className="rounded-lg border p-3" data-testid="air-fill-exact">
              <Label className="text-xs font-bold uppercase tracking-wider">Ending PSI (filled to)</Label>
              <div className="mt-1 flex items-center gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2"><Input type="number" inputMode="numeric" min={1} max={6000} step={50} placeholder="ex. 4500" value={psi ?? ''} onChange={(e) => setPsi(e.target.value === '' ? null : Number(e.target.value))} className={`h-11 w-40 font-mono text-lg ${psi != null && psi < 4000 ? 'border-red-500/60 text-red-600' : ''}`} data-testid="air-fill-psi" /><span className="text-sm text-muted-foreground">psi</span>{psi != null && <button type="button" onClick={() => setPsi(null)} className="text-xs text-muted-foreground underline" data-testid="air-fill-psi-clear">clear</button>}</div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{startOver ? <span className="text-red-600">A starting PSI is higher than the ending PSI.</span> : psi != null ? (psi < 4000 ? 'Below 4000 psi — logged as a partial fill' : `Logged as ${psi} psi (${bandOf(psi)} range) for every selected cylinder`) : 'Type the gauge reading or spin the wheel.'}</p>
                </div>
                <PsiWheel value={psi != null ? Math.round(psi / 50) * 50 : null} onChange={setPsi} testId="air-fill-wheel" />
              </div>
            </section>

            <section className={`rounded-lg border p-3 ${issue ? 'border-red-500/50 bg-red-500/5' : ''}`} data-testid="air-fill-issue">
              <div className="flex flex-wrap items-center gap-3">
                <Label className="text-xs font-bold uppercase tracking-wider">Any issues noted while filling?</Label>
                <div className="flex overflow-hidden rounded-md border">{[[false, 'No'], [true, 'Yes']].map(([v, l]) => <button key={l} type="button" onClick={() => setIssue(v)} className={`px-4 py-1.5 text-sm font-semibold ${issue === v ? (v ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white') : 'bg-background text-muted-foreground hover:bg-muted'}`} data-testid={`air-fill-issue-${v ? 'yes' : 'no'}`}>{l}</button>)}</div>
              </div>
              {issue && <div className="mt-2"><Textarea rows={2} value={issueNote} onChange={(e) => setIssueNote(e.target.value)} placeholder="Describe the problem (leak, valve, gauge, damage…)" className="text-sm" data-testid="air-fill-issue-note" /><p className="mt-1 flex items-center gap-1 text-[11px] text-red-700 dark:text-red-300"><AlertTriangle className="h-3.5 w-3.5" /> Creates an Officer Log item and alerts the equipment roster for each selected bottle.</p></div>}
            </section>

            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label className="text-xs">Filled at station (cascade)</Label>
                <Select value={stationId} onValueChange={setStationId}><SelectTrigger className="mt-1 h-10" data-testid="air-fill-station"><SelectValue placeholder="Pick the station where you're filling" /></SelectTrigger>
                  <SelectContent>{stations.map(s => <SelectItem key={s.station_id} value={s.station_id} data-testid={`air-fill-station-${s.station_id}`}>Station {s.station_number}</SelectItem>)}</SelectContent></Select></div>
              <div><Label className="text-xs">Notes</Label><Input placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 h-10" data-testid="air-fill-note" /></div>
            </div>
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} data-testid="air-fill-cancel">Cancel</Button><Button onClick={save} disabled={saving || !ready} className="bg-orange-600 text-white hover:bg-orange-700" data-testid="air-fill-save">{saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Log air fill{sel.length > 1 ? ` (${sel.length})` : ''}</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
