import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, Trash2, Lock, ShieldCheck, Mic } from 'lucide-react';
import { formatDateRange } from '../../utils/dateUtils';

const OUTCOME = {
  confirmed: ['Confirmed', 'bg-green-600'], partial: ['Partial', 'bg-amber-500'], failed: ['Failed', 'bg-red-600'], cancelled: ['Cancelled', 'bg-muted text-foreground'],
  edited: ['Edited manually', 'bg-sky-600'], answered: ['Question answered', 'bg-indigo-500'], report_opened: ['Report opened', 'bg-teal-600'], pending: ['Pending', 'bg-muted text-foreground'], not_understood: ['Not understood', 'bg-muted text-foreground'],
};
const fmt = (iso) => iso ? new Date(iso).toLocaleString() : '—';

const EntryRow = ({ e, isAdmin, onAction }) => {
  const [label, color] = OUTCOME[e.outcome] || [e.outcome, 'bg-muted'];
  return (
    <TableRow data-testid={`chief-log-row-${e.id}`}>
      <TableCell className="whitespace-nowrap text-xs">{e.dept_time || fmt(e.created_at)}<div className="text-muted-foreground">for {e.date}</div></TableCell>
      <TableCell className="text-xs">{e.user_name}<div className="text-muted-foreground capitalize">{(e.user_role || '').replace('_', ' ')}</div></TableCell>
      <TableCell className="max-w-xs"><p className="italic text-sm" data-testid="chief-log-transcript">“{e.transcript}”</p></TableCell>
      <TableCell className="text-xs">
        {e.orders?.length > 0 && <ul className="list-disc pl-4 space-y-0.5">{e.orders.map((o, i) => <li key={i}>{o.summary}{e.results?.[i]?.error && <span className="text-red-500"> — {e.results[i].error}</span>}</li>)}</ul>}
        {e.answer && <p>{e.answer}</p>}
        {e.report && <p className="text-muted-foreground">{e.report.title}{e.report.start_date ? ` · ${e.report.start_date}${e.report.end_date && e.report.end_date !== e.report.start_date ? ` → ${e.report.end_date}` : ''}` : ''} · {e.report.action}</p>}
        {e.clarification && <p className="text-amber-600 dark:text-amber-400">{e.clarification}</p>}
      </TableCell>
      <TableCell><Badge className={color}>{label}</Badge>{e.confirmed_by_voice && <div className="text-[10px] text-muted-foreground mt-1">by voice</div>}{e.archived && <div className="text-[10px] text-muted-foreground mt-1">archived {fmt(e.archived_at)} by {e.archived_by}{e.archive_reason ? ` — ${e.archive_reason}` : ''}</div>}</TableCell>
      {isAdmin && (
        <TableCell className="whitespace-nowrap">
          {e.archived
            ? <Button size="sm" variant="outline" onClick={() => onAction('restore', e)} data-testid={`chief-log-restore-${e.id}`}><ArchiveRestore className="h-3.5 w-3.5 mr-1" /> Restore</Button>
            : <Button size="sm" variant="outline" onClick={() => onAction('archive', e)} data-testid={`chief-log-archive-${e.id}`}><Archive className="h-3.5 w-3.5 mr-1" /> Archive</Button>}
          <Button size="sm" variant="ghost" className="text-red-500 ml-1" onClick={() => onAction('delete', e)} data-testid={`chief-log-delete-${e.id}`}><Trash2 className="h-3.5 w-3.5 mr-1" /> Delete</Button>
        </TableCell>
      )}
    </TableRow>
  );
};

const LogTable = ({ rows, isAdmin, onAction, empty }) => (
  rows.length === 0 ? <p className="text-sm text-muted-foreground italic py-6 text-center">{empty}</p> : (
    <Table>
      <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Officer</TableHead><TableHead>Transcript</TableHead><TableHead>Parsed order / answer</TableHead><TableHead>Outcome</TableHead>{isAdmin && <TableHead>Admin</TableHead>}</TableRow></TableHeader>
      <TableBody>{rows.map(e => <EntryRow key={e.id} e={e} isAdmin={isAdmin} onAction={onAction} />)}</TableBody>
    </Table>
  )
);

// Reports → "Chief Voice Command": locked transcript record. Only admins archive / delete; every such action is audited.
export const ChiefVoiceReport = ({ startDate, endDate }) => {
  const { api, user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [active, setActive] = useState([]);
  const [archived, setArchived] = useState([]);
  const [audit, setAudit] = useState([]);
  const [pending, setPending] = useState(null); // { action, entry }
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const params = { start_date: startDate, end_date: endDate };
    try {
      const [a, b, c] = await Promise.all([
        api.get('/voice-command/log', { params: { ...params, archived: false } }),
        api.get('/voice-command/log', { params: { ...params, archived: true } }),
        api.get('/voice-command/audit', { params }),
      ]);
      setActive(a.data); setArchived(b.data); setAudit(c.data);
    } catch { toast.error('Failed to load Chief log'); }
  }, [api, startDate, endDate]);
  useEffect(() => { load(); }, [load]);

  const run = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const { action, entry } = pending;
      if (action === 'archive') await api.post(`/voice-command/log/${entry.id}/archive`, { reason });
      else if (action === 'restore') await api.post(`/voice-command/log/${entry.id}/unarchive`, { reason });
      else await api.delete(`/voice-command/log/${entry.id}`, { params: { reason } });
      toast.success(action === 'delete' ? 'Entry deleted — audit recorded' : action === 'archive' ? 'Entry archived — audit recorded' : 'Entry restored — audit recorded');
      setPending(null); setReason('');
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Action failed'); }
    finally { setBusy(false); }
  };

  const stats = { total: active.length + archived.length, confirmed: [...active, ...archived].filter(e => e.outcome === 'confirmed').length, questions: [...active, ...archived].filter(e => e.intent === 'question').length, voice: [...active, ...archived].filter(e => e.confirmed_by_voice).length };

  return (
    <div className="space-y-6" data-testid="chief-voice-report">
      <div className="text-center pb-4 border-b">
        <h2 className="font-heading text-2xl uppercase font-bold flex items-center justify-center gap-2"><Mic className="h-6 w-6 text-teal-500" /> Chief<sup className="text-xs font-normal ml-0.5">™</sup> Voice Command</h2>
        <p className="text-muted-foreground">{formatDateRange(startDate, endDate)}</p>
        <p className="text-xs text-muted-foreground mt-2 flex items-center justify-center gap-1"><Lock className="h-3 w-3" /> Locked transcript record — entries can't be edited. Admins may archive or delete; every such action is written to the audit trail.</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[['Voice entries', stats.total], ['Confirmed orders', stats.confirmed], ['Questions asked', stats.questions], ['Confirmed by voice', stats.voice]].map(([l, v]) => (
          <div key={l} className="p-4 bg-muted rounded-lg text-center"><p className="text-2xl font-bold">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
        ))}
      </div>
      <Tabs defaultValue="active">
        <TabsList>
          <TabsTrigger value="active" data-testid="chief-tab-active">Active ({active.length})</TabsTrigger>
          <TabsTrigger value="archived" data-testid="chief-tab-archived">Archived ({archived.length})</TabsTrigger>
          <TabsTrigger value="audit" data-testid="chief-tab-audit"><ShieldCheck className="h-3.5 w-3.5 mr-1" /> Audit ({audit.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="active"><LogTable rows={active} isAdmin={isAdmin} onAction={(action, entry) => setPending({ action, entry })} empty="No Chief voice entries in this range." /></TabsContent>
        <TabsContent value="archived"><LogTable rows={archived} isAdmin={isAdmin} onAction={(action, entry) => setPending({ action, entry })} empty="Nothing archived in this range." /></TabsContent>
        <TabsContent value="audit">
          {audit.length === 0 ? <p className="text-sm text-muted-foreground italic py-6 text-center">No archive or delete actions in this range.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Action</TableHead><TableHead>By</TableHead><TableHead>Entry</TableHead><TableHead>Reason</TableHead></TableRow></TableHeader>
              <TableBody>
                {audit.map(a => (
                  <TableRow key={a.id} data-testid={`chief-audit-row-${a.id}`}>
                    <TableCell className="text-xs whitespace-nowrap">{a.dept_time || fmt(a.at)}</TableCell>
                    <TableCell><Badge className={a.action === 'delete' ? 'bg-red-600' : a.action === 'archive' ? 'bg-amber-500' : 'bg-green-600'}>{a.action}</Badge></TableCell>
                    <TableCell className="text-xs">{a.by_name}<div className="text-muted-foreground capitalize">{(a.by_role || '').replace('_', ' ')}</div></TableCell>
                    <TableCell className="text-xs max-w-sm"><span className="italic">“{a.entry?.transcript}”</span><div className="text-muted-foreground">{a.entry?.user_name} · {a.entry?.dept_time} · {a.entry?.outcome}</div>{a.entry?.orders?.length > 0 && <div>{a.entry.orders.join('; ')}</div>}</TableCell>
                    <TableCell className="text-xs">{a.reason || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o) { setPending(null); setReason(''); } }}>
        <DialogContent className="max-w-md" data-testid="chief-log-action-dialog">
          <DialogHeader>
            <DialogTitle className="font-heading uppercase">{pending?.action === 'delete' ? 'Delete entry' : pending?.action === 'archive' ? 'Archive entry' : 'Restore entry'}</DialogTitle>
            <DialogDescription>{pending?.action === 'delete' ? 'The transcript is removed permanently. A copy of what was said and who deleted it is kept in the audit trail.' : 'This is recorded in the audit trail with your name and the time.'}</DialogDescription>
          </DialogHeader>
          {pending && <p className="text-sm italic rounded-md bg-muted/40 p-3">“{pending.entry.transcript}”</p>}
          <div>
            <Label>Reason (optional)</Label>
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="chief-log-action-reason" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setPending(null); setReason(''); }}>Cancel</Button>
            <Button onClick={run} disabled={busy} variant={pending?.action === 'delete' ? 'destructive' : 'default'} data-testid="chief-log-action-confirm">{pending?.action === 'delete' ? 'Delete' : pending?.action === 'archive' ? 'Archive' : 'Restore'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
