import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { LocateFixed, MapPin, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const bias = () => { try { const c = JSON.parse(localStorage.getItem('weather.deviceLocation') || 'null'); return c?.latitude ? { lat: c.latitude, lon: c.longitude } : {}; } catch { return {}; } };

// Address with as-you-type suggestions (OpenStreetMap via backend), "current location" fill, and editable coordinates.
// value: { address, latitude, longitude } — onChange(partial)
export const AddressInput = ({ value, onChange, autoFocus, compact, inputTestId = 'incident-address-input' }) => {
  const { api } = useAuth();
  const [sugs, setSugs] = useState([]);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const timer = useRef(null);
  const skipNext = useRef(false);

  useEffect(() => {
    if (skipNext.current) { skipNext.current = false; return undefined; }
    const q = (value.address || '').trim();
    if (q.length < 3) { setSugs([]); return undefined; }
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSearching(true);
      try { const r = await api.get('/tactical/geocode', { params: { q, ...bias() } }); setSugs(r.data); setOpen(true); }
      catch { setSugs([]); }
      finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [value.address, api]);

  const pick = (s) => { skipNext.current = true; onChange({ address: s.label, latitude: s.latitude, longitude: s.longitude }); setOpen(false); setSugs([]); };

  const useCurrent = () => {
    if (!navigator.geolocation) { toast.error('Location not supported on this device'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      try {
        const r = await api.get('/tactical/reverse-geocode', { params: { lat: latitude, lon: longitude } });
        skipNext.current = true; onChange({ address: r.data.label, latitude, longitude });
      } catch { skipNext.current = true; onChange({ address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, latitude, longitude }); }
      finally { setLocating(false); }
    }, () => { setLocating(false); toast.error('Could not get your location — type the address or enter coordinates'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  };

  const num = (k) => (e) => { const v = e.target.value; onChange({ [k]: v === '' ? null : Number(v) }); };
  const hasCoords = value.latitude != null && value.longitude != null;

  return (
    <div className="space-y-1.5" data-testid="address-input-wrap">
      <div className="relative flex gap-2">
        <div className="relative flex-1">
          <Input value={value.address || ''} autoFocus={autoFocus} onChange={e => onChange({ address: e.target.value })} onFocus={() => sugs.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder="Start typing an address…" className={compact ? 'h-9' : 'text-lg h-12 pr-8'} data-testid={inputTestId} autoComplete="off" />
          {searching && <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />}
          {open && sugs.length > 0 && (
            <ul className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-zinc-700 bg-zinc-900 shadow-xl" data-testid="address-suggestions">
              {sugs.map((s, i) => (
                <li key={i}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-800" data-testid={`address-suggestion-${i}`}>
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /><span>{s.label}</span></button></li>
              ))}
            </ul>
          )}
        </div>
        <Button type="button" variant="outline" onClick={useCurrent} disabled={locating} className={compact ? 'h-9' : 'h-12'} title="Use my current location" data-testid="address-use-current-btn">
          {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}{!compact && <span className="ml-2 hidden sm:inline">Current location</span>}
        </Button>
      </div>
      {hasCoords && (
        <div className="flex items-center gap-2 text-xs" data-testid="address-coords">
          <span className="text-muted-foreground">Lat</span>
          <Input type="number" step="0.00001" value={value.latitude} onChange={num('latitude')} className="h-7 w-32 text-xs tabular-nums" data-testid="address-lat-input" />
          <span className="text-muted-foreground">Lon</span>
          <Input type="number" step="0.00001" value={value.longitude} onChange={num('longitude')} className="h-7 w-32 text-xs tabular-nums" data-testid="address-lon-input" />
          <a href={`https://maps.apple.com/?q=${value.latitude},${value.longitude}`} target="_blank" rel="noreferrer" className="text-sky-400 underline-offset-2 hover:underline" data-testid="address-map-link">map</a>
        </div>
      )}
    </div>
  );
};
