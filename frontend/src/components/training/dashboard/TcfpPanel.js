import { CheckCircle2 } from 'lucide-react';
import { Progress } from '../../ui/progress';
import { Panel } from './Charts';

const Bar = ({ label, v, need }) => (
  <div><div className="mb-1 flex justify-between text-xs"><span>{label}</span><span className="tabular-nums text-muted-foreground">{v} / {need} h</span></div>
    <Progress value={Math.min(100, (v / need) * 100)} className="h-1.5" /></div>
);

// TCFP structure fire protection CE: 20 h a year incl. 2 h structural subjects and the 2 h injury report review
export const TcfpPanel = ({ d, personal }) => {
  const t = d.tcfp, req = t.required;
  if (!t.enabled) return null;
  return (
    <Panel title="TCFP continuing education" hint={`Structural firefighter: ${req.total} h a year, including ${req.structural} h structural and the ${req.injury_review} h injury report review`} testId="dash-tcfp"
      action={!personal && <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400" data-testid="dash-tcfp-complete">{t.complete}/{t.members} complete</span>}>
      {personal ? (() => { const r = t.rows[0]; return r ? (
        <div className="space-y-3" data-testid="dash-tcfp-me">
          <div className="flex items-end gap-2"><span className="font-heading text-4xl font-bold tabular-nums">{r.total}</span><span className="pb-1 text-sm text-muted-foreground">of {req.total} h obtained</span>
            {r.complete ? <CheckCircle2 className="mb-1.5 ml-auto h-5 w-5 text-emerald-400" /> : <span className="mb-1 ml-auto text-sm font-semibold text-amber-400" data-testid="dash-tcfp-needed">{r.needed} h needed</span>}</div>
          <Bar label="All CE hours" v={r.total} need={req.total} /><Bar label="Structural fire protection subjects" v={r.structural} need={req.structural} /><Bar label="TCFP injury report review" v={r.injury_review} need={req.injury_review} />
        </div>) : null; })() : (
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-[11px] uppercase tracking-wider text-muted-foreground"><tr>
          <th className="pb-2 text-left">Member</th><th className="pb-2 text-right">Obtained</th><th className="pb-2 text-right">Structural</th><th className="pb-2 text-right">Injury rev.</th><th className="pb-2 text-right">Needed</th></tr></thead>
          <tbody className="divide-y">{t.rows.map(r => (
            <tr key={r.personnel_id} data-testid={`dash-tcfp-row-${r.personnel_id}`}><td className="py-1.5">{r.name}</td><td className="py-1.5 text-right tabular-nums">{r.total}</td>
              <td className={`py-1.5 text-right tabular-nums ${r.structural >= req.structural ? 'text-emerald-400' : 'text-amber-400'}`}>{r.structural}</td>
              <td className={`py-1.5 text-right tabular-nums ${r.injury_review >= req.injury_review ? 'text-emerald-400' : 'text-amber-400'}`}>{r.injury_review}</td>
              <td className="py-1.5 text-right font-semibold tabular-nums">{r.complete ? <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-400" /> : `${r.needed} h`}</td></tr>))}</tbody></table>
          {t.members > t.rows.length && <p className="mt-2 text-[11px] text-muted-foreground">Showing the {t.rows.length} members needing the most hours.</p>}</div>)}
    </Panel>
  );
};
