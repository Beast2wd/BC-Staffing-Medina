import { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, RefreshCw, Upload } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const COLS = [['name', 'Name', 'w-44'], ['payroll_number', 'Payroll #', 'w-28'], ['rank', 'Rank', 'w-36'], ['station', 'Station', 'w-24'], ['shift', 'Shift', 'w-16'],
  ['email', 'Email', 'w-52'], ['phone', 'Phone', 'w-32'], ['hire_date', 'Hire date', 'w-28']];
const TEMPLATE = 'Name,Payroll #,Rank,Station,Shift,Email,Phone,Hire Date\nJohn Smith,1201,Firefighter,10,A,jsmith@example.gov,555-555-0101,2021-06-14\nJane Doe,1202,Captain,admin,,jdoe@example.gov,,03/01/2015\n';
const detail = (e, f) => { const d = e?.response?.data?.detail; return Array.isArray(d) ? d[0]?.msg : d || f; };

const Grid = ({ rows, onEdit, onlyErrors }) => (
  <div className="max-h-[45dvh] w-full max-w-full overflow-auto rounded-lg border" data-testid="roster-grid">
    <table className="text-sm"><thead className="sticky top-0 z-10 bg-muted text-[11px] uppercase tracking-wider text-muted-foreground"><tr>
      <th className="p-2 text-left">#</th><th className="p-2 text-left">Status</th>{COLS.map(([k, l]) => <th key={k} className="p-2 text-left">{l}</th>)}</tr></thead>
      <tbody className="divide-y">{rows.filter(r => !onlyErrors || Object.keys(r.errors).length).map(r => (
        <tr key={r.row} className={Object.keys(r.errors).length ? 'bg-red-500/5' : ''} data-testid={`roster-row-${r.row}`}>
          <td className="p-2 text-xs text-muted-foreground">{r.row + 2}</td>
          <td className="p-2 whitespace-nowrap text-xs">{Object.keys(r.errors).length ? <span className="text-red-400">Fix</span> : r.action === 'update' ? <span className="text-sky-400">Update</span> : <span className="text-emerald-400">New</span>}</td>
          {COLS.map(([k, , w]) => (
            <td key={k} className="p-1 align-top">
              <Input value={r.data[k]} onChange={e => onEdit(r.row, k, e.target.value)} className={`h-8 ${w} text-xs ${r.errors[k] ? 'border-red-500 focus-visible:ring-red-500' : ''}`} data-testid={`roster-cell-${r.row}-${k}`} />
              {r.errors[k] && <p className="mt-0.5 max-w-[13rem] text-[10px] leading-tight text-red-400">{r.errors[k]}</p>}
              {!r.errors[k] && r.warnings?.[k] && <p className="mt-0.5 max-w-[13rem] text-[10px] leading-tight text-amber-400">{r.warnings[k]}</p>}
            </td>))}
        </tr>))}</tbody></table>
  </div>
);

// Upload a roster spreadsheet, fix flagged cells in place, then add new members and update existing ones by payroll #
export const RosterImport = ({ tenantId, onDone }) => {
  const { api } = useAuth();
  const fileRef = useRef(null);
  const [res, setRes] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const params = tenantId ? { tenant_id: tenantId } : {};
  const rowsOut = useMemo(() => (res?.rows || []).map(r => r.data), [res]);

  const upload = async (file) => {
    if (!file) return;
    setBusy('upload');
    try { const fd = new FormData(); fd.append('file', file); const r = await api.post('/roster/preview', fd, { params }); setRes(r.data); setDirty(false); setOnlyErrors(r.data.errors > 0); }
    catch (e) { toast.error(detail(e, 'Could not read the file')); }
    setBusy(''); if (fileRef.current) fileRef.current.value = '';
  };
  const edit = (row, k, v) => { setRes(x => ({ ...x, rows: x.rows.map(r => (r.row === row ? { ...r, data: { ...r.data, [k]: v } } : r)) })); setDirty(true); };
  const recheck = async () => { setBusy('check'); try { const r = await api.post('/roster/validate', { rows: rowsOut }, { params }); setRes(r.data); setDirty(false); } catch (e) { toast.error(detail(e, 'Could not check')); } setBusy(''); };
  const commit = async () => {
    setBusy('commit');
    try { const r = await api.post('/roster/commit', { rows: rowsOut }, { params }); toast.success(`Roster imported: ${r.data.added} added, ${r.data.updated} updated`); setRes(null); onDone?.(r.data); }
    catch (e) { toast.error(detail(e, 'Import failed')); recheck(); }
    setBusy('');
  };
  const template = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' })); a.download = 'roster-template.csv'; a.click(); };

  return (
    <div className="min-w-0 max-w-full space-y-3" data-testid="roster-import">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => upload(e.target.files?.[0])} data-testid="roster-file" />
        <Button onClick={() => fileRef.current?.click()} disabled={!!busy} data-testid="roster-upload-btn">{busy === 'upload' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}{res ? 'Upload a different file' : 'Upload Excel or CSV'}</Button>
        <Button variant="outline" onClick={template} data-testid="roster-template-btn"><Download className="mr-1.5 h-4 w-4" />Template</Button>
      </div>
      {!res ? (
        <div className="flex items-start gap-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground"><FileSpreadsheet className="h-5 w-5 shrink-0" />
          <p>Columns: Name (or First + Last), Payroll #, Rank, Station (number or "admin"), Shift, Email, Phone, Hire Date. Members already on file are matched by payroll # and updated; everyone else is added with a temporary password they change at first sign-in.</p></div>
      ) : <>
        <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="roster-summary">
          <span><b>{res.total}</b> rows</span><span className="text-emerald-400">{res.new} new</span><span className="text-sky-400">{res.update} update</span>
          {res.errors ? <span className="flex items-center gap-1 text-red-400" data-testid="roster-error-count"><AlertCircle className="h-4 w-4" />{res.errors} need fixing</span> : <span className="flex items-center gap-1 text-emerald-400"><CheckCircle2 className="h-4 w-4" />Ready to import</span>}
          <label className="ml-auto flex items-center gap-1.5 text-xs"><input type="checkbox" checked={onlyErrors} onChange={e => setOnlyErrors(e.target.checked)} data-testid="roster-only-errors" />Show only rows to fix</label>
        </div>
        <Grid rows={res.rows} onEdit={edit} onlyErrors={onlyErrors} />
        <p className="text-[11px] text-muted-foreground">Stations: {res.stations.map(s => s.label).join(', ') || 'none yet'} · Shifts: {res.shifts.join(', ')} · Ranks: {res.ranks.join(', ')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={recheck} disabled={!!busy} data-testid="roster-recheck-btn"><RefreshCw className={`mr-1.5 h-4 w-4 ${busy === 'check' ? 'animate-spin' : ''}`} />Check again</Button>
          <Button onClick={commit} disabled={!!busy || dirty || res.errors > 0} data-testid="roster-commit-btn">{busy === 'commit' ? 'Importing…' : dirty ? 'Check changes first' : `Import ${res.total} members`}</Button>
        </div>
      </>}
    </div>
  );
};
