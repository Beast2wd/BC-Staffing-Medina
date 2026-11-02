import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, FileHeart } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { useAuth } from '../context/AuthContext';
import { fmtDate } from '../components/requests/RequestBits';

const yn = (v) => v === true ? 'Yes' : v === false ? 'No' : '—';
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// HR view: every sick / vacation / holiday / maternity leave with FMLA offered and FMLA designated.
export const FmlaReportPage = () => {
  const { api } = useAuth();
  const today = new Date();
  const [start, setStart] = useState(`${today.getFullYear()}-01-01`);
  const [end, setEnd] = useState(`${today.getFullYear()}-12-31`);
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState({ rows: [], total: 0, fmla_used: 0, fmla_offered: 0 });
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    setLoading(true);
    api.get('/requests/fmla-report', { params: { start_date: start, end_date: end } }).then(r => setData(r.data)).catch(() => {}).finally(() => setLoading(false));
  }, [api, start, end]);
  useEffect(() => { load(); }, [load]);
  const rows = data.rows.filter(r => filter === 'all' || (filter === 'fmla' ? r.fmla_used : filter === 'offered' ? r.fmla_offered : r.leave_type === filter));
  const exportCsv = () => {
    const head = ['Member', 'Rank', 'Station', 'Shift', 'Leave type', 'Days', 'Hours', 'Status', 'Paid from', 'FMLA offered', 'FMLA designated', 'Designated by', 'Decided by', 'Entered'];
    const lines = rows.map(r => [r.name, r.rank, r.station, r.shift, r.leave_type, (r.approved_days || r.days).join(' '), r.hours, r.status, r.pay_source, yn(r.fmla_offered), yn(r.fmla_used), r.fmla_used_by, r.decided_by || r.entered_by, (r.created_at || '').slice(0, 10)].map(csvCell).join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `fmla-report-${start}-to-${end}.csv`; a.click();
  };
  return (
    <div className="min-h-screen bg-background" data-testid="fmla-report-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <Link to="/reports" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="fmla-report-back"><ArrowLeft className="h-4 w-4" /> Reports</Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 font-heading text-3xl uppercase tracking-wider font-bold"><FileHeart className="h-7 w-7 text-violet-400" /> FMLA Report</h1>
            <p className="mt-1 text-muted-foreground">Every sick, vacation, holiday and maternity leave — whether FMLA options were offered and whether the leave was designated FMLA. For HR records.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1"><Label className="text-xs">From</Label><Input type="date" value={start} onChange={e => setStart(e.target.value)} className="w-40" data-testid="fmla-report-start" /></div>
            <div className="space-y-1"><Label className="text-xs">To</Label><Input type="date" value={end} onChange={e => setEnd(e.target.value)} className="w-40" data-testid="fmla-report-end" /></div>
            <Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-44" data-testid="fmla-report-filter"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All leave</SelectItem><SelectItem value="fmla">Designated FMLA</SelectItem><SelectItem value="offered">FMLA offered</SelectItem><SelectItem value="sick">Sick</SelectItem><SelectItem value="vacation">Vacation</SelectItem><SelectItem value="holiday">Holiday</SelectItem><SelectItem value="maternity">Maternity</SelectItem></SelectContent></Select>
            <Button variant="outline" onClick={exportCsv} disabled={!rows.length} data-testid="fmla-report-export"><Download className="mr-2 h-4 w-4" /> CSV</Button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3">
          {[['Leave entries', data.total, 'fmla-report-total'], ['Designated FMLA', data.fmla_used, 'fmla-report-used'], ['FMLA offered', data.fmla_offered, 'fmla-report-offered']].map(([l, v, id]) => (
            <Card key={id}><CardContent className="p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">{l}</p><p className="font-heading text-3xl tabular-nums" data-testid={id}>{v}</p></CardContent></Card>
          ))}
        </div>
        <Card className="mt-4">
          <CardHeader className="pb-2"><CardTitle className="font-heading text-base uppercase tracking-wide md:text-lg">{rows.length} {filter === 'all' ? 'entries' : filter === 'fmla' ? 'designated FMLA' : filter === 'offered' ? 'with FMLA offered' : `${filter} entries`}</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Sta / Shift</TableHead><TableHead>Leave</TableHead><TableHead>Days</TableHead><TableHead>Status</TableHead><TableHead>FMLA offered</TableHead><TableHead>FMLA designated</TableHead><TableHead>By</TableHead></TableRow></TableHeader>
              <TableBody>
                {!rows.length && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground" data-testid="fmla-report-empty">{loading ? 'Loading…' : 'No leave in this range'}</TableCell></TableRow>}
                {rows.map(r => (
                  <TableRow key={r.id} data-testid={`fmla-row-${r.id}`}>
                    <TableCell className="font-medium">{r.rank ? `${r.rank} ` : ''}{r.name}</TableCell>
                    <TableCell className="text-muted-foreground">{r.station ? `Sta ${r.station}` : '—'}{r.shift ? ` · ${r.shift}` : ''}</TableCell>
                    <TableCell className="capitalize">{r.leave_type}{r.pay_source ? <span className="text-xs text-muted-foreground"> ({r.pay_source})</span> : ''}</TableCell>
                    <TableCell className="text-xs">{(r.approved_days || r.days).map(fmtDate).join(', ')} <span className="text-muted-foreground">· {r.hours} hrs</span></TableCell>
                    <TableCell className="capitalize">{r.status}</TableCell>
                    <TableCell data-testid={`fmla-offered-${r.id}`}>{yn(r.fmla_offered)}</TableCell>
                    <TableCell data-testid={`fmla-used-${r.id}`}>{r.fmla_used ? <span className="rounded-md border border-violet-500/60 bg-violet-500/10 px-1.5 text-xs">FMLA</span> : 'No'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.fmla_used_by || r.decided_by || r.entered_by || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
