import { useState } from 'react';
import { Gauge, Trash2, AlertTriangle } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { fmtClock } from './tacticalUtils';

const FIELDS = [['lel', '% LEL', '0'], ['ppm', 'ppm (product)', '0'], ['o2', 'O2 %', '20.9'], ['co', 'CO ppm', '0'], ['h2s', 'H2S ppm', '0']];
const UNIT = { lel: '% LEL', ppm: ' ppm', o2: '% O2', co: ' CO', h2s: ' H2S' };
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

// 4-gas / PID readings logged against NIOSH limits: 10% LEL, product IDLH, O2 19.5–23.5%, CO 35, H2S 10 → red flag on the board + timeline alert.
export const MeterLog = ({ h, act, closed }) => {
  const [f, setF] = useState({ lel: '', ppm: '', o2: '', co: '', h2s: '', note: '' });
  const readings = [...(h.meters || [])].reverse();
  const latest = readings[0];
  const idlh = h.niosh?.idlh;
  const log = async () => {
    const body = { note: f.note, lel: num(f.lel), ppm: num(f.ppm), o2: num(f.o2), co: num(f.co), h2s: num(f.h2s) };
    if (await act('post', '/hazmat/meter', body)) setF(s => ({ ...s, lel: '', ppm: '', o2: '', co: '', h2s: '' }));
  };
  return (
    <div className="space-y-2" data-testid="hz-meters">
      <p className="text-[11px] text-muted-foreground">Action levels: <b>10% LEL</b> · <b>IDLH {idlh || '(identify the product)'}</b> · O2 19.5–23.5% · CO 35 ppm · H2S 10 ppm. Flags stay on the board and in the timeline.</p>
      {latest?.flags?.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500 bg-red-600/20 px-3 py-2 text-sm text-red-100 animate-pulse" data-testid="hz-meter-alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
          <div><p className="font-heading uppercase tracking-wide">Meter alert · {fmtClock(latest.at)}{latest.note ? ` · ${latest.note}` : ''}</p>{latest.flags.map(x => <p key={x}>{x}</p>)}</div>
        </div>
      )}
      {!closed && (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" data-testid="hz-meter-form">
          {FIELDS.map(([k, label, ph]) => (
            <label key={k} className="text-[10px] font-heading uppercase tracking-wide text-muted-foreground">{label}
              <Input type="number" inputMode="decimal" step="0.1" value={f[k]} onChange={e => setF(s => ({ ...s, [k]: e.target.value }))} placeholder={ph} className="mt-0.5 h-9 text-sm" data-testid={`hz-meter-${k}`} />
            </label>
          ))}
          <label className="col-span-2 text-[10px] font-heading uppercase tracking-wide text-muted-foreground sm:col-span-1">Location / meter
            <Input value={f.note} onChange={e => setF(s => ({ ...s, note: e.target.value }))} onKeyDown={e => e.key === 'Enter' && log()} placeholder="Alpha door, PID" className="mt-0.5 h-9 text-sm" data-testid="hz-meter-note" />
          </label>
          <Button onClick={log} className="col-span-3 h-9 bg-yellow-600 text-black hover:bg-yellow-500 sm:col-span-6" data-testid="hz-meter-log"><Gauge className="mr-1 h-4 w-4" /> Log reading</Button>
        </div>
      )}
      {readings.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-md border border-zinc-800 text-sm" data-testid="hz-meter-list">
          {readings.slice(0, 8).map(r => (
            <li key={r.id} className={`flex items-center gap-2 px-2 py-1.5 ${r.flags?.length ? 'bg-red-950/40 text-red-100' : ''}`} data-testid={`hz-meter-row-${r.id}`}>
              <span className="w-12 shrink-0 tabular-nums text-xs text-muted-foreground">{fmtClock(r.at)}</span>
              <span className="flex-1">{['lel', 'ppm', 'o2', 'co', 'h2s'].filter(k => r[k] != null).map(k => `${r[k]}${UNIT[k]}`).join(' · ')}{r.note ? <span className="text-muted-foreground"> @ {r.note}</span> : null}</span>
              {r.flags?.length ? <AlertTriangle className="h-4 w-4 text-red-400" title={r.flags.join('; ')} /> : null}
              {!closed && <button type="button" onClick={() => act('delete', `/hazmat/meter/${r.id}`)} className="rounded p-1 text-muted-foreground hover:text-red-400" title="Remove" data-testid={`hz-meter-del-${r.id}`}><Trash2 className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
