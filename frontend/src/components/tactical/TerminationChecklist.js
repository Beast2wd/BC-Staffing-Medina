import { CheckSquare, Square } from 'lucide-react';

export const TERMINATION_ITEMS = [['turnover', 'Turnover briefing'], ['debrief', 'Debrief held'], ['docs', 'Documentation']];

// Hazmat Termination mini-checklist: all three stamp the Termination benchmark on the server.
export const TerminationChecklist = ({ incident, act, disabled }) => {
  const t = incident.hazmat?.termination || {};
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 pl-1" data-testid="termination-checklist">
      {TERMINATION_ITEMS.map(([k, label]) => (
        <button key={k} type="button" disabled={disabled} onClick={() => act('post', `/hazmat/termination/${k}/toggle`)} data-testid={`termination-${k}`} data-done={t[k] ? 'true' : 'false'}
          className={`flex items-center gap-1 text-[11px] uppercase tracking-wide transition-colors ${t[k] ? 'text-emerald-300' : 'text-zinc-400 hover:text-zinc-200'} disabled:opacity-60`}>
          {t[k] ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}{label}
        </button>
      ))}
    </div>
  );
};
