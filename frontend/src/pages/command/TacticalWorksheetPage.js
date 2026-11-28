import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Navbar } from '../../components/layout/Navbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../context/AuthContext';
import { usePersonDrag } from '../../components/fillin/usePersonDrag';
import { useIncident } from '../../components/tactical/useIncident';
import { StartIncidentCard } from '../../components/tactical/StartIncidentCard';
import { IncidentHeader } from '../../components/tactical/IncidentHeader';
import { GroupColumn } from '../../components/tactical/GroupColumn';
import { DivisionBlock } from '../../components/tactical/DivisionBlock';
import { AgencyRequests } from '../../components/tactical/AgencyRequests';
import { SafetyOfficerPrompt } from '../../components/tactical/SafetyOfficerPrompt';
import { DivisionParNudge } from '../../components/tactical/DivisionParNudge';
import { HazmatRoleView } from '../../components/tactical/HazmatRoleView';
import { useColumnDrag } from '../../components/tactical/useColumnDrag';
import { UnitCard } from '../../components/tactical/UnitCard';
import { AvailablePanel } from '../../components/tactical/AvailablePanel';
import { TimelinePanel } from '../../components/tactical/TimelinePanel';
import { BoardSettingsDialog } from '../../components/tactical/BoardSettingsDialog';
import { LockDialog } from '../../components/tactical/LockDialog';
import { IncidentRow } from '../../components/tactical/IncidentRow';
import { BenchmarksBar, isBrush, isHazmat, isMvc, hasWeather } from '../../components/tactical/BenchmarksBar';
import { BrushPanel } from '../../components/tactical/BrushPanel';
import { HazmatPanel } from '../../components/tactical/HazmatPanel';
import { MvcPanel } from '../../components/tactical/MvcPanel';
import { PriorityPrompt, boardKind } from '../../components/tactical/PriorityPrompt';
import { BoardSketch } from '../../components/tactical/BoardSketch';
import { PrintWorksheet } from '../../components/tactical/PrintWorksheet';
import { MaydayAlert } from '../../components/tactical/MaydayAlert';
import { RitAlert } from '../../components/tactical/RitAlert';
import { ProductIdPrompt } from '../../components/tactical/ProductIdPrompt';
import { TerminationPrompt } from '../../components/tactical/TerminationPrompt';
import { IrpgPhone } from '../../components/tactical/IrpgPhone';
import { WeatherReminder } from '../../components/tactical/WeatherReminder';
import { WeatherBlock } from '../../components/tactical/WeatherBlock';
import { IcsFormsDialog } from '../../components/tactical/IcsFormsDialog';
import { deleteWithUndo } from '../../utils/undoDelete';
import { ParRunner, ParResultAnnouncer } from '../../components/tactical/ParRunner';
import { MaydayDialog, MaydayBanner } from '../../components/tactical/MaydayPanel';
import { Plus, ArrowLeft, Flame, History, FileText, Lock, Eye } from 'lucide-react';
import '../../tactical-daylight.css';

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const IncidentList = ({ title, icon: Icon, items, onOpen, onDelete, testid }) => items.length ? (
  <div className="space-y-2" data-testid={testid}>
    <h3 className="font-heading text-lg uppercase tracking-wide flex items-center gap-2 text-muted-foreground"><Icon className="h-4 w-4" /> {title}{onDelete && <span className="text-[10px] normal-case tracking-normal font-sans">· swipe left to delete</span>}</h3>
    {items.map(i => <IncidentRow key={i.id} incident={i} onOpen={onOpen} onDelete={onDelete} />)}
  </div>
) : null;

const Board = ({ incident, act, busy, settings, onSettingsSaved, openPanel, onPanelHandled, focusGroup, onFocus, viewOnly = false, onRole }) => {
  const boardRef = useRef(null);
  const closed = incident.status === 'closed';
  const ro = closed || viewOnly;  // hide edit affordances for terminated boards and live viewers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [parOpen, setParOpen] = useState(false);
  const [maydayOpen, setMaydayOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [irpgOpen, setIrpgOpen] = useState(false);
  const [irpgTarget, setIrpgTarget] = useState('');
  const [icsOpen, setIcsOpen] = useState(false);
  const incidentRef = useRef(incident); incidentRef.current = incident;
  useEffect(() => { if (incident.locked && icsOpen) setIcsOpen(false); }, [incident.locked, icsOpen]);
  const [icsForm, setIcsForm] = useState(null);
  useEffect(() => {
    const h = (e) => { setIrpgTarget(e.detail?.target || ''); setIrpgOpen(true); };
    const ics = (e) => { if (incidentRef.current?.locked) { toast.error('Worksheet is locked — ICS forms are closed'); return; } setIcsForm(e.detail?.code || null); setIcsOpen(true); };
    window.addEventListener('tactical-irpg', h); window.addEventListener('tactical-ics', ics);
    return () => { window.removeEventListener('tactical-irpg', h); window.removeEventListener('tactical-ics', ics); };
  }, []);
  const [newGroup, setNewGroup] = useState('');
  useEffect(() => { if (openPanel === 'par') { setParOpen(true); onPanelHandled?.(); } }, [openPanel, onPanelHandled]);
  const move = useCallback((unit, groupId) => act('post', `/units/${unit.id}/assign`, { group_id: groupId }), [act]);
  const command = useCallback((unit) => act('post', '/command', { unit_id: unit ? unit.id : null }), [act]);
  const setTask = useCallback((unit, task) => act('post', `/units/${unit.id}/task`, { task }), [act]);
  const setOfficer = useCallback((group, unit) => act('patch', `/groups/${group.id}`, unit ? { supervisor_unit_id: unit.id } : { clear_supervisor: true }), [act]);
  const commandUnitId = incident.command_unit?.unit_id || null;
  const commandUnit = incident.units.find(u => u.id === commandUnitId && u.status === 'command');
  const drag = usePersonDrag(boardRef, !closed && !viewOnly, (d, target) => {
    const unit = incident.units.find(u => u.id === d.personnelId);
    if (!unit) return;
    move(unit, target.stationId === 'available' ? null : target.stationId);
  });
  const addGroup = async () => { const n = newGroup.trim(); if (!n) return; if (await act('post', '/groups', { name: n })) setNewGroup(''); };
  const groups = [...incident.groups].sort((a, b) => a.order - b.order);
  const focused = focusGroup ? groups.find(g => g.id === focusGroup) : null;
  const kidsOf = (g) => groups.filter(x => x.parent_id === g.id);
  // top-level order: standalone groups and divisions (with their assignment groups nested); focus on a division shows it with its children
  const topLevel = groups.filter(g => !g.parent_id);
  const visibleGroups = focused ? [focused] : topLevel;
  const colProps = { allUnits: incident.units, allGroups: groups, onMove: move, onCommand: command, onTask: setTask, onOfficer: setOfficer, commandUnitId, drag, act, disabled: ro, onFocus, incidentId: incident.id };
  const unitsIn = (g) => incident.units.filter(u => u.group_id === g.id && u.status !== 'released' && u.status !== 'command');
  // IC rearranges columns: target = 'left' | 'right' | id of a sibling column to take its place (same level only; Staging stays put)
  const reorder = (fromId, target) => {
    const from = groups.find(g => g.id === fromId); if (!from) return;
    const ids = groups.filter(g => (g.parent_id || null) === (from.parent_id || null) && g.name.toLowerCase() !== 'staging').map(g => g.id);
    const i = ids.indexOf(fromId);
    const j = target === 'left' ? i - 1 : target === 'right' ? i + 1 : ids.indexOf(target);
    if (i < 0 || j < 0 || j >= ids.length || i === j) return;
    ids.splice(i, 1); ids.splice(j, 0, fromId);
    act('post', '/groups/reorder', { order: ids });
  };
  const colDrag = useColumnDrag(boardRef, !ro && !focused, reorder);
  const commandCard = commandUnit ? <UnitCard unit={commandUnit} groups={groups} onMove={move} onCommand={command} isCommand compact disabled={ro} transferCandidates={incident.units.filter(u => u.id !== commandUnit.id && u.status !== 'released')} dragProps={drag.tileProps({ personnelId: commandUnit.id, fromStationId: 'command', label: commandUnit.name })} /> : null;
  return (
    <div ref={boardRef} className="space-y-3" data-testid="tactical-board">
      {focused && (
        <div className="flex items-center justify-between rounded-md border border-sky-500/50 bg-sky-500/10 px-3 py-2 text-sm" data-testid="focus-banner">
          <span><span className="font-heading uppercase tracking-wide text-sky-300">Division view</span> — {focused.name}{focused.supervisor ? ` · ${focused.supervisor}` : ''}. Moves you make here show on the IC's board live.</span>
          <Button size="sm" variant="outline" onClick={() => onFocus(null)} data-testid="focus-exit-btn">Full board</Button>
        </div>
      )}
      {focused && <DivisionParNudge incident={incident} focused={focused} onAnswer={() => setParOpen(true)} />}
      <MaydayBanner incident={incident} act={act} onRunPar={() => setParOpen(true)} />
      <SafetyOfficerPrompt incident={incident} act={act} disabled={ro} />
      <IncidentHeader incident={incident} act={act} onOpenSettings={() => setSettingsOpen(true)} onRunPar={() => setParOpen(true)} onMayday={() => setMaydayOpen(true)} onLock={() => setLockOpen(true)} commandCard={commandCard} viewOnly={viewOnly}
        rowExtra={<div className="flex items-center gap-2">
          {isBrush(incident) && <Button size="sm" onClick={() => setIrpgOpen(true)} className="h-10 gap-2 bg-zinc-900 hover:bg-zinc-800 border border-orange-500/60 text-orange-200 font-heading uppercase tracking-wider" data-testid="irpg-btn"><img src="/irpg-icon.png" alt="" className="h-7 w-7" data-testid="irpg-icon" /> IRPG</Button>}
          <BoardSketch incident={incident} viewOnly={viewOnly} />
          {!isBrush(incident) && !isHazmat(incident) && !isMvc(incident) && <PrintWorksheet incident={incident} kind="structure" big />}
          {!viewOnly && <Button size="sm" onClick={() => incident.locked ? toast.error('Worksheet is locked — ICS forms are closed') : setIcsOpen(true)} aria-disabled={!!incident.locked} title={incident.locked ? 'Worksheet is locked' : 'ICS forms'} className={`h-10 gap-2 bg-zinc-900 border font-heading uppercase tracking-wider ${incident.locked ? 'border-zinc-700 text-zinc-500 hover:bg-zinc-900 cursor-not-allowed' : 'hover:bg-zinc-800 border-sky-500/60 text-sky-200'}`} data-testid="ics-btn">{incident.locked ? <Lock className="h-4 w-4" /> : <FileText className="h-4 w-4" />} ICS</Button>}
        </div>} />
      <IrpgPhone open={irpgOpen} onOpenChange={(o) => { setIrpgOpen(o); if (!o) setIrpgTarget(''); }} target={irpgTarget} />
      {hasWeather(incident) && <WeatherReminder incident={incident} act={act} />}
      <IcsFormsDialog open={icsOpen} onOpenChange={(o) => { setIcsOpen(o); if (!o) setIcsForm(null); }} incident={incident} initialForm={icsForm} />
      <BenchmarksBar incident={incident} act={act} settings={settings} />
      {!isBrush(incident) && !isHazmat(incident) && <AgencyRequests incident={incident} act={act} />}
      {isHazmat(incident) && <ProductIdPrompt incident={incident} viewOnly={viewOnly} />}
      {isHazmat(incident) && <TerminationPrompt incident={incident} viewOnly={viewOnly} />}
      {isBrush(incident) && <BrushPanel incident={incident} act={act} viewOnly={viewOnly} />}
      {isHazmat(incident) && <HazmatPanel incident={incident} act={act} onRole={onRole} />}
      {isMvc(incident) && <MvcPanel incident={incident} act={act} />}
      {!isBrush(incident) && !isHazmat(incident) && <WeatherBlock incident={incident} act={act} />}
      {boardKind(incident) && <PriorityPrompt incident={incident} act={act} />}
      <MaydayAlert incident={incident} />
      <RitAlert incident={incident} settings={settings} />
      <div className="flex gap-3 overflow-x-auto pb-3 items-stretch min-h-[60vh]" data-testid="board-columns">
        <AvailablePanel units={incident.units} groups={groups} onMove={move} onCommand={command} onTask={setTask} commandUnitId={commandUnitId} drag={drag} act={act} disabled={ro} />
        {visibleGroups.map(g => kidsOf(g).length
          ? <DivisionBlock key={g.id} division={g} children={kidsOf(g)} incident={incident} groups={groups} onMove={move} onCommand={command} onTask={setTask} onOfficer={setOfficer} commandUnitId={commandUnitId} drag={drag} act={act} disabled={ro} onFocus={onFocus} focused={focused?.id === g.id} onReorder={focused ? null : reorder} colDrag={colDrag} />
          : <GroupColumn key={g.id} group={g} units={unitsIn(g)} {...colProps} focused={focused?.id === g.id} onReorder={focused ? null : reorder} colDrag={colDrag} />
        )}
        {!ro && !focused && (
          <div className="flex w-56 shrink-0 flex-col justify-start gap-2 rounded-xl border border-dashed border-zinc-700 p-3" data-testid="add-group-column">
            <p className="font-heading uppercase tracking-wide text-muted-foreground">New group</p>
            <Input value={newGroup} onChange={e => setNewGroup(e.target.value)} onKeyDown={e => e.key === 'Enter' && addGroup()} placeholder="Exposure B, Roof…" className="h-9" data-testid="new-group-input" />
            <Button size="sm" variant="outline" onClick={addGroup} disabled={!newGroup.trim() || busy} data-testid="new-group-btn"><Plus className="h-4 w-4 mr-1" /> Add</Button>
          </div>
        )}
        <TimelinePanel timeline={incident.timeline} act={act} disabled={ro} />
      </div>
      {drag.ghost && drag.dragging && (
        <div className="pointer-events-none fixed z-50 rounded-md bg-red-600 px-3 py-1.5 font-heading uppercase text-white shadow-xl" style={{ left: drag.ghost.x + 12, top: drag.ghost.y - 20 }}>{drag.dragging.label}</div>
      )}
      {colDrag.ghost && colDrag.dragging && (
        <div className="pointer-events-none fixed z-50 rounded-md border border-sky-300 bg-sky-600 px-3 py-1.5 font-heading uppercase text-white shadow-xl" style={{ left: colDrag.ghost.x + 12, top: colDrag.ghost.y - 20 }} data-testid="column-drag-ghost">{colDrag.ghost.label} → drop on a column</div>
      )}
      <ParRunner open={parOpen} onOpenChange={setParOpen} incident={incident} act={act} viewOnly={viewOnly} focusGroup={focusGroup} />
      {!viewOnly && <ParResultAnnouncer incident={incident} />}
      <MaydayDialog open={maydayOpen} onOpenChange={setMaydayOpen} incident={incident} act={act} onDeclared={() => setParOpen(true)} />
      <BoardSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onSettingsSaved={onSettingsSaved} incident={incident} act={act} />
      <LockDialog open={lockOpen} onOpenChange={setLockOpen} incident={incident} act={act} />
    </div>
  );
};

export default function TacticalWorksheetPage() {
  const { api, canEdit } = useAuth();
  const [settings, setSettings] = useState(null);
  const viewOnly = settings ? !settings.can_run : !canEdit;  // every rank can watch; who may run is the admin's Command Board access setting
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const incidentId = params.get('id');
  const openPanel = params.get('open');
  const focusGroup = params.get('focus');
  const setFocus = useCallback((gid) => { const p = new URLSearchParams(params); if (gid) p.set('focus', gid); else p.delete('focus'); setParams(p, { replace: true }); }, [params, setParams]);
  const { incident, loading, busy, act: boardAct, reload } = useIncident(incidentId);
  // Watchers may still work an open PAR (accountability officer on their own device); everything else stays IC-only.
  const parRunning = (incident?.par_runs || []).some(r => !r.completed_at);
  const act = useCallback(async (...args) => {
    const path = String(args[1] || '');
    const parOk = parRunning && path.startsWith('/par/') && path !== '/par/start';
    const checkOk = path.startsWith('/hazmat/checks/');  // a Hazmat Group position holder (any rank) works their own checklist
    if (viewOnly && !parOk && !checkOk) { toast.message('View only', { description: 'Your department limits running the board to officers — you are watching it live.' }); return false; }
    return boardAct(...args);
  }, [viewOnly, parRunning, boardAct]);
  const roleKey = params.get('role');
  const setRole = useCallback((key) => { const p = new URLSearchParams(params); if (key) p.set('role', key); else p.delete('role'); setParams(p, { replace: true }); }, [params, setParams]);
  // Chief™ voice orders update the board out-of-band → refresh right away
  useEffect(() => { const h = () => reload(); window.addEventListener('tactical-updated', h); return () => window.removeEventListener('tactical-updated', h); }, [reload]);
  const clearPanel = useCallback(() => { const p = new URLSearchParams(params); p.delete('open'); setParams(p, { replace: true }); }, [params, setParams]);
  const [active, setActive] = useState([]);
  const [recent, setRecent] = useState([]);
  const [starting, setStarting] = useState(false);

  const loadLists = useCallback(async () => {
    try {
      const [a, c] = await Promise.all([api.get('/tactical/incidents', { params: { status: 'active' } }), api.get('/tactical/incidents', { params: { status: 'closed', limit: 8 } })]);
      setActive(a.data); setRecent(c.data);
    } catch { /* lists are best-effort */ }
  }, [api]);
  useEffect(() => { api.get('/tactical/settings').then(r => setSettings(r.data)).catch(() => {}); }, [api]);
  useEffect(() => { if (!incidentId) loadLists(); }, [incidentId, loadLists]);
  useEffect(() => { for (const el of [document.body, document.documentElement]) { el.style.overflow = ''; el.style.position = ''; el.style.touchAction = ''; el.style.pointerEvents = ''; } window.scrollTo(0, 0); }, [incidentId]);
  // Division officer auto-landing: riding the officer unit of a division on an active board → open that division's view straight away (once per visit)
  const landed = useRef(false);
  useEffect(() => {
    if (incidentId || landed.current) return;
    landed.current = true;
    api.get('/tactical/my-division').then(r => {
      if (!r.data) return;
      setParams({ id: r.data.incident_id, focus: r.data.group_id }, { replace: true });
      toast.message(`${r.data.group_name} view`, { description: `You're the ${r.data.group_name} officer (${r.data.unit}) on #${r.data.number} — tap "Full board" to see everything.` });
    }).catch(() => {});
  }, [incidentId, api, setParams]);

  const start = async (form) => {
    setStarting(true);
    try { const r = await api.post('/tactical/incidents', { ...form, date: todayISO() }); toast.success(`Command board #${r.data.number} open`); setParams({ id: r.data.id }); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not open the board'); }
    finally { setStarting(false); }
  };
  const remove = (inc) => {
    setActive(a => a.filter(x => x.id !== inc.id)); setRecent(r => r.filter(x => x.id !== inc.id));
    deleteWithUndo({ api, path: `/tactical/incidents/${inc.id}`, label: `Incident #${inc.number} deleted`, onUndo: loadLists, onDone: loadLists });
  };

  return (
    <div className="min-h-screen bg-background overflow-x-clip tactical-daylight" data-testid="tactical-page">
      <Navbar />
      <main className="mx-auto max-w-[1800px] px-3 py-4 md:px-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {incidentId && <Button variant="ghost" size="icon" onClick={() => setParams({})} title="All incidents" data-testid="back-to-incidents-btn"><ArrowLeft className="h-5 w-5" /></Button>}
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-red-500 font-semibold">Tactical Worksheet</p>
              <h1 className="font-heading text-3xl md:text-4xl uppercase tracking-wide leading-none" data-testid="command-title">BC Staffing 360 Command</h1>
            </div>
          </div>
          {incidentId && !loading && incident?.status === 'active' && (
            <Button variant="outline" onClick={() => setParams({})} data-testid="new-incident-btn">{viewOnly ? <><Flame className="h-4 w-4 mr-1" /> All incidents</> : <><Plus className="h-4 w-4 mr-1" /> Another incident</>}</Button>
          )}
        </div>

        {incidentId ? (
          loading || !incident ? <p className="text-muted-foreground" data-testid="board-loading">Loading board…</p>
            : (roleKey && isHazmat(incident))
              ? <HazmatRoleView incident={incident} roleKey={roleKey} act={act} onExit={() => setRole(null)} />
              : <Board incident={incident} act={act} busy={busy} settings={settings} onSettingsSaved={setSettings} openPanel={openPanel} onPanelHandled={clearPanel} focusGroup={focusGroup} onFocus={setFocus} viewOnly={viewOnly} onRole={setRole} />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,560px)_1fr]">
            {viewOnly ? (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-5 space-y-2 self-start" data-testid="viewonly-card">
                <p className="font-heading text-lg uppercase tracking-wide flex items-center gap-2 text-sky-200"><Eye className="h-5 w-5" /> Live view</p>
                <p className="text-sm text-muted-foreground">Active command boards update here in real time as the IC works them.{viewOnly ? ' Your department limits opening and running a board to officers (Lt and above).' : ''}</p>
              </div>
            ) : <StartIncidentCard templates={settings?.templates} defaultTemplate={settings?.default_template} onStart={start} starting={starting} />}
            <div className="space-y-6">
              <IncidentList title="Active incidents" icon={Flame} items={active} onOpen={(id) => setParams({ id })} onDelete={viewOnly ? undefined : remove} testid="active-incidents" />
              <IncidentList title="Recent" icon={History} items={recent} onOpen={(id) => setParams({ id })} onDelete={viewOnly ? undefined : remove} testid="recent-incidents" />
              {!active.length && !recent.length && <p className="text-sm text-muted-foreground" data-testid="no-incidents">No incidents yet. Open a board when tones drop — it loads today's rigs and crews automatically.</p>}
              <button type="button" onClick={() => navigate('/reports?type=tactical&start=2026-01-01&auto=1')} className="block text-xs text-sky-400 underline-offset-2 hover:underline" data-testid="go-incident-history">All closed incidents & after-action reports → Reports › Incident History</button>
              <button type="button" onClick={() => navigate('/deputy-chief/day-of-staffing')} className="text-xs text-muted-foreground underline-offset-2 hover:underline" data-testid="go-day-of-staffing">Crews come from today's riding assignments → Day of Staffing</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
