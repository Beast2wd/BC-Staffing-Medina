import { useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Plus, Truck } from 'lucide-react';
import { UnitCard } from './UnitCard';

const AddUnitDialog = ({ open, onOpenChange, act }) => {
  const [f, setF] = useState({ name: '', agency: '', crew_count: 3, crew_names: '' });
  const submit = async () => {
    const ok = await act('post', '/units', { name: f.name, agency: f.agency || null, crew_count: Number(f.crew_count) || 0, crew_names: f.crew_names.split(/[,\n]/).map(s => s.trim()).filter(Boolean) });
    if (ok) { onOpenChange(false); setF({ name: '', agency: '', crew_count: 3, crew_names: '' }); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="add-unit-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide">Add unit</DialogTitle>
          <DialogDescription>Mutual aid or any rig not on today's worksheet. It lands in Staging.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Unit</Label><Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Engine 1" autoFocus data-testid="add-unit-name" /></div>
          <div className="space-y-1"><Label>Agency (optional)</Label><Input value={f.agency} onChange={e => setF({ ...f, agency: e.target.value })} placeholder="Castroville FD" data-testid="add-unit-agency" /></div>
          <div className="space-y-1"><Label>Crew count</Label><Input type="number" min={0} value={f.crew_count} onChange={e => setF({ ...f, crew_count: e.target.value })} data-testid="add-unit-crew-count" /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Crew names (optional, comma separated)</Label><Input value={f.crew_names} onChange={e => setF({ ...f, crew_names: e.target.value })} placeholder="Lopez, Nguyen, Castillo" data-testid="add-unit-crew-names" /></div>
        </div>
        <Button onClick={submit} disabled={!f.name.trim()} className="bg-red-600 hover:bg-red-500" data-testid="add-unit-submit">Add to Staging</Button>
      </DialogContent>
    </Dialog>
  );
};

// Left rail: today's rigs not yet on the board, grouped by station. Drop zone = back to available.
export const AvailablePanel = ({ units, groups, onMove, onCommand, onTask, commandUnitId, drag, act, disabled }) => {
  const [adding, setAdding] = useState(false);
  const available = units.filter(u => u.status === 'available');
  const released = units.filter(u => u.status === 'released');
  const byStation = available.reduce((m, u) => { const k = u.station_number ? `Station ${u.station_number}` : (u.agency || 'Other'); (m[k] = m[k] || []).push(u); return m; }, {});
  const over = drag.isOver('available');
  return (
    <aside {...drag.targetProps('available')} data-testid="available-panel"
      className={`flex w-72 shrink-0 flex-col rounded-xl border transition-colors ${over ? 'border-red-500 bg-red-500/10' : 'border-zinc-800 bg-zinc-950/60'}`}>
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
        <div>
          <h3 className="font-heading text-xl uppercase tracking-wide leading-none flex items-center gap-2"><Truck className="h-4 w-4 text-muted-foreground" /> Available</h3>
          <p className="text-[11px] text-muted-foreground">{available.length} rigs not on scene</p>
        </div>
        {!disabled && <Button size="sm" variant="outline" onClick={() => setAdding(true)} data-testid="add-unit-btn"><Plus className="h-4 w-4 mr-1" /> Unit</Button>}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-2">
        {Object.entries(byStation).map(([k, list]) => (
          <div key={k} className="space-y-1.5">
            <p className="px-1 text-[10px] uppercase tracking-wider text-muted-foreground">{k}{list[0]?.battalion ? ` · ${list[0].battalion}` : ''}</p>
            {list.map(u => (
              <UnitCard key={u.id} unit={u} groups={groups} onMove={onMove} onCommand={onCommand} onTask={onTask} isCommand={commandUnitId === u.id} compact disabled={disabled}
                dragProps={drag.tileProps({ personnelId: u.id, fromStationId: 'available', label: u.name })} />
            ))}
          </div>
        ))}
        {available.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground/60">{over ? 'Drop to make available' : 'Every rig is on the board'}</p>}
        {released.length > 0 && (
          <div className="space-y-1.5 border-t border-zinc-800 pt-2">
            <p className="px-1 text-[10px] uppercase tracking-wider text-muted-foreground">Released</p>
            {released.map(u => <UnitCard key={u.id} unit={u} groups={groups} onMove={onMove} onCommand={onCommand} onTask={onTask} isCommand={commandUnitId === u.id} compact disabled={disabled} dragProps={drag.tileProps({ personnelId: u.id, fromStationId: 'released', label: u.name })} />)}
          </div>
        )}
      </div>
      <AddUnitDialog open={adding} onOpenChange={setAdding} act={act} />
    </aside>
  );
};
