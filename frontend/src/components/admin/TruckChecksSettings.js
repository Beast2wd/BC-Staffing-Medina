import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { ClipboardCheck, Loader2, FileText } from 'lucide-react';
import { Switch } from '../ui/switch';
import { ScbaBottle } from '../icons/ScbaBottle';
import { InspectionTemplatesEditor } from './InspectionTemplatesEditor';
import { EquipmentAlertRoster } from './EquipmentAlertRoster';
import { CylinderInventory } from './CylinderInventory';
import { PackInventory } from './PackInventory';

// [key, label, isSupportApparatus] — support rows inherit the legacy 'support' switch until set on their own
const NARC_GROUPS = [['medic', 'Medic / Ambulance Units'], ['suppression', 'Engines, Ladders, Quints, Rescues'], ['brush', 'Brush / Booster Trucks'], ['tender', 'Tenders / Tankers'], ['battalion', 'Battalion Chief (BC)', true], ['ems_supervisor', 'EMS / Medical Supervisor', true], ['chief_of_ems', 'Division Chief of EMS', true], ['fire_chief', 'Fire Chief', true], ['assistant_chief', 'Assistant Chief', true], ['deputy_chief', 'Deputy Chief', true], ['division_chief', 'Division Chief', true], ['support', 'Other Support (Utility, WPU, Boat…)', true]];

const Choice = ({ value, current, onPick, title, desc, testId }) => (
  <button type="button" onClick={() => onPick(value)} className={`rounded-lg border p-3 text-left text-sm ${current === value ? 'border-red-500 bg-red-500/5' : ''}`} data-testid={testId}>
    <span className="block font-medium">{title}</span><span className="text-xs text-muted-foreground">{desc}</span>
  </button>
);

const MODE_LABEL = { apparatus: 'On the apparatus', station: 'Station safe', none: 'No controlled substances here' };

// per-station override of the department default (one main-supply station may hold the safe while others carry nothing)
const NarcoticStationOverrides = ({ cfg, save }) => {
  const { api } = useAuth();
  const [stations, setStations] = useState([]);
  useEffect(() => { api.get('/stations').then(r => setStations([...r.data].sort((a, b) => String(a.station_number).padStart(4, '0').localeCompare(String(b.station_number).padStart(4, '0'))))).catch(() => {}); }, [api]);
  const modes = cfg.narcotic_station_modes || {};
  const def = cfg.narcotic_location || 'apparatus';
  if (!stations.length) return null;
  return (
    <div className="mt-3" data-testid="tc-narcotic-stations">
      <div className="text-[11px] text-muted-foreground">Per-station override — leave on "Department default" unless a station differs (e.g. only the main-supply station keeps a safe, or a station carries no controlled substances).</div>
      <div className="mt-2 grid gap-1.5 lg:grid-cols-2">
        {stations.map(s => (
          <label key={s.id} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs" data-testid={`tc-narcotic-station-${s.station_number}`}>
            <span className="shrink-0 font-heading font-bold uppercase tracking-wider">Station {s.station_number}</span>
            <select value={modes[s.id] || 'default'} onChange={(e) => save({ narcotic_station_modes: { [s.id]: e.target.value } })} className={`h-7 min-w-0 flex-1 rounded border bg-background px-1 text-xs ${modes[s.id] ? 'border-purple-500 text-purple-700 dark:text-purple-300' : ''}`} data-testid={`tc-narcotic-station-mode-${s.station_number}`}>
              <option value="default">Department default ({MODE_LABEL[def]})</option>
              <option value="apparatus">{MODE_LABEL.apparatus}</option>
              <option value="station">{MODE_LABEL.station}</option>
              <option value="none">{MODE_LABEL.none}</option>
            </select>
          </label>
        ))}
      </div>
    </div>
  );
};

// Tools → Admin Settings: who may run apparatus checks, shift cadence, department PSI minimums, starter templates
export const TruckChecksSettings = () => {
  const { api } = useAuth();
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.get('/truck-checks/config').then(r => setCfg(r.data)).catch(() => {}); }, [api]);
  const save = async (patch) => {
    setSaving(true);
    try { const r = await api.put('/truck-checks/config', patch); setCfg(c => ({ ...c, ...r.data })); toast.success('Apparatus check settings saved'); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setSaving(false); }
  };
  if (!cfg) return null;
  return (
    <Card data-testid="truck-checks-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-red-500" /> Apparatus Checks</CardTitle>
        <CardDescription>Who performs apparatus checks, how often shift checks are due, and your department's cylinder minimums. Compartments and inventory are edited on each rig (Personnel → Apparatus Checks → rig → Edit setup).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice value="anyone" current={cfg.who} onPick={(v) => save({ who: v })} title="Anyone can perform checks" desc="Every member of the department can complete a check on any rig." testId="tc-who-anyone" />
          <Choice value="assigned" current={cfg.who} onPick={(v) => save({ who: v })} title="Only today's crew" desc="Members riding that rig or assigned to that station today, plus officers and chiefs. Others can view." testId="tc-who-assigned" />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice value="tour" current={cfg.shift_cadence} onPick={(v) => save({ shift_cadence: v })} title="Shift check on Day 1 of the tour" desc="Back-to-back shifts (48/96) check once per tour; 24-hr shifts check every shift." testId="tc-cadence-tour" />
          <Choice value="daily" current={cfg.shift_cadence} onPick={(v) => save({ shift_cadence: v })} title="Shift check every shift day" desc="Every calendar day a shift is on duty shows a due shift check." testId="tc-cadence-daily" />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><Label className="text-xs">SCBA cylinder minimum PSI</Label><Input type="number" defaultValue={cfg.scba_psi_min} onBlur={(e) => Number(e.target.value) !== cfg.scba_psi_min && save({ scba_psi_min: Number(e.target.value) })} className="h-9 w-32" data-testid="tc-scba-psi" /></div>
          <div><Label className="text-xs">O₂ cylinder minimum PSI</Label><Input type="number" defaultValue={cfg.o2_psi_min} onBlur={(e) => Number(e.target.value) !== cfg.o2_psi_min && save({ o2_psi_min: Number(e.target.value) })} className="h-9 w-32" data-testid="tc-o2-psi" /></div>
          {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Button asChild variant="outline" size="sm" className="ml-auto"><Link to="/personnel/truck-checks" data-testid="tc-open-page">Open Apparatus Checks</Link></Button>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">Keep completed check records for</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-retention">
            {[[0, 'Forever'], [1, '1 year'], [3, '3 years'], [5, '5 years'], [7, '7 years'], [10, '10 years']].map(([y, l]) => (
              <button key={y} type="button" onClick={() => save({ retention_years: y })} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${(cfg.retention_years || 0) === y ? 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-300' : 'hover:bg-muted'}`} data-testid={`tc-retention-${y}`}>{l}</button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{cfg.retention_years ? `Checks older than ${cfg.retention_years} year${cfg.retention_years > 1 ? 's' : ''} are deleted automatically each night. Officer Log items are never removed.` : 'Nothing is deleted — every completed check stays available in History & reports.'}</p>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">SCBA cylinder sizes in use</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-cyl-durations">
            {[30, 45, 60].map(d => { const on = (cfg.cylinder_durations || []).includes(d); return (
              <button key={d} type="button" onClick={() => save({ cylinder_durations: on ? (cfg.cylinder_durations || []).filter(x => x !== d) : [...(cfg.cylinder_durations || []), d] })} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'hover:bg-muted'}`} aria-pressed={on} data-testid={`tc-cyl-duration-${d}`}>{on ? '✓ ' : ''}{d} minute</button>
            ); })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{(cfg.cylinder_durations || []).length ? `Turned on: ${[...cfg.cylinder_durations].sort((a, b) => a - b).join(' / ')} min. Admins pick the size when adding a cylinder to the inventory; it shows on the rig checklist and the air fill log.` : 'Turn on the sizes your department carries to tag each cylinder as 30, 45 or 60 minute when adding it to the inventory.'}</p>
        </div>
        <div className="rounded-lg border border-red-500/40 p-3" data-testid="tc-ems-board-access">
          <Label className="text-xs">Who can open the main EMS Supply Board</Label>
          <p className="mt-1 text-[11px] text-muted-foreground">Department stock, issue slips and DEA compliance are limited to admins and Battalion Chief &amp; above. Switch on any rank below to let them in too. Every station's own EMS Station Supply stays open to its crews.</p>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-3">
            {[['ems_supervisor', 'EMS / Medical Supervisor'], ['captain', 'Captains'], ['lieutenant', 'Lieutenants']].map(([k, l]) => { const on = !!(cfg.ems_board_ranks || {})[k]; return (
              <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${on ? 'border-red-500/60 bg-red-500/10' : 'hover:bg-muted'}`} data-testid={`tc-ems-board-${k}`}>
                <Switch checked={on} onCheckedChange={(v) => save({ ems_board_ranks: { [k]: v } })} className="h-4 w-7 data-[state=checked]:bg-red-600 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" aria-label={l} data-testid={`tc-ems-board-${k}-switch`} />
                <span className={on ? 'font-medium text-red-700 dark:text-red-300' : 'text-muted-foreground'}>{l}</span>
                <span className={`ml-auto text-[10px] font-bold uppercase ${on ? 'text-red-600 dark:text-red-300' : 'text-muted-foreground'}`}>{on ? 'On' : 'Off'}</span>
              </label>); })}
          </div>
        </div>
        <div className="rounded-lg border border-purple-500/40 p-3">
          <Label className="text-xs">Controlled substance (narcotic) custody check-off</Label>
          <p className="mt-1 text-[11px] text-muted-foreground">Adds a count-and-sign section to every apparatus check: personnel count each controlled item, print their name and e-sign. A change of custody needs both signatures. Items come from the EMS Supply Board (marked Controlled); admins set what each rig carries.</p>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-narcotic-enabled">
            <Choice value={false} current={!!cfg.narcotic_enabled} onPick={() => save({ narcotic_enabled: false })} title="Off" desc="No controlled substance section on rig checks." testId="tc-narcotic-off" />
            <Choice value={true} current={!!cfg.narcotic_enabled} onPick={() => save({ narcotic_enabled: true })} title="On" desc="Count + e-signature check-off — choose below whether drugs live on the apparatus or in a station safe." testId="tc-narcotic-on" />
          </div>
          {cfg.narcotic_enabled && <div className="mt-2" data-testid="tc-narcotic-numbers">
            <div className="text-[11px] text-muted-foreground">Numbers the admin fixes on each unit when the drug is issued (crews see them, cannot change them) — pick one or both:</div>
            <div className="mt-1 flex flex-wrap gap-2">{[['control', 'Control #'], ['lot', 'Lot #']].map(([k, l]) => { const cur = cfg.narcotic_numbers || ['control', 'lot']; const on = cur.includes(k); return (
              <button key={k} type="button" onClick={() => { const next = on ? cur.filter(x => x !== k) : [...cur, k]; if (next.length) save({ narcotic_numbers: next }); }} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? 'border-purple-500 bg-purple-500/10 text-purple-700 dark:text-purple-300' : 'hover:bg-muted'}`} aria-pressed={on} data-testid={`tc-narcotic-number-${k}`}>{on ? '✓ ' : ''}{l}</button>); })}</div>
          </div>}
          {cfg.narcotic_enabled && <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-narcotic-cadence">
            <Choice value="tour" current={cfg.narcotic_cadence || 'tour'} onPick={() => save({ narcotic_cadence: 'tour' })} title="First day of the tour" desc="Due once per tour; still available any time custody changes." testId="tc-narcotic-tour" />
            <Choice value="shift" current={cfg.narcotic_cadence || 'tour'} onPick={() => save({ narcotic_cadence: 'shift' })} title="Every shift" desc="Due every shift day." testId="tc-narcotic-shift" />
          </div>}
          {cfg.narcotic_enabled && <div className="mt-3 border-t pt-3" data-testid="tc-narcotic-location">
            <div className="text-xs font-medium">Where controlled substances are kept — department default</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Choice value="apparatus" current={cfg.narcotic_location || 'apparatus'} onPick={() => save({ narcotic_location: 'apparatus' })} title="On the apparatus" desc="Every rig in the groups ticked below gets the count-and-sign section; drugs are issued to each unit." testId="tc-narcotic-loc-apparatus" />
              <Choice value="station" current={cfg.narcotic_location || 'apparatus'} onPick={() => save({ narcotic_location: 'station' })} title="Station safe" desc="The EMS Station Supply gets the count-and-sign check-off; only rigs that were issued drugs get one too." testId="tc-narcotic-loc-station" />
            </div>
            <div className="mt-3" data-testid="tc-narcotic-groups">
              <div className="text-xs font-medium">Which apparatus carry controlled substances (on-the-apparatus mode)</div>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {NARC_GROUPS.map(([g, l, sub]) => { const grp = cfg.narcotic_rig_groups || {}; const on = (grp[g] ?? (sub ? grp.support : undefined)) !== false; return (
                  <label key={g} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${on ? 'border-purple-500/60 bg-purple-500/10' : 'hover:bg-muted'}`} data-testid={`tc-narcotic-group-${g}`}>
                    <Switch checked={on} onCheckedChange={(v) => save({ narcotic_rig_groups: { [g]: v } })} className="h-4 w-7 data-[state=checked]:bg-purple-600 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" aria-label={l} data-testid={`tc-narcotic-group-${g}-switch`} />
                    <span className={on ? 'font-medium text-purple-700 dark:text-purple-300' : 'text-muted-foreground'}>{l}</span>
                    <span className={`ml-auto text-[10px] font-bold uppercase ${on ? 'text-purple-600 dark:text-purple-300' : 'text-muted-foreground'}`}>{on ? 'On' : 'Off'}</span>
                  </label>); })}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">Rigs in a group that is off get no controlled-substance section and cannot be issued drugs on a slip. Groups are decided from the apparatus name (Medic, Engine, Ladder, Brush / Booster, Tender, Battalion / BC, EMS / Medical Supervisor, Division Chief of EMS, Fire / Asst. / Deputy / Division Chief…).</p>
            </div>
            <NarcoticStationOverrides cfg={cfg} save={save} />
            <div className="mt-3 border-t pt-3" data-testid="tc-narcotic-handoff">
              <div className="text-xs font-medium">Shift-change hand-off signatures</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Choice value="both" current={cfg.narcotic_handoff || 'both'} onPick={() => save({ narcotic_handoff: 'both' })} title="Both sign" desc="Off-going custody holder and on-coming person both sign every hand-off (continuous chain of custody)." testId="tc-narcotic-handoff-both" />
                <Choice value="oncoming" current={cfg.narcotic_handoff || 'both'} onPick={() => save({ narcotic_handoff: 'oncoming' })} title="On-coming only" desc="Only the person taking custody signs a routine shift count." testId="tc-narcotic-handoff-oncoming" />
              </div>
            </div>
            <div className="mt-3 border-t pt-3" data-testid="tc-biennial">
              <label className="flex items-center justify-between gap-3 text-xs"><span><span className="font-medium">Biennial inventory form (DEA-style)</span><span className="block text-muted-foreground">Adds a printable "Controlled Substance Inventory Record" signed by both people to every saved reconciliation. Off by default.</span></span>
                <Switch checked={!!cfg.cs_biennial_form} onCheckedChange={(v) => save({ cs_biennial_form: v })} data-testid="tc-biennial-toggle" /></label>
              {cfg.cs_biennial_form && <div className="mt-2 flex items-center gap-2 text-xs"><span className="shrink-0 font-medium">DEA registration #</span><Input defaultValue={cfg.dea_registration_number || ''} onBlur={(e) => e.target.value !== (cfg.dea_registration_number || '') && save({ dea_registration_number: e.target.value })} placeholder="e.g. MF1234567" className="h-8 max-w-xs font-mono" data-testid="tc-dea-number" /></div>}
            </div>
            <div className="mt-3 border-t pt-3" data-testid="tc-recon-cadence">
              <div className="text-xs font-medium">Full controlled-substance reconciliation due</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Choice value="monthly" current={cfg.cs_recon_cadence || 'monthly'} onPick={() => save({ cs_recon_cadence: 'monthly' })} title="Monthly" desc="Count board, safes and rigs every month." testId="tc-recon-monthly" />
                <Choice value="quarterly" current={cfg.cs_recon_cadence || 'monthly'} onPick={() => save({ cs_recon_cadence: 'quarterly' })} title="Quarterly" desc="Every three months." testId="tc-recon-quarterly" />
                <Choice value="biennial" current={cfg.cs_recon_cadence || 'monthly'} onPick={() => save({ cs_recon_cadence: 'biennial' })} title="Every 2 years" desc="DEA biennial minimum only." testId="tc-recon-biennial" />
              </div>
            </div>
          </div>}
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">SCBA pack + cylinder checks on other apparatus</Label>
          <p className="mt-1 text-[11px] text-muted-foreground">Engines, ladders, quints, rescues and squads always carry SCBA checks. Switch them on for the rest of the fleet — each rig gets the SCBA and Spare Cylinders sections and the seat-by-seat pack / cylinder inspection.</p>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-scba-groups">
            {[['medic', 'Medic / ambulance units'], ['brush', 'Brush trucks'], ['tender', 'Tenders / tankers'], ['support', 'Support vehicles (BC, Chief, Asst. / Deputy Chief, utility)']].map(([g, l]) => { const on = (cfg.scba_rig_groups || []).includes(g); return (
              <button key={g} type="button" onClick={() => save({ scba_rig_groups: on ? (cfg.scba_rig_groups || []).filter(x => x !== g) : [...(cfg.scba_rig_groups || []), g] })} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'hover:bg-muted'}`} aria-pressed={on} data-testid={`tc-scba-group-${g}`}>{on ? '✓ ' : ''}{l}</button>
            ); })}
          </div>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">SCBA pack flow test interval</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-flow-interval">
            <Choice value={12} current={cfg.flow_test_months ?? 12} onPick={() => save({ flow_test_months: 12 })} title="Annual" desc="“Flow test done” rolls the due date 12 months ahead." testId="tc-flow-12" />
            <Choice value={6} current={cfg.flow_test_months ?? 12} onPick={() => save({ flow_test_months: 6 })} title="Semi-annual" desc="“Flow test done” rolls the due date 6 months ahead." testId="tc-flow-6" />
          </div>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">Cylinder hydrostatic test interval</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-hydro-interval">
            {[3, 5, 7].map(y => <Choice key={y} value={y} current={cfg.hydro_years ?? 5} onPick={() => save({ hydro_years: y })} title={`Every ${y} years`} desc={y === 5 ? 'Typical for composite, aluminum and steel cylinders.' : y === 3 ? 'Typical for older composite (carbon-fiber) cylinders.' : 'Where allowed by the cylinder’s DOT exemption.'} testId={`tc-hydro-${y}`} />)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">“Hydro done” on a cylinder records the test date and rolls the due date forward by this interval. Both tests turn red on the inventory, the rig's Expiring list and the seat row 90 days before they are due.</p>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">SCBA seat inspection shortcut</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-scba-all-pass">
            <Choice value={false} current={!!cfg.scba_all_pass} onPick={() => save({ scba_all_pass: false })} title="Answer every row" desc="Members tap pass / fail on each pack and cylinder step before logging the seat." testId="tc-scba-all-pass-off" />
            <Choice value={true} current={!!cfg.scba_all_pass} onPick={() => save({ scba_all_pass: true })} title="Show an “All pass” button" desc="One tap marks every row pass; members can still flag any single row as failed before logging." testId="tc-scba-all-pass-on" />
          </div>
        </div>
        <div className="rounded-lg border p-3">
          <Label className="text-xs">Keep the SCBA air fill log for</Label>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="tc-fill-retention">
            {[[5, '5 years'], [7, '7 years'], [10, '10 years']].map(([y, l]) => (
              <button key={y} type="button" onClick={() => save({ fill_retention_years: y })} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${(cfg.fill_retention_years || 5) === y ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'hover:bg-muted'}`} data-testid={`tc-fill-retention-${y}`}>{l}</button>
            ))}
            <Button asChild variant="outline" size="sm" className="ml-auto h-7"><Link to="/personnel/truck-checks/air-fills" data-testid="tc-open-air-fill-log"><ScbaBottle className="mr-1 h-4 w-4" /><FileText className="mr-1 h-3.5 w-3.5" /> Open Air Fill Log</Link></Button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">Every fill is recorded under the member logged in at the time, with the cylinder serial, PSI, rig and shift. Fills older than {cfg.fill_retention_years || 5} years are removed automatically each night; the log and its PDF are visible to admins only.</p>
        </div>
        <InspectionTemplatesEditor />
        <CylinderInventory />
        <PackInventory />
        <EquipmentAlertRoster />
        <p className="text-[11px] text-muted-foreground">{cfg.can_seed ? 'Starter checklists are available to your department — use "Add starter checklists" on the Apparatus Checks page for any rig without one.' : 'Starter checklists are not enabled for your department; build compartments on each rig or ask BC Staffing 360 to enable them.'}</p>
      </CardContent>
    </Card>
  );
};
