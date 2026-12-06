import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useStaffing } from '../../context/StaffingContext';
import { useAuth } from '../../context/AuthContext';
import { BattalionSelector } from '../../components/dashboard/BattalionSelector';
import { Badge } from '../../components/ui/badge';
import { ShiftCalendar } from '../../components/dashboard/ShiftCalendar';
import { formatDisplayDate } from '../../utils/dateUtils';
import { useDayTrades, offLabel, markTradedOff } from '../../hooks/useDayTrades';
import { sortByRank } from '../../utils/rankSort';
import { usePersonDrag } from '../../components/fillin/usePersonDrag';
import { FillInDropDialog } from '../../components/fillin/FillInDropDialog';
import { FillInMoveDialog } from '../../components/fillin/FillInMoveDialog';
import { PersonContextMenu } from '../../components/fillin/PersonContextMenu';
import { ChiefVoiceButton } from '../../components/fillin/ChiefVoiceButton';
import { SeatAssignDialog } from '../../components/fillin/SeatAssignDialog';
import { useNotifyPrompt } from '../../components/apparatus/useNotifyPrompt';
import { Button } from '../../components/ui/button';
import { GripVertical, ArrowRightLeft, MousePointerClick, X } from 'lucide-react';
import { shiftBadgeClass } from '../../utils/shiftSchedule';
import { posLabel } from '../../utils/ridingPositions';
import { fireApparatusBlock } from '../../utils/seatRules';
import { toast } from 'sonner';

export const DayOfStaffingPage = () => {
  const { api, canEdit } = useAuth();
  const { 
    stations, 
    personnel, 
    apparatusAssignments, 
    fetchAllData, 
    selectedDate, 
    currentShift,
    selectedBattalion
  } = useStaffing();
  const [volunteerAssignments, setVolunteerAssignments] = useState([]);
  const [partTimeAssignments, setPartTimeAssignments] = useState([]);
  const [fillIns, setFillIns] = useState([]);
  const dayTrades = useDayTrades(api, selectedDate);
  const [allStations, setAllStations] = useState([]);
  const [dropDialog, setDropDialog] = useState({ open: false, drop: null });
  const [moveDialog, setMoveDialog] = useState({ open: false, move: null });
  const boardRef = useRef(null);
  const [picking, setPicking] = useState(null); // click-to-assign: { drag, stationId }
  const [seat, setSeat] = useState(null);
  const pointerRef = useRef('mouse');
  const [askNotify, notifyDialog] = useNotifyPrompt();
  const UNASSIGN = '__unassign__';

  const fetchFillIns = useCallback(async () => {
    try { const r = await api.get('/fill-ins', { params: { date: selectedDate } }); setFillIns(r.data); } catch (e) { console.error(e); }
  }, [api, selectedDate]);

  useEffect(() => {
    fetchAllData();
    fetchVolunteerAssignments();
    fetchPartTimeAssignments();
    fetchFillIns();
  }, [fetchAllData, selectedDate, currentShift, selectedBattalion, fetchFillIns]);
  useEffect(() => { api.get('/stations').then(r => setAllStations(r.data)).catch(() => {}); }, [api]);

  const stationLabel = (id) => { const st = allStations.find(x => x.id === id) || stations.find(x => x.id === id); return st ? `Station ${st.station_number}` : 'home station'; };
  const stationNumber = (id) => (allStations.find(x => x.id === id) || stations.find(x => x.id === id))?.station_number || '?';
  const refreshAll = () => { fetchAllData(); fetchFillIns(); };

  const takenSeatsFor = useCallback((stationId, apparatus) => {
    const assignment = apparatusAssignments.find(a => a.station_id === stationId && a.apparatus_name === apparatus);
    const taken = {};
    Object.entries(assignment?.position_assignments || {}).forEach(([pid, seat]) => { const pp = personnel.find(x => x.id === pid); taken[seat] = pp ? pp.name : (assignment.personnel_names?.[pid] || 'taken'); });
    return taken;
  }, [apparatusAssignments, personnel]);

  // Seat someone on an apparatus at the station they are already at (Riding Position Names from Settings)
  const currentApparatus = (pid, stationId) => apparatusAssignments.find(a => a.station_id === stationId && a.personnel_ids?.includes(pid))?.apparatus_name || null;
  const openSeat = (drag, stationId, apparatus) => {
    setPicking(null);
    if (currentApparatus(drag.personnelId, stationId) === apparatus) return; // already on it: no double assignment / email
    const person = personnel.find(x => x.id === drag.personnelId) || { id: drag.personnelId, name: drag.label };
    const blocked = fireApparatusBlock(person, apparatus);
    if (blocked) { toast.error('Not qualified for fire apparatus', { description: blocked }); return; }
    const station = stations.find(x => x.id === stationId) || allStations.find(x => x.id === stationId);
    const names = Object.fromEntries(personnel.map(p => [p.id, p.name]));
    setSeat({ person, name: drag.label, station, apparatus, date: selectedDate, shift: currentShift, names, assignments: apparatusAssignments.filter(a => a.station_id === stationId) });
  };
  // Dragged back to "All Shift Personnel": take them off their apparatus (they stay on duty at the station)
  const unassign = async (drag, stationId) => {
    const a = apparatusAssignments.find(x => x.station_id === stationId && x.personnel_ids?.includes(drag.personnelId));
    if (!a) return;
    const rest = a.personnel_ids.filter(x => x !== drag.personnelId);
    const nameOf = (id) => personnel.find(p => p.id === id)?.name;
    const notify = await askNotify([...rest.map(nameOf), `${nameOf(drag.personnelId) || drag.label} (removed)`].filter(Boolean));
    if (notify === null) return;
    try {
      if (rest.length) {
        const positions = { ...(a.position_assignments || {}) }; delete positions[drag.personnelId];
        await api.put(`/apparatus-assignments/${a.id}?notify=${notify}`, { personnel_ids: rest, position_assignments: positions });
      } else {
        await api.delete(`/apparatus-assignments/${a.id}`);
      }
      toast.success(`${drag.label} taken off ${a.apparatus_name}`);
      refreshAll();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Could not remove from apparatus');
    }
  };
  const pickTile = (e, drag, stationId) => {
    if (!canEdit || pointerRef.current !== 'mouse' || e.button !== 0) return;
    setPicking(prev => (prev?.drag.personnelId === drag.personnelId && prev.stationId === stationId ? null : { drag, stationId }));
  };
  useEffect(() => {
    if (!picking) return;
    const onKey = (e) => { if (e.key === 'Escape') setPicking(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking]);

  // Drop handler: fill-in dragged home → Return dialog; anything else → Fill-In popup (station or specific apparatus)
  const handleDrop = useCallback((drag, target) => {
    if (drag.fillIn && target.stationId === drag.fillIn.from_station_id) {
      setMoveDialog({ open: true, move: { mode: 'return', fillIn: drag.fillIn, date: selectedDate, apparatus: target.apparatus || '', getTakenSeats: (a) => takenSeatsFor(drag.fillIn.from_station_id, a) } });
      return;
    }
    const atStation = drag.fillIn ? drag.fillIn.to_station_id : drag.fromStationId;
    if (target.apparatus === UNASSIGN) {
      if (target.stationId === atStation) unassign(drag, atStation);
      else handleDrop(drag, { stationId: target.stationId, apparatus: null });
      return;
    }
    if (target.apparatus && target.stationId === atStation) { openSeat(drag, target.stationId, target.apparatus); return; }
    if (drag.fillIn && target.stationId !== drag.fillIn.to_station_id) {
      setMoveDialog({ open: true, move: { mode: 'reroute', fillIn: drag.fillIn, toStationId: target.stationId, date: selectedDate } });
      return;
    }
    if (drag.fillIn) return; // dropped back on the station they are filling in at
    if (target.stationId === drag.fromStationId) return; // dropped back on own station
    const from = allStations.find(x => x.id === drag.fromStationId) || stations.find(x => x.id === drag.fromStationId);
    const to = allStations.find(x => x.id === target.stationId) || stations.find(x => x.id === target.stationId);
    const person = personnel.find(x => x.id === drag.personnelId);
    const blocked = fireApparatusBlock(person, target.apparatus);
    if (blocked) { toast.error('Not qualified for fire apparatus', { description: blocked }); return; }
    setDropDialog({ open: true, drop: { person,
      personnelId: drag.personnelId, name: drag.label, fromStationId: drag.fromStationId, fromLabel: stationLabel(drag.fromStationId),
      toStationId: target.stationId, toLabel: stationLabel(target.stationId), apparatus: target.apparatus, date: selectedDate,
      inBattalion: !from || !to || from.battalion_id === to.battalion_id, takenSeats: target.apparatus ? takenSeatsFor(target.stationId, target.apparatus) : {},
    } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, stations, allStations, takenSeatsFor, personnel, apparatusAssignments, currentShift]);

  const { dragging, ghost, tileProps, targetProps, isOver, over } = usePersonDrag(boardRef, canEdit, handleDrop);
  const pickable = (stationId, appName) => picking?.stationId === stationId && currentApparatus(picking.drag.personnelId, stationId) !== appName;

  // "Chief" voice orders — ChiefDialog executes; "Edit details" reuses the drag dialogs prefilled
  const chiefEdit = (p) => {
    if (p.type === 'fill_in') {
      setDropDialog({ open: true, drop: { person: personnel.find(x => x.id === p.personnel_id),
        personnelId: p.personnel_id, name: `${p.rank} ${p.personnel_name}`.trim(), fromStationId: p.from_station_id, fromLabel: p.from_label,
        toStationId: p.to_station_id, toLabel: p.to_label, apparatus: p.apparatus_name, date: p.date || selectedDate, inBattalion: p.in_battalion,
        takenSeats: p.apparatus_name ? takenSeatsFor(p.to_station_id, p.apparatus_name) : {},
        defaults: { reason: p.reason, notes: p.notes, duration: p.duration, position: p.position || '' },
      } });
    } else {
      setMoveDialog({ open: true, move: { mode: p.type, fillIn: p.fill_in, toStationId: p.type === 'reroute' ? p.to_station_id : undefined, date: p.date || selectedDate, reason: p.reason, notes: p.notes, apparatus: p.type === 'return' ? (p.apparatus_name || '') : undefined, position: p.type === 'return' ? (p.position || '') : undefined, getTakenSeats: (a) => takenSeatsFor(p.fill_in.from_station_id, a) } });
    }
  };

  const fetchVolunteerAssignments = async () => {
    try {
      const response = await api.get('/volunteer-assignments', {
        params: { date: selectedDate, shift: currentShift }
      });
      setVolunteerAssignments(response.data);
    } catch (error) {
      console.error('Error fetching volunteer assignments:', error);
    }
  };

  const fetchPartTimeAssignments = async () => {
    try {
      const response = await api.get('/part-time-availability/assigned', {
        params: { date: selectedDate, battalion_id: selectedBattalion }
      });
      setPartTimeAssignments(response.data);
    } catch (error) {
      console.error('Error fetching part-time assignments:', error);
    }
  };

  // Get part-time employees assigned to a station
  const getStationPartTime = (stationId) => {
    return partTimeAssignments.filter(pt => pt.assigned_station_id === stationId);
  };

  // Get volunteers assigned to a station
  const getStationVolunteers = (stationId) => {
    return volunteerAssignments.filter(v => v.assigned_station_id === stationId);
  };

  // Group assignments by station
  const stationData = useMemo(() => {
    return stations.map(station => {
      const movedOut = new Set(fillIns.filter(f => f.from_station_id === station.id).map(f => f.personnel_id));
      const incoming = fillIns.filter(f => f.to_station_id === station.id).map(f => {
        const p = personnel.find(x => x.id === f.personnel_id);
        return { id: f.personnel_id, name: p?.name || f.personnel_name, rank: p?.rank || '', shift: currentShift, station_id: station.id, isFillIn: true, fillIn: f, fromStationNumber: stationNumber(f.from_station_id) };
      });
      const trading = dayTrades.filter(t => t.station_id === station.id).map(t => {
        const p = personnel.find(x => x.id === t.working_personnel_id);
        return { id: t.working_personnel_id, name: p?.name || t.working_name, rank: p?.rank || t.working_rank || '', shift: currentShift, station_id: station.id, isTrade: true, tradeFor: offLabel(t) };
      });
      const home = markTradedOff(personnel.filter(p => p.station_id === station.id && p.shift === currentShift && !movedOut.has(p.id)), dayTrades, station.id);
      const stationPersonnel = sortByRank([
        ...home,
        ...incoming,
        ...trading.filter(t => !home.some(p => p.id === t.id)),
      ]);
      
      const stationVolunteers = getStationVolunteers(station.id);
      
      const stationAssignments = apparatusAssignments.filter(
        a => a.station_id === station.id
      );

      // Create apparatus data with volunteers included
      const apparatusData = station.apparatus?.map(appName => {
        const assignment = stationAssignments.find(a => a.apparatus_name === appName);
        const assignedPersonnel = assignment?.personnel_ids?.map(pid => {
          // Check regular personnel (fill-ins seated here are tagged)
          const fillIn = fillIns.find(f => f.personnel_id === pid && f.to_station_id === station.id);
          const person = personnel.find(p => p.id === pid) || (fillIn ? { id: pid, name: fillIn.personnel_name, rank: '' } : null);
          if (person) {
            return { 
              ...person, 
              isVolunteer: false,
              isFillIn: !!fillIn, fillIn: fillIn || null, fromStationNumber: fillIn ? stationNumber(fillIn.from_station_id) : undefined,
              isTrade: dayTrades.some(t => t.working_personnel_id === pid), tradeFor: dayTrades.some(t => t.working_personnel_id === pid) ? offLabel(dayTrades.find(t => t.working_personnel_id === pid)) : undefined,
              position: assignment.position_assignments?.[pid] || '-'
            };
          }
          // Check volunteers
          const volunteer = stationVolunteers.find(v => v.personnel_id === pid);
          if (volunteer) {
            return {
              id: pid,
              name: volunteer.volunteer_name,
              rank: 'Volunteer',
              isVolunteer: true,
              position: assignment.position_assignments?.[pid] || '-'
            };
          }
          // Use personnel_names from API
          if (assignment.personnel_names?.[pid]) {
            const displayName = assignment.personnel_names[pid];
            return {
              id: pid,
              name: displayName.replace('Vol. ', ''),
              rank: displayName.startsWith('Vol.') ? 'Volunteer' : '',
              isVolunteer: displayName.startsWith('Vol.'),
              position: assignment.position_assignments?.[pid] || '-'
            };
          }
          return null;
        }).filter(Boolean).sort((a, b) => {
          const posOrder = {'A': 1, 'B': 2, 'C': 3, 'D': 4, '-': 5};
          return (posOrder[a.position] || 5) - (posOrder[b.position] || 5);
        }) || [];

        return {
          name: appName,
          assigned: assignedPersonnel
        };
      }) || [];

      const stationPartTime = getStationPartTime(station.id);

      return {
        station,
        personnel: stationPersonnel,
        volunteers: stationVolunteers,
        partTime: stationPartTime,
        apparatus: apparatusData,
        totalAssigned: stationPersonnel.filter(p => !p.isTradedOff).length + stationVolunteers.length + stationPartTime.length,
        minimumStaffing: station.minimum_staffing || 3
      };
    });
  }, [stations, personnel, apparatusAssignments, currentShift, volunteerAssignments, partTimeAssignments, fillIns, allStations, dayTrades]);

  const totalPersonnel = stationData.reduce((sum, s) => sum + s.totalAssigned, 0);
  const totalMinimum = stationData.reduce((sum, s) => sum + s.minimumStaffing, 0);

  const getShiftBadgeClass = (shift) => {
    return shift ? shiftBadgeClass(shift) : 'bg-gray-500 text-white';
  };

  return (
    <div className="min-h-screen bg-background" data-testid="day-of-staffing-page">
      <Navbar />
      {notifyDialog}
      
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">
              Day of Staffing
            </h1>
            <p className="text-muted-foreground mt-1">
              Complete staffing overview for {formatDisplayDate(selectedDate)}
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {canEdit && <ChiefVoiceButton date={selectedDate} onExecuted={refreshAll} onEditOrder={chiefEdit} />}
            <BattalionSelector />
            <Badge className={`${getShiftBadgeClass(currentShift)} text-lg px-4 py-2`}>
              {currentShift} Shift
            </Badge>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold">{stations.length}</p>
                <p className="text-sm text-muted-foreground">Active Stations</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold">{totalMinimum}</p>
                <p className="text-sm text-muted-foreground">Minimum Required</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold text-green-500">{totalPersonnel}</p>
                <p className="text-sm text-muted-foreground">Total Assigned</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className={`text-3xl font-bold ${totalPersonnel >= totalMinimum ? 'text-green-500' : 'text-red-500'}`}>
                  {totalPersonnel - totalMinimum >= 0 ? '+' : ''}{totalPersonnel - totalMinimum}
                </p>
                <p className="text-sm text-muted-foreground">Variance</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Calendar — fixed-width column so it never spills under the station cards (iPad landscape) */}
          <div className="flex-shrink-0 lg:w-auto" data-testid="day-of-staffing-calendar-col">
            <ShiftCalendar />
          </div>

          {/* Staffing Details */}
          <div className="flex-1 min-w-0 space-y-4" ref={boardRef}>
            {canEdit && <p className="text-xs text-muted-foreground -mb-1">Click a person to highlight the apparatus at their station, then click an apparatus to assign them (pick the riding position next). Drag a person onto an apparatus row to seat them, back down to All Shift Personnel to take them off the apparatus, or onto another station card to fill in. Drag a fill-in back to their home station to return them. Prefer the mouse? Right-click any person to pick the station and apparatus from a menu. On iPad / touch screens, tap a person for the same menu, or press and hold, then drag. Or tap <strong>Chief</strong> and say the order out loud.</p>}
            {ghost && dragging && (
              <div className="fixed z-50 pointer-events-none rounded border-l-2 border-teal-500 bg-background/95 px-3 py-1.5 text-xs shadow-lg -translate-x-1/2 -translate-y-full" style={{ left: ghost.x, top: ghost.y - 12 }} data-testid="dos-drag-ghost">
                {dragging.label}
                <span className="block text-[10px] text-muted-foreground">{over ? (over.apparatus === UNASSIGN ? 'Take off apparatus' : over.apparatus ? `Seat on ${over.apparatus}` : `Station ${stationNumber(over.stationId)}`) : 'Drag onto a station or apparatus'}</span>
              </div>
            )}
            <SeatAssignDialog seat={seat} onClose={() => setSeat(null)} onSaved={refreshAll} />
            {picking && (
              <div className="sticky top-16 z-30 flex items-center gap-3 rounded-md border border-amber-500 bg-amber-500/15 px-3 py-2 text-sm" data-testid="dos-pick-banner">
                <MousePointerClick className="h-4 w-4 text-amber-500 flex-shrink-0" />
                <span className="flex-1"><strong>{picking.drag.label}</strong> — click a highlighted apparatus at Station {stationNumber(picking.stationId)} to assign{currentApparatus(picking.drag.personnelId, picking.stationId) ? ` (now on ${currentApparatus(picking.drag.personnelId, picking.stationId)})` : ''}.</span>
                <Button size="sm" variant="ghost" className="h-7" onClick={() => setPicking(null)} data-testid="dos-pick-cancel"><X className="h-4 w-4 mr-1" />Cancel</Button>
              </div>
            )}
            <FillInDropDialog open={dropDialog.open} onOpenChange={(open) => setDropDialog(prev => ({ ...prev, open }))} drop={dropDialog.drop} onSaved={refreshAll} />
            <FillInMoveDialog open={moveDialog.open} onOpenChange={(open) => setMoveDialog(prev => ({ ...prev, open }))} move={moveDialog.move} onSaved={refreshAll} />
            {stationData.map(({ station, personnel: stationPersonnel, volunteers, partTime, apparatus, totalAssigned, minimumStaffing }) => (
              <Card key={station.id} data-testid={`station-card-${station.id}`} {...targetProps(station.id)} className={`transition-colors ${isOver(station.id) ? 'ring-2 ring-teal-500 bg-teal-500/5' : ''}`}>
                <CardHeader className="pb-2">
                  {isOver(station.id) && <p className="text-[10px] uppercase tracking-wider text-teal-500 font-semibold mb-1">{dragging?.fillIn && dragging.fillIn.from_station_id === station.id ? 'Return home' : 'Fill in here (unassigned)'}</p>}
                  <div className="flex items-center justify-between">
                    <CardTitle className="font-heading text-xl uppercase flex items-center gap-2">
                      Station {station.station_number}
                      {partTime.length > 0 && (
                        <Badge variant="outline" className="border-purple-500 text-purple-500 text-xs">
                          +{partTime.length} PT
                        </Badge>
                      )}
                      {volunteers.length > 0 && (
                        <Badge variant="outline" className="border-green-500 text-green-500 text-xs">
                          +{volunteers.length} Vol
                        </Badge>
                      )}
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        Min: {minimumStaffing}
                      </span>
                      <Badge className={totalAssigned >= minimumStaffing ? 'bg-green-500' : 'bg-red-500'}>
                        {totalAssigned} assigned
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-40">Apparatus</TableHead>
                        <TableHead>Assigned Personnel</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {apparatus.length > 0 ? (
                        apparatus.map((app, idx) => (
                          <TableRow key={idx} {...targetProps(station.id, app.name)}
                            onClick={pickable(station.id, app.name) ? () => openSeat(picking.drag, station.id, app.name) : undefined}
                            className={isOver(station.id, app.name) ? 'bg-teal-500/15 outline outline-2 outline-teal-500' : pickable(station.id, app.name) ? 'cursor-pointer bg-amber-500/10 outline outline-2 outline-amber-500 hover:bg-amber-500/25' : ''} data-testid={`apparatus-row-${station.id}-${idx}`}>
                            <TableCell className="font-semibold">{app.name}{isOver(station.id, app.name) && <span className="block text-[10px] uppercase text-teal-500">Seat here</span>}{picking?.stationId === station.id && !pickable(station.id, app.name) && <span className="block text-[10px] uppercase text-muted-foreground" data-testid={`dos-pick-current-${station.id}-${idx}`}>Current apparatus</span>}{pickable(station.id, app.name) && !isOver(station.id, app.name) && <span className="block text-[10px] uppercase text-amber-500" data-testid={`dos-pick-target-${station.id}-${idx}`}>Click to assign</span>}</TableCell>
                            <TableCell>
                              {app.assigned.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {app.assigned.map(person => {
                                    const isOfficer = ['Captain', 'Lieutenant', 'Battalion Chief'].includes(person.rank);
                                    const drag = { personnelId: person.id, fromStationId: station.id, label: `${person.rank} ${person.name}`.trim(), fillIn: person.fillIn || null };
                                    return (
                                      <PersonContextMenu key={person.id} enabled={canEdit && !person.isVolunteer} drag={drag} currentApparatus={app.name} stationId={station.id} stations={stations} stationNumber={stationNumber} onMove={(target) => handleDrop(drag, target)}>
                                      <span 
                                        {...(!person.isVolunteer ? tileProps(drag) : {})}
                                        onPointerDown={(e) => { pointerRef.current = e.pointerType || 'mouse'; }}
                                        onClick={(e) => { if (!person.isVolunteer) { e.stopPropagation(); pickTile(e, drag, station.id); } }}
                                        className={`text-xs px-2 py-1 rounded flex items-center gap-1 border ${canEdit && !person.isVolunteer ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging?.personnelId === person.id ? 'opacity-40' : ''} ${picking?.drag.personnelId === person.id ? 'ring-2 ring-amber-500' : ''} ${
                                          person.isVolunteer 
                                            ? 'bg-green-500/20 text-green-600 dark:text-green-400 border-green-500/30' 
                                            : person.isFillIn ? 'bg-teal-500/15 border-teal-500/50 text-teal-700 dark:text-teal-300'
                                            : isOfficer
                                              ? 'bg-yellow-500/10 border-yellow-500/50 text-yellow-500'
                                              : 'bg-muted border-transparent'
                                        }`}
                                        data-testid={`dos-tile-${station.id}-${person.id}`}
                                      >
                                        {canEdit && !person.isVolunteer && <GripVertical className="h-3 w-3 text-muted-foreground" />}
                                        {person.position && person.position !== '-' && (
                                          <span className={`font-bold ${
                                            person.isVolunteer ? 'text-green-500' : 
                                            isOfficer ? 'text-yellow-600' : 'text-primary'
                                          }`}>
                                            {posLabel(person.position)}
                                          </span>
                                        )}
                                        {person.isVolunteer ? `Vol. ${person.name}` : `${person.rank} ${person.name}`}
                                        {person.isFillIn && <span className="text-[10px] text-teal-600 dark:text-teal-400 flex items-center gap-0.5"><ArrowRightLeft className="h-3 w-3" />from Sta {person.fromStationNumber}</span>}{person.isTrade && <span className="text-[10px] text-sky-600 dark:text-sky-300 flex items-center gap-0.5" data-testid={`trade-tag-${person.id}`}><ArrowRightLeft className="h-3 w-3" />Trade for {person.tradeFor}</span>}
                                      </span>
                                      </PersonContextMenu>
                                    );
                                  })}
                                </div>
                              ) : (
                                <span className="text-muted-foreground italic text-sm">
                                  Not assigned
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell colSpan={2} className="text-center text-muted-foreground">
                            No apparatus configured
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>

                  {/* Part-Time Employees */}
                  {partTime.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-purple-500/30">
                      <p className="text-sm font-semibold mb-2 text-purple-500">Part-Time (+{partTime.length}):</p>
                      <div className="flex flex-wrap gap-2">
                        {partTime.map(pt => (
                          <span 
                            key={pt.id} 
                            className="text-xs px-2 py-1 rounded bg-purple-500/10 border border-purple-500/30 text-purple-600 dark:text-purple-400"
                          >
                            {pt.employee_name} ({pt.hours}h)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* All Personnel at Station */}
                  <div {...targetProps(station.id, UNASSIGN)} className={`mt-4 pt-4 border-t rounded-md transition-colors ${isOver(station.id, UNASSIGN) ? 'bg-sky-500/10 outline outline-2 outline-sky-500 px-2 pb-2' : ''}`} data-testid={`dos-all-personnel-${station.id}`}>
                    <p className="text-sm font-semibold mb-2">All {currentShift} Shift Personnel:{isOver(station.id, UNASSIGN) && <span className="ml-2 text-[10px] uppercase text-sky-500">{dragging?.fromStationId === station.id || dragging?.fillIn?.to_station_id === station.id ? 'Drop to take off apparatus' : 'Fill in here (unassigned)'}</span>}</p>
                    <div className="flex flex-wrap gap-2">
                      {stationPersonnel.length > 0 ? (
                        stationPersonnel.map(person => {
                          const drag = { personnelId: person.id, fromStationId: station.id, label: `${person.rank} ${person.name}`.trim(), fillIn: person.fillIn || null };
                          return (
                          <PersonContextMenu key={person.id} enabled={canEdit && !person.isTradedOff} drag={drag} currentApparatus={currentApparatus(person.id, station.id)} stationId={station.id} stations={stations} stationNumber={stationNumber} onMove={(target) => handleDrop(drag, target)}>
                          <span 
                            {...(!person.isTradedOff ? tileProps(drag) : {})}
                            onPointerDown={(e) => { pointerRef.current = e.pointerType || 'mouse'; }}
                            onClick={(e) => { if (!person.isTradedOff) pickTile(e, drag, station.id); }}
                            className={`text-xs px-2 py-1 rounded border inline-flex items-center gap-1 ${canEdit && !person.isTradedOff ? 'cursor-grab active:cursor-grabbing' : ''} ${person.isTradedOff ? 'opacity-60' : ''} ${dragging?.personnelId === person.id ? 'opacity-40' : ''} ${picking?.drag.personnelId === person.id ? 'ring-2 ring-amber-500' : ''} ${
                              person.isFillIn ? 'bg-teal-500/15 border-teal-500/50 text-teal-700 dark:text-teal-300' :
                              person.rank === 'Captain' ? 'bg-yellow-500/10 border-yellow-500/50 text-yellow-500' :
                              person.rank === 'Lieutenant' ? 'bg-yellow-500/10 border-yellow-500/50 text-yellow-500' :
                              person.rank === 'Battalion Chief' ? 'bg-yellow-500/10 border-yellow-500/50 text-yellow-500' :
                              'bg-muted'
                            }`}
                            data-testid={`dos-person-${station.id}-${person.id}`}
                          >
                            {canEdit && !person.isTradedOff && <GripVertical className="h-3 w-3 text-muted-foreground" />}
                            {person.rank} {person.name}
                            {person.isFillIn && <span className="text-[10px] flex items-center gap-0.5"><ArrowRightLeft className="h-3 w-3" />from Sta {person.fromStationNumber}</span>}{person.isTrade && <span className="text-[10px] flex items-center gap-0.5 text-sky-300"><ArrowRightLeft className="h-3 w-3" />Trade for {person.tradeFor}</span>}{person.isTradedOff && <span className="text-[10px] flex items-center gap-0.5 text-muted-foreground" data-testid={`traded-off-tag-${person.id}`}>· off, trade ({person.coveredBy} covering)</span>}
                          </span>
                          </PersonContextMenu>
                          );
                        })
                      ) : (
                        <span className="text-sm text-muted-foreground">No personnel assigned to this shift</span>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};
