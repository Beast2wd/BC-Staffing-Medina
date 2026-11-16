import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, BarChart3, Printer, Loader2, Trophy } from 'lucide-react';
import { shiftColor } from '../../utils/shiftSchedule';
import { openPdf } from './TruckCheckHistoryPage';

const monthLabel = (m) => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const x = new Date(Date.UTC(y, mo - 1 + d, 1)); return x.toISOString().slice(0, 7); };

const Row = ({ label, values, fmt = (v) => v, hi }) => (
  <tr className="border-t">
    <td className="px-3 py-2 text-xs font-medium text-muted-foreground">{label}</td>
    {values.map((v, i) => <td key={i} className={`px-3 py-2 text-center text-sm tabular-nums ${hi === i ? 'font-bold text-emerald-600 dark:text-emerald-300' : ''}`}>{fmt(v) ?? '—'}</td>)}
  </tr>
);

export default function TruckCheckShiftReportPage() {
  const { api } = useAuth();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rep, setRep] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setRep(null); api.get('/truck-checks/report/shifts', { params: { month } }).then(r => setRep(r.data)).catch(e => toast.error(e.response?.data?.detail || 'Could not load the report')); }, [api, month]);
  const best = rep ? rep.shifts.reduce((b, s, i) => (s.rate > 0 && (b === -1 || s.rate > rep.shifts[b].rate) ? i : b), -1) : -1;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6" data-testid="shift-report-page">
        <Link to="/personnel/truck-checks" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="report-back"><ArrowLeft className="h-4 w-4" /> Apparatus Checks</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><BarChart3 className="h-7 w-7 text-red-500" /> Shift Comparison</h1>
            <p className="mt-1 text-sm text-muted-foreground">{rep ? `${monthLabel(rep.month)} · through ${rep.through} · ${rep.rig_count} rigs · shift checks ${rep.shift_cadence === 'tour' ? 'once per tour' : 'every duty day'}` : 'Loading…'}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => setMonth(shiftMonth(month, -1))} data-testid="report-prev">‹</Button>
            <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-9 w-44" data-testid="report-month" />
            <Button variant="outline" size="icon" onClick={() => setMonth(shiftMonth(month, 1))} data-testid="report-next">›</Button>
            <Button onClick={() => openPdf(api, { month }, `shift-comparison-${month}.pdf`, setBusy, '/truck-checks/report/shifts/pdf')} disabled={busy || !rep} data-testid="report-pdf">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} PDF</Button>
          </div>
        </div>

        {!rep ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : (<>
          <div className="grid gap-3 sm:grid-cols-3" data-testid="shift-cards">
            {rep.shifts.map((s, i) => (
              <div key={s.shift} className="relative overflow-hidden rounded-xl border bg-card p-4" style={{ borderColor: shiftColor(s.shift) }} data-testid={`shift-card-${s.shift}`}>
                <div className="flex items-center justify-between">
                  <span className="font-heading text-2xl font-bold uppercase tracking-wider" style={{ color: shiftColor(s.shift) }}>{s.shift} Shift</span>
                  {i === best && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold uppercase text-emerald-600 dark:text-emerald-300"><Trophy className="h-3 w-3" /> Top</span>}
                </div>
                <div className="mt-2 text-4xl font-bold tabular-nums" data-testid={`shift-rate-${s.shift}`}>{s.rate == null ? '—' : `${s.rate}%`}</div>
                <div className="text-xs text-muted-foreground">{s.done} of {s.expected} shift checks completed{s.partial ? ` · ${s.partial} started` : ''}</div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all" style={{ width: `${s.rate || 0}%`, backgroundColor: shiftColor(s.shift) }} /></div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span><b>{s.issues_raised}</b> raised</span><span><b>{s.issues_fixed}</b> fixed</span>
                  <span className={s.open_issues ? 'font-semibold text-red-600' : ''}><b>{s.open_issues}</b> open</span>
                  {s.avg_days_to_fix != null && <span><b>{s.avg_days_to_fix}</b> d to fix</span>}
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border" data-testid="shift-table">
            <table className="w-full">
              <thead className="bg-muted/50"><tr><th className="px-3 py-2 text-left text-[11px] uppercase tracking-wider text-muted-foreground">Metric</th>{rep.shifts.map(s => <th key={s.shift} className="px-3 py-2 text-center font-heading text-sm font-bold uppercase" style={{ color: shiftColor(s.shift) }}>{s.shift}</th>)}</tr></thead>
              <tbody>
                <Row label="Shift checks completed" values={rep.shifts.map(s => `${s.done} / ${s.expected}`)} />
                <Row label="Completion rate" values={rep.shifts.map(s => s.rate)} fmt={(v) => v == null ? '—' : `${v}%`} hi={best} />
                <Row label="Started, not finished" values={rep.shifts.map(s => s.partial)} />
                <Row label="Weekly checks done" values={rep.shifts.map(s => s.weekly_done)} />
                <Row label="Monthly checks done" values={rep.shifts.map(s => s.monthly_done)} />
                <Row label="Issues raised" values={rep.shifts.map(s => s.issues_raised)} />
                <Row label="Issues fixed" values={rep.shifts.map(s => s.issues_fixed)} />
                <Row label="Still open" values={rep.shifts.map(s => s.open_issues)} />
                <Row label="Avg. days to fix" values={rep.shifts.map(s => s.avg_days_to_fix)} fmt={(v) => v == null ? '—' : v} />
              </tbody>
            </table>
          </div>

          <div className="overflow-hidden rounded-xl border" data-testid="rig-table">
            <div className="bg-muted/50 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">By rig — shift checks completed / expected</div>
            <table className="w-full text-sm">
              <thead><tr className="border-t text-left text-[11px] uppercase tracking-wider text-muted-foreground"><th className="px-3 py-1.5">Sta</th><th className="px-3 py-1.5">Rig</th>{rep.shifts.map(s => <th key={s.shift} className="px-3 py-1.5 text-center" style={{ color: shiftColor(s.shift) }}>{s.shift}</th>)}</tr></thead>
              <tbody>
                {rep.rigs.length === 0 && <tr><td colSpan={2 + rep.shifts.length} className="px-3 py-4 text-center text-muted-foreground">No rigs with shift checklists yet.</td></tr>}
                {rep.rigs.map(r => (
                  <tr key={`${r.station_number}-${r.apparatus_name}`} className="border-t" data-testid={`rig-row-${r.apparatus_name.replace(/\s+/g, '-')}`}>
                    <td className="px-3 py-1.5">{r.station_number}</td><td className="px-3 py-1.5 font-heading font-bold uppercase tracking-wide">{r.apparatus_name}</td>
                    {rep.shifts.map(s => { const x = r.shifts[s.shift]; return <td key={s.shift} className={`px-3 py-1.5 text-center tabular-nums ${x.expected && x.done < x.expected ? 'text-red-600 dark:text-red-400' : x.expected ? 'text-emerald-600 dark:text-emerald-300' : 'text-muted-foreground'}`}>{x.done} / {x.expected}</td>; })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>)}
      </main>
    </div>
  );
}
