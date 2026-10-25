import { useEffect, useState } from 'react';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

const blank = (name = '') => ({ name, bp: '', pulse: '', resp: '', temp: '', spo2: '', hold: false });
const sbp = (bp) => { const m = /^\s*(\d{2,3})/.exec(bp || ''); return m ? Number(m[1]) : null; };
// NFPA 1584-style rehab limits — mirrors the server flags so the IC sees red while typing.
export const vitalFlag = (m, k) => {
  const n = m[k] === '' || m[k] === null || m[k] === undefined ? null : Number(m[k]);
  if (k === 'bp') { const s = sbp(m.bp); return s !== null && (s > 160 || s < 90); }
  if (n === null || Number.isNaN(n)) return false;
  return (k === 'pulse' && n > 100) || (k === 'temp' && n > 100.4) || (k === 'spo2' && n < 95);
};
const COLS = [['name', 'Name', 'text', 'Firefighter'], ['bp', 'BP', 'text', '120/80'], ['pulse', 'Pulse', 'number', '72'], ['resp', 'Resp', 'number', '16'], ['temp', 'Temp °F', 'number', '98.6'], ['spo2', 'SpO₂ %', 'number', '98']];

// Pre / post-entry baseline vitals, one row per team member.
export const VitalsDialog = ({ open, onClose, entry, phase, onSave, onClear }) => {
  const existing = entry?.[`${phase}_vitals`]?.members;
  const seed = entry?.pre_vitals?.members?.map(m => blank(m.name));
  const [rows, setRows] = useState([blank()]);
  useEffect(() => { if (open) setRows(existing?.length ? existing.map(m => ({ ...blank(), ...m, pulse: m.pulse ?? '', resp: m.resp ?? '', temp: m.temp ?? '', spo2: m.spo2 ?? '' })) : seed?.length && phase === 'post' ? seed : [blank()]); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i, k, v) => setRows(r => r.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const filled = rows.filter(m => m.name.trim() || m.bp || m.pulse !== '' || m.resp !== '' || m.temp !== '' || m.spo2 !== '');
  const submit = (e) => {
    e.preventDefault();
    if (!filled.length) return;
    onSave(filled.map(m => ({ name: m.name.trim(), bp: m.bp.trim(), pulse: m.pulse === '' ? null : Number(m.pulse), resp: m.resp === '' ? null : Number(m.resp), temp: m.temp === '' ? null : Number(m.temp), spo2: m.spo2 === '' ? null : Number(m.spo2), hold: !!m.hold && COLS.some(([k]) => vitalFlag(m, k)) })));
  };
  const anyFlag = filled.some(m => COLS.some(([k]) => vitalFlag(m, k)));
  const grid = `1.6fr 1fr 0.7fr 0.7fr 0.8fr 0.8fr ${anyFlag ? '72px ' : ''}28px`;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-3xl" data-testid="vitals-dialog">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="font-heading uppercase tracking-wide">{phase === 'pre' ? 'Pre-entry' : 'Post-entry'} baseline vitals — {entry?.team}</DialogTitle>
            <DialogDescription>One row per team member. Red = outside rehab limits (pulse &gt; 100, SBP &gt; 160 or &lt; 90, temp &gt; 100.4 °F, SpO₂ &lt; 95 %).</DialogDescription>
          </DialogHeader>
          <div className="py-3 space-y-2">
            <div className="grid gap-2 px-1 text-[10px] uppercase tracking-wide text-muted-foreground" style={{ gridTemplateColumns: grid }}>{COLS.map(([k, l]) => <span key={k}>{l}</span>)}{anyFlag && <span className="text-red-300">Rehab hold</span>}<span /></div>
            {rows.map((m, i) => {
              const rowFlag = COLS.some(([k]) => vitalFlag(m, k));
              return (
              <div key={i} className="grid items-center gap-2" style={{ gridTemplateColumns: grid }} data-testid={`vitals-row-${i}`}>
                {COLS.map(([k, , type, ph]) => {
                  const bad = vitalFlag(m, k);
                  return <Input key={k} type={type} step={k === 'temp' ? '0.1' : undefined} inputMode={type === 'number' ? 'decimal' : undefined} value={m[k]} placeholder={ph} onChange={(e) => set(i, k, e.target.value)} data-testid={`vitals-${k}-${i}`} data-flag={bad ? 'true' : 'false'}
                    className={`h-9 ${bad ? 'border-red-500 bg-red-950/40 text-red-100 font-semibold' : ''}`} />;
                })}
                {anyFlag && (rowFlag ? (
                  <button type="button" onClick={() => set(i, 'hold', !m.hold)} data-testid={`vitals-hold-${i}`} data-held={m.hold ? 'true' : 'false'} title="Hold this member from further entry (rehab)"
                    className={`h-9 rounded-md border text-[10px] font-heading uppercase tracking-wide transition-colors ${m.hold ? 'border-red-500 bg-red-700 text-white' : 'border-red-500/50 text-red-300 hover:bg-red-950/40'}`}>{m.hold ? 'Held' : 'Hold'}</button>
                ) : <span />)}
                <button type="button" onClick={() => setRows(r => (r.length > 1 ? r.filter((_, j) => j !== i) : [blank()]))} className="text-zinc-500 hover:text-red-400" title="Remove row" data-testid={`vitals-remove-${i}`}><Trash2 className="h-4 w-4" /></button>
              </div>
            ); })}
            <Button type="button" variant="outline" size="sm" onClick={() => setRows(r => [...r, blank()])} data-testid="vitals-add-member"><Plus className="mr-1 h-4 w-4" /> Add team member</Button>
            {anyFlag && <p className="flex items-center gap-1 text-xs text-red-300" data-testid="vitals-flag-note"><AlertTriangle className="h-3.5 w-3.5" /> Out-of-range vitals — tap <b>Hold</b> to keep that member off the next entry team (documented on the worksheet).</p>}
          </div>
          <DialogFooter className="gap-2">
            {existing?.length > 0 && <Button type="button" variant="ghost" className="mr-auto text-red-300" onClick={onClear} data-testid="vitals-clear-btn">Clear vitals</Button>}
            <Button type="button" variant="outline" onClick={onClose} data-testid="vitals-cancel-btn">Cancel</Button>
            <Button type="submit" disabled={!filled.length} data-testid="vitals-save-btn">Save vitals</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
