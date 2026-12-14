import { Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { formatDisplayDate } from '../../utils/dateUtils';

// Training entries, newest first
export const RecordsList = ({ records, categories, showName, canDelete, onDelete }) => {
  if (!records.length) return <p className="py-10 text-center text-sm text-muted-foreground" data-testid="training-records-empty">No training logged for this year yet.</p>;
  return (
    <div className="divide-y rounded-lg border" data-testid="training-records">
      {records.map(r => (
        <div key={r.id} className="flex items-start gap-3 p-3" data-testid={`training-record-${r.id}`}>
          <div className="w-16 shrink-0 text-center"><p className="font-heading text-xl font-bold tabular-nums">{r.hours}</p><p className="text-[10px] uppercase text-muted-foreground">hours</p></div>
          <div className="min-w-0 flex-1">
            <p className="font-medium">{r.topic}</p>
            <p className="text-xs text-muted-foreground">{[formatDisplayDate(r.date), categories[r.category]?.label, showName && r.personnel_name, r.instructor && `Instructor${r.instructor.includes(";") ? "s" : ""}: ${r.instructor}`, r.location].filter(Boolean).join(' · ')}</p>
            {r.notes && <p className="mt-1 text-xs text-muted-foreground">{r.notes}</p>}
          </div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wider ${r.discipline === 'ems' ? 'bg-sky-500/15 text-sky-400' : 'bg-red-500/15 text-red-400'}`}>{r.discipline}</span>
          {canDelete(r) ? <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-400" onClick={() => onDelete(r)} data-testid={`training-record-delete-${r.id}`}><Trash2 className="h-4 w-4" /></Button> : <span className="w-8 shrink-0" />}
        </div>))}
    </div>
  );
};
