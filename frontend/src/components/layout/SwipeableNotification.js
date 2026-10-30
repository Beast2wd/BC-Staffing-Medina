import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';

const REVEAL_WIDTH = 88;
const OPEN_THRESHOLD = 40;

export const SwipeableNotification = ({ id, onDelete, onClick, className, children }) => {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const startX = useRef(null);
  const startOffset = useRef(0);
  const moved = useRef(false);

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startX.current = e.clientX;
    startOffset.current = offset;
    moved.current = false;
    setDragging(true);
  };

  const onPointerMove = (e) => {
    if (startX.current === null) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) > 6) moved.current = true;
    const next = Math.min(0, Math.max(-REVEAL_WIDTH, startOffset.current + dx));
    setOffset(next);
  };

  const onPointerUp = () => {
    if (startX.current === null) return;
    startX.current = null;
    setDragging(false);
    setOffset((cur) => (cur <= -OPEN_THRESHOLD ? -REVEAL_WIDTH : 0));
  };

  const handleClick = () => {
    if (moved.current) return;
    if (offset !== 0) { setOffset(0); return; }
    onClick?.();
  };

  const handleDelete = async (e) => {
    e.stopPropagation();
    setDeleting(true);
    try { await onDelete(); } finally { setDeleting(false); }
  };

  return (
    <div className="relative overflow-hidden border-b border-border" data-testid={`notification-row-${id}`}>
      <button
        type="button"
        onClick={handleDelete}
        disabled={deleting}
        className={cn(
          'absolute inset-y-0 right-0 flex w-[88px] flex-col items-center justify-center gap-1 bg-red-600 text-white text-xs font-semibold transition-opacity',
          offset === 0 ? 'opacity-0 pointer-events-none' : 'opacity-100'
        )}
        data-testid={`notification-delete-${id}`}
        aria-label="Delete notification"
      >
        <Trash2 className="h-4 w-4" />
        {deleting ? '...' : 'Delete'}
      </button>
      <div
        className={cn('relative bg-card touch-pan-y select-none', !dragging && 'transition-transform duration-200', className)}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
        onClick={handleClick}
        data-testid={`notification-item-${id}`}
      >
        {children}
      </div>
    </div>
  );
};
