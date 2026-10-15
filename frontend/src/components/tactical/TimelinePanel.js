import { useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { ScrollText, Send, Circle, CalendarDays } from 'lucide-react';
import { fmtClockSec, TIMELINE_ICON_COLOR } from './tacticalUtils';

const dayOf = (iso) => iso ? new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';

// Running incident log (newest first) + quick note entry.
export const TimelinePanel = ({ timeline, act, disabled }) => {
  const [note, setNote] = useState('');
  const send = async () => { const t = note.trim(); if (!t) return; const ok = await act('post', '/notes', { text: t }); if (ok) setNote(''); };
  const items = [...(timeline || [])].reverse(); // newest first
  const multiDay = items.length > 1 && dayOf(items[0].at) !== dayOf(items[items.length - 1].at);
  // a date divider wherever the calendar day changes (and above the newest entry once the incident spans midnight)
  const newDay = (i) => i === 0 ? multiDay : dayOf(items[i].at) !== dayOf(items[i - 1].at);
  return (
    <aside className="flex w-80 shrink-0 flex-col rounded-xl border border-zinc-800 bg-zinc-950/60" data-testid="timeline-panel">
      <div className="border-b border-zinc-800 px-3 py-2">
        <h3 className="font-heading text-xl uppercase tracking-wide leading-none flex items-center gap-2"><ScrollText className="h-4 w-4 text-muted-foreground" /> Timeline</h3>
        <p className="text-[11px] text-muted-foreground">{items.length} entries · kept for the after-action report</p>
      </div>
      {!disabled && (
        <div className="flex gap-1 border-b border-zinc-800 p-2">
          <Input value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()} placeholder="Add a note (e.g., 'Water on fire')" className="h-9" data-testid="timeline-note-input" />
          <Button size="icon" className="h-9 w-9 bg-red-600 hover:bg-red-500" onClick={send} disabled={!note.trim()} data-testid="timeline-note-send"><Send className="h-4 w-4" /></Button>
        </div>
      )}
      <ol className="flex-1 overflow-y-auto p-2 space-y-1.5" data-testid="timeline-list">
        {items.map((e, i) => (
          <li key={e.id} className="space-y-1.5" data-testid={`timeline-entry-${e.id}`}>
            {newDay(i) && <p className="flex items-center gap-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-sky-300" data-testid={`timeline-day-${e.id}`}><CalendarDays className="h-3 w-3" /> {dayOf(e.at)}</p>}
            <div className="flex gap-2 text-sm">
              <Circle className={`mt-1.5 h-2 w-2 shrink-0 fill-current ${TIMELINE_ICON_COLOR[e.type] || 'text-zinc-400'}`} />
              <div className="min-w-0">
                <p className={`leading-snug ${e.type === 'tapout' ? 'font-semibold text-red-400' : e.type === 'lock' ? 'font-semibold text-amber-300' : ''}`}>{e.text}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">{e.type === 'lock' || e.type === 'command' ? `${dayOf(e.at)} · ` : ''}{fmtClockSec(e.at)} · {e.by}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
};
