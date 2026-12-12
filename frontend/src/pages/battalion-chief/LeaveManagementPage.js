import { useCallback, useEffect, useState, useMemo } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { RecordCard, DesktopOnly, PhoneOnly } from '../../components/ui/record-card';
import { ShiftFolderTabs, ResultsPager, usePageSize, TabSearch, matchName } from '../../components/ui/shift-folder-tabs';
import { useTimezone } from '../../context/TimezoneContext';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { BattalionSelector } from '../../components/dashboard/BattalionSelector';
import { toast } from 'sonner';
import { Plus, Save, Trash2, CalendarIcon, ChevronLeft, ChevronRight, Pencil, BarChart3, X } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { Checkbox } from '../../components/ui/checkbox';
import { Calendar } from '../../components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { useShiftModifiers, ShiftLegend } from '../../components/requests/ShiftDayPicker';
import { Progress } from '../../components/ui/progress';
import { format, addDays, subDays } from 'date-fns';
import { formatDisplayDate } from '../../utils/dateUtils';
import { useFeatures } from '../../context/FeaturesContext';
import { shiftSoftClass, shiftBadgeClass } from '../../utils/shiftSchedule';

export const LeaveManagementPage = ({ leaveType, embedded = false, topPanel = null, viewDate: sharedViewDate, onViewDateChange }) => {
  const { api, canEdit } = useAuth();
  const { has } = useFeatures();
  const { personnel, fetchAllData, selectedBattalion, getShiftForDate, fetchLeaveRecords: refreshGlobalLeaveRecords } = useStaffing();
  const shiftMods = useShiftModifiers();
  const { shifts } = useTimezone();
  const [tabShift, setTabShift] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize('leave-records');
  const [recordSearch, setRecordSearch] = useState('');
  const [leaveRecords, setLeaveRecords] = useState([]);
  const [leaveBalances, setLeaveBalances] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showBalancesPanel, setShowBalancesPanel] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [startDateOpen, setStartDateOpen] = useState(false);
  const [endDateOpen, setEndDateOpen] = useState(false);
  const [editStartDateOpen, setEditStartDateOpen] = useState(false);
  const [editEndDateOpen, setEditEndDateOpen] = useState(false);
  
  // View date for filtering records
  const [localViewDate, setLocalViewDate] = useState(new Date());
  const viewDate = sharedViewDate || localViewDate;
  const setViewDate = onViewDateChange || setLocalViewDate;
  const [viewDateCalendarOpen, setViewDateCalendarOpen] = useState(false);
  const [viewMode, setViewMode] = useState('all'); // 'all', 'current', 'future', 'past'
  const [customHours, setCustomHours] = useState('');
  const [editCustomHours, setEditCustomHours] = useState('');
  
  const [formData, setFormData] = useState({
    personnel_id: '',
    start_date: '',
    end_date: '',
    hours: 24,
    status: 'approved',
    notes: ''
  });
  
  const [editFormData, setEditFormData] = useState({
    personnel_id: '',
    start_date: '',
    end_date: '',
    hours: 24,
    status: 'approved',
    notes: ''
  });

  // Hours presets for dropdown
  const HOURS_PRESETS = [
    { value: 2, label: '2 Hours' },
    { value: 4, label: '4 Hours' },
    { value: 6, label: '6 Hours' },
    { value: 8, label: '8 Hours' },
    { value: 10, label: '10 Hours' },
    { value: 12, label: '12 Hours' },
    { value: 14, label: '14 Hours' },
    { value: 16, label: '16 Hours' },
    { value: 18, label: '18 Hours' },
    { value: 20, label: '20 Hours' },
    { value: 22, label: '22 Hours' },
    { value: 24, label: '24 Hours (Full Shift)' },
    { value: 'custom', label: 'Custom Hours...' }
  ];

  // Parse date string to Date object
  const parseDate = (dateStr) => {
    if (!dateStr) return undefined;
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  // Format Date object to YYYY-MM-DD string
  const formatDateString = (date) => {
    if (!date) return '';
    return format(date, 'yyyy-MM-dd');
  };

  const pageConfig = {
    sick: { title: 'Sick Leave', color: 'bg-red-500' },
    vacation: { title: 'Vacation', color: 'bg-blue-500' },
    holiday: { title: 'Holiday', color: 'bg-green-500' }
  };

  const config = pageConfig[leaveType] || pageConfig.sick;

  // Get the on-duty shift for the selected start date in the Add form
  const addFormShift = useMemo(() => {
    if (!formData.start_date) return null;
    return getShiftForDate(formData.start_date);
  }, [formData.start_date, getShiftForDate]);

  // Filter personnel to only show those assigned to the on-duty shift
  const filteredPersonnelForAdd = useMemo(() => {
    if (!addFormShift) {
      // No start date selected yet - show message to select date first
      return [];
    }
    return personnel.filter(p => p.shift === addFormShift);
  }, [personnel, addFormShift]);

  // Get the on-duty shift for the selected start date in the Edit form
  const editFormShift = useMemo(() => {
    if (!editFormData.start_date) return null;
    return getShiftForDate(editFormData.start_date);
  }, [editFormData.start_date, getShiftForDate]);

  // Navigate to previous day
  const goToPreviousDay = () => {
    setViewDate(subDays(viewDate, 1));
  };

  // Navigate to next day
  const goToNextDay = () => {
    setViewDate(addDays(viewDate, 1));
  };

  // Go to today
  const goToToday = () => {
    setViewDate(new Date());
  };

  // Filter records based on view date AND on-duty shift
  // For 24-hour or less leave, show only on the start date (single day display)
  const onDutyShift = getShiftForDate(formatDateString(viewDate));
  const shownShift = tabShift || onDutyShift;
  useEffect(() => { setTabShift(null); }, [viewDate]);
  useEffect(() => { setPage(1); }, [shownShift, viewMode, viewDate, recordSearch]);
  const recordsFor = useCallback((shift) => {
    const viewDateStr = formatDateString(viewDate);
    
    return leaveRecords.filter(record => {
      // Get the personnel's shift
      const person = personnel.find(p => p.id === record.personnel_id);
      if (!person) return false;
      
      // Only show records for personnel on the selected shift tab (defaults to the on-duty shift)
      if (person.shift !== shift) return false;
      
      const startDate = record.start_date;
      const hours = record.hours || 24;
      
      // For 24 hours or less: show ONLY on start_date (single day display)
      // For more than 24 hours (multiple shifts): calculate effective end date
      let adjustedEndDate = startDate;
      
      if (hours > 24) {
        // Multiple shifts - calculate how many days based on hours
        const shiftDays = Math.ceil(hours / 24);
        const endDateObj = new Date(startDate + 'T00:00:00');
        endDateObj.setDate(endDateObj.getDate() + shiftDays - 1);
        adjustedEndDate = endDateObj.toISOString().split('T')[0];
      }
      
      // Check if record matches the view date
      const matchesDate = viewDateStr >= startDate && viewDateStr <= adjustedEndDate;
      
      switch (viewMode) {
        case 'current':
          // Records where viewDate falls within the leave period
          return matchesDate;
        case 'future':
          // Records that start after viewDate
          return startDate > viewDateStr;
        case 'past':
          // Records that ended before viewDate
          return adjustedEndDate < viewDateStr;
        case 'all':
        default:
          // Show all records for this date and shift (not ALL records in the system)
          return matchesDate;
      }
    });
  }, [leaveRecords, viewDate, viewMode, personnel]);
  const filteredRecords = useMemo(() => recordsFor(shownShift).filter(r => matchName(recordSearch, personnel.find(p => p.id === r.personnel_id)?.name)), [recordsFor, shownShift, recordSearch, personnel]);
  const tabCounts = useMemo(() => Object.fromEntries(shifts.map(s => [s, recordsFor(s).length])), [recordsFor, shifts]);
  const pagedRecords = filteredRecords.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    fetchAllData();
  }, [selectedBattalion]);

  // Fetch leave records after personnel is loaded
  useEffect(() => {
    if (personnel.length > 0) {
      fetchLeaveRecords();
      fetchLeaveBalances();
    }
  }, [selectedBattalion, leaveType, personnel.length]);

  const fetchLeaveRecords = async () => {
    try {
      const response = await api.get('/leave-records', {
        params: { leave_type: leaveType }
      });
      // Filter by battalion personnel IDs
      const battalionPersonnelIds = personnel.map(p => p.id);
      const filtered = response.data.filter(r => battalionPersonnelIds.includes(r.personnel_id));
      setLeaveRecords(filtered);
    } catch (error) {
      console.error('Error fetching leave records:', error);
    }
  };

  const fetchLeaveBalances = async () => {
    try {
      // Use the new endpoint that returns real-time current balances by leave type
      const response = await api.get(`/leave-balances-by-type/${leaveType}`);
      // Transform the response to match the expected format
      const balances = (response.data.balances || []).map(b => ({
        personnel_id: b.personnel_id,
        name: b.name,
        rank: b.rank,
        shift: b.shift,
        personnel_type: b.personnel_type,
        [leaveType]: {
          annual: b.cap || 0,  // Use cap as annual allocation
          used: (b.cap || 0) - b.current_balance,  // Calculate used
          remaining: b.current_balance
        },
        status: b.status
      }));
      setLeaveBalances(balances);
    } catch (error) {
      console.error('Error fetching leave balances:', error);
    }
  };

  const handleAddRecord = async () => {
    if (!formData.personnel_id || !formData.start_date) {
      toast.error('Please fill in all required fields');
      return;
    }
    
    // For single-day leave (24 hours or less), set end_date same as start_date
    const hours = formData.hours || 24;
    const endDate = hours <= 24 ? formData.start_date : formData.end_date;
    
    if (hours > 24 && !formData.end_date) {
      toast.error('Please select an end date for multi-day leave');
      return;
    }
    
    setLoading(true);
    try {
      // Goes through the member-request pipeline: no stacking on covered days, balances, worksheet, calendar, projections,
      // and it lands in the approved "requests from members" panel noting who entered it and who approved it.
      if (formData.status === 'denied') { toast.error('Enter it as pending, then deny it from the request card'); return; }
      const hoursPerDay = hours > 24 ? 24 : hours;
      await api.post('/requests/leave/on-behalf', {
        personnel_id: formData.personnel_id,
        leave_type: leaveType,
        days: [formData.start_date],
        end_date: hours > 24 ? endDate : null,
        hours: hoursPerDay,
        notes: formData.notes || '',
        approve: formData.status !== 'pending',
      });
      toast.success(formData.status === 'pending' ? 'Leave entered — awaiting approval in the requests panel' : `${config.title} entered and approved`);
      setShowAddDialog(false);
      fetchLeaveRecords();
      fetchLeaveBalances(); // Refresh balances in real-time
      refreshGlobalLeaveRecords(); // Sync with Daily Worksheet
      window.dispatchEvent(new Event('leave-records-changed'));
      setFormData({ personnel_id: '', start_date: '', end_date: '', hours: 24, status: 'approved', notes: '' });
      setCustomHours('');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to create leave record');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRecord = async (recordId) => {
    if (!confirm('Are you sure you want to delete this record?')) return;
    
    try {
      await api.delete(`/leave-records/${recordId}`);
      toast.success('Record deleted - hours credited back');
      fetchLeaveRecords();
      fetchLeaveBalances(); // Refresh balances in real-time
      refreshGlobalLeaveRecords(); // Sync with Daily Worksheet
      window.dispatchEvent(new Event('leave-records-changed'));
    } catch (error) {
      toast.error('Failed to delete record');
    }
  };

  // FMLA? — moves the member from Sick/Vacation/Holiday (-) to FMLA (-) on the worksheet, live and retroactive
  const handleFmla = async (record, value) => {
    try {
      await api.put(`/leave-records/${record.id}/fmla`, { fmla: !!value });
      toast.success(value ? 'Designated FMLA — worksheet updated' : 'FMLA designation removed');
      fetchLeaveRecords();
      refreshGlobalLeaveRecords();
      window.dispatchEvent(new Event('leave-records-changed'));
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not update FMLA');
    }
  };

  const handleOpenEdit = (record) => {
    setEditingRecord(record);
    const hours = record.hours || 24;
    setEditFormData({
      personnel_id: record.personnel_id,
      start_date: record.start_date,
      end_date: record.end_date,
      hours: hours,
      status: record.status,
      notes: record.notes || ''
    });
    // Check if hours is a custom value (not in presets)
    const isPreset = HOURS_PRESETS.some(p => p.value === hours);
    if (!isPreset && hours !== 24) {
      setEditCustomHours(hours.toString());
    } else {
      setEditCustomHours('');
    }
    setShowEditDialog(true);
  };

  const handleEditRecord = async () => {
    if (!editFormData.start_date) {
      toast.error('Please fill in all required fields');
      return;
    }
    
    // For single-day leave (24 hours or less), set end_date same as start_date
    const hours = editFormData.hours || 24;
    const endDate = hours <= 24 ? editFormData.start_date : editFormData.end_date;
    
    if (hours > 24 && !editFormData.end_date) {
      toast.error('Please select an end date for multi-day leave');
      return;
    }
    
    setLoading(true);
    try {
      await api.put(`/leave-records/${editingRecord.id}`, {
        ...editFormData,
        end_date: endDate,
        hours: hours,
        leave_type: leaveType
      });
      toast.success('Leave record updated');
      setShowEditDialog(false);
      setEditingRecord(null);
      setEditCustomHours('');
      fetchLeaveRecords();
      fetchLeaveBalances(); // Refresh balances in real-time
      refreshGlobalLeaveRecords(); // Sync with Daily Worksheet
    } catch (error) {
      toast.error('Failed to update leave record');
    } finally {
      setLoading(false);
    }
  };

  const getPersonnelName = (personnelId) => {
    const person = personnel.find(p => p.id === personnelId);
    return person ? `${person.rank} ${person.name}` : personnelId;
  };

  const getStatusBadge = (status) => {
    const colors = {
      approved: 'bg-green-500',
      pending: 'bg-yellow-500',
      denied: 'bg-red-500'
    };
    return <Badge className={colors[status] || 'bg-gray-500'}>{status}</Badge>;
  };

  return (
    <div className={embedded ? '' : 'min-h-screen bg-background'} data-testid={`${leaveType}-page`}>
      {!embedded && <Navbar />}
      
      <main className={embedded ? '' : 'container mx-auto px-4 py-6'}>
        {topPanel}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">
              {config.title} Management
            </h1>
            <p className="text-muted-foreground mt-1">
              Manage {leaveType} records for personnel
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <BattalionSelector />
            <Button 
              variant="outline" 
              onClick={() => setShowBalancesPanel(!showBalancesPanel)}
              data-testid="toggle-balances-btn"
            >
              <BarChart3 className="h-4 w-4 mr-2" /> 
              {showBalancesPanel ? 'Hide' : 'Show'} Balances
            </Button>
            {canEdit && (
              <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
                <DialogTrigger asChild>
                  <Button data-testid="add-leave-btn">
                    <Plus className="h-4 w-4 mr-2" /> Add {config.title}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle className="font-heading uppercase">New {config.title} Record</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    {/* Start Date - Select First to determine which shift personnel to show */}
                    <div className="space-y-2">
                      <Label>Date <span className="text-red-500">*</span></Label>
                      <Popover open={startDateOpen} onOpenChange={setStartDateOpen} modal={true}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full justify-start text-left font-normal"
                            data-testid="start-date-input"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setStartDateOpen(true);
                            }}
                            onTouchEnd={(e) => {
                              e.preventDefault();
                              setStartDateOpen(true);
                            }}
                          >
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {formData.start_date ? format(parseDate(formData.start_date), 'PPP') : 'Select date first'}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={parseDate(formData.start_date)}
                            onSelect={(date) => {
                              // Clear personnel selection when date changes (shift may change)
                              setFormData({...formData, start_date: formatDateString(date), end_date: formatDateString(date), personnel_id: ''});
                              setStartDateOpen(false);
                            }}
                            initialFocus
                            modifiers={shiftMods.modifiers}
                            modifiersClassNames={shiftMods.modifiersClassNames}
                          />
                          <div className="px-3 pb-2"><ShiftLegend testId="leave-add-legend" /></div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {/* Hours Selection */}
                    <div className="space-y-2">
                      <Label>Hours <span className="text-red-500">*</span></Label>
                      <Select 
                        value={formData.hours === parseFloat(customHours) ? 'custom' : formData.hours.toString()} 
                        onValueChange={(v) => {
                          if (v === 'custom') {
                            // Keep current hours, show custom input
                            setCustomHours(formData.hours.toString());
                          } else {
                            setFormData({...formData, hours: parseFloat(v)});
                            setCustomHours('');
                          }
                        }}
                      >
                        <SelectTrigger data-testid="hours-select">
                          <SelectValue placeholder="Select hours" />
                        </SelectTrigger>
                        <SelectContent>
                          {HOURS_PRESETS.map(preset => (
                            <SelectItem key={preset.value} value={preset.value.toString()}>
                              {preset.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {(customHours || formData.hours === parseFloat(customHours)) && (
                        <div className="flex gap-2 mt-2">
                          <Input
                            type="number"
                            min="0.5"
                            max="240"
                            step="0.5"
                            placeholder="Enter custom hours"
                            value={customHours}
                            onChange={(e) => {
                              setCustomHours(e.target.value);
                              const hrs = parseFloat(e.target.value);
                              if (hrs > 0) {
                                setFormData({...formData, hours: hrs});
                              }
                            }}
                            data-testid="custom-hours-input"
                          />
                        </div>
                      )}
                    </div>

                    {/* End Date - Only show for multi-day leave (>24 hours) */}
                    {formData.hours > 24 && (
                      <div className="space-y-2">
                        <Label>End Date <span className="text-red-500">*</span></Label>
                        <Popover open={endDateOpen} onOpenChange={setEndDateOpen} modal={true}>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full justify-start text-left font-normal"
                              data-testid="end-date-input"
                              disabled={!formData.start_date}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (formData.start_date) setEndDateOpen(true);
                              }}
                              onTouchEnd={(e) => {
                                e.preventDefault();
                                if (formData.start_date) setEndDateOpen(true);
                              }}
                            >
                              <CalendarIcon className="mr-2 h-4 w-4" />
                              {formData.end_date ? format(parseDate(formData.end_date), 'PPP') : 'Select end date'}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={parseDate(formData.end_date)}
                              onSelect={(date) => {
                                setFormData({...formData, end_date: formatDateString(date)});
                                setEndDateOpen(false);
                              }}
                              disabled={(date) => formData.start_date && date < parseDate(formData.start_date)}
                              initialFocus
                              modifiers={shiftMods.modifiers}
                              modifiersClassNames={shiftMods.modifiersClassNames}
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                    )}

                    {/* On-Duty Shift Indicator */}
                    {addFormShift && (
                      <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-md">
                        <span className="text-sm text-muted-foreground">On-Duty Shift:</span>
                        <Badge 
                          className={`${shiftBadgeClass(addFormShift)}`}
                        >
                          {addFormShift} Shift
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          (Only {addFormShift} Shift personnel shown below)
                        </span>
                      </div>
                    )}

                    {/* Personnel - Filtered by on-duty shift */}
                    <div className="space-y-2">
                      <Label>Personnel <span className="text-red-500">*</span></Label>
                      {!formData.start_date ? (
                        <div className="p-3 bg-muted/50 rounded-md text-sm text-muted-foreground italic">
                          Please select a start date first to see available personnel
                        </div>
                      ) : filteredPersonnelForAdd.length === 0 ? (
                        <div className="p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-md text-sm text-yellow-600">
                          No {addFormShift} Shift personnel found in the system
                        </div>
                      ) : (
                        <Select 
                          value={formData.personnel_id} 
                          onValueChange={(v) => setFormData({...formData, personnel_id: v})}
                        >
                          <SelectTrigger data-testid="personnel-select">
                            <SelectValue placeholder="Select Personnel" />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredPersonnelForAdd.map(person => (
                              <SelectItem key={person.id} value={person.id}>
                                {person.rank} {person.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label>Status</Label>
                      <Select 
                        value={formData.status} 
                        onValueChange={(v) => setFormData({...formData, status: v})}
                      >
                        <SelectTrigger data-testid="status-select">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="approved">Approved</SelectItem>
                          <SelectItem value="denied">Denied</SelectItem>
                        </SelectContent>
                      </Select>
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

                    <Button onClick={handleAddRecord} disabled={loading} className="w-full" data-testid="save-leave-btn">
                      <Save className="h-4 w-4 mr-2" /> Save Record
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            )}
            
            {/* Edit Dialog */}
            <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle className="font-heading uppercase">Edit {config.title} Record</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>Personnel</Label>
                    <div className="p-2 bg-muted rounded-md text-sm">
                      {getPersonnelName(editFormData.personnel_id)}
                    </div>
                  </div>
                  
                  {/* Date */}
                  <div className="space-y-2">
                    <Label>Date</Label>
                    <Popover open={editStartDateOpen} onOpenChange={setEditStartDateOpen} modal={true}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full justify-start text-left font-normal"
                          data-testid="edit-start-date-input"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setEditStartDateOpen(true);
                          }}
                          onTouchEnd={(e) => {
                            e.preventDefault();
                            setEditStartDateOpen(true);
                          }}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {editFormData.start_date ? format(parseDate(editFormData.start_date), 'PPP') : 'Select date'}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={parseDate(editFormData.start_date)}
                          onSelect={(date) => {
                            setEditFormData({...editFormData, start_date: formatDateString(date), end_date: formatDateString(date)});
                            setEditStartDateOpen(false);
                          }}
                          initialFocus
                          modifiers={shiftMods.modifiers}
                          modifiersClassNames={shiftMods.modifiersClassNames}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Hours Selection */}
                  <div className="space-y-2">
                    <Label>Hours</Label>
                    <Select 
                      value={editFormData.hours === parseFloat(editCustomHours) ? 'custom' : editFormData.hours.toString()} 
                      onValueChange={(v) => {
                        if (v === 'custom') {
                          setEditCustomHours(editFormData.hours.toString());
                        } else {
                          setEditFormData({...editFormData, hours: parseFloat(v)});
                          setEditCustomHours('');
                        }
                      }}
                    >
                      <SelectTrigger data-testid="edit-hours-select">
                        <SelectValue placeholder="Select hours" />
                      </SelectTrigger>
                      <SelectContent>
                        {HOURS_PRESETS.map(preset => (
                          <SelectItem key={preset.value} value={preset.value.toString()}>
                            {preset.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {(editCustomHours || editFormData.hours === parseFloat(editCustomHours)) && (
                      <div className="flex gap-2 mt-2">
                        <Input
                          type="number"
                          min="0.5"
                          max="240"
                          step="0.5"
                          placeholder="Enter custom hours"
                          value={editCustomHours}
                          onChange={(e) => {
                            setEditCustomHours(e.target.value);
                            const hrs = parseFloat(e.target.value);
                            if (hrs > 0) {
                              setEditFormData({...editFormData, hours: hrs});
                            }
                          }}
                          data-testid="edit-custom-hours-input"
                        />
                      </div>
                    )}
                  </div>

                  {/* End Date - Only show for multi-day leave (>24 hours) */}
                  {editFormData.hours > 24 && (
                    <div className="space-y-2">
                      <Label>End Date</Label>
                      <Popover open={editEndDateOpen} onOpenChange={setEditEndDateOpen} modal={true}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full justify-start text-left font-normal"
                            data-testid="edit-end-date-input"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditEndDateOpen(true);
                            }}
                            onTouchEnd={(e) => {
                              e.preventDefault();
                              setEditEndDateOpen(true);
                            }}
                          >
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {editFormData.end_date ? format(parseDate(editFormData.end_date), 'PPP') : 'Select date'}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={parseDate(editFormData.end_date)}
                            onSelect={(date) => {
                              setEditFormData({...editFormData, end_date: formatDateString(date)});
                              setEditEndDateOpen(false);
                            }}
                            disabled={(date) => editFormData.start_date && date < parseDate(editFormData.start_date)}
                            initialFocus
                            modifiers={shiftMods.modifiers}
                            modifiersClassNames={shiftMods.modifiersClassNames}
                          />
                        </PopoverContent>
                      </Popover>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label>Status</Label>
                    <Select value={editFormData.status} onValueChange={(v) => setEditFormData({...editFormData, status: v})}>
                      <SelectTrigger data-testid="edit-status-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="approved">Approved</SelectItem>
                        <SelectItem value="denied">Denied</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>Notes</Label>
                    <Textarea
                      value={editFormData.notes}
                      onChange={(e) => setEditFormData({...editFormData, notes: e.target.value})}
                      placeholder="Optional notes..."
                      data-testid="edit-notes-input"
                    />
                  </div>

                  <Button onClick={handleEditRecord} disabled={loading} className="w-full" data-testid="update-leave-btn">
                    <Save className="h-4 w-4 mr-2" /> Update Record
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Leave Balances Panel */}
        {showBalancesPanel && (
          <Card className="mb-6" data-testid="leave-balances-card">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="font-heading uppercase flex items-center gap-2">
                  <BarChart3 className="h-5 w-5" />
                  {leaveType.charAt(0).toUpperCase() + leaveType.slice(1)} Balances
                  <Badge variant="outline" className="ml-2 text-xs font-normal normal-case">
                    Real-time
                  </Badge>
                </CardTitle>
                <Button variant="ghost" size="icon" onClick={() => setShowBalancesPanel(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {leaveBalances
                  .filter(b => b.shift === shownShift)
                  .map(balance => {
                    const leaveData = balance[leaveType] || { annual: 0, used: 0, remaining: 0 };
                    const usedPercent = leaveData.annual > 0 
                      ? Math.min(100, Math.max(0, (leaveData.used / leaveData.annual) * 100))
                      : 0;
                    const isNegative = leaveData.remaining < 0;
                    const isLow = leaveData.remaining >= 0 && leaveData.remaining <= 8;
                    const isAtCap = leaveData.annual > 0 && leaveData.remaining >= leaveData.annual;
                    
                    return (
                      <div 
                        key={balance.personnel_id} 
                        className={`p-3 rounded-lg border transition-colors ${
                          isNegative ? 'border-red-500 bg-red-500/5' : 
                          isLow ? 'border-amber-500 bg-amber-500/5' :
                          isAtCap ? 'border-blue-500 bg-blue-500/5' :
                          'bg-muted/30'
                        }`}
                        data-testid={`balance-${balance.personnel_id}`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div>
                            <div className="font-medium text-sm">{balance.rank} {balance.name}</div>
                            <div className="text-xs text-muted-foreground flex items-center gap-2">
                              <span className={`px-1.5 py-0.5 rounded ${shiftSoftClass(balance.shift)}`}>
                                {balance.shift}
                              </span>
                              {balance.personnel_type === 'administrative' && (
                                <span className="text-[10px] bg-purple-100 text-purple-700 px-1 rounded">Admin</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className={`text-lg font-bold ${
                              isNegative ? 'text-red-500' : 
                              isLow ? 'text-amber-600' :
                              isAtCap ? 'text-blue-600' : ''
                            }`}>
                              {typeof leaveData.remaining === 'number' ? leaveData.remaining.toFixed(1) : leaveData.remaining} hrs
                            </div>
                            <div className="text-[10px] text-muted-foreground uppercase">
                              {isNegative ? 'Negative' : isLow ? 'Low' : isAtCap ? 'At Cap' : 'Balance'}
                            </div>
                          </div>
                        </div>
                        <Progress 
                          value={usedPercent} 
                          className={`h-2 ${isNegative ? '[&>div]:bg-red-500' : isLow ? '[&>div]:bg-amber-500' : ''}`}
                        />
                        <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                          <span>{typeof leaveData.used === 'number' ? leaveData.used.toFixed(1) : leaveData.used} used</span>
                          <span>{leaveData.annual > 0 ? `${leaveData.annual} cap` : 'No cap'}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
              {leaveBalances.filter(b => b.shift === shownShift).length === 0 && (
                <p className="text-center text-muted-foreground py-4">
                  No personnel on {shownShift} Shift
                </p>
              )}
              <p className="text-xs text-muted-foreground text-center mt-4">
                Showing {shownShift} Shift personnel balances for {leaveType}
                {leaveType === 'sick' && <span className="text-red-500 ml-2">(Cannot go negative)</span>}
              </p>
            </CardContent>
          </Card>
        )}

        <ShiftFolderTabs shifts={shifts} value={shownShift} onChange={setTabShift} onDuty={onDutyShift} counts={tabCounts} testId="leave-shift-tabs" />
        <Card className="folder-panel relative z-30 -mt-px" style={{ '--tab': `var(--shift-${shownShift})` }} data-testid="leave-records-card">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-2">
                <CardTitle className="font-heading uppercase">{shownShift} Shift · {config.title} Records</CardTitle>
                <TabSearch value={recordSearch} onChange={setRecordSearch} placeholder={`Search ${shownShift} Shift by name…`} testId="leave-records-search" />
              </div>
              
              {/* Date Navigation Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="icon" onClick={goToPreviousDay} data-testid="prev-day-btn">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                
                <Popover open={viewDateCalendarOpen} onOpenChange={setViewDateCalendarOpen} modal={true}>
                  <PopoverTrigger asChild>
                    <Button 
                      type="button"
                      variant="outline" 
                      className="min-w-[150px] sm:min-w-[180px]" 
                      data-testid="view-date-btn"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setViewDateCalendarOpen(true);
                      }}
                      onTouchEnd={(e) => {
                        e.preventDefault();
                        setViewDateCalendarOpen(true);
                      }}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {format(viewDate, 'PPP')}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="center">
                    <Calendar
                      mode="single"
                      selected={viewDate}
                      onSelect={(date) => {
                        if (date) {
                          setViewDate(date);
                          setViewDateCalendarOpen(false);
                        }
                      }}
                      initialFocus
                      modifiers={shiftMods.modifiers}
                      modifiersClassNames={shiftMods.modifiersClassNames}
                    />
                  </PopoverContent>
                </Popover>
                
                {/* On-Duty Shift Indicator */}
                <Badge 
                  className={`text-sm px-3 py-1 ${shiftBadgeClass(getShiftForDate(formatDateString(viewDate)))} hover:brightness-110`}
                  data-testid="on-duty-shift-badge"
                >
                  {getShiftForDate(formatDateString(viewDate))} Shift On Duty
                </Badge>
                
                <Button variant="outline" size="icon" onClick={goToNextDay} data-testid="next-day-btn">
                  <ChevronRight className="h-4 w-4" />
                </Button>
                
                <Button variant="ghost" size="sm" onClick={goToToday} data-testid="today-btn">
                  Today
                </Button>
                
                <Select value={viewMode} onValueChange={setViewMode}>
                  <SelectTrigger className="w-32" data-testid="view-mode-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Records</SelectItem>
                    <SelectItem value="current">Current</SelectItem>
                    <SelectItem value="future">Future</SelectItem>
                    <SelectItem value="past">Past</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <PhoneOnly testId="leave-cards">
              {filteredRecords.length === 0 && <p className="py-8 text-center text-muted-foreground">No {leaveType} records for {shownShift} Shift on {formatDisplayDate(formatDateString(viewDate))}{viewMode !== 'all' && ` (${viewMode})`}</p>}
              {pagedRecords.map(record => {
                const person = personnel.find(p => p.id === record.personnel_id);
                const hours = record.hours || 24;
                return (
                  <RecordCard key={record.id} testId={`leave-card-${record.id}`}
                    title={getPersonnelName(record.personnel_id)} subtitle={`${person?.station_id?.replace('sta-', 'Station ') || '-'}${person?.rank ? ` · ${person.rank}` : ''}`}
                    badge={<span className={`rounded px-2 py-0.5 text-xs ${shiftSoftClass(person?.shift)}`}>{person?.shift || '-'} Shift</span>}
                    lines={[<>{formatDisplayDate(record.start_date)}{hours > 24 && record.end_date !== record.start_date && <span> – {formatDisplayDate(record.end_date)}</span>} · <b className="text-foreground">{hours} hrs</b></>, record.notes ? `Note: ${record.notes}` : null]}
                    status={<div className="flex flex-wrap items-center gap-1.5">{getStatusBadge(record.status)}
                      {has('fmla') && <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${record.fmla ? 'border-violet-500/60 bg-violet-500/10' : 'border-border'}`} data-testid={`leave-fmla-card-${record.id}`}>
                        <Checkbox checked={!!record.fmla} disabled={!canEdit} onCheckedChange={(v) => handleFmla(record, v)} className="h-3.5 w-3.5" data-testid={`leave-fmla-checkbox-card-${record.id}`} />{record.fmla ? 'FMLA' : 'FMLA?'}</label>}
                    </div>}
                    actions={canEdit && <>
                      <Button variant="ghost" size="sm" onClick={() => handleOpenEdit(record)} data-testid={`edit-leave-card-${record.id}`}><Pencil className="h-4 w-4 mr-1" /> Edit</Button>
                      <Button variant="ghost" size="sm" className="text-red-500" onClick={() => handleDeleteRecord(record.id)} data-testid={`delete-leave-card-${record.id}`}><Trash2 className="h-4 w-4" /></Button>
                    </>} />
                );
              })}
            </PhoneOnly>
            <DesktopOnly><Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Station</TableHead>
                  <TableHead>Shift</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Status</TableHead>
                  {has('fmla') && <TableHead>FMLA?</TableHead>}
                  <TableHead>Notes</TableHead>
                  {canEdit && <TableHead className="w-20">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canEdit ? 9 : 8} className="text-center text-muted-foreground py-8">
                      No {leaveType} records for {shownShift} Shift on {formatDisplayDate(formatDateString(viewDate))}
                      {viewMode !== 'all' && ` (${viewMode})`}
                    </TableCell>
                  </TableRow>
                ) : (
                  pagedRecords.map(record => {
                    const person = personnel.find(p => p.id === record.personnel_id);
                    const hours = record.hours || 24;
                    return (
                      <TableRow key={record.id} data-testid={`leave-row-${record.id}`}>
                        <TableCell className="font-medium">{getPersonnelName(record.personnel_id)}</TableCell>
                        <TableCell>{person?.station_id?.replace('sta-', 'Station ') || '-'}</TableCell>
                        <TableCell>
                          <span className={`px-2 py-1 rounded text-xs ${shiftSoftClass(person?.shift)}`}>
                            {person?.shift || '-'}
                          </span>
                        </TableCell>
                        <TableCell>
                          {formatDisplayDate(record.start_date)}
                          {hours > 24 && record.end_date !== record.start_date && (
                            <span className="text-muted-foreground"> - {formatDisplayDate(record.end_date)}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={hours === 24 ? 'bg-primary/10' : ''}>
                            {hours} hrs
                          </Badge>
                        </TableCell>
                        <TableCell>{getStatusBadge(record.status)}</TableCell>
                        {has('fmla') && <TableCell>
                          <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${record.fmla ? 'border-violet-500/60 bg-violet-500/10' : 'border-border'}`} data-testid={`leave-fmla-${record.id}`} data-checked={record.fmla ? 'true' : 'false'}>
                            <Checkbox checked={!!record.fmla} disabled={!canEdit} onCheckedChange={(v) => handleFmla(record, v)} className="h-3.5 w-3.5" data-testid={`leave-fmla-checkbox-${record.id}`} />
                            {record.fmla ? 'FMLA' : 'FMLA?'}
                          </label>
                        </TableCell>}
                        <TableCell className="max-w-[200px] truncate">{record.notes || '-'}</TableCell>
                        {canEdit && (
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => handleOpenEdit(record)}
                                data-testid={`edit-leave-${record.id}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                className="text-red-500"
                                onClick={() => handleDeleteRecord(record.id)}
                                data-testid={`delete-leave-${record.id}`}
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
            <ResultsPager total={filteredRecords.length} page={page} size={pageSize} onPage={setPage} onSize={setPageSize} testId="leave-pager" />
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
