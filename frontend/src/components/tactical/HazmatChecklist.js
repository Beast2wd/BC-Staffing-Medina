import { useEffect, useState } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fmtClock } from './tacticalUtils';

export const HAZMAT_POSITIONS = [
  ['hmgs', 'Hazmat Group Supervisor'], ['entry', 'Entry Team Leader'], ['backup', 'Backup Team'], ['decon', 'Decon Leader'],
  ['research', 'Research / Science'], ['hmso', 'Hazmat Safety Officer'], ['access', 'Access Control'],
];
export const hazmatPositionLabel = (key) => HAZMAT_POSITIONS.find(([k]) => k === key)?.[1] || key;

// Effective per-position checklists (department overrides fall back to the built-in wording)
export const useHazmatChecklists = () => {
  const { api } = useAuth();
  const [data, setData] = useState({ checklists: {}, defaults: {} });
  useEffect(() => {
    const load = () => api.get('/tactical/hazmat/checklists').then(r => setData(r.data)).catch(() => {});
    load();
    window.addEventListener('hazmat-checklists-changed', load);  // fired when department wording is saved in board settings
    return () => window.removeEventListener('hazmat-checklists-changed', load);
  }, [api]);
  return data;
};

export const checklistProgress = (h, key, items) => ({ done: Object.keys(h?.checks?.[key] || {}).filter(i => Number(i) < items.length).length, total: items.length });

// Tap-to-check list for one Hazmat Group position; each tick is stamped with who/when and logged on the timeline.
export const HazmatChecklist = ({ h, posKey, items, act, closed, compact = false }) => {
  const checks = h?.checks?.[posKey] || {};
  return (
    <ol className="space-y-1" data-testid={`hz-checklist-${posKey}`}>
      {items.map((text, idx) => {
        const c = checks[String(idx)];
        return (
          <li key={idx}>
            <button type="button" disabled={closed} onClick={() => act('post', `/hazmat/checks/${posKey}/${idx}`, { done: !c })} data-testid={`hz-check-${posKey}-${idx}`} data-done={c ? 'true' : 'false'}
              className={`flex w-full items-start gap-2 rounded-md border px-2 text-left transition-colors disabled:opacity-70 ${compact ? 'py-1.5 text-sm' : 'py-2.5 text-base'} ${c ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-zinc-700 bg-zinc-900/60 hover:border-zinc-500'}`}>
              {c ? <CheckSquare className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" /> : <Square className="mt-0.5 h-5 w-5 shrink-0 text-zinc-500" />}
              <span className="min-w-0 flex-1">
                <span className={c ? 'text-emerald-100 line-through decoration-emerald-500/60' : 'text-foreground'}>{text}</span>
                {c && <span className="block text-[11px] text-muted-foreground">{fmtClock(c.at)} · {c.by}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
};
