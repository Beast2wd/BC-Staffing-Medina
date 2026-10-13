import { useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { ScrollText, Send, Circle } from 'lucide-react';
import { fmtClockSec, TIMELINE_ICON_COLOR } from './tacticalUtils';

// Running incident log (newest first) + quick note entry.
export const TimelinePanel = ({ timeline, act, disabled }) => {
  const [note, setNote] = useState('');
  const send = async () => { const t = note.trim(); if (!t) return; const ok = await act('post', '/notes', { text: t }); if (ok) setNote(''); };
  const items = [...(timeline || [])].reverse();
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
        {items.map(e => (
          <li key={e.id} className="flex gap-2 text-sm" data-testid={`timeline-entry-${e.id}`}>
            <Circle className={`mt-1.5 h-2 w-2 shrink-0 fill-current ${TIMELINE_ICON_COLOR[e.type] || 'text-zinc-400'}`} />
            <div className="min-w-0">
              <p className={`leading-snug ${e.type === 'tapout' ? 'font-semibold text-red-400' : ''}`}>{e.text}</p>
              <p className="text-[11px] text-muted-foreground tabular-nums">{fmtClockSec(e.at)} · {e.by}</p>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
};
