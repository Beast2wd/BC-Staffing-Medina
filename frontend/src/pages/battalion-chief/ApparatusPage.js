import { useEffect, useState } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { FillInDialog } from '../../components/fillin/FillInDialog';
import { StationCrewBoard } from '../../components/fillin/StationCrewBoard';
import { FillInMoveDialog } from '../../components/fillin/FillInMoveDialog';
import { MovementHistory } from '../../components/fillin/MovementHistory';
import { FillInQuickConfirm } from '../../components/fillin/FillInQuickConfirm';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { BattalionSelector } from '../../components/dashboard/BattalionSelector';
import { toast } from 'sonner';
import { Plus, Edit2, Trash2, Save, X, ChevronLeft, ChevronRight, ChevronDown, UserMinus, Search, AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { formatDisplayDate, formatDisplayDateWithDay } from '../../utils/dateUtils';

export const ApparatusPage = () => {
  const { api, canEdit } = useAuth();
  const { stations, personnel, fetchAllData, selectedDate, setSelectedDate, selectedBattalion, currentShift, currentShiftDay, goToToday, isToday } = useStaffing();
  const shiftBadgeClass = { A: 'bg-red-500 text-white border-red-500', B: 'bg-green-500 text-white border-green-500', C: 'bg-blue-500 text-white border-blue-500' }[currentShift] || '';
  const [assignments, setAssignments] = useState([]);
  const [volunteerAssignments, setVolunteerAssignments] = useState([]);
  const [overtimeAssignments, setOvertimeAssignments] = useState([]);
  const [fillIns, setFillIns] = useState([]);
  const [fillInDialog, setFillInDialog] = useState({ open: false, preset: null });
  const [movements, setMovements] = useState([]);
  const [moveDialog, setMoveDialog] = useState({ open: false, move: null });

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

  const [quickConfirm, setQuickConfirm] = useState({ open: false, quick: null });
  const [tableQuery, setTableQuery] = useState('');
  const [tableBelowOnly, setTableBelowOnly] = useState(false);
  const [tableCollapsed, setTableCollapsed] = useState(new Set());
  useEffect(() => { setTableCollapsed(stations.length > 12 ? new Set(stations.map(s => s.id)) : new Set()); }, [stations.length]);
  const staLabel = (id) => { const s = stations.find(x => x.id === id); return s ? `Station ${s.station_number}` : 'home station'; };
  const sameBattalion = (a, b) => { const sa = stations.find(x => x.id === a), sb = stations.find(x => x.id === b); return !sa || !sb || sa.battalion_id === sb.battalion_id; };

  // Drop with a known destination → one-tap confirm; arrow menu (no destination yet) → full dialog
  const openMove = (personnelId, fromStationId, toStationId) => {
    if (!toStationId) { setFillInDialog({ open: true, preset: { personnelId, fromStationId, toStationId, date: selectedDate } }); return; }
    const p = personnel.find(x => x.id === personnelId);
    setQuickConfirm({ open: true, quick: { mode: 'fillin', personnelId, fromStationId, toStationId, date: selectedDate, name: p ? `${p.rank} ${p.name}` : 'personnel', fromLabel: staLabel(fromStationId), toLabel: staLabel(toStationId), inBattalion: sameBattalion(fromStationId, toStationId) } });
  };
  const openReturn = (fillIn) => setMoveDialog({ open: true, move: { mode: 'return', fillIn, date: selectedDate } });
  const openReroute = (fillIn, toStationId) => {
    if (!toStationId) { setMoveDialog({ open: true, move: { mode: 'reroute', fillIn, toStationId, date: selectedDate } }); return; }
    setQuickConfirm({ open: true, quick: { mode: 'reroute', fillIn, toStationId, date: selectedDate, name: fillIn.personnel_name, fromLabel: staLabel(fillIn.to_station_id), toLabel: staLabel(toStationId), inBattalion: sameBattalion(fillIn.from_station_id, toStationId) } });
  };
  const openDetails = (quick) => {
    if (quick.mode === 'reroute') setMoveDialog({ open: true, move: { mode: 'reroute', fillIn: quick.fillIn, toStationId: quick.toStationId, date: selectedDate } });
    else setFillInDialog({ open: true, preset: { personnelId: quick.personnelId, fromStationId: quick.fromStationId, toStationId: quick.toStationId, date: selectedDate } });
  };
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
    
    setLoading(true);
    try {
      if (editingAssignment?.id) {
        // Update existing assignment
        await api.put(`/apparatus-assignments/${editingAssignment.id}`, {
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
        await api.put(`/apparatus-assignments/${removeAssignment.id}`, {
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
    const regularPersonnelHere = regularPersonnel.filter(p => !movedOut.has(p.id));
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
    return [...regularPersonnelHere, ...fillInPersonnel, ...overtimePersonnel, ...volunteers, ...partTimeEmployees];
  };

  const handlePersonnelToggle = (personId, isChecked) => {
    if (isChecked) {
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
      <Navbar />
      
      <main className="container mx-auto px-4 py-6">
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
                {currentShift} Shift · Day {currentShiftDay} of tour
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1" data-testid="carry-over-hint">
              {currentShiftDay === 1
                ? 'Riding assignments made today carry over to Day 2 of this tour automatically.'
                : 'Showing Day 1 assignments carried over — move personnel as needed; edits here stay on Day 2 only.'}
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
                          {stations.map(station => (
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
                              person.isOvertime ? 'bg-yellow-500/10 border-l-2 border-yellow-500' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={assignedPersonnel.includes(person.id)}
                              onChange={(e) => handlePersonnelToggle(person.id, e.target.checked)}
                              className="rounded"
                            />
                            <span className={`text-sm flex-1 ${
                              person.isVolunteer ? 'text-green-600 dark:text-green-400' : 
                              person.isPartTime ? 'text-purple-600 dark:text-purple-400' : 
                              person.isOvertime ? 'text-yellow-600 dark:text-yellow-400' : ''
                            }`}>
                              {person.isVolunteer ? `Vol. ${person.name}` : 
                               person.isPartTime ? `PT ${person.name}` : 
                               person.isOvertime ? `OT ${person.rank} ${person.name}` : `${person.rank} ${person.name}`}
                            </span>
                            {assignedPersonnel.includes(person.id) && (
                              <Select 
                                value={positionAssignments[person.id] || ''} 
                                onValueChange={(val) => handlePositionChange(person.id, val)}
                              >
                                <SelectTrigger className="w-20 h-7 text-xs">
                                  <SelectValue placeholder="Pos" />
                                </SelectTrigger>
                                <SelectContent>
                                  {RIDING_POSITIONS.map(pos => (
                                    <SelectItem key={pos} value={pos}>Position {pos}</SelectItem>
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
                  const crew = getStationPersonnel(station.id);
                  const below = station.minimum_staffing && crew.length < station.minimum_staffing;
                  const q = tableQuery.trim().toLowerCase();
                  const hit = !q || String(station.station_number).includes(q) || (station.name || '').toLowerCase().includes(q) || crew.some(p => `${p.rank} ${p.name}`.toLowerCase().includes(q));
                  return (!tableBelowOnly || below) && hit;
                }).map(station => {
                  const stationAssignments = assignments.filter(a => a.station_id === station.id);
                  const stationApparatus = station.apparatus || [];
                  const crew = getStationPersonnel(station.id);
                  const below = station.minimum_staffing && crew.length < station.minimum_staffing;
                  const assignedCount = new Set(stationAssignments.flatMap(a => a.personnel_ids || [])).size;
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
                          {assignment && assignment.personnel_ids && assignment.personnel_ids.length > 0 ? (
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
                                    <span className="font-semibold text-primary">{p.position}</span>
                                    <span>{p.name}</span>
                                    {trail.length > 0 && <MovementHistory movements={trail} stations={stations} homeStationId={personnel.find(x => x.id === p.id)?.station_id} personnelId={`pos-${p.id}`} compact date={selectedDate} chainId={fillIns.find(f => f.personnel_id === p.id)?.chain_id} />}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-muted-foreground italic">Not assigned</span>
                          )}
                        </TableCell>
                        {canEdit && (
                          <TableCell>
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


        <StationCrewBoard
          stations={stations}
          getStationPersonnel={getStationPersonnel}
          canEdit={canEdit}
          onMove={openMove}
          onReturn={openReturn}
          onReroute={openReroute}
          fillIns={fillIns}
          movements={movements}
          date={selectedDate}
        />

        <FillInQuickConfirm
          open={quickConfirm.open}
          onOpenChange={(open) => setQuickConfirm(prev => ({ ...prev, open }))}
          quick={quickConfirm.quick}
          onSaved={() => { fetchFillIns(); fetchAssignments(); }}
          onDetails={openDetails}
        />

        <FillInMoveDialog
          open={moveDialog.open}
          onOpenChange={(open) => setMoveDialog(prev => ({ ...prev, open }))}
          move={moveDialog.move}
          onSaved={() => { fetchFillIns(); fetchAssignments(); }}
        />

        <FillInDialog
          open={fillInDialog.open}
          onOpenChange={(open) => setFillInDialog(prev => ({ ...prev, open }))}
          preset={fillInDialog.preset}
          onSaved={() => { fetchFillIns(); fetchAssignments(); }}
        />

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
                        person.isOvertime ? 'bg-yellow-500/10 border-l-2 border-yellow-500' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={assignedPersonnel.includes(person.id)}
                        onChange={(e) => handlePersonnelToggle(person.id, e.target.checked)}
                        className="rounded"
                        data-testid={`checkbox-${person.id}`}
                      />
                      <span className={`text-sm flex-1 ${
                        person.isVolunteer ? 'text-green-600 dark:text-green-400' : 
                        person.isPartTime ? 'text-purple-600 dark:text-purple-400' : 
                        person.isOvertime ? 'text-yellow-600 dark:text-yellow-400' : ''
                      }`}>
                        {person.isVolunteer ? `Vol. ${person.name}` : 
                         person.isPartTime ? `PT ${person.name}` : 
                         person.isOvertime ? `OT ${person.rank} ${person.name}` : `${person.rank} ${person.name}`}
                      </span>
                      {assignedPersonnel.includes(person.id) && (
                        <Select 
                          value={positionAssignments[person.id] || ''} 
                          onValueChange={(val) => handlePositionChange(person.id, val)}
                        >
                          <SelectTrigger className="w-20 h-7 text-xs" data-testid={`position-select-${person.id}`}>
                            <SelectValue placeholder="Pos" />
                          </SelectTrigger>
                          <SelectContent>
                            {RIDING_POSITIONS.map(pos => (
                              <SelectItem key={pos} value={pos}>Position {pos}</SelectItem>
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
                              {p.position}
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
