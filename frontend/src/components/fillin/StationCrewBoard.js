import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MoveRight, GripVertical, Users, Home, Repeat } from 'lucide-react';
import { MovementHistory } from './MovementHistory';

// Drag a person tile from one station card onto another to open the Fill-In dialog.
// Fill-in tiles can be dragged again: onto home → Return Home, onto another station → Re-route.
export const StationCrewBoard = ({ stations, getStationPersonnel, canEdit, onMove, onReturn, onReroute, fillIns = [], movements = [] }) => {
  const [dragging, setDragging] = useState(null); // { personnelId, fromStationId, fillIn? }
  const [overStation, setOverStation] = useState(null);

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

  const handleDrop = (toStationId) => {
    if (dragging && dragging.fromStationId !== toStationId) {
      if (dragging.fillIn) {
        if (toStationId === dragging.fillIn.from_station_id) onReturn(dragging.fillIn);
        else onReroute(dragging.fillIn, toStationId);
      } else {
        onMove(dragging.personnelId, dragging.fromStationId, toStationId);
      }
    }
    setDragging(null); setOverStation(null);
  };

  const dropHint = (station) => {
    if (!dragging || dragging.fromStationId === station.id) return null;
    if (dragging.fillIn) return station.id === dragging.fillIn.from_station_id ? 'Return home' : 'Re-route here';
    return 'Fill in here';
  };

  return (
    <Card className="mb-6" data-testid="station-crew-board">
      <CardHeader className="pb-3">
        <CardTitle className="font-heading uppercase flex items-center gap-2"><Users className="h-5 w-5" /> Station Crews</CardTitle>
        <CardDescription>
          {canEdit ? 'Drag a person onto another station (or use the arrow) to fill in there. Drag a fill-in back to their home station to return them, or onto a third station to re-route.' : 'Personnel on duty at each station today.'}
          {fillIns.length > 0 && <span className="ml-2 text-teal-600 dark:text-teal-400 font-medium">{fillIns.length} fill-in{fillIns.length === 1 ? '' : 's'} active</span>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {stations.map(station => {
            const crew = getStationPersonnel(station.id);
            const hint = dropHint(station);
            const isTarget = overStation === station.id && !!hint;
            const isHomeTarget = isTarget && dragging?.fillIn && station.id === dragging.fillIn.from_station_id;
            return (
              <div
                key={station.id}
                className={`relative rounded-lg border-2 p-3 min-h-[120px] transition-colors ${isTarget ? (isHomeTarget ? 'border-blue-500 bg-blue-500/10' : 'border-teal-500 bg-teal-500/10') : 'border-border'}`}
                onDragOver={(e) => { if (dragging) { e.preventDefault(); setOverStation(station.id); } }}
                onDragLeave={() => setOverStation(null)}
                onDrop={() => handleDrop(station.id)}
                data-testid={`crew-station-${station.id}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <p className="font-heading uppercase text-sm">Station {station.station_number}</p>
                  <Badge variant="outline" className="text-xs">{crew.length} / {station.minimum_staffing || '—'}</Badge>
                </div>
                {isTarget && <span className="absolute top-1 right-1/2 translate-x-1/2 text-[10px] font-medium uppercase tracking-wider opacity-80">{hint}</span>}
                {crew.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No personnel</p>
                ) : (
                  <div className="space-y-1">
                    {crew.map(p => (
                      <div
                        key={p.id}
                        draggable={movable(p)}
                        onDragStart={() => setDragging({ personnelId: p.id, fromStationId: station.id, fillIn: p.fillIn || null })}
                        onDragEnd={() => { setDragging(null); setOverStation(null); }}
                        className={`flex items-center gap-1.5 rounded border-l-2 px-2 py-1 text-xs ${tileClass(p)} ${movable(p) ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging?.personnelId === p.id ? 'opacity-40' : ''}`}
                        title={p.isFillIn ? `Filling in from Station ${p.fromStationNumber}. Drag home to return, or to another station to re-route.` : (movable(p) ? 'Drag to another station to fill in' : '')}
                        data-testid={`crew-tile-${station.id}-${p.id}`}
                      >
                        {movable(p) && <GripVertical className="h-3 w-3 text-muted-foreground flex-shrink-0" />}
                        <span className="flex-1 truncate">{label(p)}</span>
                        {p.isFillIn && <span className="text-[10px] text-muted-foreground">from {p.fromStationNumber}</span>}
                        <MovementHistory movements={personMovements(p)} stations={stations} homeStationId={p.fillIn?.from_station_id || station.id} personnelId={p.id} compact />
                        {movable(p) && !p.isFillIn && (
                          <button
                            type="button"
                            onClick={() => onMove(p.id, station.id, null)}
                            className="p-0.5 rounded hover:bg-background"
                            title="Move to another station"
                            data-testid={`crew-move-${p.id}`}
                          >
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
                              <DropdownMenuItem onClick={() => onReturn(p.fillIn)} data-testid={`crew-fillin-return-${p.id}`}>
                                <Home className="h-3.5 w-3.5 mr-2" /> Return to home station
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => onReroute(p.fillIn, null)} data-testid={`crew-fillin-reroute-${p.id}`}>
                                <Repeat className="h-3.5 w-3.5 mr-2" /> Move to another station
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
};
