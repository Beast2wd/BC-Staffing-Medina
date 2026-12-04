import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card, CardContent } from '../../components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { RecordCard, DesktopOnly, PhoneOnly } from '../../components/ui/record-card';
import { ShieldAlert, Lock, KeyRound, UserX, Timer } from 'lucide-react';
import { Navbar } from '../../components/layout/Navbar';

const TONE = { failed_login: 'text-amber-500', lockout: 'text-red-500', code_failed: 'text-red-500', code_wrong: 'text-amber-500', code_no_email: 'text-amber-500', idle_lock: 'text-sky-400', code_sent: 'text-muted-foreground', cs_delete_code: 'text-emerald-500' };
const STATS = [
  { kind: 'failed_login', label: 'Failed sign-ins', icon: UserX },
  { kind: 'lockout', label: 'Lockouts', icon: Lock },
  { kind: 'idle_lock', label: 'Idle locks', icon: Timer },
  { kind: 'code_wrong', label: 'Wrong codes', icon: KeyRound },
];
const when = (iso) => new Date(iso).toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function SecurityActivityPage() {
  const { api } = useAuth();
  const [days, setDays] = useState('7');
  const [kind, setKind] = useState('all');
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/security/events', { params: { days, kind: kind === 'all' ? '' : kind } }).then(r => setData(r.data)).catch(() => setData({ events: [], counts: {}, labels: {} }));
  }, [api, days, kind]);

  return (
    <div className="min-h-screen bg-background">
    <Navbar />
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8" data-testid="security-activity-page">
      <div>
        <h1 className="flex items-center gap-3 font-heading text-3xl font-bold uppercase tracking-wider"><ShieldAlert className="h-8 w-8 text-red-500" /> Security Activity</h1>
        <p className="text-sm text-muted-foreground">Failed sign-ins, lockouts, idle locks and email codes for your department.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {STATS.map(({ kind: k, label, icon: Icon }) => (
          <Card key={k}><CardContent className="p-4" data-testid={`security-stat-${k}`}>
            <Icon className={`mb-2 h-5 w-5 ${TONE[k]}`} />
            <div className="font-heading text-3xl font-bold">{data?.counts?.[k] || 0}</div>
            <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
          </CardContent></Card>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-40" data-testid="security-days"><SelectValue /></SelectTrigger>
          <SelectContent>{['1', '7', '30', '90'].map(d => <SelectItem key={d} value={d}>Last {d} day{d === '1' ? '' : 's'}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="w-52" data-testid="security-kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All activity</SelectItem>
            {Object.entries(data?.labels || {}).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {data && !data.events.length && <p className="py-10 text-center text-sm text-muted-foreground" data-testid="security-empty">No security activity in this period.</p>}
      <DesktopOnly>
        {!!data?.events.length && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm" data-testid="security-table">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr><th className="p-2">When</th><th className="p-2">Activity</th><th className="p-2">Account</th><th className="p-2">Address</th><th className="p-2">Details</th></tr>
              </thead>
              <tbody>
                {data.events.map(e => (
                  <tr key={e.id} className="border-t" data-testid={`security-row-${e.id}`}>
                    <td className="whitespace-nowrap p-2">{when(e.at)}</td>
                    <td className={`p-2 font-medium ${TONE[e.kind] || ''}`}>{e.label}</td>
                    <td className="p-2">{e.name || e.login_id || 'Unknown'}{e.rank ? <span className="text-xs text-muted-foreground"> · {e.rank}</span> : null}</td>
                    <td className="p-2 text-xs text-muted-foreground">{e.ip || '-'}</td>
                    <td className="p-2 text-xs text-muted-foreground">{e.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DesktopOnly>
      <PhoneOnly>
        <div className="space-y-2">
          {data?.events.map(e => (
            <RecordCard key={e.id} testId={`security-card-${e.id}`} title={<span className={TONE[e.kind]}>{e.label}</span>}
              lines={[<>{e.name || e.login_id || 'Unknown'}{e.rank ? ` · ${e.rank}` : ''}</>, when(e.at), e.detail, e.ip && `Address ${e.ip}`].filter(Boolean)} />
          ))}
        </div>
      </PhoneOnly>
    </div>
    </div>
  );
}
