import { useState, useEffect, useMemo, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { toast } from 'sonner';
import { Edit2, Save, X, ArrowRightLeft, Flag, Clock } from 'lucide-react';
import { formatDisplayDate } from '../../utils/dateUtils';
import { useDayTrades } from '../../hooks/useDayTrades';
import { shiftSoftClass, shiftForDate } from '../../utils/shiftSchedule';
import { useDraft } from '../../hooks/useDraft';

const SPECIAL_LEAVE = ['bereavement', 'military', 'maternity', 'training'];

const REMARK_TABS = [
  { id: 'remarks', label: 'Remarks/Notes' },
  { id: 'overtime', label: 'Overtime' },
  { id: 'holiday', label: 'Holiday' },
  { id: 'vacation', label: 'Vacation' },
  { id: 'sick', label: 'Sick' },
  { id: 'battalion_fill_in', label: 'Battalion Fill-In' },
];

export const RemarksPanel = () => {
  const { api, canEdit } = useAuth();
  const { selectedDate, selectedBattalion, leaveRecords, personnel, staffingRecords, stations, overtimeRecords } = useStaffing();
  const dayTrades = useDayTrades(api, selectedDate);
  const [activeTab, setActiveTab] = useState('remarks');
  const [remarks, setRemarks] = useState({});
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [loading, setLoading] = useState(false);
  const remarkDraft = useMemo(() => (editMode ? { tab: activeTab, content: editContent } : null), [editMode, activeTab, editContent]);
  const setRemarkDraft = useCallback((fn) => { const v = typeof fn === 'function' ? fn(remarkDraft) : fn; if (!v) return; setActiveTab(v.tab); setEditContent(v.content); setEditMode(true); }, [remarkDraft]);
  useDraft(selectedBattalion && selectedDate ? `remarks:${selectedBattalion}:${selectedDate}` : null, remarkDraft, setRemarkDraft);

  // Calculate leave notes for vacation, sick, and holiday tabs
  const leaveNotes = useMemo(() => {
    const notes = { vacation: [], sick: [], holiday: [] };
    
    // Filter approved leave records that cover the selected date
    // Using hours-based single-day logic: for ≤24 hours, only show on start_date
    const activeLeaves = leaveRecords.filter(leave => {
      if (leave.status !== 'approved') return false;
      
      const hours = leave.hours || 24;
      const startDate = leave.start_date;
      
      // For 24 hours or less: only show on start_date (single day)
      if (hours <= 24) {
        return selectedDate === startDate;
      }
      
      // For >24 hours: calculate effective end date based on hours
      const shiftDays = Math.ceil(hours / 24);
      const endDateObj = new Date(startDate + 'T00:00:00');
      endDateObj.setDate(endDateObj.getDate() + shiftDays - 1);
      const effectiveEndDate = endDateObj.toISOString().split('T')[0];
      
      return selectedDate >= startDate && selectedDate <= effectiveEndDate;
    });
    
    activeLeaves.forEach(leave => {
      const person = personnel.find(p => p.id === leave.personnel_id);
      if (person && leave.notes && leave.notes.trim()) {
        const leaveType = leave.leave_type;
        if (notes[leaveType]) {
          notes[leaveType].push({
            personnelName: `${person.rank || ''} ${person.name}`.trim(),
            station: person.station_id?.replace('sta-', 'Station ').replace(/-/g, ' ') || '',
            shift: person.shift,
            notes: leave.notes,
            startDate: leave.start_date,
            endDate: leave.end_date,
            hours: leave.hours || 24
          });
        }
      }
    });
    
    return notes;
  }, [leaveRecords, personnel, selectedDate]);

  // Members off on District-paid special leave (bereavement / military / maternity) — auto-noted under Remarks/Notes as Scheduled Other
  const describeLeave = (l, person) => ({
    id: l.id, type: l.leave_type, shift: person.shift, hours: l.hours || 24, fmla: !!l.fmla, paySource: l.pay_source,
    training: l.leave_type === 'training' ? (l.notes || '').match(/training (.*?) (\d{2}:\d{2})–(\d{2}:\d{2})/) : null,
    name: `${person.rank || ''} ${person.name}`.trim(),
    station: stations.find(s => s.id === person.station_id)?.station_number,
  });
  const onDay = (l) => l.status === 'approved' && selectedDate >= l.start_date && selectedDate <= l.end_date;
  const specialOff = useMemo(() => leaveRecords
    .filter(l => onDay(l) && !l.fmla && SPECIAL_LEAVE.includes(l.leave_type))
    .map(l => ({ leave: l, person: personnel.find(p => p.id === l.personnel_id) }))
    .filter(x => x.person)
    .map(({ leave, person }) => describeLeave(leave, person)), [leaveRecords, personnel, selectedDate, stations]); // eslint-disable-line react-hooks/exhaustive-deps
  // FMLA-designated leave (sick / vacation / holiday / maternity) — counted under FMLA (-)
  const fmlaOff = useMemo(() => leaveRecords
    .filter(l => onDay(l) && l.fmla)
    .map(l => ({ leave: l, person: personnel.find(p => p.id === l.personnel_id) }))
    .filter(x => x.person)
    .map(({ leave, person }) => describeLeave(leave, person)), [leaveRecords, personnel, selectedDate, stations]); // eslint-disable-line react-hooks/exhaustive-deps

  // Members assigned overtime on this date, auto-listed under the Overtime tab
  const otAssigned = useMemo(() => (overtimeRecords || [])
    .filter(o => o.status === 'assigned' && o.date === selectedDate)
    .map(o => {
      const person = personnel.find(p => p.id === o.personnel_id);
      return { id: o.id, name: person ? `${person.rank || ''} ${person.name}`.trim() : 'Member', hours: o.hours, notes: o.notes,
        backfill: o.backfill_for_personnel_name, station: stations.find(s => s.id === o.station_id)?.station_number };
    }), [overtimeRecords, personnel, stations, selectedDate]);
  const dayShift = shiftForDate(selectedDate);

  useEffect(() => {
    if (!editMode) fetchRemarks();
  }, [selectedDate, selectedBattalion, staffingRecords]);

  const fetchRemarks = async () => {
    try {
      const response = await api.get('/remarks', {
        params: {
          date: selectedDate,
          battalion_id: selectedBattalion
        }
      });
      
      // Organize remarks by category
      const organized = {};
      REMARK_TABS.forEach(tab => {
        const remark = response.data.find(r => r.content?.startsWith(`[${tab.id.toUpperCase()}]`));
        organized[tab.id] = remark?.content?.replace(`[${tab.id.toUpperCase()}] `, '') || '';
      });
      setRemarks(organized);
    } catch (error) {
      console.error('Error fetching remarks:', error);
    }
  };

  const handleEdit = () => {
    setEditContent(remarks[activeTab] || '');
    setEditMode(true);
  };

  const handleCancel = () => {
    setEditMode(false);
    setEditContent('');
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      await api.post('/remarks', {
        id: crypto.randomUUID(),
        date: selectedDate,
        battalion_id: selectedBattalion,
        content: `[${activeTab.toUpperCase()}] ${editContent}`,
        created_by: 'current_user',
        created_at: new Date().toISOString()
      });
      
      setRemarks(prev => ({ ...prev, [activeTab]: editContent }));
      setEditMode(false);
      toast.success('Remarks saved');
    } catch (error) {
      toast.error('Failed to save remarks');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="h-full" data-testid="remarks-panel">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="font-heading text-lg uppercase tracking-wider">
            Remarks & Notes
          </CardTitle>
          {canEdit && !editMode && (
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={handleEdit}
              data-testid="edit-remarks-btn"
            >
              <Edit2 className="h-4 w-4 mr-1" /> Edit
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex flex-wrap gap-1 h-auto bg-muted p-1 mb-4">
            {REMARK_TABS.map(tab => (
              <TabsTrigger 
                key={tab.id} 
                value={tab.id}
                className="text-xs px-2 py-1"
                data-testid={`remark-tab-${tab.id}`}
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {REMARK_TABS.map(tab => (
            <TabsContent key={tab.id} value={tab.id}>
              {editMode ? (
                <div className="space-y-3">
                  <Textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    placeholder={`Enter ${tab.label} notes...`}
                    className="min-h-[200px] resize-none"
                    data-testid="remark-textarea"
                  />
                  <div className="flex gap-2">
                    <Button 
                      onClick={handleSave} 
                      disabled={loading}
                      size="sm"
                      data-testid="save-remarks-btn"
                    >
                      <Save className="h-4 w-4 mr-1" /> Save
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={handleCancel}
                      size="sm"
                      data-testid="cancel-remarks-btn"
                    >
                      <X className="h-4 w-4 mr-1" /> Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div 
                  className="min-h-[200px] p-3 bg-muted/50 rounded-md text-sm"
                  data-testid="remark-content"
                >
                  {/* Approved shift trades for this date (from Leave Management › Shift Trade) */}
                  {tab.id === 'remarks' && dayTrades.length > 0 && (
                    <div className="mb-4 space-y-2" data-testid="remarks-trades">
                      <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">Shift Trades</div>
                      {dayTrades.map(t => (
                        <div key={t.trade_id} className="flex flex-wrap items-center gap-2 p-2 bg-background/50 rounded border-l-2 border-sky-500" data-testid={`remarks-trade-${t.trade_id}`}>
                          <ArrowRightLeft className="h-3.5 w-3.5 text-sky-400" />
                          <span className="font-medium">{t.working_rank} {t.working_name}</span>
                          <span className="text-muted-foreground">works for</span>
                          <span className="font-medium">{t.off_rank} {t.off_name}</span>
                          {t.shift && <span className="px-1.5 py-0.5 rounded text-[10px] bg-muted">{t.shift} Shift</span>}
                          {stations.find(s => s.id === t.station_id) && <span className="text-xs text-muted-foreground">• Station {stations.find(s => s.id === t.station_id).station_number}</span>}
                          {t.approved_by && <span className="text-xs text-muted-foreground">• approved by {t.approved_by}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Members off on bereavement / military / maternity leave — counted under Scheduled Other (-) */}
                  {tab.id === 'remarks' && specialOff.length > 0 && (
                    <div className="mb-4 space-y-2" data-testid="remarks-scheduled-other">
                      <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">Scheduled Other — Special Leave</div>
                      {specialOff.map(x => (
                        <div key={x.id} className="flex flex-wrap items-center gap-2 p-2 bg-background/50 rounded border-l-2 border-red-500" data-testid={`remarks-special-${x.id}`}>
                          <Flag className="h-3.5 w-3.5 text-red-400" />
                          <span className="font-medium">{x.name}</span>
                          {x.type === 'training'
                            ? <span className="text-muted-foreground">is out for <span className="text-foreground">training{x.training ? ` — ${x.training[1]}` : ''}</span>{x.training ? <> · left station <b className="text-foreground">{x.training[2]}</b>, back on duty <b className="text-foreground">{x.training[3]}</b></> : ''} under Scheduled Other ({x.hours} hrs)</span>
                            : <span className="text-muted-foreground">is off on <span className="capitalize text-foreground">{x.type} leave</span>{x.paySource && x.paySource !== 'unpaid' && x.paySource !== 'military' ? ` (${x.paySource} time)` : x.paySource === 'unpaid' ? ' (unpaid)' : ''} under Scheduled Other ({x.hours} hrs)</span>}
                          {x.shift && <span className={`px-1.5 py-0.5 rounded text-[10px] ${shiftSoftClass(x.shift)}`}>{x.shift} Shift</span>}
                          {x.station && <span className="text-xs text-muted-foreground">• Station {x.station}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {/* FMLA-designated leave — counted under FMLA (-) instead of the benefit line */}
                  {tab.id === 'remarks' && fmlaOff.length > 0 && (
                    <div className="mb-4 space-y-2" data-testid="remarks-fmla">
                      <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">FMLA</div>
                      {fmlaOff.map(x => (
                        <div key={x.id} className="flex flex-wrap items-center gap-2 p-2 bg-background/50 rounded border-l-2 border-violet-500" data-testid={`remarks-fmla-${x.id}`}>
                          <Flag className="h-3.5 w-3.5 text-violet-400" />
                          <span className="font-medium">{x.name}</span>
                          <span className="text-muted-foreground">is using <span className="text-foreground">FMLA</span> (<span className="capitalize">{x.type} leave</span>{x.paySource && x.paySource !== 'unpaid' ? `, ${x.paySource} time` : ''}) — counted under FMLA (−), not {x.type === 'maternity' ? 'Scheduled Other' : `${x.type[0].toUpperCase()}${x.type.slice(1)} (−)`} ({x.hours} hrs)</span>
                          {x.shift && <span className={`px-1.5 py-0.5 rounded text-[10px] ${shiftSoftClass(x.shift)}`}>{x.shift} Shift</span>}
                          {x.station && <span className="text-xs text-muted-foreground">• Station {x.station}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {tab.id === 'overtime' && otAssigned.length > 0 && (
                    <div className="mb-4 space-y-2" data-testid="remarks-overtime-assigned">
                      <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">Overtime Assignments</div>
                      {otAssigned.map(o => (
                        <div key={o.id} className="flex flex-wrap items-center gap-2 p-2 bg-background/50 rounded border-l-2 border-amber-500" data-testid={`remarks-ot-${o.id}`}>
                          <Clock className="h-3.5 w-3.5 text-amber-400" />
                          <span className="font-medium">{o.name}</span>
                          <span className="text-muted-foreground">assigned {o.hours} hrs overtime{o.backfill ? ` (backfill for ${o.backfill})` : ''}</span>
                          {dayShift && <span className={`px-1.5 py-0.5 rounded text-[10px] ${shiftSoftClass(dayShift)}`}>{dayShift} Shift</span>}
                          {o.station && <span className="text-xs text-muted-foreground">• Station {o.station}</span>}
                          {o.notes && <span className="text-xs text-muted-foreground">• {o.notes}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Show leave notes from leave records for vacation/sick/holiday tabs */}
                  {['vacation', 'sick', 'holiday'].includes(tab.id) && leaveNotes[tab.id]?.length > 0 && (
                    <div className="mb-4 space-y-3">
                      <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">
                        {tab.id === 'vacation' ? 'Vacation' : tab.id === 'sick' ? 'Sick Leave' : 'Holiday'} Notes from Leave Management
                      </div>
                      {leaveNotes[tab.id].map((note, idx) => (
                        <div key={idx} className="p-2 bg-background/50 rounded border-l-2 border-primary/50">
                          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                            <span className="font-medium text-foreground">{note.personnelName}</span>
                            {note.station && <span>• {note.station}</span>}
                            {note.shift && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] ${shiftSoftClass(note.shift)}`}>
                                {note.shift} Shift
                              </span>
                            )}
                            <span>• {formatDisplayDate(note.startDate)}{note.hours > 24 ? ` - ${formatDisplayDate(note.endDate)}` : ''} ({note.hours}hrs)</span>
                          </div>
                          <div className="whitespace-pre-wrap">{note.notes}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {/* Show manual remarks */}
                  {remarks[tab.id] ? (
                    tab.id === 'battalion_fill_in' ? (
                      <div data-testid="battalion-fillin-log">
                        <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">
                          Fill-In / Detail Log — auto-logged from staffing moves, edit here only
                        </div>
                        <ol className="space-y-1.5">
                          {remarks[tab.id].split('\n').filter(l => l.trim()).map((line, i) => (
                            <li key={i} className="flex gap-2 p-2 bg-background/50 rounded border-l-2 border-teal-500/60" data-testid={`battalion-fillin-line-${i}`}>
                              <ArrowRightLeft className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-600 dark:text-teal-400" />
                              <span className="whitespace-pre-wrap break-words">{line}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    ) : (
                    <div className="whitespace-pre-wrap">
                      {['vacation', 'sick', 'holiday'].includes(tab.id) && leaveNotes[tab.id]?.length > 0 && (
                        <div className="font-semibold text-muted-foreground uppercase text-xs tracking-wide border-b pb-1 mb-2">
                          Manual Notes
                        </div>
                      )}
                      {remarks[tab.id]}
                    </div>
                    )
                  ) : (
                    !(['vacation', 'sick', 'holiday'].includes(tab.id) && leaveNotes[tab.id]?.length > 0) && !(tab.id === 'overtime' && otAssigned.length > 0) && (
                      <span className="text-muted-foreground italic">
                        {tab.id === 'battalion_fill_in' ? 'No fill-ins / details logged for this date. Moves made on Day of Staffing appear here automatically.' : `No ${tab.label.toLowerCase()} notes for this date.`}
                      </span>
                    )
                  )}
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
};
