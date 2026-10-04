import { useState, useRef, useEffect, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { MoveRight, GripVertical, Users, Home, Repeat, Search, AlertTriangle, LayoutGrid, List, ChevronDown, ChevronRight, Globe } from 'lucide-react';
import { MovementHistory } from './MovementHistory';

// Drag a person tile from one station card onto another to open the Fill-In dialog.
// Fill-in tiles can be dragged again: onto home → Return Home, onto another station → Re-route.
export const StationCrewBoard = ({ stations, getStationPersonnel, canEdit, onMove, onReturn, onReroute, fillIns = [], movements = [], date }) => {
  const [dragging, setDragging] = useState(null); // { personnelId, fromStationId, fillIn?, label? }
  const [overStation, setOverStation] = useState(null);
  const [ghost, setGhost] = useState(null); // { x, y } finger position while touch-dragging
  const [query, setQuery] = useState('');
  const [belowOnly, setBelowOnly] = useState(false);
  const [viewPref, setViewPref] = useState(() => localStorage.getItem('crew_board_view') || null); // explicit user choice only
  const view = viewPref || (stations.length > 12 ? 'compact' : 'cards'); // auto-compact for large battalions
  const setView = (v) => { setViewPref(v); localStorage.setItem('crew_board_view', v); };
  const [expanded, setExpanded] = useState(new Set());
  const boardRef = useRef(null);
  const touchRef = useRef({ timer: null, start: null, drag: null, over: null });

  const tileClass = (p) =>
    p.isFillIn ? 'bg-teal-500/10 border-teal-500 text-teal-700 dark:text-teal-300' :
    p.isOvertime ? 'bg-yellow-500/10 border-yellow-500' :
    p.isVolunteer ? 'bg-green-500/10 border-green-500' :
    p.isPartTime ? 'bg-purple-500/10 border-purple-500' : 'bg-muted/40 border-border';

  const label = (p) =>
    p.isFillIn ? `Fill-In ${p.rank} ${p.name}` :
    p.isOvertime ? `OT ${p.rank} ${p.name}` :
    p.isVolunteer ? `Vol. ${p.name}` :
    p.isPartTime ? `PT ${p.name}` : `${p.rank} ${p.name}`;

  const movable = (p) => canEdit && !p.isVolunteer && !p.isPartTime && !p.isOvertime;
  const personMovements = (p) => movements.filter(m => m.personnel_id === p.id);

  const completeDrop = (drag, toStationId) => {
    if (drag && toStationId === '__other__') {
      if (drag.fillIn) onReroute(drag.fillIn, null); else onMove(drag.personnelId, drag.fromStationId, null);
    } else if (drag && toStationId && drag.fromStationId !== toStationId) {
      if (drag.fillIn) {
        if (toStationId === drag.fillIn.from_station_id) onReturn(drag.fillIn);
        else onReroute(drag.fillIn, toStationId);
      } else {
        onMove(drag.personnelId, drag.fromStationId, toStationId);
      }
    }
    setDragging(null); setOverStation(null); setGhost(null);
  };
  const handleDrop = (toStationId) => completeDrop(dragging, toStationId);

  // Touch (iOS/Android) drag: HTML5 DnD does not fire on touch screens, so press-and-hold a tile, then drag.
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !canEdit) return;
    const t = touchRef.current;
    const stationAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-station-id]')?.getAttribute('data-station-id') || null;
    const reset = () => { clearTimeout(t.timer); clearInterval(t.scroller); t.timer = t.scroller = null; t.start = null; t.drag = null; t.over = null; t.last = null; };
    // Auto-scroll the page while the finger is held near the top/bottom edge so off-screen stations can be reached.
    const autoScroll = () => {
      if (!t.drag || !t.last) return;
      const edge = 90, h = window.innerHeight;
      const dy = t.last.y < edge ? -Math.ceil((edge - t.last.y) / 6) : t.last.y > h - edge ? Math.ceil((t.last.y - (h - edge)) / 6) : 0;
      if (!dy) return;
      window.scrollBy(0, dy);
      const over = stationAt(t.last.x, t.last.y);
      if (over !== t.over) { t.over = over; setOverStation(over); }
    };
    const onStart = (e) => {
      if (e.touches.length !== 1) return;
      const tile = e.target.closest('[data-drag-person]');
      if (!tile || e.target.closest('button')) return;
      const touch = e.touches[0];
      const drag = { personnelId: tile.dataset.dragPerson, fromStationId: tile.dataset.dragFrom, fillIn: tile.dataset.dragFillin ? JSON.parse(tile.dataset.dragFillin) : null, label: tile.dataset.dragLabel };
      t.start = { x: touch.clientX, y: touch.clientY };
      t.timer = setTimeout(() => {
        t.timer = null; t.drag = drag; t.last = { x: touch.clientX, y: touch.clientY };
        t.scroller = setInterval(autoScroll, 16);
        setDragging(drag); setGhost({ x: touch.clientX, y: touch.clientY });
        if (navigator.vibrate) navigator.vibrate(15);
      }, 220);
    };
    const onMoveTouch = (e) => {
      const touch = e.touches[0];
      if (!touch) return;
      if (t.timer && t.start && Math.hypot(touch.clientX - t.start.x, touch.clientY - t.start.y) > 8) { reset(); return; }
      if (!t.drag) return;
      e.preventDefault();
      t.last = { x: touch.clientX, y: touch.clientY };
      setGhost({ x: touch.clientX, y: touch.clientY });
      const over = stationAt(touch.clientX, touch.clientY);
      if (over !== t.over) { t.over = over; setOverStation(over); }
    };
    const onEnd = () => {
      if (t.drag) completeDrop(t.drag, t.over);
      else { setDragging(null); setGhost(null); }
      reset();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMoveTouch, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMoveTouch);
      el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd);
      reset();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, onMove, onReturn, onReroute]);

  const dropHint = (station) => {
    if (!dragging || dragging.fromStationId === station.id) return null;
    if (station.id === '__other__') return 'Pick any station';
    if (dragging.fillIn) return station.id === dragging.fillIn.from_station_id ? 'Return home' : 'Re-route here';
    return 'Fill in here';
  };

  const OTHER = '__other__';
  const dense = view === 'compact';
  const q = query.trim().toLowerCase();
  const crews = useMemo(() => Object.fromEntries(stations.map(st => [st.id, getStationPersonnel(st.id)])), [stations, getStationPersonnel]);
  const matches = (st) => !q || String(st.station_number).toLowerCase().includes(q) || (st.name || '').toLowerCase().includes(q) || crews[st.id].some(p => `${p.rank} ${p.name}`.toLowerCase().includes(q));
  const visible = stations.filter(st => (!belowOnly || (st.minimum_staffing && crews[st.id].length < st.minimum_staffing)) && matches(st));
  const isExpanded = (st) => !dense || expanded.has(st.id) || (q && matches(st));
  const toggle = (id) => setExpanded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const belowCount = stations.filter(st => st.minimum_staffing && crews[st.id].length < st.minimum_staffing).length;

  const renderTile = (p, station) => (
    <div
      key={p.id}
      draggable={movable(p)}
      onDragStart={() => setDragging({ personnelId: p.id, fromStationId: station.id, fillIn: p.fillIn || null, label: label(p) })}
      onDragEnd={() => { setDragging(null); setOverStation(null); }}
      data-drag-person={movable(p) ? p.id : undefined}
      data-drag-from={movable(p) ? station.id : undefined}
      data-drag-fillin={movable(p) && p.fillIn ? JSON.stringify(p.fillIn) : undefined}
      data-drag-label={movable(p) ? label(p) : undefined}
      style={movable(p) ? { WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' } : undefined}
      className={`flex items-center gap-1.5 rounded border-l-2 px-2 py-1 text-xs ${tileClass(p)} ${movable(p) ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging?.personnelId === p.id ? 'opacity-40 ring-2 ring-teal-500' : ''}`}
      title={p.isFillIn ? `Filling in from Station ${p.fromStationNumber}. Drag home to return, or to another station to re-route.` : (movable(p) ? 'Drag to another station to fill in' : '')}
      data-testid={`crew-tile-${station.id}-${p.id}`}
    >
      {movable(p) && <GripVertical className="h-3 w-3 text-muted-foreground flex-shrink-0" />}
      <span className="flex-1 truncate">{label(p)}</span>
      {p.isFillIn && <span className="text-[10px] text-muted-foreground">from {p.fromStationNumber}</span>}
      <MovementHistory movements={personMovements(p)} stations={stations} homeStationId={p.fillIn?.from_station_id || station.id} personnelId={p.id} compact date={date} chainId={p.fillIn?.chain_id} />
      {movable(p) && !p.isFillIn && (
        <button type="button" onClick={() => onMove(p.id, station.id, null)} className="p-0.5 rounded hover:bg-background" title="Move to another station" data-testid={`crew-move-${p.id}`}>
          <MoveRight className="h-3 w-3" />
        </button>
      )}
      {movable(p) && p.isFillIn && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="p-0.5 rounded hover:bg-background" title="Return home or move again" data-testid={`crew-fillin-menu-${p.id}`}>
              <MoveRight className="h-3 w-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="text-xs">
            <DropdownMenuLabel className="text-xs">{p.name} · from Sta {p.fromStationNumber}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onReturn(p.fillIn)} data-testid={`crew-fillin-return-${p.id}`}><Home className="h-3.5 w-3.5 mr-2" /> Return to home station</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onReroute(p.fillIn, null)} data-testid={`crew-fillin-reroute-${p.id}`}><Repeat className="h-3.5 w-3.5 mr-2" /> Move to another station</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  const dropProps = (id) => ({
    onDragOver: (e) => { if (dragging) { e.preventDefault(); setOverStation(id); } },
    onDragLeave: () => setOverStation(null),
    onDrop: () => handleDrop(id),
    'data-station-id': id,
  });

  return (
    <Card className="mt-6" data-testid="station-crew-board" ref={boardRef}>
      {ghost && dragging && (
        <div className="fixed z-50 pointer-events-none rounded border-l-2 border-teal-500 bg-background/95 px-3 py-1.5 text-xs shadow-lg -translate-x-1/2 -translate-y-full" style={{ left: ghost.x, top: ghost.y - 12 }} data-testid="crew-drag-ghost">
          {dragging.label}
          <span className="block text-[10px] text-muted-foreground">{overStation && overStation !== dragging.fromStationId ? dropHint(stations.find(s => s.id === overStation) || { id: overStation }) : 'Drag onto a station'}</span>
        </div>
      )}
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="font-heading uppercase flex items-center gap-2"><Users className="h-5 w-5" /> Station Crews <span className="text-xs font-sans normal-case text-muted-foreground">({stations.length} stations)</span></CardTitle>
            <CardDescription>
              {canEdit ? 'Drag a person onto another station (or use the arrow) to fill in there. Drag a fill-in home to return them, or onto a third station to re-route. On touch screens, press and hold, then drag.' : 'Personnel on duty at each station today.'}
              {fillIns.length > 0 && <span className="ml-2 text-teal-600 dark:text-teal-400 font-medium">{fillIns.length} fill-in{fillIns.length === 1 ? '' : 's'} active</span>}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Jump to station or name…" className="h-8 w-52 pl-7 text-xs" data-testid="crew-search" />
            </div>
            <Button variant={belowOnly ? 'destructive' : 'outline'} size="sm" className="h-8 text-xs" onClick={() => setBelowOnly(v => !v)} data-testid="crew-below-min-toggle" title="Show only stations below minimum staffing">
              <AlertTriangle className="h-3.5 w-3.5 mr-1" /> Below min{belowCount ? ` (${belowCount})` : ''}
            </Button>
            <div className="flex rounded-md border overflow-hidden">
              <button type="button" onClick={() => setView('cards')} className={`h-8 px-2 ${!dense ? 'bg-muted' : ''}`} title="Cards" data-testid="crew-view-cards"><LayoutGrid className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => setView('compact')} className={`h-8 px-2 border-l ${dense ? 'bg-muted' : ''}`} title="Compact list" data-testid="crew-view-compact"><List className="h-3.5 w-3.5" /></button>
            </div>
            {dense && (
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setExpanded(expanded.size ? new Set() : new Set(stations.map(s => s.id)))} data-testid="crew-expand-all">
                {expanded.size ? 'Collapse all' : 'Expand all'}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {visible.length === 0 && <p className="text-sm text-muted-foreground italic py-4 text-center" data-testid="crew-empty">No stations match.</p>}
        <div className={dense ? 'grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-1' : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3'}>
          {visible.map(station => {
            const crew = crews[station.id];
            const hint = dropHint(station);
            const isTarget = overStation === station.id && !!hint;
            const isHomeTarget = isTarget && dragging?.fillIn && station.id === dragging.fillIn.from_station_id;
            const below = station.minimum_staffing && crew.length < station.minimum_staffing;
            const targetCls = isTarget ? (isHomeTarget ? 'border-blue-500 bg-blue-500/10' : 'border-teal-500 bg-teal-500/10') : 'border-border';
            const badge = <Badge variant="outline" className={`text-xs ${below ? 'border-red-500 text-red-500' : ''}`} data-testid={`crew-count-${station.id}`}>{crew.length} / {station.minimum_staffing || '—'}</Badge>;
            if (dense) {
              const open = isExpanded(station);
              return (
                <div key={station.id} className={`rounded-md border transition-colors ${targetCls}`} {...dropProps(station.id)} data-testid={`crew-station-${station.id}`}>
                  <button type="button" onClick={() => toggle(station.id)} className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left" data-testid={`crew-station-toggle-${station.id}`}>
                    {open ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                    <span className={`h-2 w-2 rounded-full ${below ? 'bg-red-500' : crew.length ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                    <span className="font-heading uppercase text-sm flex-1">Station {station.station_number}</span>
                    {isTarget && <span className="text-[10px] font-medium uppercase tracking-wider opacity-80">{hint}</span>}
                    {!open && crew.length > 0 && <span className="text-[11px] text-muted-foreground truncate max-w-[40%] hidden sm:inline">{crew.map(p => p.name.split(' ').slice(-1)[0]).join(', ')}</span>}
                    {badge}
                  </button>
                  {open && (
                    <div className="px-2.5 pb-2 space-y-1">
                      {crew.length === 0 ? <p className="text-xs text-muted-foreground italic">No personnel</p> : crew.map(p => renderTile(p, station))}
                    </div>
                  )}
                </div>
              );
            }
            return (
              <div key={station.id} className={`relative rounded-lg border-2 p-3 min-h-[120px] transition-colors ${targetCls}`} {...dropProps(station.id)} data-testid={`crew-station-${station.id}`}>
                <div className="flex items-center justify-between mb-2">
                  <p className="font-heading uppercase text-sm flex items-center gap-1.5">{below && <span className="h-2 w-2 rounded-full bg-red-500" />}Station {station.station_number}</p>
                  {badge}
                </div>
                {isTarget && <span className="absolute top-1 right-1/2 translate-x-1/2 text-[10px] font-medium uppercase tracking-wider opacity-80">{hint}</span>}
                {crew.length === 0 ? <p className="text-xs text-muted-foreground italic">No personnel</p> : <div className="space-y-1">{crew.map(p => renderTile(p, station))}</div>}
              </div>
            );
          })}
          {canEdit && (
            <div
              className={`rounded-lg border-2 border-dashed p-3 flex flex-col items-center justify-center text-center transition-colors ${dense ? 'lg:col-span-2 min-h-[56px]' : 'min-h-[120px]'} ${overStation === OTHER && dragging ? 'border-purple-500 bg-purple-500/10' : 'border-purple-500/40 text-muted-foreground'}`}
              {...dropProps(OTHER)}
              data-testid="crew-station-other"
            >
              <Globe className="h-5 w-5 mb-1 text-purple-500" />
              <p className="text-xs font-medium">Other battalion / search…</p>
              <p className="text-[10px]">{dragging ? 'Drop here to pick any station' : 'Drop a person here to pick any station in the department'}</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
