import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Timer, Play, RotateCcw, PhoneOff, Pencil, Check, Radio, Settings, Siren, ClipboardCheck, Star, FlameKindling, Lock, Unlock, Eye } from 'lucide-react';

const PRIORITIES = ['Rescue', 'Exposure', 'Confine', 'Extinguish', 'Overhaul', 'Ventilate', 'Salvage']; // RECEO-VS
const MVC_PRIORITIES = ['Scene Safety', 'Hazard Control', 'Stabilization', 'Patient Access', 'Disentanglement', 'Patient Care', 'Transport']; // extrication phases
const HAZMAT_PRIORITIES = ['Isolate', 'Identify', 'Protect', 'Contain', 'Decon']; // hazmat operational sequence
import { AddressInput } from './AddressInput';
import { IcsPositions } from './IcsPositions';
import { elapsedSec, fmtElapsed, fmtClock, STRATEGY_STYLE, chime } from './tacticalUtils';
import { isMvc, isHazmat } from './BenchmarksBar';
import { useChiefAudio, holdMic } from '../chief/useChiefAudio';

const useTick = (active) => {
  const [, setN] = useState(0);
  useEffect(() => { if (!active) return undefined; const t = setInterval(() => setN(n => n + 1), 1000); return () => clearInterval(t); }, [active]);
};

// Incident header: address/type/alarm, IC, strategy, elapsed timer + PAR prompt, Tap Out.
// Chief reads PAR times in whole minutes only.
const sayMin = (sec) => { const m = Math.max(1, Math.round(sec / 60)); return `${m} ${m === 1 ? 'minute' : 'minutes'}`; };
const nagLine = (overdueSec) => `Chief. PAR still due. ${sayMin(overdueSec)} overdue. Start your PAR.`;

export const IncidentHeader = ({ incident: inc, act, onOpenSettings, onRunPar, onMayday, onLock, commandCard, rowExtra, viewOnly = false }) => {
  const closed = inc.status === 'closed';
  const ro = closed || viewOnly;  // read-only controls (terminated board, or a non-officer watching live)
  const locked = !!inc.locked;
  const tappedOut = !!inc.tapped_out_at;
  const [terminate, setTerminate] = useState(false);
  useTick(!closed && !!inc.started_at);
  const sec = elapsedSec(inc.started_at, inc.ended_at);
  const parEvery = (inc.par_interval_min || 30) * 60;
  // PAR clock restarts from the last PAR (or from incident start)
  const lastPar = (inc.par_runs || []).reduce((m, r) => (r.started_at > (m || '') ? r.started_at : m), null);
  const parAnchor = lastPar && (!inc.started_at || lastPar > inc.started_at) ? lastPar : inc.started_at;
  const sincePar = parAnchor ? elapsedSec(parAnchor) : null;
  const parOpen = (inc.par_runs || []).some(r => !r.completed_at);
  const openRun = (inc.par_runs || []).find(r => !r.completed_at) || null;
  const parOk = openRun ? openRun.units.filter(u => u.status === 'ok').length : 0;
  const parMissed = openRun ? openRun.units.filter(u => u.status === 'missed').length : 0;
  const lastRun = (inc.par_runs || []).filter(r => r.completed_at).slice(-1)[0];
  const [editing, setEditing] = useState(false);
  const [tapOut, setTapOut] = useState(false);
  const [draft, setDraft] = useState({ address: inc.address || '', latitude: inc.latitude ?? null, longitude: inc.longitude ?? null, ic_name: inc.ic_name || '', tactical_channel: inc.tactical_channel || '' });
  const chimed = useRef(null);
  const parOff = !!inc.par_reminders_off;
  const parDue = !closed && !parOff && sincePar != null && sincePar >= parEvery && !parOpen;
  const audio = useChiefAudio();
  // Chief's PAR line is known ahead of time (the due moment is parAnchor + interval), so the audio is fetched ~45 s early
  // and plays right after the beeps instead of waiting on text-to-speech.
  const onScene = (inc.units || []).filter(u => ['staging', 'assigned', 'command'].includes(u.status)).length;
  const elapsedAtDue = parAnchor && inc.started_at ? parEvery + Math.max(0, Math.round((new Date(parAnchor) - new Date(inc.started_at)) / 1000)) : parEvery;
  // First PAR of the incident reads the elapsed time; later PARs just call for the PAR (the 2-min nags give minutes overdue).
  const firstPar = !(inc.par_runs || []).length;
  const dueLine = firstPar
    ? `Chief. PAR is due. Elapsed time ${sayMin(elapsedAtDue)}. ${onScene ? `${onScene} ${onScene === 1 ? 'company' : 'companies'} on scene. ` : ''}Start your personnel accountability report.`
    : 'Chief. PAR is due. Start your personnel accountability report.';
  // Opening a board that is already well past due: say the real elapsed minutes instead of the pre-built "at due" line.
  const elapsedNow = inc.started_at ? elapsedSec(inc.started_at) : 0;
  const lineNow = !firstPar || Math.abs(elapsedNow - elapsedAtDue) < 60 ? dueLine : dueLine.replace(sayMin(elapsedAtDue), sayMin(elapsedNow));
  const live = useRef({}); live.current = { speak: audio.speak, prefetch: audio.prefetch, lineNow, overdue: sincePar != null ? Math.max(0, sincePar - parEvery) : 0 };
  const prefetched = useRef(null);
  const soon = !closed && !parOff && !parOpen && sincePar != null && sincePar >= parEvery - 45 && sincePar < parEvery;
  useEffect(() => { if (soon && prefetched.current !== dueLine) { prefetched.current = dueLine; live.current.prefetch(dueLine); } }, [soon, dueLine]);
  // PAR due: keep the chime + flashing board, then Chief announces it once per PAR cycle and nags every 2 min until the PAR is started.
  const announce = (line) => { const release = holdMic(); live.current.prefetch(line); chime(); setTimeout(() => live.current.speak(line).finally(release), 650); };
  useEffect(() => {
    if (!parDue || viewOnly) return undefined;  // watchers see the flashing board, officers get the beeps + Chief
    if (chimed.current !== parAnchor) { chimed.current = parAnchor; announce(live.current.lineNow); }
    const overdue0 = live.current.overdue;
    let k = 1;
    live.current.prefetch(nagLine(overdue0 + 120));
    const nag = setInterval(() => { announce(nagLine(overdue0 + 120 * k)); k += 1; live.current.prefetch(nagLine(overdue0 + 120 * k)); }, 120000);
    return () => clearInterval(nag);
  }, [parDue, parAnchor, viewOnly]);
  const nextParIn = sincePar != null ? Math.max(0, parEvery - sincePar) : null;

  const saveEdit = async () => { await act('patch', '', draft); setEditing(false); };
  const mvc = isMvc(inc), hazmat = isHazmat(inc);
  const priorities = mvc ? MVC_PRIORITIES : hazmat ? HAZMAT_PRIORITIES : PRIORITIES;
  const numbered = mvc || hazmat;

  return (
    <div className={`rounded-xl border p-4 space-y-3 ${closed ? 'border-zinc-700 bg-zinc-900/60' : parMissed ? 'border-red-500 bg-red-950/40 animate-pulse' : parDue ? 'border-fuchsia-500 bg-fuchsia-950/30 animate-pulse' : 'border-red-500/40 bg-card'}`} data-testid="incident-header" data-par-missed={parMissed}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <span data-testid="incident-number">#{inc.number}</span>
            <span>·</span><span>{inc.incident_type}</span>
            <span>·</span><span className="text-red-400 font-semibold" data-testid="incident-alarm">Alarm {inc.alarm_level}</span>
            {tappedOut && <span className="rounded bg-emerald-700/70 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-100" data-testid="tapped-out-badge">TAPPED OUT {fmtClock(inc.tapped_out_at)}</span>}
            {closed && <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-200" data-testid="incident-closed-badge">COMMAND TERMINATED</span>}
            {viewOnly && !closed && <span className="rounded bg-sky-900/70 px-1.5 py-0.5 text-[10px] text-sky-200 flex items-center gap-1" data-testid="incident-viewonly-badge"><Eye className="h-3 w-3" /> LIVE · VIEW ONLY</span>}
            {locked && <span className="inline-flex items-center gap-1 rounded bg-amber-600/80 px-1.5 py-0.5 text-[10px] font-semibold text-black" data-testid="incident-locked-badge"><Lock className="h-3 w-3" /> LOCKED</span>}
          </div>
          {editing ? (
            <div className="mt-1 flex flex-wrap gap-2 w-full max-w-2xl">
              <div className="w-full"><AddressInput compact value={draft} onChange={(patch) => setDraft(d => ({ ...d, ...patch }))} inputTestId="edit-address-input" /></div>
              <Input value={draft.ic_name} onChange={e => setDraft(d => ({ ...d, ic_name: e.target.value }))} placeholder="Board opened by" className="h-9 w-48" data-testid="edit-ic-input" />
              <Input value={draft.tactical_channel} onChange={e => setDraft(d => ({ ...d, tactical_channel: e.target.value }))} placeholder="Tac channel" className="h-9 w-32" data-testid="edit-channel-input" />
              <Button size="sm" onClick={saveEdit} data-testid="edit-save-btn"><Check className="h-4 w-4" /></Button>
            </div>
          ) : (
            <button type="button" onClick={() => !ro && setEditing(true)} className="mt-0.5 flex items-center gap-2 text-left group" data-testid="incident-title-btn">
              <h1 className="font-heading text-2xl sm:text-3xl md:text-4xl uppercase tracking-wide leading-none break-words" data-testid="incident-address">{inc.address || 'Unnamed incident'}</h1>
              {!ro && <Pencil className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100" />}
            </button>
          )}
          {inc.command_unit && (
            <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="command-slot">
              <p className="inline-flex items-center gap-2 rounded-md border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-sm" data-testid="command-unit">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> <span className="font-heading uppercase tracking-wide">{inc.command_unit.name} in Command</span>
                {inc.command_unit.crew?.length > 0 && <span className="text-xs text-muted-foreground">· {inc.command_unit.crew.map(c => c.name).join(', ')}</span>}
                <span className="text-xs text-muted-foreground tabular-nums">· since {fmtClock(inc.command_unit.since)}</span>
              </p>
              {commandCard && <div className="w-64" data-testid="command-card">{commandCard}</div>}
            </div>
          )}
          <p className="text-sm text-muted-foreground mt-1" data-testid="incident-ic">
            Board opened by: <span className="text-foreground font-medium">{inc.ic_name}</span> {fmtClock(inc.created_at)}
            {inc.tactical_channel && <> · <Radio className="inline h-3.5 w-3.5" /> {inc.tactical_channel}</>}
          </p>
          <IcsPositions incident={inc} act={act} disabled={ro} />
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
          <div className="text-right mr-auto sm:mr-0">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{closed ? 'Total time' : inc.started_at ? 'Elapsed' : 'Timer not started'}</p>
            <p className={`font-heading text-4xl tabular-nums leading-none ${closed ? 'text-zinc-300' : 'text-amber-400'}`} data-testid="incident-elapsed">{inc.started_at ? fmtElapsed(sec) : '--:--'}</p>
            {!closed && parOff && <p className="text-[11px] text-amber-300" data-testid="par-countdown-off">PAR prompts off</p>}
            {!closed && openRun && <p className={`text-[11px] font-semibold tabular-nums ${parMissed ? 'text-red-300' : 'text-fuchsia-300'}`} data-testid="par-live-progress">PAR {parOk}/{openRun.units.length} accounted{parMissed ? ` · ${parMissed} missing` : ''}</p>}
            {!closed && !parOff && !openRun && nextParIn != null && <p className="text-[11px] text-muted-foreground" data-testid="par-countdown">PAR in {fmtElapsed(nextParIn)}</p>}
          </div>
          {ro && !closed && parOpen && <Button onClick={onRunPar} className="h-12 font-heading uppercase tracking-wider bg-fuchsia-700 hover:bg-fuchsia-600" data-testid="par-join-btn"><ClipboardCheck className="h-4 w-4 mr-2" /> PAR in progress — help</Button>}
          {!ro && (
            <Button variant="outline" size="icon" className="h-12 w-12" onClick={() => act('post', '/timer/start')} title={inc.started_at ? 'Restart incident timer' : 'Start incident timer'} data-testid="timer-start-btn">
              {inc.started_at ? <RotateCcw className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </Button>
          )}
          {!ro && <Button variant="ghost" size="icon" className="h-12 w-12" onClick={onOpenSettings} title="Board settings" data-testid="board-settings-btn"><Settings className="h-5 w-5" /></Button>}
          {!ro && <Button onClick={onRunPar} className={`h-12 font-heading uppercase tracking-wider ${parDue ? 'bg-fuchsia-600 hover:bg-fuchsia-500' : 'bg-zinc-800 hover:bg-fuchsia-700 border border-fuchsia-500/50'}`} data-testid="run-par-btn"><ClipboardCheck className="h-4 w-4 mr-2" /> {parOpen ? 'PAR in progress' : parDue ? 'PAR DUE' : 'PAR'}</Button>}
          {!ro && !inc.mayday?.active && <Button onClick={onMayday} className="h-11 sm:h-12 px-3 sm:px-4 bg-red-600 hover:bg-red-500 font-heading uppercase tracking-widest shadow-lg shadow-red-900/40" data-testid="mayday-btn"><Siren className="h-5 w-5 mr-2" /> Mayday</Button>}
          {!ro && (
            <Button onClick={() => setTapOut(true)} disabled={tappedOut} title={tappedOut ? `Tapped out at ${fmtClock(inc.tapped_out_at)}` : 'Fire / emergency stopped — crews stay on scene, clock keeps running'} className={`h-11 sm:h-12 px-3 sm:px-4 font-heading uppercase tracking-wider border ${tappedOut ? 'bg-emerald-800/60 border-emerald-500/60 text-emerald-100 disabled:opacity-100' : 'bg-zinc-800 hover:bg-emerald-700 border-emerald-500/50'}`} data-testid="tap-out-btn"><FlameKindling className="h-4 w-4 mr-2" /> {tappedOut ? 'Tapped out' : 'Tap Out'}</Button>
          )}
          {!ro ? (
            <Button onClick={() => setTerminate(true)} className="h-11 sm:h-12 px-3 sm:px-4 bg-zinc-800 hover:bg-red-700 border border-red-500/50 font-heading uppercase tracking-wider" data-testid="terminate-btn"><PhoneOff className="h-4 w-4 mr-2" /> <span className="sm:hidden">Terminate</span><span className="hidden sm:inline">Terminate Command</span></Button>
          ) : !viewOnly && (
            <>
              {onLock && <Button variant={locked ? 'default' : 'outline'} onClick={onLock} className={locked ? 'bg-amber-600 hover:bg-amber-500 text-black' : 'border-amber-500/60 text-amber-300 hover:bg-amber-500/10'} data-testid={locked ? 'unlock-btn' : 'lock-btn'}>{locked ? <Unlock className="h-4 w-4 mr-2" /> : <Lock className="h-4 w-4 mr-2" />} {locked ? 'Unlock' : 'Lock worksheet'}</Button>}
              <Button variant="outline" onClick={() => act('post', '/reopen')} disabled={locked} title={locked ? 'Unlock the worksheet first' : 'Reopen incident'} data-testid="reopen-btn">Reopen</Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!mvc && (<>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1">Strategy</span>
        {['offensive', 'transitional', 'defensive'].map(s => (
          <button key={s} type="button" disabled={ro} onClick={async () => { if (inc.strategy === s) return; const isChange = !!inc.strategy; if (await act('patch', '', { strategy: s }) && isChange) onRunPar?.(); }} data-testid={`strategy-${s}`}
            className={`rounded-full border px-3 py-1 text-xs font-heading uppercase tracking-wider transition-colors ${inc.strategy === s ? STRATEGY_STYLE[s] : 'border-input text-muted-foreground hover:bg-muted'}`}>{s}</button>
        ))}
        {inc.strategy_changed_at && <span className="text-[11px] text-muted-foreground tabular-nums" data-testid="strategy-since">since {fmtClock(inc.strategy_changed_at)}{inc.strategy_history?.length > 1 ? ` · ${inc.strategy_history.length} changes` : ''}</span>}
        <span className="mx-2 h-4 w-px bg-border" />
        </>)}
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1">Alarm</span>
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} type="button" disabled={ro} onClick={() => act('patch', '', { alarm_level: n })} data-testid={`alarm-${n}`}
            className={`h-7 w-7 rounded border font-heading text-sm ${inc.alarm_level === n ? 'bg-red-600 border-red-500 text-white' : 'border-input text-muted-foreground hover:bg-muted'}`}>{n}</button>
        ))}
        {lastRun?.result === 'missed' && !parOpen && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-md border border-red-500 bg-red-500/15 px-2 py-1 text-xs font-semibold text-red-300" data-testid="par-missed-alert"><Timer className="h-3.5 w-3.5" /> Last PAR missing: {lastRun.missed.join(', ')}</span>
        )}
        {rowExtra && <div className={lastRun?.result === 'missed' && !parOpen ? '' : 'ml-auto'} data-testid="header-row-extra">{rowExtra}</div>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800 pt-2" data-testid="priorities-strip" data-set={mvc ? 'mvc' : hazmat ? 'hazmat' : 'receo-vs'}>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1" title={mvc ? 'Extrication operational priorities' : hazmat ? 'Hazmat operational priorities' : 'RECEO-VS tactical priorities'}>Priorities</span>
        {priorities.map((p, i) => (
          <button key={p} type="button" disabled={ro} onClick={() => act('post', '/priority', { priority: inc.priority_focus === p ? null : p })} data-testid={`priority-${p.toLowerCase().replace(/\s+/g, '-')}`}
            className={`rounded-md border px-2 py-0.5 text-xs font-heading uppercase tracking-wider transition-colors ${inc.priority_focus === p ? 'bg-amber-500 text-black border-amber-400' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'}`}>
            <span className="text-[10px] opacity-70 mr-1">{numbered ? i + 1 : p[0]}</span>{p}
          </button>
        ))}
        {inc.priority_focus && <span className="text-[11px] text-amber-300 ml-1" data-testid="priority-current">Current: {inc.priority_focus}</span>}
      </div>

      <AlertDialog open={tapOut} onOpenChange={setTapOut}>
        <AlertDialogContent data-testid="tap-out-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>You are about to tap out this incident</AlertDialogTitle>
            <AlertDialogDescription>Tap Out marks the fire / emergency as stopped at {fmtElapsed(sec)}. Crews stay on scene, the incident clock keeps running and the board stays open. Terminate Command is still a separate step.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="tap-out-cancel">Not yet</AlertDialogCancel>
            <AlertDialogAction onClick={() => act('post', '/tap-out')} className="bg-emerald-700 hover:bg-emerald-600" data-testid="tap-out-confirm"><FlameKindling className="h-4 w-4 mr-2" /> Tap Out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={terminate} onOpenChange={setTerminate}>
        <AlertDialogContent data-testid="terminate-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Terminate command?</AlertDialogTitle>
            <AlertDialogDescription>The incident clock stops at {fmtElapsed(sec)}, the incident is closed, and every unit on the board is released. The timeline is kept for the after-action report.{!tappedOut ? ' (Tip: use Tap Out first when the fire is knocked down but crews are still working.)' : ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="terminate-cancel">Keep running</AlertDialogCancel>
            <AlertDialogAction onClick={() => act('post', '/terminate')} className="bg-red-600 hover:bg-red-500" data-testid="terminate-confirm">Terminate Command</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
