import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { OpenSeatChip } from '../../components/dashboard/OpenSeatChip';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { MovementHistory } from '../../components/fillin/MovementHistory';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { useTimezone } from '../../context/TimezoneContext';
import { shiftBadgeClass as badgeClass } from '../../utils/shiftSchedule';
import { BattalionSelector } from '../../components/dashboard/BattalionSelector';
import { toast } from 'sonner';
import { Plus, Edit2, Trash2, Save, X, ChevronLeft, ChevronRight, ChevronDown, UserMinus, Search, AlertTriangle, ArrowLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { formatDisplayDate, formatDisplayDateWithDay } from '../../utils/dateUtils';
import { useDayTrades, offLabel, markTradedOff } from '../../hooks/useDayTrades';
import { sortByRank } from '../../utils/rankSort';
import { posLabel } from '../../utils/ridingPositions';
import { fireApparatusBlock, seatIssue } from '../../utils/seatRules';
import { SeatFlag } from '../../components/apparatus/SeatFlag';
import { useNotifyPrompt } from '../../components/apparatus/useNotifyPrompt';
import { useDutyTimes, DutyTimeLine, DutyTimeDialog } from '../../components/apparatus/DutyTime';

export const ApparatusPage = () => {
  const { api, canEdit, user, isAdmin, isBattalionChief } = useAuth();
  const navigate = useNavigate();
  const cameFrom = useLocation().state?.from || null;  // set only by Deputy Chief pages (Tour Projections, All Battalions)
  const { stations, personnel, fetchAllData, selectedDate, setSelectedDate, selectedBattalion, currentShift, currentShiftDay, currentTourLength, goToToday, isToday } = useStaffing();
  const { shiftSchedule } = useTimezone();
  const [askNotify, notifyDialog] = useNotifyPrompt();
  const crewNames = (ids, before = []) => [...ids.map(pid => findPerson(pid)?.name), ...before.filter(pid => !ids.includes(pid)).map(pid => findPerson(pid)?.name && `${findPerson(pid).name} (removed)`)].filter(Boolean);
  const carryOver24 = !!shiftSchedule?.carry_over_24hr;
  // Lt / Capt may only change seats at their own station; BC and Admin anywhere
  const myStationIds = useMemo(() => new Set([user?.station_id, personnel.find(p => p.payroll_number === user?.payroll_number)?.station_id].filter(Boolean)), [user, personnel]);
  const unrestricted = isAdmin || isBattalionChief || !!user?._is_super_admin;
  const canEditStation = (stationId) => canEdit && (unrestricted || myStationIds.has(stationId));
  const editableStations = unrestricted ? stations : stations.filter(s => myStationIds.has(s.id));
  const dayTrades = useDayTrades(api, selectedDate);
  const shiftBadgeClass = badgeClass(currentShift);
  const [assignments, setAssignments] = useState([]);
  const [volunteerAssignments, setVolunteerAssignments] = useState([]);
  const [overtimeAssignments, setOvertimeAssignments] = useState([]);
  const [fillIns, setFillIns] = useState([]);
  const [movements, setMovements] = useState([]);
  const duty = useDutyTimes(api, selectedDate);
  const [dutyTarget, setDutyTarget] = useState(null);
  const reloadDuty = duty.reload;
  useEffect(() => { reloadDuty(); }, [assignments, fillIns, reloadDuty]);

  const fetchFillIns = async () => {
    try {
      const [f, m] = await Promise.all([
        api.get('/fill-ins', { params: { date: selectedDate } }),
        api.get('/fill-ins/movements', { params: { date: selectedDate } })
      ]);
      setFillIns(f.data);
      setMovements(m.data);
    } catch (error) {
      console.error('Error fetching fill-ins:', error);
    }
  };

  const [tableQuery, setTableQuery] = useState('');
  const [tableBelowOnly, setTableBelowOnly] = useState(false);
  const [tableCollapsed, setTableCollapsed] = useState(new Set());
  useEffect(() => { setTableCollapsed(stations.length > 12 ? new Set(stations.map(s => s.id)) : new Set()); }, [stations.length]);
  const [overtimePersonnelMap, setOvertimePersonnelMap] = useState({});
  const [partTimeAssignments, setPartTimeAssignments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [removeAssignment, setRemoveAssignment] = useState(null);
  const [selectedRemovePersonnel, setSelectedRemovePersonnel] = useState(null);
  const [editingAssignment, setEditingAssignment] = useState(null);
  const [selectedStation, setSelectedStation] = useState('');
  const [selectedApparatus, setSelectedApparatus] = useState('');
  const [assignedPersonnel, setAssignedPersonnel] = useState([]);
  const [positionAssignments, setPositionAssignments] = useState({}); // {personnelId: 'A'|'B'|'C'|'D'}

  const RIDING_POSITIONS = ['A', 'B', 'C', 'D'];

  // Date navigation functions
  const navigateDate = (direction) => {
    const current = new Date(selectedDate);
    current.setDate(current.getDate() + direction);
    setSelectedDate(current.toISOString().split('T')[0]);
  };


  useEffect(() => {
    fetchAllData();
    fetchAssignments();
    fetchVolunteerAssignments();
    fetchPartTimeAssignments();
    fetchOvertimeAssignments();
    fetchFillIns();
  }, [selectedDate, selectedBattalion, currentShift]);

  const fetchOvertimeAssignments = async () => {
    try {
      const response = await api.get('/overtime', {
        params: { date: selectedDate, battalion_id: selectedBattalion, status: 'assigned' }
      });
      setOvertimeAssignments(response.data);
      const missing = response.data.filter(o => !personnel.some(p => p.id === o.personnel_id));
      if (missing.length > 0) {
        const all = await api.get('/personnel');
        setOvertimePersonnelMap(Object.fromEntries(all.data.map(p => [p.id, p])));
      }
    } catch (error) {
      console.error('Error fetching overtime assignments:', error);
    }
  };

  const fetchAssignments = async () => {
    try {
      const response = await api.get('/apparatus-assignments', {
        params: { date: selectedDate, battalion_id: selectedBattalion }
      });
      setAssignments(response.data);
    } catch (error) {
      console.error('Error fetching assignments:', error);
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
        params: { date: selectedDate, shift: currentShift }
      });
      setPartTimeAssignments(response.data);
    } catch (error) {
      console.error('Error fetching part-time assignments:', error);
    }
  };

  const handleAddAssignment = async () => {
    if (!selectedStation || !selectedApparatus) {
      toast.error('Please select station and apparatus');
      return;
    }
    const blockedMsg = assignedPersonnel.map(pid => fireApparatusBlock(findPerson(pid), selectedApparatus)).find(Boolean);
    if (blockedMsg) { toast.error('Not qualified for fire apparatus', { description: blockedMsg }); return; }
    
    setLoading(true);
    try {
      await api.post('/apparatus-assignments', {
        date: selectedDate,
        station_id: selectedStation,
        apparatus_name: selectedApparatus,
        battalion_id: selectedBattalion,
        shift: currentShift,
        personnel_ids: assignedPersonnel,
        position_assignments: positionAssignments
      });
      toast.success('Assignment created');
      setShowAddDialog(false);
      fetchAssignments();
      resetForm();
    } catch (error) {
      toast.error('Failed to create assignment');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setSelectedStation('');
    setSelectedApparatus('');
    setAssignedPersonnel([]);
    setPositionAssignments({});
  };

  const handleOpenEdit = (assignment, stationId, apparatusName) => {
    // If assignment exists, use it; otherwise create a placeholder for unassigned apparatus
    if (assignment) {
      setEditingAssignment(assignment);
      setSelectedStation(assignment.station_id);
      setSelectedApparatus(assignment.apparatus_name);
      setAssignedPersonnel(assignment.personnel_ids || []);
      setPositionAssignments(assignment.position_assignments || {});
    } else {
      setEditingAssignment({ station_id: stationId, apparatus_name: apparatusName });
      setSelectedStation(stationId);
      setSelectedApparatus(apparatusName);
      setAssignedPersonnel([]);
      setPositionAssignments({});
    }
    setShowEditDialog(true);
  };

  const handleEditAssignment = async () => {
    if (!selectedStation || !selectedApparatus) {
      toast.error('Please select station and apparatus');
      return;
    }
    const blockedMsg = assignedPersonnel.map(pid => fireApparatusBlock(findPerson(pid), selectedApparatus)).find(Boolean);
    if (blockedMsg) { toast.error('Not qualified for fire apparatus', { description: blockedMsg }); return; }
    
    setLoading(true);
    try {
      if (editingAssignment?.id) {
        // Update existing assignment
        const notify = await askNotify(crewNames(assignedPersonnel, editingAssignment.personnel_ids || []));
        if (notify === null) return;
        await api.put(`/apparatus-assignments/${editingAssignment.id}?notify=${notify}`, {
          personnel_ids: assignedPersonnel,
          position_assignments: positionAssignments
        });
        toast.success('Assignment updated');
      } else {
        // Create new assignment for unassigned apparatus
        await api.post('/apparatus-assignments', {
          date: selectedDate,
          station_id: selectedStation,
          apparatus_name: selectedApparatus,
          battalion_id: selectedBattalion,
          shift: currentShift,
          personnel_ids: assignedPersonnel,
          position_assignments: positionAssignments
        });
        toast.success('Assignment created');
      }
      setShowEditDialog(false);
      setEditingAssignment(null);
      fetchAssignments();
      resetForm();
    } catch (error) {
      toast.error('Failed to update assignment');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAssignment = async (assignment) => {
    // If assignment has more than one personnel, show the remove dialog
    if (assignment.personnel_ids && assignment.personnel_ids.length > 1) {
      setRemoveAssignment(assignment);
      setSelectedRemovePersonnel(null);
      setShowRemoveDialog(true);
    } else {
      // Only one or no personnel, confirm and delete the entire assignment
      if (!confirm('Are you sure you want to remove this assignment?')) return;
      
      try {
        await api.delete(`/apparatus-assignments/${assignment.id}`);
        toast.success('Assignment removed');
        fetchAssignments();
      } catch (error) {
        toast.error('Failed to remove assignment');
      }
    }
  };

  const handleRemoveSinglePersonnel = async () => {
    if (!removeAssignment || !selectedRemovePersonnel) {
      toast.error('Please select a riding position to remove');
      return;
    }

    setLoading(true);
    try {
      // Filter out the selected personnel
      const newPersonnelIds = removeAssignment.personnel_ids.filter(id => id !== selectedRemovePersonnel);
      const newPositionAssignments = { ...removeAssignment.position_assignments };
      delete newPositionAssignments[selectedRemovePersonnel];

      if (newPersonnelIds.length === 0) {
        // No personnel left, delete the entire assignment
        await api.delete(`/apparatus-assignments/${removeAssignment.id}`);
        toast.success('Assignment removed');
      } else {
        // Update the assignment with remaining personnel
        const notify = await askNotify(crewNames(newPersonnelIds, removeAssignment.personnel_ids || []));
        if (notify === null) return;
        await api.put(`/apparatus-assignments/${removeAssignment.id}?notify=${notify}`, {
          personnel_ids: newPersonnelIds,
          position_assignments: newPositionAssignments
        });
        toast.success('Personnel removed from assignment');
      }

      setShowRemoveDialog(false);
      setRemoveAssignment(null);
      setSelectedRemovePersonnel(null);
      fetchAssignments();
    } catch (error) {
      toast.error('Failed to remove personnel');
    } finally {
      setLoading(false);
    }
  };

  const seatCovering = async (assignment, seat) => {
    try {
      const positions = { ...(assignment.position_assignments || {}) };
      if (seat.position) positions[seat.covering_personnel_id] = seat.position;
      const ids = [...(assignment.personnel_ids || []), seat.covering_personnel_id];
      const notify = await askNotify(crewNames(ids));
      if (notify === null) return;
      await api.put(`/apparatus-assignments/${assignment.id}?notify=${notify}`, {
        personnel_ids: [...(assignment.personnel_ids || []), seat.covering_personnel_id],
        position_assignments: positions
      });
      toast.success(`${seat.covering_name} seated on ${assignment.apparatus_name}`);
      fetchAssignments();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to seat the covering member');
    }
  };

  const clearOpenSeat = async (assignment, seat) => {
    try {
      await api.delete(`/apparatus-assignments/${assignment.id}/open-seats/${seat.personnel_id}`);
      toast.success(`${assignment.apparatus_name} running without a fill-in for ${seat.name}`);
      fetchAssignments();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to clear the open seat');
    }
  };

  const handleRemoveAllPersonnel = async () => {
    if (!removeAssignment) return;
    
    if (!confirm('Are you sure you want to remove ALL personnel from this assignment?')) return;

    setLoading(true);
    try {
      await api.delete(`/apparatus-assignments/${removeAssignment.id}`);
      toast.success('Assignment removed');
      setShowRemoveDialog(false);
      setRemoveAssignment(null);
      setSelectedRemovePersonnel(null);
      fetchAssignments();
    } catch (error) {
      toast.error('Failed to remove assignment');
    } finally {
      setLoading(false);
    }
  };

  const getStationApparatus = (stationId) => {
    const station = stations.find(s => s.id === stationId);
    return station?.apparatus || [];
  };

  const getPersonnelName = (personnelId, assignment = null) => {
    // First check if the assignment has personnel_names from the API
    if (assignment?.personnel_names?.[personnelId]) {
      return assignment.personnel_names[personnelId];
    }
    // Check if it's a part-time employee (prefixed with pt-)
    if (personnelId.startsWith('pt-')) {
      const ptRecord = partTimeAssignments.find(pt => `pt-${pt.id}` === personnelId);
      if (ptRecord) {
        return `PT ${ptRecord.pt_employee_name || ptRecord.employee_name}`;
      }
    }
    // Check regular personnel (flag if working this date on overtime)
    const person = personnel.find(p => p.id === personnelId) || overtimePersonnelMap[personnelId];
    if (person) {
      const onOvertime = overtimeAssignments.some(o => o.personnel_id === personnelId);
      const fillIn = fillIns.find(f => f.personnel_id === personnelId);
      const prefix = fillIn ? 'Fill-In ' : onOvertime ? 'OT ' : '';
      return `${prefix}${person.rank} ${person.name}`;
    }
    // Check volunteers from current assignments
    const volunteer = volunteerAssignments.find(v => v.personnel_id === personnelId);
    if (volunteer) {
      return `Vol. ${volunteer.volunteer_name}`;
    }
    return personnelId;
  };

  // Get volunteers assigned to a specific station for the current date/shift
  const getStationVolunteers = (stationId) => {
    return volunteerAssignments.filter(v => v.assigned_station_id === stationId);
  };

  // Get part-time employees assigned to a specific station for the current date/shift
  const getStationPartTime = (stationId) => {
    return partTimeAssignments.filter(pt => pt.assigned_station_id === stationId);
  };

  const getStationPersonnel = (stationId) => {
    // Get regular personnel for this station and shift
    const regularPersonnel = personnel.filter(p => p.station_id === stationId && p.shift === currentShift);
    
    // Get volunteers assigned to this station for this date/shift
    const volunteers = getStationVolunteers(stationId).map(v => ({
      id: v.personnel_id,
      name: v.volunteer_name,
      rank: 'Volunteer',
      isVolunteer: true,
      phone: v.volunteer_phone || v.phone_number
    }));
    
    // Fill-ins: moved-out people leave their home list, moved-in people join the receiving station
    const movedOut = new Set(fillIns.filter(f => f.from_station_id === stationId).map(f => f.personnel_id));
    // Approved shift trades: the member who is off stays rostered (tagged); the one covering is added like OT / volunteers
    const regularPersonnelHere = markTradedOff(regularPersonnel.filter(p => !movedOut.has(p.id)), dayTrades, stationId);
    const tradePersonnel = dayTrades
      .filter(t => t.station_id === stationId && !regularPersonnelHere.some(p => p.id === t.working_personnel_id))
      .map(t => {
        const p = personnel.find(x => x.id === t.working_personnel_id) || overtimePersonnelMap[t.working_personnel_id];
        return { id: t.working_personnel_id, name: p?.name || t.working_name, rank: p?.rank || t.working_rank || '', isTrade: true, tradeFor: offLabel(t), homeShift: p?.shift || t.working_home_shift, phone: p?.phone || '' };
      });
    const fillInPersonnel = fillIns
      .filter(f => f.to_station_id === stationId)
      .map(f => {
        const p = personnel.find(x => x.id === f.personnel_id) || overtimePersonnelMap[f.personnel_id];
        const fromSt = stations.find(st => st.id === f.from_station_id);
        return { id: f.personnel_id, name: p?.name || f.personnel_name, rank: p?.rank || '', isFillIn: true, fillIn: f, fillInId: f.id, fromStationNumber: fromSt?.station_number || '?', phone: p?.phone || '' };
      });
    
    // Get personnel assigned overtime at this station on this date (any home shift)
    const overtimePersonnel = overtimeAssignments
      .filter(o => o.station_id === stationId && !regularPersonnel.some(p => p.id === o.personnel_id))
      .map(o => {
        const p = personnel.find(x => x.id === o.personnel_id) || overtimePersonnelMap[o.personnel_id];
        return {
          id: o.personnel_id,
          name: p?.name || 'Unknown',
          rank: p?.rank || '',
          isOvertime: true,
          overtimeHours: o.hours,
          homeShift: p?.shift,
          phone: p?.phone || o.phone_number || ''
        };
      });
    
    // Get part-time employees assigned to this station for this date/shift
    const partTimeEmployees = getStationPartTime(stationId).map(pt => ({
      id: `pt-${pt.id}`,  // Prefix to distinguish from regular personnel
      name: pt.pt_employee_name || pt.employee_name,
      rank: pt.pt_employee_rank || 'Part-Time',
      isPartTime: true,
      phone: pt.pt_employee_phone || '',
      employee_number: pt.pt_employee_number || pt.employee_number
    }));
    
    // Combine all lists
    return sortByRank([...regularPersonnelHere, ...fillInPersonnel, ...tradePersonnel, ...overtimePersonnel, ...volunteers, ...partTimeEmployees]);
  };

  const findPerson = (pid) => personnel.find(p => p.id === pid) || (selectedStation ? getStationPersonnel(selectedStation).find(p => p.id === pid) : null);

  const handlePersonnelToggle = (personId, isChecked) => {
    if (isChecked) {
      const blocked = fireApparatusBlock(findPerson(personId), selectedApparatus);
      if (blocked) { toast.error('Not qualified for fire apparatus', { description: blocked }); return; }
      setAssignedPersonnel([...assignedPersonnel, personId]);
      // Auto-assign next available position
      const usedPositions = Object.values(positionAssignments);
      const nextPosition = RIDING_POSITIONS.find(p => !usedPositions.includes(p)) || 'A';
      setPositionAssignments({...positionAssignments, [personId]: nextPosition});
    } else {
      setAssignedPersonnel(assignedPersonnel.filter(id => id !== personId));
      const newPositions = {...positionAssignments};
      delete newPositions[personId];
      setPositionAssignments(newPositions);
    }
  };

  const handlePositionChange = (personId, position) => {
    setPositionAssignments({...positionAssignments, [personId]: position});
    const issue = seatIssue(findPerson(personId), position, selectedApparatus);
    if (issue) toast.warning(`${findPerson(personId)?.name}: ${issue}`);
  };

  const getPersonnelWithPosition = (assignment) => {
    const positions = assignment.position_assignments || {};
    return (assignment.personnel_ids || []).map(pid => ({
      id: pid,
      name: getPersonnelName(pid, assignment),
      position: positions[pid] || '-'
    })).sort((a, b) => {
      const posOrder = {'A': 1, 'B': 2, 'C': 3, 'D': 4, '-': 5};
      return (posOrder[a.position] || 5) - (posOrder[b.position] || 5);
    });
  };

  return (
    <div className="min-h-screen bg-background" data-testid="apparatus-page">
      {notifyDialog}
      <DutyTimeDialog api={api} duty={duty} target={dutyTarget} onClose={() => setDutyTarget(null)} />
      <Navbar />
      
      <main className="container mx-auto px-4 py-6">
        {cameFrom && (
          <Button variant="outline" size="sm" className="mb-3" onClick={() => navigate(cameFrom.path)} data-testid="apparatus-back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to {cameFrom.label}
          </Button>
        )}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold flex items-center gap-3">
              Apparatus Assignments
              <div className="flex items-center gap-1">
                <Button 
                  variant="outline" 
                  size="icon" 
                  onClick={() => navigateDate(-1)}
                  className="h-8 w-8"
                  data-testid="prev-date"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button 
                  variant="outline" 
                  size="icon" 
                  onClick={() => navigateDate(1)}
                  className="h-8 w-8"
                  data-testid="next-date"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-1">
              <p className="text-muted-foreground w-full sm:w-auto">
                {formatDisplayDateWithDay(selectedDate)}
              </p>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-36 h-7 text-xs"
                data-testid="date-picker"
              />
              <Button 
                variant={isToday ? 'ghost' : 'destructive'}
                size="sm" 
                onClick={goToToday}
                disabled={isToday}
                className="h-7 text-xs"
                title={isToday ? 'Already viewing today' : "Return to today's date"}
                data-testid="today-btn"
              >
                Today
              </Button>
              <Badge className={`h-7 text-xs font-semibold border whitespace-nowrap ${shiftBadgeClass}`} data-testid="tour-day-badge">
                {currentShift} Shift · Day {currentShiftDay} of {currentTourLength}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1" data-testid="carry-over-hint">
              {currentTourLength === 1
                ? (carryOver24 ? "Riding assignments made today carry over to this shift's next duty day automatically." : 'Single-day shift — riding assignments are set per day.')
                : currentShiftDay < currentTourLength
                  ? `Riding assignments made today carry over to Day ${currentShiftDay + 1} of this tour automatically.`
                  : `Showing Day ${currentShiftDay - 1} assignments carried over — edits here stay on Day ${currentShiftDay} only.`}
              {' '}Members on approved leave or a trade drop off the rig and the seat is flagged “Needs fill” until an officer seats someone or marks staffing OK.
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <BattalionSelector />
            {canEdit && (
              <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
                <DialogTrigger asChild>
                  <Button className="w-full sm:w-auto" data-testid="add-assignment-btn">
                    <Plus className="h-4 w-4 mr-2" /> Add Assignment
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle className="font-heading uppercase">New Apparatus Assignment</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Station</Label>
                      <Select value={selectedStation} onValueChange={setSelectedStation}>
                        <SelectTrigger data-testid="station-select">
                          <SelectValue placeholder="Select Station" />
                        </SelectTrigger>
                        <SelectContent>
                          {editableStations.map(station => (
                            <SelectItem key={station.id} value={station.id}>
                              Station {station.station_number}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label>Apparatus</Label>
                      <Select 
                        value={selectedApparatus} 
                        onValueChange={setSelectedApparatus}
                        disabled={!selectedStation}
                      >
                        <SelectTrigger data-testid="apparatus-select">
                          <SelectValue placeholder="Select Apparatus" />
                        </SelectTrigger>
                        <SelectContent>
                          {getStationApparatus(selectedStation).map(app => (
                            <SelectItem key={app} value={app}>{app}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Assigned Personnel & Riding Position</Label>
                      <div className="max-h-48 overflow-y-auto border rounded-md p-2 space-y-1">
                        {selectedStation && getStationPersonnel(selectedStation).map(person => (
                          <div 
                            key={person.id} 
                            className={`flex items-center gap-2 p-1 hover:bg-muted rounded ${
                              person.isVolunteer ? 'bg-green-500/10 border-l-2 border-green-500' : 
                              person.isPartTime ? 'bg-purple-500/10 border-l-2 border-purple-500' : 
                              person.isOvertime ? 'bg-yellow-500/10 border-l-2 border-yellow-500' : person.isTrade ? 'bg-sky-500/10 border-l-2 border-sky-500' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={assignedPersonnel.includes(person.id)}
                              onChange={(e) => handlePersonnelToggle(person.id, e.target.checked)}
                              disabled={person.isTradedOff}
                              title={person.isTradedOff ? 'Off today — shift trade' : ''}
                              className="rounded"
                              data-testid={`new-checkbox-${person.id}`}
                            />
                            <span className={`text-sm flex-1 ${
                              person.isVolunteer ? 'text-green-600 dark:text-green-400' : 
                              person.isPartTime ? 'text-purple-600 dark:text-purple-400' : 
                              person.isOvertime ? 'text-yellow-600 dark:text-yellow-400' : person.isTrade ? 'text-sky-600 dark:text-sky-300' : ''
                            }`}>
                              {person.isVolunteer ? `Vol. ${person.name}` : 
                               person.isPartTime ? `PT ${person.name}` : 
                               person.isOvertime ? `OT ${person.rank} ${person.name}` : person.isTrade ? `Trade ${person.rank} ${person.name} (for ${person.tradeFor})` : person.isTradedOff ? `${person.rank} ${person.name} — off, trade (${person.coveredBy} covering)` : `${person.rank} ${person.name}`}
                            </span>
                            {assignedPersonnel.includes(person.id) && <SeatFlag person={person} code={positionAssignments[person.id]} apparatusName={selectedApparatus} testId={`seat-flag-dialog-${person.id}`} />}
                            {assignedPersonnel.includes(person.id) && (
                              <Select 
                                value={positionAssignments[person.id] || ''} 
                                onValueChange={(val) => handlePositionChange(person.id, val)}
                              >
                                <SelectTrigger className="w-32 h-7 text-xs">
                                  <SelectValue placeholder="Pos" />
                                </SelectTrigger>
                                <SelectContent>
                                  {RIDING_POSITIONS.map(pos => (
                                    <SelectItem key={pos} value={pos}>{posLabel(pos)}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        ))}
                        {selectedStation && getStationPersonnel(selectedStation).length === 0 && (
                          <p className="text-sm text-muted-foreground p-2">No personnel, volunteers, or part-time on this shift</p>
                        )}
                      </div>
                    </div>

                    <Button onClick={handleAddAssignment} disabled={loading} className="w-full" data-testid="save-assignment-btn">
                      <Save className="h-4 w-4 mr-2" /> Save Assignment
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>

        {/* Assignments Table */}
        <Card data-testid="assignments-card">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="font-heading uppercase">Current Assignments - {currentShift} Shift</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input value={tableQuery} onChange={(e) => setTableQuery(e.target.value)} placeholder="Filter stations…" className="h-8 w-44 pl-7 text-xs" data-testid="assignments-search" />
                </div>
                <Button variant={tableBelowOnly ? 'destructive' : 'outline'} size="sm" className="h-8 text-xs" onClick={() => setTableBelowOnly(v => !v)} data-testid="assignments-below-min-toggle">
                  <AlertTriangle className="h-3.5 w-3.5 mr-1" /> Below min
                </Button>
                <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setTableCollapsed(tableCollapsed.size ? new Set() : new Set(stations.map(s => s.id)))} data-testid="assignments-toggle-all">
                  {tableCollapsed.size ? 'Expand all' : 'Collapse all'}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Station</TableHead>
                  <TableHead>Apparatus</TableHead>
                  <TableHead>Assigned Personnel</TableHead>
                  {canEdit && <TableHead className="w-24">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {stations.filter(station => {
                  const crew = getStationPersonnel(station.id).filter(p => !p.isTradedOff);
                  const below = station.minimum_staffing && crew.length < station.minimum_staffing;
                  const q = tableQuery.trim().toLowerCase();
                  const hit = !q || String(station.station_number).includes(q) || (station.name || '').toLowerCase().includes(q) || crew.some(p => `${p.rank} ${p.name}`.toLowerCase().includes(q));
                  return (!tableBelowOnly || below) && hit;
                }).map(station => {
                  const stationAssignments = assignments.filter(a => a.station_id === station.id);
                  const stationApparatus = station.apparatus || [];
                  const crew = getStationPersonnel(station.id).filter(p => !p.isTradedOff);
                  const below = station.minimum_staffing && crew.length < station.minimum_staffing;
                  const assignedCount = new Set(stationAssignments.flatMap(a => a.personnel_ids || [])).size;
                  const openSeatCount = stationAssignments.reduce((n, a) => n + (a.open_seats || []).length, 0);
                  const collapsed = tableCollapsed.has(station.id) && !tableQuery.trim();
                  
                  // Create a map of apparatus to their assignments
                  const apparatusAssignmentMap = {};
                  stationAssignments.forEach(a => {
                    apparatusAssignmentMap[a.apparatus_name] = a;
                  });
                  
                  const headerRow = (
                    <TableRow key={`${station.id}-hdr`} className="bg-muted/30 hover:bg-muted/40 cursor-pointer" onClick={() => setTableCollapsed(prev => { const n = new Set(prev); n.has(station.id) ? n.delete(station.id) : n.add(station.id); return n; })} data-testid={`assignment-station-${station.id}`}>
                      <TableCell colSpan={canEdit ? 4 : 3} className="py-2">
                        <div className="flex items-center gap-2 text-sm">
                          {collapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                          <span className={`h-2 w-2 rounded-full ${below ? 'bg-red-500' : crew.length ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                          <span className="font-semibold">Station {station.station_number}</span>
                          <span className="text-xs text-muted-foreground">{stationApparatus.length} apparatus · {assignedCount}/{crew.length} seated</span>
                          {openSeatCount > 0 && (
                            <Badge className="text-[10px] bg-amber-500 text-white border-amber-500 hover:bg-amber-500" data-testid={`station-open-seats-${station.id}`}>
                              {openSeatCount} seat{openSeatCount > 1 ? 's' : ''} to fill
                            </Badge>
                          )}
                          <Badge variant="outline" className={`ml-auto text-xs ${below ? 'border-red-500 text-red-500' : ''}`}>{crew.length} / {station.minimum_staffing || '—'}</Badge>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                  if (collapsed) return headerRow;
                  
                  // Show all apparatus from the station configuration
                  return [headerRow, ...stationApparatus.map((app, idx) => {
                    const assignment = apparatusAssignmentMap[app];
                    
                    return (
                      <TableRow key={`${station.id}-${app}`} data-testid={`assignment-row-${station.id}-${idx}`}>
                        <TableCell className="text-xs text-muted-foreground pl-8">{idx === 0 ? '' : ''}</TableCell>
                        <TableCell>{app}</TableCell>
                        <TableCell>
                          {assignment && ((assignment.personnel_ids || []).length > 0 || (assignment.open_seats || []).length > 0) ? (
                            <div className="flex flex-wrap gap-1">
                              {getPersonnelWithPosition(assignment).map(p => {
                                const isVol = p.name.startsWith('Vol.');
                                const isPT = p.name.startsWith('PT ');
                                const isFill = p.name.startsWith('Fill-In ');
                                const trail = movements.filter(m => m.personnel_id === p.id);
                                return (
                                  <span 
                                    key={p.id} 
                                    className={`text-xs px-2 py-1 rounded flex items-center gap-1 ${
                                      isVol ? 'bg-green-500/20 text-green-600 dark:text-green-400' : 
                                      isPT ? 'bg-purple-500/20 text-purple-600 dark:text-purple-400' :
                                      isFill ? 'bg-teal-500/20 text-teal-700 dark:text-teal-300' : 'bg-muted'
                                    }`}
                                    data-testid={`riding-position-${assignment.id}-${p.id}`}
                                  >
                                    <span className="flex flex-col gap-1">
                                    <span className="flex items-center gap-1">
                                    <span className="font-semibold text-primary">{posLabel(p.position)}</span>
                                    <span>{p.name}</span>
                                    <SeatFlag person={personnel.find(x => x.id === p.id)} code={p.position} apparatusName={assignment.apparatus_name} testId={`seat-flag-${assignment.id}-${p.id}`} />
                                    {trail.length > 0 && <MovementHistory movements={trail} stations={stations} homeStationId={personnel.find(x => x.id === p.id)?.station_id} personnelId={`pos-${p.id}`} compact date={selectedDate} chainId={fillIns.find(f => f.personnel_id === p.id)?.chain_id} />}
                                    </span>
                                    <DutyTimeLine duty={duty} pid={p.id} stationId={station.id} canEdit={canEditStation(station.id)}
                                      onOpen={() => setDutyTarget({ pid: p.id, stationId: station.id, name: p.name })} testId={`duty-${assignment.id}-${p.id}`} />
                                    </span>
                                  </span>
                                );
                              })}
                              {(assignment.open_seats || []).map(seat => (
                                <OpenSeatChip key={`open-${seat.personnel_id}`} assignment={assignment} seat={seat} canEdit={canEditStation(station.id)} onSeatCovering={seatCovering} onClear={clearOpenSeat} />
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground italic">Not assigned</span>
                          )}
                        </TableCell>
                        {canEdit && (
                          <TableCell>
                            {canEditStation(station.id) && (
                            <div className="flex gap-1">
                              <Button 
                                variant="ghost" 
                                size="sm"
                                onClick={() => handleOpenEdit(assignment || null, station.id, app)}
                                title={assignment ? "Edit Assignment" : "Assign Personnel"}
                                data-testid={`edit-assignment-${station.id}-${app}`}
                              >
                                <Edit2 className="h-4 w-4" />
                              </Button>
                              {assignment && (
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="text-red-500"
                                  onClick={() => handleDeleteAssignment(assignment)}
                                  title="Remove Assignment"
                                  data-testid={`delete-assignment-${assignment.id}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })];
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>



        {/* Edit Assignment Dialog */}
        <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="font-heading uppercase">Edit Apparatus Assignment</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="p-3 bg-muted rounded-lg">
                <p className="text-sm font-medium">
                  {stations.find(s => s.id === selectedStation)?.station_number 
                    ? `Station ${stations.find(s => s.id === selectedStation)?.station_number}` 
                    : 'Station'}
                </p>
                <p className="text-xs text-muted-foreground">{selectedApparatus}</p>
              </div>

              <div className="space-y-2">
                <Label>Assigned Personnel & Riding Position</Label>
                <div className="max-h-64 overflow-y-auto border rounded-md p-2 space-y-1">
                  {selectedStation && getStationPersonnel(selectedStation).map(person => (
                    <div 
                      key={person.id} 
                      className={`flex items-center gap-2 p-2 hover:bg-muted rounded ${
                        person.isVolunteer ? 'bg-green-500/10 border-l-2 border-green-500' : 
                        person.isPartTime ? 'bg-purple-500/10 border-l-2 border-purple-500' : 
                        person.isOvertime ? 'bg-yellow-500/10 border-l-2 border-yellow-500' : person.isTrade ? 'bg-sky-500/10 border-l-2 border-sky-500' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={assignedPersonnel.includes(person.id)}
                        onChange={(e) => handlePersonnelToggle(person.id, e.target.checked)}
                        disabled={person.isTradedOff}
                        title={person.isTradedOff ? 'Off today — shift trade' : ''}
                        className="rounded"
                        data-testid={`checkbox-${person.id}`}
                      />
                      <span className={`text-sm flex-1 ${
                        person.isVolunteer ? 'text-green-600 dark:text-green-400' : 
                        person.isPartTime ? 'text-purple-600 dark:text-purple-400' : 
                        person.isOvertime ? 'text-yellow-600 dark:text-yellow-400' : person.isTrade ? 'text-sky-600 dark:text-sky-300' : ''
                      }`}>
                        {person.isVolunteer ? `Vol. ${person.name}` : 
                         person.isPartTime ? `PT ${person.name}` : 
                         person.isOvertime ? `OT ${person.rank} ${person.name}` : person.isTrade ? `Trade ${person.rank} ${person.name} (for ${person.tradeFor})` : person.isTradedOff ? `${person.rank} ${person.name} — off, trade (${person.coveredBy} covering)` : `${person.rank} ${person.name}`}
                      </span>
                      {assignedPersonnel.includes(person.id) && <SeatFlag person={person} code={positionAssignments[person.id]} apparatusName={selectedApparatus} testId={`seat-flag-dialog-${person.id}`} />}
                      {assignedPersonnel.includes(person.id) && (
                        <Select 
                          value={positionAssignments[person.id] || ''} 
                          onValueChange={(val) => handlePositionChange(person.id, val)}
                        >
                          <SelectTrigger className="w-32 h-7 text-xs" data-testid={`position-select-${person.id}`}>
                            <SelectValue placeholder="Pos" />
                          </SelectTrigger>
                          <SelectContent>
                            {RIDING_POSITIONS.map(pos => (
                              <SelectItem key={pos} value={pos}>{posLabel(pos)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  ))}
                  {selectedStation && getStationPersonnel(selectedStation).length === 0 && (
                    <p className="text-sm text-muted-foreground p-2">No personnel, volunteers, or part-time on this shift</p>
                  )}
                </div>
              </div>

              <Button onClick={handleEditAssignment} disabled={loading} className="w-full" data-testid="save-edit-assignment-btn">
                <Save className="h-4 w-4 mr-2" /> Save Assignment
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Remove Personnel Dialog */}
        <Dialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="font-heading uppercase flex items-center gap-2">
                <UserMinus className="h-5 w-5 text-red-500" />
                Remove Personnel
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {removeAssignment && (
                <>
                  <div className="p-3 bg-muted rounded-lg">
                    <p className="text-sm font-medium">
                      {stations.find(s => s.id === removeAssignment.station_id)?.station_number 
                        ? `Station ${stations.find(s => s.id === removeAssignment.station_id)?.station_number}` 
                        : 'Station'}
                    </p>
                    <p className="text-xs text-muted-foreground">{removeAssignment.apparatus_name}</p>
                  </div>

                  <div className="space-y-2">
                    <Label>Select which riding position to remove:</Label>
                    <div className="border rounded-md p-2 space-y-1">
                      {getPersonnelWithPosition(removeAssignment).map(p => {
                        const isVol = p.name.startsWith('Vol.');
                        return (
                          <div 
                            key={p.id}
                            onClick={() => setSelectedRemovePersonnel(p.id)}
                            className={`flex items-center gap-3 p-3 rounded cursor-pointer transition-colors ${
                              selectedRemovePersonnel === p.id 
                                ? 'bg-red-500/20 border border-red-500' 
                                : 'hover:bg-muted border border-transparent'
                            } ${isVol ? 'border-l-2 border-l-green-500' : ''}`}
                            data-testid={`remove-option-${p.id}`}
                          >
                            <input
                              type="radio"
                              name="removePersonnel"
                              checked={selectedRemovePersonnel === p.id}
                              onChange={() => setSelectedRemovePersonnel(p.id)}
                              className="accent-red-500"
                            />
                            <span className={`font-semibold text-primary min-w-[24px]`}>
                              {posLabel(p.position)}
                            </span>
                            <span className={`flex-1 ${isVol ? 'text-green-600 dark:text-green-400' : ''}`}>
                              {p.name}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-2">
                    <Button 
                      onClick={handleRemoveSinglePersonnel} 
                      disabled={loading || !selectedRemovePersonnel} 
                      className="flex-1 bg-red-600 hover:bg-red-700"
                      data-testid="confirm-remove-single-btn"
                    >
                      <UserMinus className="h-4 w-4 mr-2" /> Remove Selected
                    </Button>
                  </div>

                  <div className="border-t pt-3">
                    <Button 
                      variant="outline"
                      onClick={handleRemoveAllPersonnel} 
                      disabled={loading} 
                      className="w-full text-red-500 border-red-500 hover:bg-red-500/10"
                      data-testid="remove-all-btn"
                    >
                      <Trash2 className="h-4 w-4 mr-2" /> Remove All Personnel
                    </Button>
                  </div>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
};
