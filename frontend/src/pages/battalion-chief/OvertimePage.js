import { useEffect, useState, useCallback } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { ShiftFolderTabs, ResultsPager, usePageSize, TabSearch, matchName, tabColor } from '../../components/ui/shift-folder-tabs';
import { useTimezone } from '../../context/TimezoneContext';
import { RecordCard, DesktopOnly, PhoneOnly } from '../../components/ui/record-card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { useOvertimeUpdates } from '../../contexts/WebSocketContext';
import { BattalionSelector } from '../../components/dashboard/BattalionSelector';
import { toast } from 'sonner';
import { Plus, Save, ChevronLeft, ChevronRight, Phone, Trash2, Clock, Send, Mail, MessageSquare, Users, User, Shield, Stethoscope, X, Search, Wifi, WifiOff } from 'lucide-react';
import { OvertimeIcon } from '../../components/icons/OvertimeIcon';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { Checkbox } from '../../components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { Calendar } from '../../components/ui/calendar';
import { formatDisplayDate, formatDisplayDateWithDay } from '../../utils/dateUtils';
import { shiftSoftClass } from '../../utils/shiftSchedule';

export const OvertimePage = () => {
  const { api, canEdit } = useAuth();
  const { personnel, stations, fetchAllData, selectedDate, setSelectedDate, selectedBattalion, currentShift, fetchStaffingRecords, staffingRecords, goToToday, isToday } = useStaffing();
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [overtimeRecords, setOvertimeRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [backfillPrompt, setBackfillPrompt] = useState(null);
  const [showBroadcastDialog, setShowBroadcastDialog] = useState(false);
  const { shifts: shiftKeys } = useTimezone();
  const [otTab, setOtTab] = useState('all');
  const [otSearch, setOtSearch] = useState('');
  const [otPage, setOtPage] = useState(1);
  const [otSize, setOtSize] = usePageSize('overtime-list');
  const [broadcastData, setBroadcastData] = useState({
    targetType: 'all', // 'all', 'rank', 'paramedic', 'individual'
    selectedRanks: [],
    selectedIndividuals: [],
    sendSMS: true,
    sendEmail: true,
    subject: 'Overtime Opportunity Available',
    message: ''
  });
  const [allUsers, setAllUsers] = useState([]);
  const [partTimeEmployees, setPartTimeEmployees] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [personnelSearchTerm, setPersonnelSearchTerm] = useState('');
  const [formData, setFormData] = useState({
    personnel_id: '',
    date: selectedDate,
    hours: 24,
    station_id: '',
    status: 'available',
    notes: '',
    phone_number: '',
    shift_type: '24'
  });

  useEffect(() => {
    fetchAllData();
    fetchAllPersonnelData();
  }, [selectedBattalion]);

  useEffect(() => {
    setFormData(prev => ({ ...prev, date: selectedDate }));
    fetchOvertimeRecords();
  }, [selectedDate]);

  // Handle real-time updates
  const handleRealtimeUpdate = useCallback(() => {
    fetchOvertimeRecords();
  }, [selectedDate, selectedBattalion]);

  // Subscribe to overtime updates for the current date
  const { isConnected } = useOvertimeUpdates(selectedDate, handleRealtimeUpdate);

  const fetchAllPersonnelData = async () => {
    try {
      // Fetch from all three sources
      const [usersRes, ptRes, volRes] = await Promise.all([
        api.get('/users'),
        api.get('/part-time-employees'),
        api.get('/volunteers')
      ]);
      
      // Filter active users
      setAllUsers(usersRes.data.filter(u => u.is_active));
      setPartTimeEmployees(ptRes.data.filter(pt => pt.is_active !== false));
      setVolunteers(volRes.data.filter(v => v.is_active !== false));
    } catch (error) {
      console.error('Error fetching personnel data:', error);
    }
  };

  const fetchOvertimeRecords = async () => {
    try {
      const response = await api.get('/overtime', {
        params: { date: selectedDate, battalion_id: selectedBattalion }
      });
      setOvertimeRecords(response.data);
    } catch (error) {
      console.error('Error fetching overtime records:', error);
    }
  };

  const navigateDate = (direction) => {
    const current = new Date(selectedDate);
    current.setDate(current.getDate() + direction);
    setSelectedDate(current.toISOString().split('T')[0]);
  };

  const handleAddRecord = async () => {
    if (!formData.personnel_id || !formData.station_id) {
      toast.error('Please fill in all required fields');
      return;
    }
    
    setLoading(true);
    try {
      await api.post('/overtime', {
        ...formData,
        battalion_id: selectedBattalion
      });
      toast.success('Overtime record created');
      setShowAddDialog(false);
      fetchOvertimeRecords();
      setFormData({ personnel_id: '', date: selectedDate, hours: 24, station_id: '', status: 'available', notes: '', phone_number: '', shift_type: '24' });
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to create overtime record');
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveDuplicates = async () => {
    if (!window.confirm('Remove duplicate overtime submissions? For each person/day, the assigned record is kept (otherwise available, then declined).')) return;
    setLoading(true);
    try {
      const { data } = await api.post('/overtime/remove-duplicates');
      toast.success(data.removed ? `Removed ${data.removed} duplicate record(s)` : 'No duplicates found');
      fetchOvertimeRecords();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to remove duplicates');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async (recordId, newStatus) => {
    const record = overtimeRecords.find(r => r.id === recordId);
    if (!record) return;
    if (newStatus === 'assigned' && record.status !== 'assigned') {
      try {
        const { data } = await api.get('/deployments/active', { params: { date: record.date } });
        if (data.length > 0) {
          setBackfillPrompt({ record, deployments: data, selected: data.length === 1 ? data[0].id : 'none' });
          return;
        }
      } catch (error) {
        // fall through to a normal assignment if the lookup fails
      }
    }
    await applyStatusUpdate(record, newStatus);
  };

  const confirmBackfill = async () => {
    const { record, deployments, selected } = backfillPrompt;
    const dep = deployments.find(d => d.id === selected);
    const extra = dep
      ? { backfill_deployment_id: dep.id, backfill_deployment_type: dep.deployment_type, backfill_for_personnel_name: dep.personnel_name }
      : { backfill_deployment_id: null, backfill_deployment_type: null, backfill_for_personnel_name: null };
    setBackfillPrompt(null);
    await applyStatusUpdate(record, 'assigned', extra);
  };

  const applyStatusUpdate = async (record, newStatus, extra = {}) => {
    try {
      const recordId = record.id;
      
      // Update the overtime record
      await api.put(`/overtime/${recordId}`, {
        ...record,
        ...extra,
        status: newStatus
      });
      
      // Worksheet overtime cell is recounted server-side on every change
      toast.success('Status updated');
      fetchOvertimeRecords();
      fetchStaffingRecords();
      fetchAllData(); // Refresh personnel to get updated hours
    } catch (error) {
      toast.error('Failed to update status');
    }
  };

  const handleDeleteRecord = async (recordId) => {
    if (!confirm('Are you sure you want to delete this overtime record?')) return;
    
    try {
      await api.delete(`/overtime/${recordId}`);
      toast.success('Overtime record deleted');
      fetchOvertimeRecords();
      fetchStaffingRecords();
      fetchAllData(); // Refresh personnel to get updated hours
    } catch (error) {
      toast.error('Failed to delete overtime record');
    }
  };

  const handleUpdateStation = async (recordId, newStationId) => {
    try {
      const record = overtimeRecords.find(r => r.id === recordId);
      if (!record) return;
      
      // Update the overtime record with new station (worksheet is resynced server-side)
      await api.put(`/overtime/${recordId}`, {
        ...record,
        station_id: newStationId
      });
      
      toast.success('OT Station updated');
      fetchOvertimeRecords();
      fetchStaffingRecords();
    } catch (error) {
      toast.error('Failed to update station');
    }
  };

  const getPersonnelName = (personnelId) => {
    const person = personnel.find(p => p.id === personnelId);
    return person ? `${person.rank} ${person.name}` : personnelId;
  };

  const getPersonnelPhone = (personnelId) => {
    const person = personnel.find(p => p.id === personnelId);
    return person?.contact_phone || '-';
  };

  const getStationName = (stationId) => {
    const station = stations.find(s => s.id === stationId);
    return station ? `Station ${station.station_number}` : stationId;
  };

  const getStatusBadge = (status) => {
    const colors = {
      available: 'bg-green-500',
      assigned: 'bg-blue-500',
      declined: 'bg-red-500'
    };
    return <Badge className={colors[status] || 'bg-gray-500'}>{status}</Badge>;
  };

  // Broadcast notification helpers
  const RANK_HIERARCHY = ['Fire Chief', 'Asst. Chief', 'Deputy Chief', 'Battalion Chief', 'Captain', 'Lieutenant', 'Firefighter', 'Part-Time Firefighter', 'Volunteer'];
  
  // Combined list of all personnel from all three sources (for "All Personnel" and "Specific Individuals")
  const getAllPersonnelCombined = () => {
    const combined = [];
    
    // Add users from User Management
    allUsers.forEach(u => {
      if (u.email || u.phone_number) {
        combined.push({
          id: u.id,
          name: u.name,
          rank: u.rank,
          email: u.email,
          phone_number: u.phone_number,
          source: 'user',
          displayName: `${u.rank} ${u.name}`
        });
      }
    });
    
    // Add part-time employees (avoid duplicates based on employee_number matching payroll_number)
    partTimeEmployees.forEach(pt => {
      const existsAsUser = allUsers.some(u => u.payroll_number === pt.employee_number);
      if (!existsAsUser && (pt.contact_email || pt.contact_phone)) {
        combined.push({
          id: `pt-${pt.id}`,
          name: pt.name,
          rank: pt.rank || 'Part-Time',
          email: pt.contact_email,
          phone_number: pt.contact_phone,
          source: 'part-time',
          displayName: `${pt.rank || 'PT'} ${pt.name}`
        });
      }
    });
    
    // Add volunteers (avoid duplicates based on email)
    volunteers.forEach(v => {
      const existsAsUser = allUsers.some(u => u.email === v.contact_email);
      if (!existsAsUser && (v.contact_email || v.contact_phone)) {
        combined.push({
          id: `vol-${v.id}`,
          name: v.name,
          rank: 'Volunteer',
          email: v.contact_email,
          phone_number: v.contact_phone,
          source: 'volunteer',
          displayName: `Volunteer ${v.name}`
        });
      }
    });
    
    // Sort alphabetically by name
    return combined.sort((a, b) => a.name.localeCompare(b.name));
  };

  const getRecipients = () => {
    let recipients = [];
    
    switch (broadcastData.targetType) {
      case 'all':
        // Pull from all three sources: User Management, Part-Time, and Volunteers
        recipients = getAllPersonnelCombined();
        break;
      case 'rank':
        // Pull ONLY from User Management, filter by selected ranks
        recipients = allUsers
          .filter(u => broadcastData.selectedRanks.includes(u.rank) && (u.email || u.phone_number))
          .map(u => ({
            id: u.id,
            name: u.name,
            rank: u.rank,
            email: u.email,
            phone_number: u.phone_number,
            source: 'user',
            displayName: `${u.rank} ${u.name}`
          }));
        break;
      case 'paramedic':
        // Pull ONLY from User Management, filter by paramedic certification or rank
        const paramedicUsers = allUsers.filter(u => {
          const hasParamedicRank = u.rank?.toLowerCase().includes('paramedic');
          // Check if user exists in personnel with Paramedic certification
          const personnelRecord = personnel.find(p => p.payroll_number === u.payroll_number);
          const hasParamedicCert = personnelRecord?.certifications?.includes('Paramedic');
          return (hasParamedicRank || hasParamedicCert) && (u.email || u.phone_number);
        });
        recipients = paramedicUsers.map(u => ({
          id: u.id,
          name: u.name,
          rank: u.rank,
          email: u.email,
          phone_number: u.phone_number,
          source: 'user',
          displayName: `${u.rank} ${u.name}`
        }));
        break;
      case 'individual':
        // Pull from all three sources, filter by selected individuals
        const allCombined = getAllPersonnelCombined();
        recipients = allCombined.filter(p => broadcastData.selectedIndividuals.includes(p.id));
        break;
      default:
        recipients = [];
    }
    
    const removed = broadcastData.removedIds || [];
    return recipients.filter(r => !removed.includes(r.id));
  };

  // Filtered personnel list for individual selection (with search)
  const getFilteredPersonnelForSelection = () => {
    const allCombined = getAllPersonnelCombined();
    if (!personnelSearchTerm.trim()) {
      return allCombined;
    }
    const searchLower = personnelSearchTerm.toLowerCase();
    return allCombined.filter(p => 
      p.name.toLowerCase().includes(searchLower) ||
      p.rank?.toLowerCase().includes(searchLower) ||
      p.displayName.toLowerCase().includes(searchLower)
    );
  };

  const handleRankToggle = (rank) => {
    setBroadcastData(prev => ({
      ...prev,
      selectedRanks: prev.selectedRanks.includes(rank)
        ? prev.selectedRanks.filter(r => r !== rank)
        : [...prev.selectedRanks, rank]
    }));
  };

  const handleIndividualToggle = (personId) => {
    setBroadcastData(prev => ({
      ...prev,
      selectedIndividuals: prev.selectedIndividuals.includes(personId)
        ? prev.selectedIndividuals.filter(id => id !== personId)
        : [...prev.selectedIndividuals, personId]
    }));
  };

  const handleSendBroadcast = async () => {
    const recipients = getRecipients();
    
    if (recipients.length === 0) {
      toast.error('No recipients selected or no contact info available');
      return;
    }
    
    if (!broadcastData.message.trim()) {
      toast.error('Please enter a message');
      return;
    }
    
    if (!broadcastData.sendSMS && !broadcastData.sendEmail) {
      toast.error('Please select at least one notification method (SMS or Email)');
      return;
    }
    
    setLoading(true);
    try {
      await api.post('/notifications/broadcast', {
        recipients: recipients.map(r => ({
          id: r.id,
          name: r.name,
          email: r.email,
          phone: r.phone_number
        })),
        subject: broadcastData.subject,
        message: broadcastData.message,
        send_sms: broadcastData.sendSMS,
        send_email: broadcastData.sendEmail,
        date: selectedDate
      });
      
      toast.success(`Notification sent to ${recipients.length} recipient(s)`);
      setShowBroadcastDialog(false);
      setBroadcastData({
        targetType: 'all',
        selectedRanks: [],
        selectedIndividuals: [],
        sendSMS: true,
        sendEmail: true,
        subject: 'Overtime Opportunity Available',
        message: ''
      });
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to send notification');
    } finally {
      setLoading(false);
    }
  };

  const openBroadcastDialog = () => {
    // Pre-fill the message with context
    const stationNeeds = staffingRecords.filter(s => 
      s.categories?.overtime > 0 || s.personnel_assigned?.length < 3
    ).map(s => {
      const station = stations.find(st => st.id === s.station_id);
      return station ? `Station ${station.station_number}` : '';
    }).filter(Boolean);
    
    const defaultMessage = `Overtime opportunity available for ${formatDisplayDateWithDay(selectedDate)}.\n\n${stationNeeds.length > 0 ? `Stations needing coverage: ${stationNeeds.join(', ')}\n\n` : ''}Please contact the on-duty Battalion Chief if interested.`;
    
    setBroadcastData(prev => ({
      ...prev,
      message: defaultMessage
    }));
    setPersonnelSearchTerm('');
    setBroadcastData(prev => ({ ...prev, removedIds: [] }));
    setShowBroadcastDialog(true);
  };

  const availableCount = overtimeRecords.filter(r => r.status === 'available').length;
  const assignedCount = overtimeRecords.filter(r => r.status === 'assigned').length;
  const totalHoursAssigned = overtimeRecords.filter(r => r.status === 'assigned').reduce((sum, r) => sum + r.hours, 0);

  const otShown = overtimeRecords.filter(r => (otTab === 'all' || personnel.find(p => p.id === r.personnel_id)?.shift === otTab) && matchName(otSearch, getPersonnelName(r.personnel_id)));
  const otPaged = otShown.slice((otPage - 1) * otSize, otPage * otSize);

  return (
    <div className="min-h-screen bg-background" data-testid="overtime-page">
      <Navbar />
      
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="flex items-center gap-2 font-heading text-3xl uppercase tracking-wider font-bold">
              <OvertimeIcon className="h-8 w-8 text-red-500" data-testid="overtime-page-logo" /> Overtime Availability
            </h1>
            <p className="text-muted-foreground mt-1">
              Personnel available for overtime
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <BattalionSelector />
            {canEdit && (
              <>
                <Button 
                  variant="outline" 
                  onClick={handleRemoveDuplicates}
                  disabled={loading}
                  data-testid="remove-duplicates-btn"
                >
                  <Trash2 className="h-4 w-4 mr-2" /> Remove Duplicates
                </Button>
                <Button 
                  variant="outline" 
                  onClick={openBroadcastDialog}
                  data-testid="send-notification-btn"
                >
                  <Send className="h-4 w-4 mr-2" /> Send Notification
                </Button>
                <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
                  <DialogTrigger asChild>
                    <Button data-testid="add-overtime-btn">
                      <Plus className="h-4 w-4 mr-2" /> Add Available
                    </Button>
                  </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle className="font-heading uppercase">Add Overtime Availability</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Personnel</Label>
                      <Select 
                        value={formData.personnel_id} 
                        onValueChange={(v) => {
                          const person = personnel.find(p => p.id === v);
                          setFormData({
                            ...formData, 
                            personnel_id: v,
                            phone_number: person?.contact_phone || ''
                          });
                        }}
                      >
                        <SelectTrigger data-testid="personnel-select">
                          <SelectValue placeholder="Select Personnel" />
                        </SelectTrigger>
                        <SelectContent>
                          {personnel.map(person => (
                            <SelectItem key={person.id} value={person.id}>
                              {person.rank} {person.name} ({person.shift} Shift)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Phone Number</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          value={formData.phone_number}
                          onChange={(e) => setFormData({...formData, phone_number: e.target.value})}
                          placeholder="(555) 555-5555"
                          className="pl-10"
                          data-testid="phone-input"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label>Date</Label>
                      <Input
                        type="date"
                        value={formData.date}
                        onChange={(e) => setFormData({...formData, date: e.target.value})}
                        data-testid="date-input"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Assign to Station</Label>
                      <Select 
                        value={formData.station_id} 
                        onValueChange={(v) => setFormData({...formData, station_id: v})}
                      >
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
                      <Label>Shift Type</Label>
                      <Select 
                        value={formData.shift_type} 
                        onValueChange={(v) => setFormData({...formData, shift_type: v, hours: parseInt(v)})}
                      >
                        <SelectTrigger data-testid="shift-type-select">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="12">12-Hour Shift</SelectItem>
                          <SelectItem value="24">24-Hour Shift</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label>Hours</Label>
                      <Input
                        type="number"
                        value={formData.hours}
                        onChange={(e) => setFormData({...formData, hours: parseFloat(e.target.value)})}
                        data-testid="hours-input"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Notes</Label>
                      <Textarea
                        value={formData.notes}
                        onChange={(e) => setFormData({...formData, notes: e.target.value})}
                        placeholder="Optional notes..."
                        data-testid="notes-input"
                      />
                    </div>

                    <Button onClick={handleAddRecord} disabled={loading} className="w-full" data-testid="save-overtime-btn">
                      <Save className="h-4 w-4 mr-2" /> Save
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>

              {/* Broadcast Notification Dialog */}
              <Dialog open={showBroadcastDialog} onOpenChange={setShowBroadcastDialog}>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="font-heading uppercase flex items-center gap-2">
                      <Send className="h-5 w-5" /> Overtime Notification Broadcast
                    </DialogTitle>
                  </DialogHeader>
                  
                  <div className="space-y-6 py-4">
                    {/* Target Audience Selection */}
                    <div className="space-y-3">
                      <Label className="text-base font-semibold">Target Audience</Label>
                      <RadioGroup 
                        value={broadcastData.targetType} 
                        onValueChange={(v) => setBroadcastData(prev => ({ ...prev, targetType: v }))}
                        className="grid grid-cols-2 gap-3"
                      >
                        <div className="flex items-center space-x-2 p-3 border rounded-lg hover:bg-accent cursor-pointer">
                          <RadioGroupItem value="all" id="all" />
                          <Label htmlFor="all" className="flex items-center gap-2 cursor-pointer">
                            <Users className="h-4 w-4" /> All Personnel
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2 p-3 border rounded-lg hover:bg-accent cursor-pointer">
                          <RadioGroupItem value="rank" id="rank" />
                          <Label htmlFor="rank" className="flex items-center gap-2 cursor-pointer">
                            <Shield className="h-4 w-4" /> By Rank
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2 p-3 border rounded-lg hover:bg-accent cursor-pointer">
                          <RadioGroupItem value="paramedic" id="paramedic" />
                          <Label htmlFor="paramedic" className="flex items-center gap-2 cursor-pointer">
                            <Stethoscope className="h-4 w-4" /> Paramedics Only
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2 p-3 border rounded-lg hover:bg-accent cursor-pointer">
                          <RadioGroupItem value="individual" id="individual" />
                          <Label htmlFor="individual" className="flex items-center gap-2 cursor-pointer">
                            <User className="h-4 w-4" /> Specific Individuals
                          </Label>
                        </div>
                      </RadioGroup>
                    </div>

                    {/* Rank Selection (shown when targetType is 'rank') */}
                    {broadcastData.targetType === 'rank' && (
                      <div className="space-y-3 p-4 bg-muted/50 rounded-lg">
                        <Label className="text-sm font-medium">Select Ranks</Label>
                        <div className="grid grid-cols-3 gap-2">
                          {RANK_HIERARCHY.map(rank => (
                            <div key={rank} className="flex items-center space-x-2">
                              <Checkbox 
                                id={`rank-${rank}`}
                                checked={broadcastData.selectedRanks.includes(rank)}
                                onCheckedChange={() => handleRankToggle(rank)}
                              />
                              <Label htmlFor={`rank-${rank}`} className="text-sm cursor-pointer">
                                {rank}
                              </Label>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Individual Selection (shown when targetType is 'individual') */}
                    {broadcastData.targetType === 'individual' && (
                      <div className="space-y-3 p-4 bg-muted/50 rounded-lg">
                        <Label className="text-sm font-medium">Select Individuals</Label>
                        <p className="text-xs text-muted-foreground">
                          Includes personnel from User Management, Part-Time, and Volunteers
                        </p>
                        
                        {/* Search Input */}
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                          <Input
                            value={personnelSearchTerm}
                            onChange={(e) => setPersonnelSearchTerm(e.target.value)}
                            placeholder="Search by name or rank..."
                            className="pl-10"
                            data-testid="personnel-search-input"
                          />
                        </div>
                        
                        {/* Selected count */}
                        {broadcastData.selectedIndividuals.length > 0 && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              {broadcastData.selectedIndividuals.length} selected
                            </span>
                            <Button 
                              variant="ghost" 
                              size="sm"
                              onClick={() => setBroadcastData(prev => ({ ...prev, selectedIndividuals: [] }))}
                              className="text-xs h-6"
                            >
                              Clear all
                            </Button>
                          </div>
                        )}
                        
                        {/* Personnel List */}
                        <div className="max-h-64 overflow-y-auto space-y-1 border rounded-lg p-2">
                          {getFilteredPersonnelForSelection().length === 0 ? (
                            <p className="text-sm text-muted-foreground text-center py-4">
                              {personnelSearchTerm ? 'No personnel found matching search' : 'No personnel with contact info available'}
                            </p>
                          ) : (
                            getFilteredPersonnelForSelection().map(person => (
                              <div 
                                key={person.id} 
                                className={`flex items-center space-x-2 p-2 hover:bg-accent rounded cursor-pointer ${
                                  broadcastData.selectedIndividuals.includes(person.id) ? 'bg-accent/50' : ''
                                }`}
                                onClick={() => handleIndividualToggle(person.id)}
                              >
                                <Checkbox 
                                  id={`person-${person.id}`}
                                  checked={broadcastData.selectedIndividuals.includes(person.id)}
                                  onCheckedChange={() => handleIndividualToggle(person.id)}
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-sm truncate">{person.displayName}</span>
                                    {person.source === 'part-time' && (
                                      <Badge variant="outline" className="text-[10px] px-1 py-0 bg-purple-500/20 text-purple-400 border-purple-500/30">PT</Badge>
                                    )}
                                    {person.source === 'volunteer' && (
                                      <Badge variant="outline" className="text-[10px] px-1 py-0 bg-green-500/20 text-green-400 border-green-500/30">VOL</Badge>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted-foreground flex items-center gap-2">
                                    {person.phone_number && (
                                      <span className="flex items-center gap-1">
                                        <Phone className="h-3 w-3" /> {person.phone_number}
                                      </span>
                                    )}
                                    {person.email && (
                                      <span className="flex items-center gap-1">
                                        <Mail className="h-3 w-3" /> {person.email}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {/* Notification Methods */}
                    <div className="space-y-3">
                      <Label className="text-base font-semibold">Notification Method</Label>
                      <div className="flex gap-6">
                        <div className="flex items-center space-x-2">
                          <Checkbox 
                            id="send-sms"
                            checked={broadcastData.sendSMS}
                            onCheckedChange={(checked) => setBroadcastData(prev => ({ ...prev, sendSMS: checked }))}
                          />
                          <Label htmlFor="send-sms" className="flex items-center gap-2 cursor-pointer">
                            <MessageSquare className="h-4 w-4" /> SMS Text
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <Checkbox 
                            id="send-email"
                            checked={broadcastData.sendEmail}
                            onCheckedChange={(checked) => setBroadcastData(prev => ({ ...prev, sendEmail: checked }))}
                          />
                          <Label htmlFor="send-email" className="flex items-center gap-2 cursor-pointer">
                            <Mail className="h-4 w-4" /> Email
                          </Label>
                        </div>
                      </div>
                    </div>

                    {/* Message Composition */}
                    <div className="space-y-3">
                      <Label className="text-base font-semibold">Message</Label>
                      {broadcastData.sendEmail && (
                        <div className="space-y-2">
                          <Label className="text-sm">Email Subject</Label>
                          <Input
                            value={broadcastData.subject}
                            onChange={(e) => setBroadcastData(prev => ({ ...prev, subject: e.target.value }))}
                            placeholder="Overtime Opportunity Available"
                            data-testid="broadcast-subject"
                          />
                        </div>
                      )}
                      <div className="space-y-2">
                        <Label className="text-sm">Message Body</Label>
                        <Textarea
                          value={broadcastData.message}
                          onChange={(e) => setBroadcastData(prev => ({ ...prev, message: e.target.value }))}
                          placeholder="Enter your message..."
                          className="min-h-[120px]"
                          data-testid="broadcast-message"
                        />
                      </div>
                    </div>

                    {/* Recipients Preview */}
                    <div className="space-y-3 p-4 bg-blue-500/10 border border-blue-500/30 rounded-lg">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-semibold text-blue-400">Recipients Preview</Label>
                        <Badge variant="secondary">{getRecipients().length} recipient(s)</Badge>
                      </div>
                      {(broadcastData.targetType === 'all' || broadcastData.targetType === 'individual') && (
                        <p className="text-xs text-muted-foreground">
                          Includes: User Management, Part-Time Employees, Volunteers
                        </p>
                      )}
                      {(broadcastData.targetType === 'rank' || broadcastData.targetType === 'paramedic') && (
                        <p className="text-xs text-muted-foreground">
                          Source: User Management only
                        </p>
                      )}
                      {(broadcastData.removedIds || []).length > 0 && (
                        <button type="button" className="text-xs text-blue-400 underline" onClick={() => setBroadcastData(prev => ({ ...prev, removedIds: [] }))} data-testid="broadcast-restore-removed">
                          Restore {broadcastData.removedIds.length} removed
                        </button>
                      )}
                      <div className="max-h-48 overflow-y-auto text-sm">
                        {getRecipients().length === 0 ? (
                          <p className="text-muted-foreground">No recipients selected or no contact info available</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {getRecipients().map(r => (
                              <Badge key={r.id} variant="outline" className="text-xs flex items-center gap-1" data-testid={`broadcast-recipient-${r.id}`}>
                                <button type="button" aria-label={`Remove ${r.name}`} title={`Remove ${r.name}`}
                                  className="-ml-1 mr-0.5 rounded-full p-0.5 text-red-400 hover:bg-red-500/20 hover:text-red-300"
                                  onClick={() => setBroadcastData(prev => ({ ...prev, removedIds: [...(prev.removedIds || []), r.id] }))}
                                  data-testid={`broadcast-remove-${r.id}`}>
                                  <X className="h-3 w-3" />
                                </button>
                                {r.source === 'part-time' && <span className="text-purple-400">[PT]</span>}
                                {r.source === 'volunteer' && <span className="text-green-400">[VOL]</span>}
                                {r.name}
                                {r.phone_number && <Phone className="h-3 w-3 ml-1" />}
                                {r.email && <Mail className="h-3 w-3 ml-1" />}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-3 pt-2">
                      <Button 
                        variant="outline" 
                        onClick={() => setShowBroadcastDialog(false)} 
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button 
                        onClick={handleSendBroadcast} 
                        disabled={loading || getRecipients().length === 0}
                        className="flex-1"
                        data-testid="send-broadcast-btn"
                      >
                        <Send className="h-4 w-4 mr-2" />
                        {loading ? 'Sending...' : `Send to ${getRecipients().length} Recipient(s)`}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
              </>
            )}
          </div>
        </div>

        {/* Date Navigation */}
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="flex items-center justify-center gap-4">
              <Button variant="outline" onClick={() => navigateDate(-1)} data-testid="prev-date">
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="text-center min-w-[200px] rounded-md px-3 py-1 hover:bg-muted/60 transition-colors cursor-pointer"
                    title="Click to pick a date"
                    data-testid="ot-date-picker-trigger"
                  >
                    <p className="text-lg font-heading font-semibold underline decoration-dotted underline-offset-4">
                      {formatDisplayDateWithDay(selectedDate)}
                    </p>
                    <p className="text-sm text-muted-foreground">{currentShift} Shift</p>
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="center" data-testid="ot-date-picker">
                  <Calendar
                    mode="single"
                    selected={new Date(selectedDate + 'T00:00:00')}
                    defaultMonth={new Date(selectedDate + 'T00:00:00')}
                    onSelect={(d) => {
                      if (!d) return;
                      const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
                      setSelectedDate(`${y}-${m}-${day}`);
                      setDatePickerOpen(false);
                    }}
                    initialFocus
                  />
                  <div className="border-t p-2">
                    <Button variant={isToday ? 'ghost' : 'destructive'} size="sm" className="w-full" disabled={isToday} onClick={() => { goToToday(); setDatePickerOpen(false); }} data-testid="ot-date-picker-today">
                      Today
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
              <Button variant="outline" onClick={() => navigateDate(1)} data-testid="next-date">
                <ChevronRight className="h-5 w-5" />
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold text-green-500">{availableCount}</p>
                <p className="text-sm text-muted-foreground">Available</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold text-blue-500">{assignedCount}</p>
                <p className="text-sm text-muted-foreground">Assigned</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold text-yellow-500">{totalHoursAssigned}</p>
                <p className="text-sm text-muted-foreground">Hours Assigned</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                <p className="text-3xl font-bold">{overtimeRecords.length}</p>
                <p className="text-sm text-muted-foreground">Total Records</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <ShiftFolderTabs shifts={['all', ...shiftKeys]} value={otTab} onChange={(t) => { setOtTab(t); setOtPage(1); }}
          counts={Object.fromEntries(['all', ...shiftKeys].map(t => [t, overtimeRecords.filter(r => t === 'all' || personnel.find(p => p.id === r.personnel_id)?.shift === t).length]))} testId="overtime-shift-tabs" />
        <Card className="folder-panel relative z-30 -mt-px" style={{ '--tab': tabColor(otTab) }} data-testid="overtime-records-card">
          <CardHeader className="space-y-2">
            <CardTitle className="font-heading uppercase">{otTab === 'all' ? 'Overtime List' : `${otTab} Shift · Overtime List`}</CardTitle>
            <TabSearch value={otSearch} onChange={(v) => { setOtSearch(v); setOtPage(1); }} testId="overtime-search" />
          </CardHeader>
          <CardContent>
            <PhoneOnly testId="overtime-cards">
              {otShown.length === 0 && <p className="py-8 text-center text-muted-foreground">No overtime records{otTab !== 'all' ? ` for ${otTab} Shift` : ''}{otSearch ? ` matching “${otSearch}”` : ''} on this date</p>}
              {otPaged.map(record => {
                const person = personnel.find(p => p.id === record.personnel_id);
                return (
                  <RecordCard key={record.id} testId={`overtime-card-${record.id}`}
                    title={getPersonnelName(record.personnel_id)} subtitle={`${person?.station_id?.replace('sta-', 'Station ') || '-'}${person?.rank ? ` · ${person.rank}` : ''}`}
                    badge={<span className={`rounded px-2 py-0.5 text-xs ${shiftSoftClass(person?.shift)}`}>{person?.shift || '-'} Shift</span>}
                    lines={[record.phone_number || getPersonnelPhone(record.personnel_id),
                      <><b className="text-foreground">{record.hours} hrs</b> available · <span className="text-yellow-500">{person?.overtime_hours_worked || 0} OT hrs total</span></>,
                      record.backfill_deployment_id ? `Backfill ${record.backfill_deployment_type}: ${record.backfill_for_personnel_name}` : null,
                      record.notes ? `Note: ${record.notes}` : null]}
                    status={<div className="flex flex-wrap items-center gap-1.5">{getStatusBadge(record.status)}
                      {canEdit && <Select value={record.station_id} onValueChange={(v) => handleUpdateStation(record.id, v)}>
                        <SelectTrigger className="h-8 w-32 text-xs" data-testid={`ot-station-select-card-${record.id}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{stations.map(station => <SelectItem key={station.id} value={station.id}>Station {station.station_number}</SelectItem>)}</SelectContent>
                      </Select>}
                      {!canEdit && <span className="text-xs text-muted-foreground">OT at {getStationName(record.station_id)}</span>}
                    </div>}
                    actions={canEdit && <>
                      <Select value={record.status} onValueChange={(v) => handleUpdateStatus(record.id, v)}>
                        <SelectTrigger className="h-8 w-28 text-xs" data-testid={`ot-status-select-card-${record.id}`}><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="available">Available</SelectItem><SelectItem value="assigned">Assigned</SelectItem><SelectItem value="declined">Declined</SelectItem></SelectContent>
                      </Select>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-red-500" onClick={() => handleDeleteRecord(record.id)} data-testid={`delete-overtime-card-${record.id}`}><Trash2 className="h-4 w-4" /></Button>
                    </>} />
                );
              })}
            </PhoneOnly>
            <DesktopOnly><Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Regular Station</TableHead>
                  <TableHead>Shift</TableHead>
                  <TableHead>OT Station</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Total OT Hrs</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Notes</TableHead>
                  {canEdit && <TableHead className="w-40">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {otShown.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canEdit ? 10 : 9} className="text-center text-muted-foreground py-8">
                      No overtime records{otTab !== 'all' ? ` for ${otTab} Shift` : ''}{otSearch ? ` matching “${otSearch}”` : ''} on this date
                    </TableCell>
                  </TableRow>
                ) : (
                  otPaged.map(record => {
                    const person = personnel.find(p => p.id === record.personnel_id);
                    return (
                      <TableRow key={record.id} data-testid={`overtime-row-${record.id}`}>
                        <TableCell className="font-medium">{getPersonnelName(record.personnel_id)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 text-sm">
                            <Phone className="h-3 w-3 text-muted-foreground" />
                            {record.phone_number || getPersonnelPhone(record.personnel_id)}
                          </div>
                        </TableCell>
                        <TableCell>{person?.station_id?.replace('sta-', 'Station ') || '-'}</TableCell>
                        <TableCell>
                          <span className={`px-2 py-1 rounded text-xs ${shiftSoftClass(person?.shift)}`}>
                            {person?.shift || '-'}
                          </span>
                        </TableCell>
                        <TableCell>
                          {canEdit ? (
                            <Select 
                              value={record.station_id} 
                              onValueChange={(v) => handleUpdateStation(record.id, v)}
                            >
                              <SelectTrigger className="h-8 text-xs w-28" data-testid={`ot-station-select-${record.id}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {stations.map(station => (
                                  <SelectItem key={station.id} value={station.id}>
                                    Station {station.station_number}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            getStationName(record.station_id)
                          )}
                        </TableCell>
                        <TableCell>{record.hours} hrs</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 text-sm">
                            <Clock className="h-3 w-3 text-yellow-500" />
                            <span className="font-medium text-yellow-500">
                              {person?.overtime_hours_worked || 0} hrs
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>{getStatusBadge(record.status)}</TableCell>
                        <TableCell className="max-w-[180px]">
                          {record.backfill_deployment_id && (
                            <Badge
                              className={`mb-1 text-[10px] ${record.backfill_deployment_type === 'TIFMAS' ? 'bg-orange-500' : 'bg-blue-500'}`}
                              data-testid={`backfill-badge-${record.id}`}
                            >
                              Backfill {record.backfill_deployment_type}: {record.backfill_for_personnel_name}
                            </Badge>
                          )}
                          <div className="truncate">{record.notes || '-'}</div>
                        </TableCell>
                        {canEdit && (
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Select 
                                value={record.status} 
                                onValueChange={(v) => handleUpdateStatus(record.id, v)}
                              >
                                <SelectTrigger className="h-8 text-xs w-24">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="available">Available</SelectItem>
                                  <SelectItem value="assigned">Assigned</SelectItem>
                                  <SelectItem value="declined">Declined</SelectItem>
                                </SelectContent>
                              </Select>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 text-red-500 hover:text-red-700"
                                onClick={() => handleDeleteRecord(record.id)}
                                title="Delete"
                                data-testid={`delete-overtime-${record.id}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table></DesktopOnly>
            <ResultsPager total={otShown.length} page={otPage} size={otSize} onPage={setOtPage} onSize={setOtSize} testId="overtime-pager" />
          </CardContent>
        </Card>

        <Dialog open={!!backfillPrompt} onOpenChange={(open) => !open && setBackfillPrompt(null)}>
          <DialogContent className="max-w-md" data-testid="backfill-dialog">
            <DialogHeader>
              <DialogTitle className="font-heading uppercase">Deployment Backfill?</DialogTitle>
            </DialogHeader>
            {backfillPrompt && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Personnel are deployed on {formatDisplayDate(backfillPrompt.record.date)}. Is this overtime shift backfilling for someone on deployment?
                </p>
                <RadioGroup value={backfillPrompt.selected} onValueChange={(v) => setBackfillPrompt({ ...backfillPrompt, selected: v })}>
                  {backfillPrompt.deployments.map(dep => (
                    <label key={dep.id} className="flex items-center gap-3 border rounded-md p-3 cursor-pointer hover:bg-muted/40" data-testid={`backfill-option-${dep.id}`}>
                      <RadioGroupItem value={dep.id} />
                      <div className="flex-1">
                        <div className="font-medium">{dep.personnel_name}</div>
                        <div className="text-xs text-muted-foreground">{dep.location || 'No location'} · {dep.start_date} → {dep.end_date || "ongoing"}</div>
                      </div>
                      <Badge className={dep.deployment_type === 'TIFMAS' ? 'bg-orange-500' : 'bg-blue-500'}>{dep.deployment_type}</Badge>
                    </label>
                  ))}
                  <label className="flex items-center gap-3 border rounded-md p-3 cursor-pointer hover:bg-muted/40" data-testid="backfill-option-none">
                    <RadioGroupItem value="none" />
                    <span className="text-sm">Not a backfill — regular overtime</span>
                  </label>
                </RadioGroup>
                <Button onClick={confirmBackfill} className="w-full" data-testid="backfill-confirm-btn">
                  Assign Overtime
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
};
