import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from './input';

// Phone-only sticky search bar that appears once the page's own search box scrolls out of view (anchorRef),
// so crews can keep filtering long card lists without scrolling back up.
export const PhoneStickySearch = ({ value, onChange, placeholder = 'Search…', count, anchorRef, testId = 'phone-sticky-search' }) => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = anchorRef?.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: '-64px 0px 0px 0px', threshold: 0 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [anchorRef]);
  if (!show) return null;
  return (
    <div className="sticky top-16 z-30 -mx-4 mb-2 border-b bg-background/95 px-4 py-2 shadow-sm backdrop-blur sm:hidden" data-testid={testId}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-10 pl-9 pr-20" data-testid={`${testId}-input`} />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {count != null && <span className="text-[11px] text-muted-foreground" data-testid={`${testId}-count`}>{count} shown</span>}
          {value && <button type="button" onClick={() => onChange('')} className="rounded-full p-1 text-muted-foreground hover:bg-muted" aria-label="Clear search" data-testid={`${testId}-clear`}><X className="h-4 w-4" /></button>}
        </div>
      </div>
    </div>
  );
};
