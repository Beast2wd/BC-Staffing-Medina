import { useEffect, useMemo, useState } from 'react';
import { Loader2, Users, History } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { FormViewer } from '../tactical/IcsFormsDialog';
import { FormActivityDialog } from './FormActivityDialog';

// Shared ICS form editor: live-merge with other editors, lock/unlock by the sharer or an officer.
export const SharedFormViewer = ({ docId, onBack, fullPage = true }) => {
  const { api } = useAuth();
  const [doc, setDoc] = useState(null);
  const [activity, setActivity] = useState(false);
  useEffect(() => { api.get(`/tactical/shared-ics-forms/${docId}`).then(r => setDoc(r.data)).catch(() => toast.error('Shared form not found')); }, [api, docId]);
  const urls = useMemo(() => doc ? { pdf: `/tactical/ics-forms-catalog/${doc.code}/pdf`, values: `/tactical/shared-ics-forms/${docId}`, filled: `/tactical/shared-ics-forms/${docId}/filled.pdf`, attachments: `/tactical/ics-attachments/shared/${docId}` } : null, [doc, docId]);
  const toggleLock = async () => {
    try { const r = await api.post(`/tactical/shared-ics-forms/${docId}/lock`, { locked: !doc.locked }); setDoc(d => ({ ...d, ...r.data })); toast.success(r.data.locked ? `ICS ${doc.code} locked` : `ICS ${doc.code} unlocked`); return r.data; }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not change the lock'); return null; }
  };
  if (!doc) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-sky-300" data-testid="shared-viewer-incident"><Users className="mr-1 inline h-4 w-4" />{doc.incident_label} · shared by {doc.created_by}</p>
        <Button size="sm" variant="ghost" onClick={() => setActivity(true)} className="ml-auto gap-1 text-sky-200" data-testid="shared-activity-btn"><History className="h-4 w-4" /> Activity{doc.activity?.length ? ` (${doc.activity.length})` : ''}</Button>
      </div>
      <FormViewer form={{ code: doc.code, title: doc.title }} urls={urls} onBack={onBack} api={api} fullPage={fullPage} patch poll
        locked={!!doc.board_locked} lockedReason={doc.board_locked ? 'Command board locked — read only' : null}
        onToggleLock={doc.can_lock ? toggleLock : null} />
      <FormActivityDialog open={activity} onOpenChange={setActivity} docId={docId} api={api} code={doc.code} />
    </div>
  );
};
