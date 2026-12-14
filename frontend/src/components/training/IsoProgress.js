import { Progress } from '../ui/progress';
import { CheckCircle2 } from 'lucide-react';

// One member's ISO progress bars plus fire/EMS totals
export const IsoProgress = ({ member, categories }) => {
  if (!member) return null;
  return (
    <div className="space-y-4" data-testid="iso-progress">
      <div className="grid grid-cols-3 gap-3">
        {[['Total', member.total], ['Fire', member.fire_total], ['EMS', member.ems_total]].map(([l, v]) => (
          <div key={l} className="rounded-lg border bg-muted/30 p-3"><p className="text-xs uppercase tracking-wider text-muted-foreground">{l} hours</p>
            <p className="font-heading text-2xl font-bold tabular-nums" data-testid={`iso-total-${l.toLowerCase()}`}>{v}</p></div>))}
      </div>
      <div className="space-y-3">
        {Object.entries(member.targets).map(([k, t]) => {
          const h = member.hours[k] || 0, pct = Math.min(100, Math.round((h / t) * 100));
          return (
            <div key={k} data-testid={`iso-bar-${k}`}>
              <div className="mb-1 flex items-center justify-between text-sm"><span className="flex items-center gap-1.5">{h >= t && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}{categories[k]?.label}</span>
                <span className="tabular-nums text-muted-foreground">{h} / {t} h</span></div>
              <Progress value={pct} className="h-2" />
            </div>);
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">ISO annual targets: company 192 h (16 h a month), facility 18 h, officers 12 h, drivers 12 h, hazmat 6 h.</p>
    </div>
  );
};
