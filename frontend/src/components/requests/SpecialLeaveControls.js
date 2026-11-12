import { useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useFeatures } from '../../context/FeaturesContext';

const PAY = [['sick', 'Sick time'], ['vacation', 'Vacation time'], ['holiday', 'Holiday time'], ['unpaid', 'Unpaid leave']];
export const paySourceLabel = (v) => (PAY.find(([k]) => k === v) || [])[1] || v;

// Sick / maternity: "FMLA offered to member" — member ticks while pending, officer any time before denial.
export const FmlaToggle = ({ r, api, canEdit, onDone }) => {
  const { has } = useFeatures();
  const [busy, setBusy] = useState(false);
  if (!has('fmla') || r.type !== 'leave' || !['sick', 'maternity'].includes(r.leave_type) || ['denied', 'cancelled'].includes(r.status)) return null;
  const change = async (v) => {
    setBusy(true);
    try { await api.post(`/requests/${r.id}/fmla`, { fmla_offered: !!v }); toast.success(v ? 'Marked: FMLA offered' : 'FMLA mark removed'); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } finally { setBusy(false); }
  };
  return (
    <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${r.fmla_offered ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-border bg-background/60'}`} data-testid={`fmla-toggle-${r.id}`} data-checked={r.fmla_offered ? 'true' : 'false'}>
      <Checkbox checked={!!r.fmla_offered} disabled={!canEdit || busy} onCheckedChange={change} className="h-3.5 w-3.5" data-testid={`fmla-checkbox-${r.id}`} />
      <span>FMLA offered to member{r.fmla_offered && r.fmla_marked_by ? <span className="text-muted-foreground"> · {r.fmla_marked_by}</span> : ''}</span>
    </label>
  );
};

// Officer-only "FMLA?" on sick / vacation / holiday / maternity: moves the member to FMLA (-) on the worksheet (live, retroactive) and out of the max-off count.
export const FmlaUsedToggle = ({ r, api, canEdit, onDone }) => {
  const { has } = useFeatures();
  const [busy, setBusy] = useState(false);
  if (!has('fmla') || r.type !== 'leave' || !['sick', 'vacation', 'holiday', 'maternity'].includes(r.leave_type) || !['pending', 'approved'].includes(r.status)) return null;
  const change = async (v) => {
    setBusy(true);
    try { await api.post(`/requests/${r.id}/fmla-used`, { fmla: !!v }); toast.success(v ? 'Designated FMLA — worksheet updated' : 'FMLA designation removed'); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } finally { setBusy(false); }
  };
  if (!canEdit) return r.fmla_used ? <span className="rounded-md border border-violet-500/60 bg-violet-500/10 px-2 py-1 text-xs" data-testid={`fmla-used-${r.id}`}>FMLA</span> : null;
  return (
    <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${r.fmla_used ? 'border-violet-500/60 bg-violet-500/10' : 'border-border bg-background/60'}`} data-testid={`fmla-used-toggle-${r.id}`} data-checked={r.fmla_used ? 'true' : 'false'}>
      <Checkbox checked={!!r.fmla_used} disabled={busy} onCheckedChange={change} className="h-3.5 w-3.5" data-testid={`fmla-used-checkbox-${r.id}`} />
      <span>FMLA?{r.fmla_used && r.fmla_used_by ? <span className="text-muted-foreground"> · {r.fmla_used_by}</span> : ''}</span>
    </label>
  );
};

// Maternity: which bank pays (or unpaid). Member while pending, officer while pending or approved (balances re-booked).
export const PaySourceSwitch = ({ r, api, canEdit, onDone }) => {
  const [busy, setBusy] = useState(false);
  if (r.type !== 'leave' || r.leave_type !== 'maternity' || !['pending', 'approved'].includes(r.status)) return null;
  const value = r.pay_source || 'unpaid';
  const change = async (v) => {
    if (v === value) return;
    setBusy(true);
    try { await api.post(`/requests/${r.id}/pay-source`, { pay_source: v }); toast.success(`Maternity leave now paid from ${paySourceLabel(v).toLowerCase()}`); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not change pay source'); } finally { setBusy(false); }
  };
  if (!canEdit) return <span className="text-xs text-muted-foreground" data-testid={`pay-source-${r.id}`}>Paid from: {paySourceLabel(value)}</span>;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" data-testid={`pay-source-${r.id}`}>Paid from
      <Select value={value} onValueChange={change} disabled={busy}>
        <SelectTrigger className="h-7 w-[150px] text-xs" data-testid={`pay-source-select-${r.id}`}><SelectValue /></SelectTrigger>
        <SelectContent>{PAY.map(([k, l]) => <SelectItem key={k} value={k} data-testid={`pay-source-option-${r.id}-${k}`}>{l}</SelectItem>)}</SelectContent>
      </Select>
      {r.pay_source_changed_from && <span data-testid={`pay-source-changed-${r.id}`}>· was {r.pay_source_changed_from} ({r.pay_source_changed_by})</span>}
    </span>
  );
};
