import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Zap, Search, Loader2, ExternalLink, AlertTriangle, RefreshCw, BatteryCharging, ShieldAlert, Scissors, Fuel, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';

const parse = (s) => { const m = /^\s*((?:19|20)\d{2})?\s*([A-Za-z-]+)\s*(.*)$/.exec(s || ''); return m ? { year: m[1] || '', make: m[2] || '', model: (m[3] || '').trim() } : { year: '', make: '', model: '' }; };
const HV = { 'battery electric': 'bg-orange-600', 'plug-in hybrid': 'bg-orange-600', hybrid: 'bg-orange-600', 'hydrogen fuel cell': 'bg-orange-600' };

const Row = ({ icon: Icon, label, value, tone }) => !value || (Array.isArray(value) && !value.length) ? null : (
  <div className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2.5" data-testid={`rescue-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
    <p className={`mb-1 flex items-center gap-1.5 text-[11px] font-heading uppercase tracking-wide ${tone || 'text-muted-foreground'}`}>{Icon && <Icon className="h-3.5 w-3.5" />} {label}</p>
    {Array.isArray(value) ? <ul className="list-disc space-y-0.5 pl-4 text-sm">{value.map((v, i) => <li key={i}>{v}</li>)}</ul> : <p className="text-sm whitespace-pre-wrap">{value}</p>}
  </div>
);

// Year / make / model → AI rescue summary (HV, 12V, SRS, no-cut zones). Size-up aid: always verify against the manufacturer ERG.
export const VehicleRescueDialog = ({ open, onOpenChange, initial = '', onApply }) => {
  const { api } = useAuth();
  const [q, setQ] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(null);
  const run = async (refresh = false) => {
    const { year, make, model } = parse(q);
    if (!make || !model) { toast.warning('Enter year, make and model — e.g. "2022 Tesla Model Y"'); return; }
    setBusy(true);
    try { const r = await api.get('/tactical/vehicle-rescue', { params: { year, make, model, refresh } }); setSheet(r.data); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Lookup failed'); }
    finally { setBusy(false); }
  };
  const hv = sheet && HV[(sheet.powertrain || '').toLowerCase()];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-[96vw] overflow-y-auto sm:max-w-3xl" data-testid="vehicle-rescue-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wide"><Zap className="h-5 w-5 text-orange-400" /> Vehicle hazard lookup</DialogTitle>
          <DialogDescription className="text-xs">High-voltage battery and cable routing, service disconnect, 12V, airbag / pretensioner locations and no-cut zones before the crew cuts.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && run()} placeholder="Year make model — e.g. 2022 Tesla Model Y" className="h-10 flex-1 min-w-[220px]" autoFocus data-testid="rescue-query" />
          <Button onClick={() => run()} disabled={busy} className="h-10 gap-1.5 bg-orange-700 hover:bg-orange-600" data-testid="rescue-search">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {busy ? 'Building sheet… ~20 s' : 'Look up'}</Button>
        </div>
        <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-100" data-testid="rescue-disclaimer">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span><b>AI-generated size-up aid — not the manufacturer's guide.</b> Verify against the vehicle's Emergency Response Guide / NFPA EFG and the labels on the vehicle before cutting. When in doubt: treat every orange cable as live and peel & peek before every cut.</span>
        </div>
        {sheet && (
          <div className="space-y-2" data-testid="rescue-sheet">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-heading text-lg uppercase tracking-wide" data-testid="rescue-vehicle">{sheet.vehicle}</h3>
              <span className={`rounded px-2 py-0.5 text-xs font-semibold uppercase text-white ${hv || 'bg-zinc-700'}`} data-testid="rescue-powertrain">{sheet.powertrain || 'Unknown'}{hv ? ' · HIGH VOLTAGE' : ''}</span>
              <span className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] uppercase text-muted-foreground" data-testid="rescue-confidence">confidence {sheet.confidence || '—'}{sheet.cached ? ' · cached' : ''}</span>
              <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={() => run(true)} disabled={busy} title="Regenerate" data-testid="rescue-refresh"><RefreshCw className="h-3.5 w-3.5" /></Button>
              {onApply && <Button size="sm" variant="outline" className="ml-auto h-7 gap-1 px-2 text-xs border-orange-500/60 text-orange-200" onClick={() => { onApply(sheet); onOpenChange(false); }} data-testid="rescue-apply">Apply to vehicle{hv ? ' (mark EV / hybrid)' : ''}</Button>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {hv && <Row icon={BatteryCharging} label="HV battery location" value={sheet.hv_battery_location} tone="text-orange-300" />}
              {hv && <Row icon={Zap} label="HV cable routing — do not cut" value={sheet.hv_cable_routing} tone="text-orange-300" />}
              {hv && <Row icon={Zap} label="Service disconnect / cut loop" value={sheet.service_disconnect} tone="text-orange-300" />}
              <Row icon={ShieldAlert} label="Shutdown steps" value={sheet.shutdown_steps} tone="text-sky-300" />
              <Row icon={BatteryCharging} label="12V battery" value={sheet.battery_12v} />
              <Row icon={ShieldAlert} label="Airbags / inflators" value={sheet.airbags} tone="text-red-300" />
              <Row icon={ShieldAlert} label="Pretensioners" value={sheet.pretensioners} />
              <Row icon={Scissors} label="No-cut zones" value={sheet.no_cut_zones} tone="text-red-300" />
              <Row icon={Wrench} label="Gas struts / bumper shocks" value={sheet.gas_struts} />
              <Row icon={Wrench} label="Stabilization / structure" value={sheet.stabilization_notes} />
              <Row icon={Fuel} label="Fuel system" value={sheet.fuel_system} />
              <Row icon={AlertTriangle} label="Notes" value={sheet.notes} />
            </div>
            <div className="flex flex-wrap gap-3 text-xs" data-testid="rescue-links">
              <a href={sheet.links?.search} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:underline" data-testid="rescue-link-search"><ExternalLink className="h-3 w-3" /> Manufacturer rescue sheet search</a>
              <a href={sheet.links?.nfpa_efg} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:underline" data-testid="rescue-link-nfpa"><ExternalLink className="h-3 w-3" /> NFPA Emergency Response Guides</a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
