import { useRef, useState } from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '../ui/context-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Home, ArrowRightLeft, Truck, UserMinus, Globe } from 'lucide-react';
import { StationPicker } from './StationPicker';

// Mouse: right-click. Touch/pen (iPad): a quick tap opens the same menu; press-and-hold still drags.
// Radix's own touch long-press is disabled so it never fights the drag.
export const PersonContextMenu = ({ children, enabled, drag, stationId, stations, stationNumber, onMove, currentApparatus = null }) => {
  const pointerType = useRef('mouse');
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherStation, setOtherStation] = useState('');
  if (!enabled) return children;
  const fillIn = drag.fillIn;
  const targets = stations.filter(s => s.id !== stationId && !(fillIn && s.id === fillIn.from_station_id));
  const sortedTargets = [...targets].sort((a, b) => String(a.station_number).localeCompare(String(b.station_number), undefined, { numeric: true }));
  const excludeIds = [stationId, fillIn?.from_station_id, fillIn?.to_station_id].filter(Boolean);

  const onPointerDown = (e) => { pointerType.current = e.pointerType || 'mouse'; if (pointerType.current !== 'mouse') e.preventDefault(); };
  const onClick = (e) => {
    if (pointerType.current === 'mouse') return;
    e.preventDefault();
    e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
  };

  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild onPointerDown={onPointerDown} onClick={onClick}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-64" data-testid={`dos-ctx-${drag.personnelId}`}>
        <ContextMenuLabel className="truncate">{drag.label}</ContextMenuLabel>
        <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">{fillIn ? `Filling in from Station ${stationNumber(fillIn.from_station_id)}` : `Home: Station ${stationNumber(stationId)}`}</p>
        <ContextMenuSeparator />
        {fillIn && (() => {
          const home = stations.find(s => s.id === fillIn.from_station_id);
          const homeApparatus = home?.apparatus || [];
          return (
            <ContextMenuSub>
              <ContextMenuSubTrigger data-testid="dos-ctx-return">
                <Home className="h-4 w-4 mr-2 text-blue-500" /> Return to Station {stationNumber(fillIn.from_station_id)} (home)
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-52">
                <ContextMenuItem onSelect={() => onMove({ stationId: fillIn.from_station_id, apparatus: null })} data-testid="dos-ctx-return-unassigned">
                  <UserMinus className="h-4 w-4 mr-2 text-muted-foreground" /> Unassigned (seat later)
                </ContextMenuItem>
                {homeApparatus.length > 0 && <ContextMenuSeparator />}
                {homeApparatus.map(a => (
                  <ContextMenuItem key={a} onSelect={() => onMove({ stationId: fillIn.from_station_id, apparatus: a })} data-testid={`dos-ctx-return-apparatus-${a.replace(/\s+/g, '-')}`}>
                    <Truck className="h-4 w-4 mr-2 text-blue-500" /> {a}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          );
        })()}
        {(() => {
          const here = (stations.find(s => s.id === stationId)?.apparatus || []).filter(a => a !== currentApparatus);
          if (!here.length) return null;
          return (
            <ContextMenuSub>
              <ContextMenuSubTrigger data-testid="dos-ctx-seat-here">
                <Truck className="h-4 w-4 mr-2 text-amber-500" /> Assign to apparatus at Station {stationNumber(stationId)}
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-52">
                {here.map(a => (
                  <ContextMenuItem key={a} onSelect={() => onMove({ stationId, apparatus: a })} data-testid={`dos-ctx-seat-here-${a.replace(/\s+/g, '-')}`}>
                    <Truck className="h-4 w-4 mr-2 text-amber-500" /> {a}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
          );
        })()}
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
        <ContextMenuItem onSelect={() => { setOtherStation(''); setTimeout(() => setOtherOpen(true), 50); }} data-testid="dos-ctx-other-battalion">
          <Globe className="h-4 w-4 mr-2 text-violet-500" /> Another battalion…
        </ContextMenuItem>
      </ContextMenuContent>
      <Dialog open={otherOpen} onOpenChange={setOtherOpen}>
        <DialogContent className="max-w-sm" data-testid="dos-other-battalion-dialog">
          <DialogHeader>
            <DialogTitle className="font-heading uppercase">{fillIn ? 'Re-route' : 'Fill in'} out of battalion</DialogTitle>
            <DialogDescription>{drag.label} — pick the receiving station anywhere in the department. You'll set the reason{fillIn ? '' : ' and seat'} next.</DialogDescription>
          </DialogHeader>
          <StationPicker value={otherStation} onChange={setOtherStation} exclude={excludeIds} testId="dos-other-station-picker" placeholder="Search station or battalion…" />
          <Button disabled={!otherStation} onClick={() => { setOtherOpen(false); onMove({ stationId: otherStation, apparatus: null }); }} data-testid="dos-other-battalion-continue">Continue</Button>
        </DialogContent>
      </Dialog>
    </ContextMenu>
  );
};
