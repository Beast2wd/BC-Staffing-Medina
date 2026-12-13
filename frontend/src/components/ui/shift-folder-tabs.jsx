import { useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { Input } from './input';
import { useAuth } from '../../context/AuthContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { Button } from './button';

const TAB_LABEL = { all: 'All', '?': 'No shift', Admin: 'Admin' };
const TAB_COLOR = { all: '#64748b', '?': '#6b7280', Admin: '#6b7280' };
export const tabColor = (s) => TAB_COLOR[s] || `var(--shift-${s})`;

// Horizontal folder tabs, one per shift, each in its shift colour; the selected tab joins the panel below.
export const ShiftFolderTabs = ({ shifts, value, onChange, onDuty, counts = {}, testId = 'shift-folder-tabs' }) => (
  <div className="flex items-end gap-1 overflow-x-auto pl-2" role="tablist" data-testid={testId}>
    {shifts.map((s, i) => {
      const active = s === value;
      return (
        <button key={s} type="button" role="tab" aria-selected={active} onClick={() => onChange(s)}
          style={{ '--tab': tabColor(s), zIndex: active ? 20 : 10 - i }}
          className={`folder-tab relative flex h-10 min-w-[5.75rem] flex-1 basis-0 sm:w-44 sm:flex-none sm:basis-auto items-center justify-center gap-1.5 whitespace-nowrap px-2 text-sm font-heading uppercase tracking-wider transition-[filter] duration-200 ${active ? 'folder-tab-active' : 'hover:brightness-110'}`}
          data-testid={`${testId}-${s}`}>
          <span className="font-bold">{TAB_LABEL[s] || `${s} Shift`}</span>
          {s === onDuty && <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-normal ${active ? 'bg-[var(--tab)] text-white' : 'bg-black/25'}`} data-testid={`${testId}-${s}-on-duty`}><span className="sm:hidden">On</span><span className="hidden sm:inline">On duty</span></span>}
          {counts[s] != null && <span className={`rounded-full px-1.5 text-[10px] tracking-normal ${active ? 'bg-[var(--tab)] text-white' : 'bg-black/20'}`} data-testid={`${testId}-${s}-count`}>{counts[s]}</span>}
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
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t pt-3 pr-0 text-sm text-muted-foreground max-sm:justify-start max-sm:pb-14" data-testid={testId}>
      <span>Results per page</span>
      <Select value={String(size)} onValueChange={(v) => { onSize(+v); onPage(1); }}>
        <SelectTrigger className="h-8 w-20" data-testid={`${testId}-size`}><SelectValue /></SelectTrigger>
        <SelectContent>{PAGE_SIZES.map(n => <SelectItem key={n} value={String(n)} data-testid={`${testId}-size-${n}`}>{n}</SelectItem>)}</SelectContent>
      </Select>
      <span className="flex items-center gap-1">
      <span className="tabular-nums" data-testid={`${testId}-range`}>{from} - {to} of {total}</span>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid={`${testId}-prev`}><ChevronLeft className="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page >= pages} onClick={() => onPage(page + 1)} data-testid={`${testId}-next`}><ChevronRight className="h-4 w-4" /></Button>
      </span>
    </div>
  );
};

// Results-per-page choice remembered per user and per list
export const usePageSize = (listKey) => {
  const { user } = useAuth();
  const key = `bc360.pageSize.${user?.id || 'anon'}.${listKey}`;
  const [size, setSize] = useState(() => { const n = +localStorage.getItem(key); return PAGE_SIZES.includes(n) ? n : 10; });
  const save = (n) => { setSize(n); try { localStorage.setItem(key, String(n)); } catch { /* storage full/blocked */ } };
  return [size, save];
};

// Quick name search shown inside a shift tab
export const TabSearch = ({ value, onChange, placeholder = 'Search name…', testId = 'tab-search' }) => (
  <div className="relative w-full sm:w-64">
    <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-8 pl-8 pr-7" data-testid={testId} />
    {value && <button type="button" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear search" data-testid={`${testId}-clear`}><X className="h-3.5 w-3.5" /></button>}
  </div>
);
export const matchName = (q, ...names) => !q.trim() || names.some(n => (n || '').toLowerCase().includes(q.trim().toLowerCase()));
