import { useEffect, useState } from 'react';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { X, UserPlus, Mail, Loader2, Send, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

const GROUPS = [['command_staff', 'Command staff', 'Battalion Chiefs, EMS / Medical Supervisors'], ['chief_officers', 'Chief officers', 'Fire, Assistant, Deputy, Division Chiefs, Chief of EMS']];

export const MonthlyLogEmailBlock = ({ api, cfg, save }) => {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const opt = cfg.cs_monthly_report || { enabled: false, command_staff: true, chief_officers: true, user_ids: [] };
  useEffect(() => { api.get('/controlled/monthly-report').then(r => setD(r.data)).catch(() => {}); }, [api, cfg, tick]);

  const set = (patch) => save({ cs_monthly_report: patch });
  const ids = opt.user_ids || [];
  const add = async (id) => { if (!id || ids.includes(id)) return; await set({ user_ids: [...ids, id] }); setTick(t => t + 1); };
  const remove = async (id) => { await set({ user_ids: ids.filter(x => x !== id) }); setTick(t => t + 1); };
  const sendNow = async () => {
    setBusy(true);
    try {
      const r = await api.post('/controlled/monthly-report/send-now');
      const res = r.data;
      if (res.skipped) toast.info(`Skipped: ${res.skipped}`);
      else toast[res.failed ? 'warning' : 'success'](`${res.start.slice(0, 7)} log: ${res.sent} sent${res.failed ? `, ${res.failed} failed` : ''} (${res.events} events)`);
      setTick(t => t + 1);
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not send'); } finally { setBusy(false); }
  };

  const rec = d?.recipients || [];
  const noEmail = rec.filter(r => !r.email).length;
  const Row = ({ k, label, hint }) => (
    <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${opt[k] ? 'border-purple-500/60 bg-purple-500/10' : 'hover:bg-muted'}`} data-testid={`tc-cs-monthly-${k}`}>
      <Switch checked={!!opt[k]} onCheckedChange={(v) => set({ [k]: v })} className="h-4 w-7 data-[state=checked]:bg-purple-600 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" aria-label={label} data-testid={`tc-cs-monthly-${k}-switch`} />
      <span className="min-w-0"><span className={`block ${opt[k] ? 'font-medium text-purple-700 dark:text-purple-300' : 'text-muted-foreground'}`}>{label}</span><span className="block text-[10px] text-muted-foreground">{hint}</span></span>
      <span className={`ml-auto text-[10px] font-bold uppercase ${opt[k] ? 'text-purple-600 dark:text-purple-300' : 'text-muted-foreground'}`}>{opt[k] ? 'On' : 'Off'}</span>
    </label>
  );

  return (
    <div className="mt-3 border-t pt-3" data-testid="tc-cs-monthly">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium"><Mail className="h-3.5 w-3.5" /> Monthly controlled log email</div>
        <Switch checked={!!opt.enabled} onCheckedChange={(v) => set({ enabled: v })} data-testid="tc-cs-monthly-enabled" />
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">On the 1st of each month, last month's controlled substance log PDF (the DEA readily-retrievable register) is emailed automatically to the people below.{d && !d.narcotic_enabled && <span className="text-amber-600"> Controlled substance checks are off — nothing will send until they are on.</span>}</p>
      {opt.enabled && (
        <div className="mt-2 space-y-2">
          <div className="grid gap-1.5 sm:grid-cols-2">{GROUPS.map(([k, l, h]) => <Row key={k} k={k} label={l} hint={h} />)}</div>
          <div className="rounded-lg border bg-muted/30 p-2.5" data-testid="tc-cs-monthly-individuals">
            <div className="text-xs font-medium">Selected individuals</div>
            <Select value="" onValueChange={add}>
              <SelectTrigger className="mt-1.5 h-9 w-full sm:w-80" data-testid="tc-cs-monthly-add-person"><UserPlus className="mr-1.5 h-4 w-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Add a person…" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {(d?.candidates || []).map(p => <SelectItem key={p.id} value={p.id} data-testid={`tc-cs-monthly-candidate-${p.id}`}>{p.name}{p.rank ? ` — ${p.rank}` : ''}{p.email ? '' : ' (no email)'}</SelectItem>)}
              </SelectContent>
            </Select>
            {d && rec.filter(r => r.via === 'Selected').length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tc-cs-monthly-selected-list">
                {rec.filter(r => r.via === 'Selected').map(p => (
                  <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-purple-500/50 bg-purple-500/10 py-0.5 pl-2.5 pr-1 text-xs text-purple-700 dark:text-purple-300" data-testid={`tc-cs-monthly-selected-${p.id}`}>
                    {p.name}<button type="button" onClick={() => remove(p.id)} className="rounded-full p-0.5 hover:bg-purple-500/20" aria-label={`Remove ${p.name}`} data-testid={`tc-cs-monthly-remove-${p.id}`}><X className="h-3 w-3" /></button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-lg border p-2.5" data-testid="tc-cs-monthly-recipients">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium">Will be emailed ({rec.length}){noEmail > 0 && <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-normal text-amber-600"><AlertTriangle className="h-3 w-3" /> {noEmail} without an email on file</span>}</div>
              <Button size="sm" variant="outline" onClick={sendNow} disabled={busy || rec.length === 0} data-testid="tc-cs-monthly-send-now">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1 h-3.5 w-3.5" />} Send last month now</Button>
            </div>
            {d ? rec.length === 0 ? <p className="mt-1 text-[11px] text-muted-foreground" data-testid="tc-cs-monthly-none">No one matches yet — switch on a group or add a person.</p> : (
              <ul className="mt-1.5 grid gap-0.5 text-[11px]">
                {rec.map(r => <li key={r.id} className="flex items-center gap-1.5" data-testid={`tc-cs-monthly-recipient-${r.id}`}><span className="font-medium">{r.name}</span><span className="text-muted-foreground">· {r.rank || '—'} · {r.email || <span className="text-amber-600">no email</span>}</span><span className="ml-auto rounded bg-muted px-1 text-[9px] uppercase tracking-wide text-muted-foreground">{r.via}</span></li>)}
              </ul>
            ) : <p className="mt-1 text-[11px] text-muted-foreground">Loading…</p>}
            {d?.last && <p className="mt-2 text-[10px] text-muted-foreground" data-testid="tc-cs-monthly-last">Last sent {d.last.at.slice(0, 16).replace('T', ' ')} UTC for {d.last.month}: {d.last.sent} delivered{d.last.failed ? `, ${d.last.failed} failed` : ''} · {d.last.events} events{d.last.forced ? ' · manual' : ''}</p>}
          </div>
        </div>
      )}
    </div>
  );
};
