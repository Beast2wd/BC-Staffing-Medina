import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { MoveRight, GripVertical, Users } from 'lucide-react';

// Drag a person tile from one station card onto another to open the Fill-In dialog.
export const StationCrewBoard = ({ stations, getStationPersonnel, canEdit, onMove, fillIns = [] }) => {
  const [dragging, setDragging] = useState(null); // { personnelId, fromStationId }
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

  const movable = (p) => canEdit && !p.isVolunteer && !p.isPartTime && !p.isOvertime && !p.isFillIn;

  const handleDrop = (toStationId) => {
    if (dragging && dragging.fromStationId !== toStationId) onMove(dragging.personnelId, dragging.fromStationId, toStationId);
    setDragging(null); setOverStation(null);
  };

  return (
    <Card className="mb-6" data-testid="station-crew-board">
      <CardHeader className="pb-3">
        <CardTitle className="font-heading uppercase flex items-center gap-2"><Users className="h-5 w-5" /> Station Crews</CardTitle>
        <CardDescription>
          {canEdit ? 'Drag a person onto another station (or use the arrow) to fill in there for the day.' : 'Personnel on duty at each station today.'}
          {fillIns.length > 0 && <span className="ml-2 text-teal-600 dark:text-teal-400 font-medium">{fillIns.length} fill-in{fillIns.length === 1 ? '' : 's'} active</span>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {stations.map(station => {
            const crew = getStationPersonnel(station.id);
            const isTarget = overStation === station.id && dragging && dragging.fromStationId !== station.id;
            return (
              <div
                key={station.id}
                className={`rounded-lg border-2 p-3 min-h-[120px] transition-colors ${isTarget ? 'border-teal-500 bg-teal-500/10' : 'border-border'}`}
                onDragOver={(e) => { if (dragging) { e.preventDefault(); setOverStation(station.id); } }}
                onDragLeave={() => setOverStation(null)}
                onDrop={() => handleDrop(station.id)}
                data-testid={`crew-station-${station.id}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <p className="font-heading uppercase text-sm">Station {station.station_number}</p>
                  <Badge variant="outline" className="text-xs">{crew.length} / {station.minimum_staffing || '—'}</Badge>
                </div>
                {crew.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No personnel</p>
                ) : (
                  <div className="space-y-1">
                    {crew.map(p => (
                      <div
                        key={p.id}
                        draggable={movable(p)}
                        onDragStart={() => setDragging({ personnelId: p.id, fromStationId: station.id })}
                        onDragEnd={() => { setDragging(null); setOverStation(null); }}
                        className={`flex items-center gap-1.5 rounded border-l-2 px-2 py-1 text-xs ${tileClass(p)} ${movable(p) ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging?.personnelId === p.id ? 'opacity-40' : ''}`}
                        title={p.isFillIn ? `Filling in from Station ${p.fromStationNumber}` : (movable(p) ? 'Drag to another station to fill in' : '')}
                        data-testid={`crew-tile-${station.id}-${p.id}`}
                      >
                        {movable(p) && <GripVertical className="h-3 w-3 text-muted-foreground flex-shrink-0" />}
                        <span className="flex-1 truncate">{label(p)}</span>
                        {p.isFillIn && <span className="text-[10px] text-muted-foreground">from {p.fromStationNumber}</span>}
                        {movable(p) && (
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
