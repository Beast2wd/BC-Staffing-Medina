import { useCallback, useEffect, useState } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Badge } from '../../components/ui/badge';
import { toast } from 'sonner';
import { Tv, KeyRound, Trash2, Megaphone, ExternalLink, RotateCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { QRCodeSVG } from 'qrcode.react';

// BC / Admin: one display link per station (code shown once per rotation) + announcements that appear on the TVs.
export const StationDisplaysPage = () => {
  const { api, isAdmin, isBattalionChief } = useAuth();
  const { stations, fetchAllData } = useStaffing();
  const [links, setLinks] = useState([]);
  const [fresh, setFresh] = useState({});           // station_id -> code just generated (only time it's shown)
  const [anns, setAnns] = useState([]);
  const [text, setText] = useState('');
  const [target, setTarget] = useState('all');
  const [hours, setHours] = useState('24');
  const canManageLinks = isAdmin || isBattalionChief;

  const load = useCallback(async () => {
    try {
      const [a] = await Promise.all([api.get('/display/announcements')]);
      setAnns(a.data);
      if (canManageLinks) setLinks((await api.get('/display/links')).data);
    } catch { toast.error('Could not load station displays'); }
  }, [api, canManageLinks]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!stations.length) fetchAllData(); }, [stations.length, fetchAllData]);

  const generate = async (station) => {
    try {
      const r = await api.post('/display/links', { station_id: station.id });
      setFresh(f => ({ ...f, [station.id]: r.data.code }));
      toast.success(`Station ${station.station_number}: new access code ready`);
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Failed'); }
  };
  const revoke = async (link) => {
    if (!window.confirm(`Revoke the display link for Station ${link.station_number}? Every TV using it signs out on its next refresh.`)) return;
    try { await api.delete(`/display/links/${link.id}`); setFresh(f => ({ ...f, [link.station_id]: undefined })); load(); } catch { toast.error('Failed'); }
  };
  const post = async () => {
    if (!text.trim()) return;
    try {
      await api.post('/display/announcements', { text, station_id: target === 'all' ? null : target, hours: Number(hours) || 24 });
      setText(''); toast.success('Posted to the station screens'); load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Failed'); }
  };
  const remove = async (id) => { try { await api.delete(`/display/announcements/${id}`); load(); } catch { toast.error('Failed'); } };

  const origin = window.location.origin;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8" data-testid="station-displays-page">
        <div>
          <h1 className="font-heading text-3xl sm:text-4xl flex items-center gap-3"><Tv className="h-8 w-8 text-red-500" /> Station Display Boards</h1>
          <p className="text-muted-foreground mt-1">Open the station's link on the TV browser once, enter the access code, and it stays on the board: today's riders, open seats, who's off, weather, your announcements and a banner the moment a command board opens.</p>
        </div>

        <Card data-testid="display-announcements-card">
          <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Megaphone className="h-5 w-5 text-amber-500" /> Announcements</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-[1fr_12rem_8rem_auto] items-start">
              <Textarea value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Hose testing at 1300 — Engine 15 and Engine 10 report to the training field" rows={2} maxLength={400} data-testid="announcement-text" />
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger data-testid="announcement-target"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">Every station</SelectItem>{stations.map(s => <SelectItem key={s.id} value={s.id}>Station {s.station_number}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={hours} onValueChange={setHours}>
                <SelectTrigger data-testid="announcement-hours"><SelectValue /></SelectTrigger>
                <SelectContent>{[['4', '4 hours'], ['12', '12 hours'], ['24', '24 hours'], ['48', '2 days'], ['168', '1 week']].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
              </Select>
              <Button onClick={post} disabled={!text.trim()} data-testid="announcement-post">Post</Button>
            </div>
            {anns.length === 0 ? <p className="text-sm text-muted-foreground">Nothing on the screens right now.</p> : (
              <ul className="divide-y rounded-lg border">
                {anns.map(a => (
                  <li key={a.id} className="flex items-start justify-between gap-3 px-3 py-2" data-testid={`announcement-${a.id}`}>
                    <div className="min-w-0"><p className="text-sm">{a.text}</p><p className="text-xs text-muted-foreground">{a.station_id ? `Station ${stations.find(s => s.id === a.station_id)?.station_number || '?'}` : 'Every station'} · by {a.by} · until {new Date(a.expires_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p></div>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 shrink-0" onClick={() => remove(a.id)} data-testid={`announcement-remove-${a.id}`}><Trash2 className="h-4 w-4" /></Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {canManageLinks && (
          <Card data-testid="display-links-card">
            <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><KeyRound className="h-5 w-5 text-emerald-500" /> TV links &amp; access codes</CardTitle></CardHeader>
            <CardContent>
              <div className="grid gap-3 md:grid-cols-2">
                {stations.map(s => {
                  const link = links.find(l => l.station_id === s.id);
                  const url = `${origin}/display/${s.station_number}`;
                  return (
                    <div key={s.id} className="rounded-xl border p-4 space-y-2" data-testid={`display-station-${s.id}`}>
                      <div className="flex items-center justify-between">
                        <h3 className="font-heading text-xl">Station {s.station_number}</h3>
                        {link ? <Badge variant="secondary" data-testid={`display-status-${s.id}`}>Linked · {link.claimed || 0} TV{link.claimed === 1 ? '' : 's'} connected</Badge> : <Badge variant="outline">Not set up</Badge>}
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="rounded-lg bg-white p-1.5 shrink-0" title="Scan on the TV device (or an iPad to mirror) to open this station's display" data-testid={`display-qr-${s.id}`}>
                          <QRCodeSVG value={url} size={88} level="M" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <a href={url} target="_blank" rel="noreferrer" className="text-sm text-primary inline-flex items-center gap-1 break-all" data-testid={`display-url-${s.id}`}>{url} <ExternalLink className="h-3.5 w-3.5" /></a>
                          <p className="text-xs text-muted-foreground">Scan with the TV device's camera, or with an iPad and mirror it to the TV (Roku / Apple TV via AirPlay). Then enter the access code below.</p>
                        </div>
                      </div>
                      {fresh[s.id] ? (
                        <p className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 px-3 py-2 font-heading text-2xl tracking-[0.25em] text-center" data-testid={`display-code-${s.id}`}>{fresh[s.id]}</p>
                      ) : link ? <p className="text-xs text-muted-foreground">Access code is only shown when generated. Rotate to get a new one; TVs already connected stay on.</p> : null}
                      <div className="flex gap-2">
                        <Button size="sm" variant={link ? 'outline' : 'default'} onClick={() => generate(s)} data-testid={`display-generate-${s.id}`}>{link ? <><RotateCw className="h-3.5 w-3.5 mr-1" /> Rotate code</> : <><KeyRound className="h-3.5 w-3.5 mr-1" /> Create link &amp; code</>}</Button>
                        {link && <Button size="sm" variant="ghost" className="text-red-500" onClick={() => revoke(link)} data-testid={`display-revoke-${s.id}`}><Trash2 className="h-3.5 w-3.5 mr-1" /> Revoke</Button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
};
