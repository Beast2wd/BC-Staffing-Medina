import { cn } from '../../lib/utils';

// Phone-only stacked card standing in for a table row (<sm). Desktop keeps the table.
// title / badge / status / actions are nodes; lines is a list of small text nodes (falsy entries skipped).
export const RecordCard = ({ title, subtitle, badge, lines = [], status, actions, selected, onSelect, selectTestId, testId, className, children }) => (
  <div data-testid={testId} className={cn('rounded-lg border bg-card p-3 text-sm shadow-sm', selected && 'border-primary/60 bg-primary/5', className)}>
    <div className="flex items-start gap-2">
      {onSelect && <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300" checked={!!selected} onChange={onSelect} data-testid={selectTestId} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-semibold leading-tight">{title}</div>
            {subtitle && <div className="truncate text-xs text-muted-foreground">{subtitle}</div>}
          </div>
          {badge && <div className="shrink-0">{badge}</div>}
        </div>
        {lines.filter(Boolean).length > 0 && (
          <div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
            {lines.filter(Boolean).map((l, i) => <div key={i} className="break-words">{l}</div>)}
          </div>
        )}
        {children}
        {(status || actions) && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">{status}</div>
            {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
          </div>
        )}
      </div>
    </div>
  </div>
);

// Pair of wrappers: table for sm+, cards below sm
export const DesktopOnly = ({ children, className, testId }) => <div className={cn('hidden sm:block', className)} data-testid={testId}>{children}</div>;
export const PhoneOnly = ({ children, className, testId }) => <div className={cn('space-y-2 sm:hidden', className)} data-testid={testId}>{children}</div>;
