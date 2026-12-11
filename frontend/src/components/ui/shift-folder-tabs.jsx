import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { Button } from './button';

// Horizontal folder tabs, one per shift, each in its shift colour; the selected tab joins the panel below.
export const ShiftFolderTabs = ({ shifts, value, onChange, onDuty, counts = {}, testId = 'shift-folder-tabs' }) => (
  <div className="flex items-end gap-0 overflow-x-auto pl-2" role="tablist" data-testid={testId}>
    {shifts.map((s, i) => {
      const active = s === value;
      return (
        <button key={s} type="button" role="tab" aria-selected={active} onClick={() => onChange(s)}
          style={{ '--tab': s === '?' ? '#6b7280' : `var(--shift-${s})`, zIndex: active ? 20 : 10 - i }}
          className={`folder-tab relative -ml-2 first:ml-0 flex items-center gap-2 px-6 pr-9 font-heading uppercase tracking-wider transition-[transform,filter] duration-200 ${active ? 'folder-tab-active h-11 text-base' : 'h-9 text-sm hover:-translate-y-0.5 hover:brightness-110'}`}
          data-testid={`${testId}-${s}`}>
          <span className="font-bold">{s === '?' ? 'No shift' : `${s} Shift`}</span>
          {s === onDuty && <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[9px] font-semibold tracking-normal" data-testid={`${testId}-${s}-on-duty`}>On duty</span>}
          {counts[s] != null && <span className="rounded-full bg-black/20 px-1.5 text-[10px] tracking-normal" data-testid={`${testId}-${s}-count`}>{counts[s]}</span>}
        </button>
      );
    })}
  </div>
);

export const PAGE_SIZES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

// "Results per page 10…100" + "1 - 10 of 37" + prev / next
export const ResultsPager = ({ total, page, size, onPage, onSize, testId = 'pager' }) => {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-3 text-sm text-muted-foreground" data-testid={testId}>
      <span>Results per page</span>
      <Select value={String(size)} onValueChange={(v) => { onSize(+v); onPage(1); }}>
        <SelectTrigger className="h-8 w-20" data-testid={`${testId}-size`}><SelectValue /></SelectTrigger>
        <SelectContent>{PAGE_SIZES.map(n => <SelectItem key={n} value={String(n)} data-testid={`${testId}-size-${n}`}>{n}</SelectItem>)}</SelectContent>
      </Select>
      <span className="tabular-nums" data-testid={`${testId}-range`}>{from} - {to} of {total}</span>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid={`${testId}-prev`}><ChevronLeft className="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page >= pages} onClick={() => onPage(page + 1)} data-testid={`${testId}-next`}><ChevronRight className="h-4 w-4" /></Button>
    </div>
  );
};
