import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { Loader2, Save } from 'lucide-react';

// Admin: department-wide station par template — every station inherits these pars (its own par, when set, wins)
export const ParTemplateDialog = ({ api, open, onClose, onSaved }) => {
  const [d, setD] = useState(null);
  const [pars, setPars] = useState({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) return; setD(null); setPars({}); setQ(''); api.get('/ems-supply/par-template').then(r => setD(r.data)).catch(() => toast.error('Could not load the par template')); }, [open, api]);
  const rows = useMemo(() => (d?.items || []).filter(i => !q.trim() || i.name.toLowerCase().includes(q.trim().toLowerCase())), [d, q]);
  const dirty = Object.keys(pars).length > 0;
  const save = async () => {
    setBusy(true);
    try { await api.put('/ems-supply/par-template', { pars }); toast.success(`Station par template saved — applies to all ${d.stations} stations`); onSaved?.(); onClose(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setBusy(false); }
  };
  const val = (i) => (pars[i.id] !== undefined ? pars[i.id] : i.station_par);
  let lastCat = null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()} data-testid="ems-par-template-dialog">
        <DialogHeader><DialogTitle className="font-heading uppercase tracking-wider">Station par template</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">The par every station should keep on hand. New stations inherit it automatically; existing stations use it wherever their own par is still 0. Controlled substances only apply to stations set up with a controlled-substance safe. Leave 0 for items stations do not stock.</p>
        {!d ? <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an item…" className="h-9" data-testid="ems-par-template-search" />
            <div className="max-h-[50vh] overflow-y-auto rounded-lg border">
              <table className="w-full text-sm">
                <tbody>
                  {rows.map(i => { const head = i.category !== lastCat; lastCat = i.category; return [
                    head && <tr key={`c-${i.category}`} className="bg-muted/50"><td colSpan={2} className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{i.category}</td></tr>,
                    <tr key={i.id} className="border-t" data-testid={`ems-par-template-row-${i.id}`}>
                      <td className="px-3 py-1.5">{i.name}{i.unit && <span className="text-xs text-muted-foreground"> · {i.unit}</span>}{i.controlled && <span className="ml-2 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">Controlled · safe stations only</span>}</td>
                      <td className="w-28 px-3 py-1.5 text-right"><Input type="number" min={0} inputMode="numeric" value={val(i)} onChange={(e) => setPars({ ...pars, [i.id]: Math.max(0, Number(e.target.value) || 0) })} disabled={!d.is_admin} className={`h-8 w-24 font-mono ${val(i) > 0 ? 'border-teal-500' : ''}`} data-testid={`ems-par-template-${i.id}`} /></td>
                    </tr>]; })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground" data-testid="ems-par-template-count">{(d.items || []).filter(i => val(i) > 0).length} items in the template</span>
              {d.is_admin && <Button onClick={save} disabled={!dirty || busy} data-testid="ems-par-template-save">{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Save template</Button>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
