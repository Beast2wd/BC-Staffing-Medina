import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, Loader2, Lock, Warehouse } from 'lucide-react';
import { NarcoticPanel } from './NarcoticPanel';

export const STATION_UNIT = 'Station Supply';

// Apparatus Checks → Station Supply: the station safe's controlled-substance count & sign (same check-off the rigs use)
export default function StationSupplyPage() {
  const { stationId } = useParams();
  const { api } = useAuth();
  const [stock, setStock] = useState(null);
  const load = () => api.get(`/ems-supply/stations/${stationId}/stock`).then(r => setStock(r.data)).catch(() => toast.error('Could not load the station supply'));
  useEffect(() => { load(); }, [stationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const controlled = (stock?.rows || []).filter(r => r.controlled && r.on_hand - (r.apparatus || []).reduce((n, a) => n + (a.assigned || 0), 0) > 0);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="station-supply-page">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to="/personnel/truck-checks" data-testid="station-supply-back"><ArrowLeft className="mr-1 h-4 w-4" /> Apparatus Checks</Link></Button>
        {!stock ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="flex items-center gap-2 font-heading text-3xl font-bold uppercase tracking-wider"><Warehouse className="h-7 w-7 text-teal-500" /> Station {stock.station.station_number} Supply</h1>
                <p className="mt-1 text-sm text-muted-foreground" data-testid="station-supply-summary">{controlled.length} controlled substance{controlled.length === 1 ? '' : 's'} in the station safe · {stock.rows.filter(r => r.on_hand > 0).length} items on hand</p>
              </div>
              <Button asChild variant="outline" size="sm"><Link to={`/personnel/ems-supply?view=stations&station=${stationId}`} data-testid="station-supply-stock-link">Station stock &amp; requests</Link></Button>
            </div>
            {stock.station.narcotic_mode !== 'station' ? (
              <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground" data-testid="station-supply-no-safe"><Lock className="mb-2 h-5 w-5" /> This station does not keep a controlled-substance safe under the department's settings — drugs are counted on the apparatus that carry them.</div>
            ) : <NarcoticPanel api={api} rig={{ station_id: stationId, apparatus_name: STATION_UNIT }} onLogged={load} />}
          </>
        )}
      </main>
    </div>
  );
}
