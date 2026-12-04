import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Printer, Download, ShieldAlert, PenLine, Trash2, History } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Textarea } from '../ui/textarea';
import { RecordCard, DesktopOnly, PhoneOnly } from '../ui/record-card';
import { toast } from 'sonner';
import { shiftList, shiftBadgeClass } from '../../utils/shiftSchedule';
import { openPdf } from '../../pages/personnel/TruckCheckHistoryPage';

const ANY = '__any__';
const KIND = { adjust: 'Count edited', receipt: 'Receipt', restock: 'Restock', issue: 'Issued', signout: 'Signed out', safe_to_rig: 'Safe → apparatus', transfer: 'Transfer', custody_use: 'Administered', custody_waste: 'Partial waste', waste: 'Waste', destruction: 'Destruction', use: 'Used', count: 'Count', expired: 'Expired', custody_check: 'Custody check', station_use: 'Used at station', station_adjust: 'Station count' };
const where = (e) => e.unit_label || (e.apparatus_name ? `${e.apparatus_name} (Sta ${e.station_number ?? ''})` : e.station_number ? `Station ${e.station_number}` : 'Board');
const thisYear = new Date().getFullYear();

const NamePicker = ({ label, value, onChange, names, testid }) => (
  <div className="space-y-1">
    <Label className="text-xs">{label}</Label>
    <Select value={value && names.includes(value) ? value : ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger className="h-9" data-testid={`${testid}-select`}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>Anyone</SelectItem>
        {names.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
      </SelectContent>
    </Select>
    <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="…or type part of a name" className="h-8 text-xs" data-testid={`${testid}-input`} />
  </div>
);

export const ControlledLogReport = () => {
  const { api } = useAuth();
  const [mode, setMode] = useState('range');
  const [year, setYear] = useState(String(thisYear));
  const [start, setStart] = useState(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const [end, setEnd] = useState(new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState('');
  const [signedBy, setSignedBy] = useState('');
  const [witness, setWitness] = useState('');
  const [rig, setRig] = useState('');
  const [drug, setDrug] = useState('');
  const [control, setControl] = useState('');
  const [people, setPeople] = useState({ signers: [], witnesses: [], apparatus: [], drugs: [], control_numbers: [], station_unit: '' });
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const [reason, setReason] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [deletions, setDeletions] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { api.get('/controlled/register/people').then((r) => setPeople(r.data)).catch(() => {}); }, [api]);

  const params = useCallback(() => ({
    start: mode === 'year' ? `${year}-01-01` : start, end: mode === 'year' ? `${year}-12-31` : end,
    shift: shift || undefined, signed_by: signedBy.trim() || undefined, witness: witness.trim() || undefined,
    apparatus_name: rig || undefined, item_id: drug || undefined, control_number: control.trim() || undefined,
  }), [mode, year, start, end, shift, signedBy, witness, rig, drug, control]);

  useEffect(() => {
    const p = params();
    if (!p.start || !p.end) return;
    const t = setTimeout(() => {
      setBusy(true);
      api.get('/controlled/register', { params: p }).then((r) => setData(r.data)).catch((e) => toast.error(e.response?.data?.detail || 'Could not load the controlled log')).finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [api, params, tick]);

  useEffect(() => {
    if (!showDeleted) return;
    api.get('/controlled/register/deletions').then((r) => setDeletions(r.data.deletions)).catch(() => setDeletions([]));
  }, [api, showDeleted, tick]);

  // Department may require a one-time emailed code for every deletion
  const [delCode, setDelCode] = useState(null);
  const [codeVal, setCodeVal] = useState('');
  const requestCode = useCallback(async (entry) => {
    setDelCode(null); setCodeVal('');
    try {
      const r = await api.post(`/controlled/register/${encodeURIComponent(entry.id)}/delete-code`);
      if (r.data.code_required) { setDelCode(r.data); toast.success(r.data.reused ? `A code was just sent to ${r.data.email_hint}; check your email (you can resend in 30 seconds)` : `Security code sent to ${r.data.email_hint}`); }
    } catch (e) { setDelCode({ error: e.response?.data?.detail || 'Could not send the security code' }); }
  }, [api]);
  useEffect(() => { if (del) requestCode(del); }, [del, requestCode]);

  const confirmDelete = async () => {
    if (reason.trim().length < 3) { toast.error('Give a reason for the deletion'); return; }
    try {
      await api.delete(`/controlled/register/${encodeURIComponent(del.id)}`, { data: { reason: reason.trim(), ...(delCode?.code_id ? { code_id: delCode.code_id, code: codeVal } : {}) } });
      toast.success('Entry deleted — recorded under Deletions');
      setDel(null); setReason(''); setTick((t) => t + 1);
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not delete'); }
  };

  const pull = async (format) => {
    const p = params();
    if (format === 'pdf') { await openPdf(api, { ...p, format }, `controlled-log-${p.start}-to-${p.end}.pdf`, setBusy, '/controlled/register'); return; }
    try {
      const resp = await api.get('/controlled/register', { params: { ...p, format }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([resp.data], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `controlled-log-${p.start}-to-${p.end}.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { toast.error('Could not build the CSV'); }
  };

  const clear = () => { setShift(''); setSignedBy(''); setWitness(''); setRig(''); setDrug(''); setControl(''); };
  const filtered = shift || signedBy || witness || rig || drug || control;
  const entries = data?.entries || [];

  return (
    <div className="space-y-4" data-testid="controlled-log-report">
      <div className="rounded-xl border bg-card p-3 space-y-3" data-testid="controlled-log-filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Period</Label>
            <div className="flex gap-1">
              <Button type="button" size="sm" variant={mode === 'range' ? 'default' : 'outline'} onClick={() => setMode('range')} data-testid="cl-mode-range">Dates</Button>
              <Button type="button" size="sm" variant={mode === 'year' ? 'default' : 'outline'} onClick={() => setMode('year')} data-testid="cl-mode-year">Year</Button>
            </div>
          </div>
          {mode === 'year' ? (
            <div className="space-y-1">
              <Label className="text-xs">Year</Label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="h-9 w-28" data-testid="cl-year-select"><SelectValue /></SelectTrigger>
                <SelectContent>{[...Array(6)].map((_, i) => { const y = String(thisYear - 4 + i); return <SelectItem key={y} value={y}>{y}</SelectItem>; })}</SelectContent>
              </Select>
            </div>
          ) : (
            <>
              <div className="space-y-1"><Label className="text-xs">From</Label><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9" data-testid="cl-start" /></div>
              <div className="space-y-1"><Label className="text-xs">To</Label><Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9" data-testid="cl-end" /></div>
            </>
          )}
          <div className="space-y-1">
            <Label className="text-xs">Shift</Label>
            <Select value={shift || ANY} onValueChange={(v) => setShift(v === ANY ? '' : v)}>
              <SelectTrigger className="h-9 w-32" data-testid="cl-shift-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All shifts</SelectItem>
                {shiftList().map((s) => <SelectItem key={s} value={s}>{s} Shift</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-xs">Apparatus</Label>
            <Select value={rig || ANY} onValueChange={(v) => setRig(v === ANY ? '' : v)}>
              <SelectTrigger className="h-9" data-testid="cl-apparatus-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All apparatus</SelectItem>
                {people.apparatus.map((a) => <SelectItem key={a} value={a}>{a === people.station_unit ? 'Station safe' : a}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Drug</Label>
            <Select value={drug || ANY} onValueChange={(v) => setDrug(v === ANY ? '' : v)}>
              <SelectTrigger className="h-9" data-testid="cl-drug-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All controlled drugs</SelectItem>
                {people.drugs.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Control #</Label>
            <Select value={control && people.control_numbers.includes(control) ? control : ANY} onValueChange={(v) => setControl(v === ANY ? '' : v)}>
              <SelectTrigger className="h-9" data-testid="cl-control-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Any control #</SelectItem>
                {people.control_numbers.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input value={control} onChange={(e) => setControl(e.target.value)} placeholder="…or type a control #" className="h-8 text-xs" data-testid="cl-control-input" />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <NamePicker label="Signed / transferred by" value={signedBy} onChange={setSignedBy} names={people.signers} testid="cl-signed-by" />
          <NamePicker label="Accepted / witnessed by" value={witness} onChange={setWitness} names={people.witnesses} testid="cl-witness" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => pull('pdf')} disabled={busy} data-testid="cl-pdf-btn"><Printer className="mr-1 h-4 w-4" /> Pull PDF</Button>
          <Button size="sm" variant="outline" onClick={() => pull('csv')} disabled={busy} data-testid="cl-csv-btn"><Download className="mr-1 h-4 w-4" /> CSV</Button>
          {filtered && <Button size="sm" variant="ghost" onClick={clear} data-testid="cl-clear-btn">Clear filters</Button>}
          <Button size="sm" variant={showDeleted ? 'secondary' : 'ghost'} onClick={() => setShowDeleted((v) => !v)} data-testid="cl-deletions-btn"><History className="mr-1 h-4 w-4" /> Deletions</Button>
          <span className="ml-auto text-xs text-muted-foreground" data-testid="cl-count">{busy ? 'Loading…' : `${data?.count ?? 0} event${data?.count === 1 ? '' : 's'}`}{data?.filters ? ` · ${data.filters}` : ''}</span>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground" data-testid="cl-empty"><ShieldAlert className="mx-auto mb-2 h-8 w-8 opacity-40" />No controlled substance events match these filters.</div>
      ) : (
        <><PhoneOnly testId="cl-cards">
          {entries.map((e) => {
            const red = e.discrepancy || ['destruction', 'waste', 'custody_waste'].includes(e.kind);
            const qty = e.qty ?? e.change;
            return (
              <RecordCard key={e.id} testId={`cl-card-${e.id}`} className={red ? 'border-red-500/40' : ''}
                title={<><span className={red ? 'text-red-600' : ''}>{KIND[e.kind] || e.kind}</span> · {e.item_name}</>} subtitle={<span className="font-mono">{e.date} {e.time || ''}</span>}
                badge={e.shift && <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${shiftBadgeClass(e.shift)}`}>{e.shift} Shift</span>}
                lines={[<>{where(e)} · qty <b className="font-mono text-foreground">{qty}{e.kind === 'custody_check' && e.expected != null ? ` / ${e.expected}` : ''}</b></>,
                  [e.control_number && `Control # ${e.control_number}`, e.lot_number && `Lot ${e.lot_number}`].filter(Boolean).join(' · ') || null,
                  (e.issued_by || e.custody_holder) ? <>Signed: {e.issued_by || e.custody_holder}{e.has_signature && <PenLine className="ml-1 inline h-3 w-3 text-emerald-600" />}{e.witness ? <> · Witness: {e.witness}{e.has_witness_signature && <PenLine className="ml-1 inline h-3 w-3 text-emerald-600" />}</> : null}</> : null,
                  [e.incident_number ? `EMS #${e.incident_number}` : null, e.waste_amount ? `wasted ${e.waste_amount}` : null, e.note].filter(Boolean).join(' · ') || null]}
                actions={data?.can_delete && <button type="button" onClick={() => { setDel(e); setReason(''); }} className="rounded p-1 text-muted-foreground hover:bg-red-500/10 hover:text-red-600" aria-label="Delete entry" data-testid={`cl-delete-card-${e.id}`}><Trash2 className="h-4 w-4" /></button>} />
            );
          })}
        </PhoneOnly>
        <DesktopOnly className="overflow-x-auto rounded-xl border" testId="cl-table">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-left uppercase tracking-wider text-[10px]">
              <tr><th className="px-2 py-2">Date</th><th className="px-2 py-2">Shift</th><th className="px-2 py-2">Event</th><th className="px-2 py-2">Drug</th><th className="px-2 py-2">Where</th><th className="px-2 py-2 text-right">Qty</th><th className="px-2 py-2">Control # / Lot #</th><th className="px-2 py-2">Signed by</th><th className="px-2 py-2">Accepted / witness</th><th className="px-2 py-2">Note</th>{data?.can_delete && <th className="px-2 py-2" />}</tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const red = e.discrepancy || ['destruction', 'waste', 'custody_waste'].includes(e.kind);
                const qty = e.qty ?? e.change;
                return (
                  <tr key={e.id} className="border-t align-top" data-testid={`cl-row-${e.id}`}>
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono">{e.date} {e.time || ''}</td>
                    <td className="px-2 py-1.5">{e.shift && <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${shiftBadgeClass(e.shift)}`}>{e.shift}</span>}</td>
                    <td className={`px-2 py-1.5 font-semibold ${red ? 'text-red-600' : ''}`}>{KIND[e.kind] || e.kind}</td>
                    <td className="px-2 py-1.5 font-semibold">{e.item_name}</td>
                    <td className="px-2 py-1.5">{where(e)}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{qty}{e.kind === 'custody_check' && e.expected != null ? ` / ${e.expected}` : ''}</td>
                    <td className="px-2 py-1.5 font-mono">{[e.control_number, e.lot_number].filter(Boolean).join(' / ')}</td>
                    <td className="px-2 py-1.5">{e.issued_by || e.custody_holder || ''}{e.has_signature && <PenLine className="ml-1 inline h-3 w-3 text-emerald-600" />}</td>
                    <td className="px-2 py-1.5">{e.witness || ''}{e.has_witness_signature && <PenLine className="ml-1 inline h-3 w-3 text-emerald-600" />}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{[e.incident_number ? `EMS #${e.incident_number}` : null, e.waste_amount ? `wasted ${e.waste_amount}` : null, e.note].filter(Boolean).join(' · ')}</td>
                    {data?.can_delete && <td className="px-1 py-1"><button type="button" onClick={() => { setDel(e); setReason(''); }} className="rounded p-1 text-muted-foreground hover:bg-red-500/10 hover:text-red-600" aria-label="Delete entry" data-testid={`cl-delete-${e.id}`}><Trash2 className="h-3.5 w-3.5" /></button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </DesktopOnly></>
      )}

      {showDeleted && (
        <div className="rounded-xl border border-red-500/30" data-testid="cl-deletions">
          <div className="flex items-center gap-2 border-b bg-red-500/5 px-3 py-2 text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300"><History className="h-4 w-4" /> Deleted entries · {deletions ? deletions.length : '…'}</div>
          {deletions && deletions.length === 0 ? <p className="px-3 py-4 text-xs text-muted-foreground" data-testid="cl-deletions-empty">Nothing has been deleted from the controlled log.</p> : (
            <><PhoneOnly className="p-2" testId="cl-deletion-cards">
              {(deletions || []).map((d) => (
                <RecordCard key={d.id} testId={`cl-deletion-card-${d.id}`} title={<>{KIND[d.entry.kind] || d.entry.kind} · {d.entry.item_name}</>} subtitle={<span className="font-mono">{d.at.slice(0, 16).replace('T', ' ')}</span>}
                  lines={[<>Deleted by <b className="text-foreground">{d.by}</b>{d.rank ? ` · ${d.rank}` : ''}</>, <>Reason: {d.reason}</>,
                    `${d.entry.date} ${d.entry.time || ''} · ${where(d.entry)} · qty ${d.entry.qty ?? d.entry.change}${d.entry.control_number ? ` · #${d.entry.control_number}` : ''}${d.entry.issued_by ? ` · ${d.entry.issued_by}` : ''}${d.entry.witness ? ` / ${d.entry.witness}` : ''}`]} />
              ))}
            </PhoneOnly>
            <DesktopOnly className="overflow-x-auto"><table className="w-full text-xs">
              <thead className="bg-muted/60 text-left uppercase tracking-wider text-[10px]"><tr><th className="px-2 py-2">Deleted</th><th className="px-2 py-2">By</th><th className="px-2 py-2">Reason</th><th className="px-2 py-2">Entry</th></tr></thead>
              <tbody>{(deletions || []).map((d) => (
                <tr key={d.id} className="border-t align-top" data-testid={`cl-deletion-${d.id}`}>
                  <td className="whitespace-nowrap px-2 py-1.5 font-mono">{d.at.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-2 py-1.5 font-semibold">{d.by}{d.rank ? <span className="font-normal text-muted-foreground"> · {d.rank}</span> : ''}</td>
                  <td className="px-2 py-1.5">{d.reason}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{d.entry.date} {d.entry.time || ''} · {KIND[d.entry.kind] || d.entry.kind} · <b className="text-foreground">{d.entry.item_name}</b> · {where(d.entry)} · qty {d.entry.qty ?? d.entry.change}{d.entry.control_number ? ` · #${d.entry.control_number}` : ''}{d.entry.issued_by ? ` · ${d.entry.issued_by}` : ''}{d.entry.witness ? ` / ${d.entry.witness}` : ''}</td>
                </tr>
              ))}</tbody>
            </table></DesktopOnly></>
          )}
        </div>
      )}

      <Dialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <DialogContent data-testid="cl-delete-dialog">
          <DialogHeader>
            <DialogTitle>Delete this controlled log entry?</DialogTitle>
            <DialogDescription>{del && <>{del.date} · {KIND[del.kind] || del.kind} · <b>{del.item_name}</b> · {where(del)}</>}<br />The entry is removed from the log and reports. Your name, the time and your reason are recorded permanently under Deletions.</DialogDescription>
          </DialogHeader>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for deleting (required)" rows={3} data-testid="cl-delete-reason" />
          {delCode?.error && <p className="rounded bg-red-500/10 p-2 text-xs text-red-600" data-testid="cl-delete-code-error">{delCode.error}</p>}
          {delCode?.code_id && (
            <div className="space-y-1" data-testid="cl-delete-code-block">
              <Label className="text-xs">Security code emailed to {delCode.email_hint}</Label>
              <div className="flex gap-2">
                <Input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={codeVal} onChange={(e) => setCodeVal(e.target.value.replace(/\D/g, ''))} className="tracking-widest" data-testid="cl-delete-code" />
                <Button type="button" variant="outline" size="sm" onClick={() => requestCode(del)} data-testid="cl-delete-code-resend">Resend</Button>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDel(null)} data-testid="cl-delete-cancel">Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={reason.trim().length < 3 || !!delCode?.error || (!!delCode?.code_id && codeVal.length !== 6)} data-testid="cl-delete-confirm"><Trash2 className="mr-1 h-4 w-4" /> Delete entry</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
