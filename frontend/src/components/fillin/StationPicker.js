import { useEffect, useMemo, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command';
import { useAuth } from '../../context/AuthContext';
import { Check, ChevronsUpDown, MapPin } from 'lucide-react';

export const stationLabel = (s) => s ? `Station ${s.station_number}${s.name && s.name !== `Station ${s.station_number}` ? ` – ${s.name}` : ''}` : '—';

// Searchable station picker grouped by battalion — scales from 8 to 800 stations and works on phones.
export const StationPicker = ({ value, onChange, stations: stationsProp, exclude = [], placeholder = 'Search station…', className = '', testId = 'station-picker', highlightBattalionId }) => {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState([]);
  const [battalions, setBattalions] = useState([]);
  const stations = stationsProp || fetched;

  useEffect(() => {
    if (!stationsProp) api.get('/stations').then(r => setFetched(r.data)).catch(() => {});
    api.get('/battalions').then(r => setBattalions(r.data)).catch(() => {});
  }, [api, stationsProp]);

  const groups = useMemo(() => {
    const byBat = {};
    stations.filter(s => !exclude.includes(s.id)).forEach(s => { (byBat[s.battalion_id || ''] = byBat[s.battalion_id || ''] || []).push(s); });
    const name = (id) => battalions.find(b => b.id === id)?.name || (id ? `Battalion ${id.replace(/^bat-/, '')}` : 'Unassigned');
    return Object.entries(byBat)
      .map(([id, list]) => ({ id, name: name(id), stations: list.sort((a, b) => String(a.station_number).localeCompare(String(b.station_number), undefined, { numeric: true })) }))
      .sort((a, b) => (a.id === highlightBattalionId ? -1 : b.id === highlightBattalionId ? 1 : a.name.localeCompare(b.name, undefined, { numeric: true })));
  }, [stations, exclude, battalions, highlightBattalionId]);

  const selected = stations.find(s => s.id === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className={`flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
          data-testid={`${testId}-trigger`}
        >
          <span className={`truncate ${selected ? '' : 'text-muted-foreground'}`}>{selected ? stationLabel(selected) : 'Select station'}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[320px] p-0" align="start" data-testid={`${testId}-popover`}>
        <Command filter={(v, search) => v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0}>
          <CommandInput placeholder={placeholder} autoFocus data-testid={`${testId}-search`} />
          <CommandList className="max-h-72">
            <CommandEmpty>No station found.</CommandEmpty>
            {groups.map(g => (
              <CommandGroup key={g.id} heading={g.name}>
                {g.stations.map(s => (
                  <CommandItem
                    key={s.id}
                    value={`${s.station_number} ${s.name || ''} ${g.name}`}
                    onSelect={() => { onChange(s.id); setOpen(false); }}
                    data-testid={`${testId}-option-${s.id}`}
                  >
                    <MapPin className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                    <span className="flex-1 truncate">{stationLabel(s)}</span>
                    {s.minimum_staffing ? <span className="text-[10px] text-muted-foreground mr-2">min {s.minimum_staffing}</span> : null}
                    <Check className={`h-4 w-4 ${value === s.id ? 'opacity-100' : 'opacity-0'}`} />
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

// Searchable personnel picker grouped by home station (name, rank, payroll number).
export const PersonnelPicker = ({ value, onChange, personnel, stations, testId = 'personnel-picker' }) => {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => {
    const byStation = {};
    personnel.forEach(p => { (byStation[p.station_id || ''] = byStation[p.station_id || ''] || []).push(p); });
    return Object.entries(byStation)
      .map(([id, list]) => ({ id, station: stations.find(s => s.id === id), people: list.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => String(a.station?.station_number ?? '').localeCompare(String(b.station?.station_number ?? ''), undefined, { numeric: true }));
  }, [personnel, stations]);
  const selected = personnel.find(p => p.id === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`${testId}-trigger`}>
          <span className={`truncate ${selected ? '' : 'text-muted-foreground'}`}>{selected ? `${selected.rank} ${selected.name}` : 'Select personnel'}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-0" align="start" data-testid={`${testId}-popover`}>
        <Command filter={(v, search) => v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0}>
          <CommandInput placeholder="Search name, rank or payroll #…" autoFocus data-testid={`${testId}-search`} />
          <CommandList className="max-h-72">
            <CommandEmpty>No personnel found.</CommandEmpty>
            {groups.map(g => (
              <CommandGroup key={g.id} heading={g.station ? stationLabel(g.station) : 'No station'}>
                {g.people.map(p => (
                  <CommandItem key={p.id} value={`${p.name} ${p.rank || ''} ${p.payroll_number || ''} ${g.station?.station_number || ''}`} onSelect={() => { onChange(p.id); setOpen(false); }} data-testid={`${testId}-option-${p.id}`}>
                    <span className="flex-1 truncate">{p.rank} {p.name}</span>
                    <span className="text-[10px] text-muted-foreground mr-2">{p.shift ? `${p.shift} Shift` : ''}</span>
                    <Check className={`h-4 w-4 ${value === p.id ? 'opacity-100' : 'opacity-0'}`} />
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
