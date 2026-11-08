import { ArrowLeft, Biohazard } from 'lucide-react';
import { Button } from '../ui/button';
import { HazmatChecklist, checklistProgress, hazmatPositionLabel, useHazmatChecklists } from './HazmatChecklist';
import { fmtClock } from './tacticalUtils';

// One Hazmat Group position on its own device: who holds it, the material at a glance, and the checklist — changes land on the IC's board live.
export const HazmatRoleView = ({ incident, roleKey, act, onExit }) => {
  const { checklists } = useHazmatChecklists();
  const h = incident.hazmat || {};
  const items = checklists[roleKey] || [];
  const label = hazmatPositionLabel(roleKey);
  const holder = h.positions?.[roleKey];
  const p = checklistProgress(h, roleKey, items);
  const closed = incident.status !== 'active';
  const m = h.material || {};
  return (
    <div className="space-y-4" data-testid="hz-role-view" data-role={roleKey}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-yellow-500/50 bg-yellow-950/20 p-4">
        <div className="min-w-0">
          <p className="font-heading text-xs uppercase tracking-wider text-yellow-300"><Biohazard className="inline h-3.5 w-3.5" /> Hazmat Group · #{incident.number}</p>
          <h2 className="font-heading text-3xl uppercase tracking-wide leading-none" data-testid="hz-role-title">{label}</h2>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="hz-role-holder">{holder ? `${holder.name} · since ${fmtClock(holder.since)}` : 'Position not yet filled — the IC assigns it from the board'}</p>
        </div>
        <div className="text-right">
          <p className="font-heading text-3xl tabular-nums leading-none" data-testid="hz-role-progress">{p.done}<span className="text-muted-foreground">/{p.total}</span></p>
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">checklist</p>
        </div>
        <Button variant="outline" size="sm" onClick={onExit} data-testid="hz-role-exit"><ArrowLeft className="h-4 w-4 mr-1" /> Full board</Button>
      </div>
      {(m.product || m.un || m.level || h.ppe?.level) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-sm" data-testid="hz-role-material">
          {m.product && <span><span className="text-muted-foreground">Product</span> <b>{m.product}</b></span>}
          {m.un && <span><span className="text-muted-foreground">UN</span> <b>{m.un}</b></span>}
          {m.guide && <span className="text-muted-foreground">{m.guide}</span>}
          {m.level && <span><span className="text-muted-foreground">Level</span> <b>{m.level}</b></span>}
          {h.ppe?.level && <span><span className="text-muted-foreground">PPE</span> <b>Level {h.ppe.level}</b></span>}
        </div>
      )}
      <HazmatChecklist h={h} posKey={roleKey} items={items} act={act} closed={closed} />
      <p className="text-xs text-muted-foreground">Ticks are time-stamped with your name and show on the IC's board and the printed worksheet.</p>
    </div>
  );
};
