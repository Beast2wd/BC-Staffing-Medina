import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '../ui/context-menu';
import { Home, ArrowRightLeft, Truck, UserMinus } from 'lucide-react';

// Right-click alternative to drag-and-drop: pick a destination station (and apparatus) with the mouse.
// Touch long-press is intentionally disabled so it never fights the press-and-hold drag.
export const PersonContextMenu = ({ children, enabled, drag, stationId, stations, stationNumber, onMove }) => {
  if (!enabled) return children;
  const fillIn = drag.fillIn;
  const targets = stations.filter(s => s.id !== stationId && !(fillIn && s.id === fillIn.from_station_id));
  const sortedTargets = [...targets].sort((a, b) => String(a.station_number).localeCompare(String(b.station_number), undefined, { numeric: true }));

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild onPointerDown={(e) => { if (e.pointerType !== 'mouse') e.preventDefault(); }}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-64" data-testid={`dos-ctx-${drag.personnelId}`}>
        <ContextMenuLabel className="truncate">{drag.label}</ContextMenuLabel>
        <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">{fillIn ? `Filling in from Station ${stationNumber(fillIn.from_station_id)}` : `Home: Station ${stationNumber(stationId)}`}</p>
        <ContextMenuSeparator />
        {fillIn && (
          <ContextMenuItem onSelect={() => onMove({ stationId: fillIn.from_station_id, apparatus: null })} data-testid="dos-ctx-return">
            <Home className="h-4 w-4 mr-2 text-blue-500" /> Return to Station {stationNumber(fillIn.from_station_id)} (home)
          </ContextMenuItem>
        )}
        <ContextMenuSub>
          <ContextMenuSubTrigger data-testid="dos-ctx-move">
            <ArrowRightLeft className="h-4 w-4 mr-2 text-teal-500" /> {fillIn ? 'Re-route to…' : 'Fill in / detail to…'}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-56 max-h-80 overflow-y-auto">
            {sortedTargets.length === 0 && <ContextMenuItem disabled>No other stations in this battalion</ContextMenuItem>}
            {sortedTargets.map(s => fillIn ? (
              <ContextMenuItem key={s.id} onSelect={() => onMove({ stationId: s.id, apparatus: null })} data-testid={`dos-ctx-station-${s.id}`}>
                Station {s.station_number}
              </ContextMenuItem>
            ) : (
              <ContextMenuSub key={s.id}>
                <ContextMenuSubTrigger data-testid={`dos-ctx-station-${s.id}`}>Station {s.station_number}</ContextMenuSubTrigger>
                <ContextMenuSubContent className="w-52">
                  <ContextMenuItem onSelect={() => onMove({ stationId: s.id, apparatus: null })} data-testid={`dos-ctx-unassigned-${s.id}`}>
                    <UserMinus className="h-4 w-4 mr-2 text-muted-foreground" /> Unassigned
                  </ContextMenuItem>
                  {(s.apparatus || []).length > 0 && <ContextMenuSeparator />}
                  {(s.apparatus || []).map(a => (
                    <ContextMenuItem key={a} onSelect={() => onMove({ stationId: s.id, apparatus: a })} data-testid={`dos-ctx-apparatus-${s.id}-${a.replace(/\s+/g, '-')}`}>
                      <Truck className="h-4 w-4 mr-2 text-teal-500" /> {a}
                    </ContextMenuItem>
                  ))}
                </ContextMenuSubContent>
              </ContextMenuSub>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      </ContextMenuContent>
    </ContextMenu>
  );
};
