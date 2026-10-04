import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { History, Home, Repeat, MoveRight, XCircle } from 'lucide-react';

const ICONS = { fill_in: MoveRight, reroute: Repeat, return: Home, cancelled: XCircle };
const LABELS = { fill_in: 'Fill-in', reroute: 'Re-routed', return: 'Returned home', cancelled: 'Fill-in removed' };
const COLORS = { fill_in: 'text-teal-600 dark:text-teal-400', reroute: 'text-amber-600 dark:text-amber-400', return: 'text-blue-600 dark:text-blue-400', cancelled: 'text-red-500' };

const fmtTime = (iso) => { try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };

// Per-person movement trail for the selected shift/day. Shows the current detail (chain) only;
// earlier details from the same day sit behind a "+N earlier" toggle.
export const MovementHistory = ({ movements, stations, homeStationId, personnelId, compact = false, date, chainId }) => {
  const [showAll, setShowAll] = useState(false);
  if (!movements || movements.length === 0) return null;
  const dayMoves = (date ? movements.filter(m => m.date === date) : movements).slice().sort((a, b) => a.at.localeCompare(b.at));
  if (dayMoves.length === 0) return null;
  const currentChain = chainId || dayMoves[dayMoves.length - 1].chain_id;
  const current = dayMoves.filter(m => m.chain_id === currentChain);
  const earlier = dayMoves.filter(m => m.chain_id !== currentChain);
  const shown = showAll ? dayMoves : current;
  const sta = (id) => { const s = stations.find(x => x.id === id); return s ? `Sta ${s.station_number}` : '?'; };
  const home = homeStationId || dayMoves[0]?.home_station_id;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex items-center justify-center rounded hover:bg-background/60 ${compact ? 'p-0.5' : 'p-1'}`}
          title="Movement history"
          data-testid={`movement-history-${personnelId}`}
        >
          <History className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} text-muted-foreground`} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3 text-xs" data-testid={`movement-history-popover-${personnelId}`}>
        <p className="font-heading uppercase text-[11px] tracking-wider mb-2">Movement History{date ? <span className="ml-1 font-sans normal-case text-muted-foreground">· {date}</span> : ''}</p>
        <ol className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
          <li className="flex items-start gap-2">
            <Home className="h-3.5 w-3.5 mt-0.5 text-muted-foreground" />
            <span><span className="font-medium">Initial assignment</span> · {sta(home)} (home)</span>
          </li>
          {shown.map(m => {
            const Icon = ICONS[m.action] || MoveRight;
            return (
              <li key={m.id} className="flex items-start gap-2" data-testid={`movement-${m.id}`}>
                <Icon className={`h-3.5 w-3.5 mt-0.5 ${COLORS[m.action] || ''}`} />
                <span className="flex-1">
                  <span className="font-medium">{LABELS[m.action] || m.action}</span> · {sta(m.from_station_id)} → <strong>{sta(m.to_station_id)}</strong>
                  <span className="block text-muted-foreground">{fmtTime(m.at)}{m.performed_by ? ` · ${m.performed_by}` : ''}{m.reason ? ` · ${m.reason}` : ''}</span>
                  {m.notes && <span className="block text-muted-foreground italic">{m.notes}</span>}
                </span>
              </li>
            );
          })}
        </ol>
        {earlier.length > 0 && (
          <button type="button" onClick={() => setShowAll(v => !v)} className="mt-2 text-[11px] text-teal-600 dark:text-teal-400 hover:underline" data-testid={`movement-history-toggle-${personnelId}`}>
            {showAll ? 'Show current detail only' : `+${earlier.length} earlier move${earlier.length === 1 ? '' : 's'} this shift`}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
};
