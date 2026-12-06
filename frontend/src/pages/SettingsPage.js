import { useState, useEffect } from 'react';
import { Navbar } from '../components/layout/Navbar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Switch } from '../components/ui/switch';
import { Label } from '../components/ui/label';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { ChiefVolumeSetting } from '../components/chief/ChiefVolumeSetting';
import { ChiefPronunciations } from '../components/chief/ChiefPronunciations';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { useWebSocket } from '../contexts/WebSocketContext';
import { toast } from 'sonner';
import { Settings, Bell, RotateCcw, Wifi, WifiOff, Volume2, VolumeX, AlertTriangle, Mic, Tv } from 'lucide-react';
import { useFeatures, Feature } from '../context/FeaturesContext';
import { TruckChecksSettings } from '../components/admin/TruckChecksSettings';
import { CommandAccessSettings } from '../components/admin/CommandAccessSettings';
import { RidingPositionSettings } from '../components/admin/RidingPositionSettings';
import { ShiftStartSettings } from '../components/admin/ShiftStartSettings';
import { EmailNotificationSettings } from '../components/admin/EmailNotificationSettings';
import { SecuritySettings } from '../components/admin/SecuritySettings';
import { playTones } from '../utils/audioContext';

export const SettingsPage = () => {
  const { settings, updateSetting, resetSettings } = useSettings();
  const { isConnected } = useWebSocket();
  const { api, isAdmin } = useAuth();
  const { adminToggles, reload: reloadFeatures } = useFeatures();
  const [prefs, setPrefs] = useState(null);

  const handleAdminToggle = async (key, label, checked) => {
    try {
      await api.put('/tenants/settings/admin-toggles', { toggles: { [key]: checked } });
      await reloadFeatures();
      toast.success(checked ? `${label} turned on for your department` : `${label} turned off for your department`);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update');
    }
  };

  useEffect(() => { api.get('/users/me/preferences').then(r => setPrefs(r.data)).catch(() => setPrefs(null)); }, [api]);

  const handleToggleMinStaffing = async (checked) => savePrefs({ min_staffing_alerts: checked }, checked ? 'Minimum staffing alerts enabled' : 'Minimum staffing alerts turned off');
  const handleScopeChange = async (scope) => savePrefs({ min_staffing_alert_scope: scope }, scope === 'battalion' ? 'Alerts limited to your battalion' : 'Alerts for the whole department');
  const handleToggleChiefTalksBack = async (checked) => savePrefs({ chief_talks_back: checked }, checked ? 'Chief will read moves aloud before you confirm' : 'Chief talks back turned off');

  const savePrefs = async (body, successMsg) => {
    try {
      const { data } = await api.put('/users/me/preferences', body);
      setPrefs(data);
      window.dispatchEvent(new CustomEvent('min-staffing-pref-changed', { detail: data }));
      toast.success(successMsg);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update preference');
    }
  };

  const handleToggleToasts = (checked) => {
    updateSetting('showRealtimeToasts', checked);
    toast.success(checked ? 'Real-time notifications enabled' : 'Real-time notifications disabled');
  };

  const handleDurationChange = (value) => {
    updateSetting('toastDuration', parseInt(value));
    toast.success('Notification duration updated');
  };

  const handleToggleSound = (checked) => {
    updateSetting('soundEnabled', checked);
    if (checked) {
      // Play a test sound when enabling
      playNotificationSound();
      toast.success('Sound notifications enabled');
    } else {
      toast.success('Sound notifications disabled');
    }
  };

  // Function to play notification sound
  const playNotificationSound = () => playTones([[800, 0, 0.3]], 0.3);


  const handleReset = () => {
    resetSettings();
    toast.success('Settings reset to defaults');
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      
      <main className="container mx-auto px-4 py-6">
        <div className="flex items-center gap-3 mb-6">
          <Settings className="h-8 w-8 text-primary" />
          <div>
            <h1 className="text-3xl font-bold">Settings</h1>
            <p className="text-muted-foreground">Customize your notification preferences</p>
          </div>
        </div>

        <div className="max-w-2xl space-y-6">
          {/* Real-time Notifications Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5" />
                Real-time Notifications
              </CardTitle>
              <CardDescription>
                Control how you receive updates when other users make changes
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Toggle for showing toasts */}
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label htmlFor="toast-toggle" className="text-base">Show Toast Notifications</Label>
                  <p className="text-sm text-muted-foreground">
                    Display popup notifications when staffing changes are made by other users
                  </p>
                </div>
                <Switch
                  id="toast-toggle"
                  checked={settings.showRealtimeToasts}
                  onCheckedChange={handleToggleToasts}
                />
              </div>

              {/* Duration selector */}
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-base">Notification Duration</Label>
                  <p className="text-sm text-muted-foreground">
                    How long notifications stay visible on screen
                  </p>
                </div>
                <Select 
                  value={String(settings.toastDuration)} 
                  onValueChange={handleDurationChange}
                  disabled={!settings.showRealtimeToasts}
                >
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3000">3 seconds</SelectItem>
                    <SelectItem value="5000">5 seconds</SelectItem>
                    <SelectItem value="8000">8 seconds</SelectItem>
                    <SelectItem value="10000">10 seconds</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Sound toggle */}
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label htmlFor="sound-toggle" className="text-base flex items-center gap-2">
                    {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                    Sound Notifications
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Play an audio alert when notifications arrive
                  </p>
                </div>
                <Switch
                  id="sound-toggle"
                  checked={settings.soundEnabled}
                  onCheckedChange={handleToggleSound}
                  disabled={!settings.showRealtimeToasts}
                />
              </div>
            </CardContent>
          </Card>

          {prefs?.can_manage_min_staffing_alerts && (
            <Card data-testid="chief-talks-back-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Mic className="h-5 w-5 text-teal-500" />
                  Chief<sup className="text-[10px] font-normal ml-0.5">™</sup> — “Hey Chief” voice assistant
                </CardTitle>
                <CardDescription>
                  Say “Hey Chief” on any page or tap the Chief button. Chief takes spoken staffing orders (fill-ins, returns, sick calls, overtime), runs reports, gives the daily briefing and answers staffing questions. Nothing is recorded until you confirm — say “confirm” or tap.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="chief-talks-back-toggle" className="text-base">Read the move summary aloud</Label>
                    <p className="text-sm text-muted-foreground">Applies to your account only. You can still read the card on screen either way.</p>
                  </div>
                  <Switch id="chief-talks-back-toggle" checked={!!prefs.chief_talks_back} onCheckedChange={handleToggleChiefTalksBack} data-testid="chief-talks-back-toggle" />
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="chief-everywhere-toggle" className="text-base">Show Chief on all pages</Label>
                    <p className="text-sm text-muted-foreground">Floating Chief button in the corner of every page. Off hides it everywhere except Day of Staffing.</p>
                  </div>
                  <Switch id="chief-everywhere-toggle" checked={prefs.chief_everywhere !== false} onCheckedChange={(c) => savePrefs({ chief_everywhere: c }, c ? 'Chief is available on every page' : 'Chief hidden outside Day of Staffing')} data-testid="chief-everywhere-toggle" />
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="chief-wake-word-toggle" className="text-base">“Hey Chief” wake word</Label>
                    <p className="text-sm text-muted-foreground">On every page, say “Hey Chief…” and Chief opens and listens — no button needed. You can also say the whole order in one breath (“Hey Chief, move Castillo to Engine 10”). Needs mic permission. To avoid the mic pop-up on every reload, Chief only starts listening once your browser already remembers the mic — on iPad, tap Chief once and allow it, then set this site's Microphone to Allow (aA → Website Settings) or add the app to your Home Screen. On by default.</p>
                  </div>
                  <Switch id="chief-wake-word-toggle" checked={prefs.chief_wake_word !== false} onCheckedChange={(c) => savePrefs({ chief_wake_word: c }, c ? 'Wake word on — say “Hey Chief” on any page' : 'Wake word off — press the Chief button to talk')} data-testid="chief-wake-word-toggle" />
                </div>
                <div className="flex items-center justify-between gap-4 border-t pt-4">
                  <div className="space-y-0.5">
                    <Label className="text-base">Mic sensitivity</Label>
                    <p className="text-sm text-muted-foreground">Chief stops recording when you pause. Pick the environment you usually use it in so background noise doesn't keep it listening (or cut you off).</p>
                  </div>
                  <Select value={prefs.chief_mic_sensitivity || 'normal'} onValueChange={(v) => savePrefs({ chief_mic_sensitivity: v }, `Mic sensitivity set to ${v}`)}>
                    <SelectTrigger className="w-56" data-testid="chief-sensitivity-select"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="quiet">Quiet room — most sensitive</SelectItem>
                      <SelectItem value="normal">Normal — station / office</SelectItem>
                      <SelectItem value="loud">Loud — apparatus bay / in the truck</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <ChiefVolumeSetting value={prefs.chief_voice_volume || 'loud'} onChange={(v) => savePrefs({ chief_voice_volume: v }, `Chief voice set to ${v === 'bay' ? 'apparatus bay' : v}`)} />
                <ChiefPronunciations />
              </CardContent>
            </Card>
          )}

          {prefs?.can_manage_min_staffing_alerts && (
            <Card data-testid="min-staffing-alerts-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-red-500" />
                  Minimum Staffing Alerts
                </CardTitle>
                <CardDescription>
                  Immediate warning (bell + on-screen) whenever a station in your department is projected below its minimum staffing after a fill-in, overtime or leave change
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="min-staffing-toggle" className="text-base">Alert me when a station drops below minimum</Label>
                    <p className="text-sm text-muted-foreground">Battalion Chiefs and above can turn this off for their own account. Other chiefs are not affected.</p>
                  </div>
                  <Switch id="min-staffing-toggle" checked={prefs.min_staffing_alerts !== false} onCheckedChange={handleToggleMinStaffing} data-testid="min-staffing-alerts-toggle" />
                </div>
                {prefs.min_staffing_alerts !== false && (
                  <div className="flex items-center justify-between mt-4 pt-4 border-t">
                    <div className="space-y-0.5">
                      <Label className="text-base">Alert scope</Label>
                      <p className="text-sm text-muted-foreground">
                        {prefs.my_battalion_id ? `Your battalion: ${prefs.my_battalion_name}` : 'No battalion is linked to your account (set yourself as battalion chief in Station Management, or link a personnel record) — department-wide alerts apply.'}
                      </p>
                    </div>
                    <Select value={prefs.min_staffing_alert_scope || 'department'} onValueChange={handleScopeChange} disabled={!prefs.my_battalion_id}>
                      <SelectTrigger className="w-52" data-testid="min-staffing-scope-select"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="department">Whole department</SelectItem>
                        <SelectItem value="battalion">My battalion only</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {isAdmin && adminToggles.length > 0 && (
            <Card data-testid="department-features-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Tv className="h-5 w-5 text-red-500" />
                  Department Features
                </CardTitle>
                <CardDescription>Features your department can switch on or off itself. Anything not listed here is managed for you by BC Staffing 360.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {adminToggles.map(t => (
                  <div key={t.key} className="flex items-center justify-between" data-testid={`dept-feature-${t.key}`}>
                    <div className="space-y-0.5">
                      <Label htmlFor={`dept-toggle-${t.key}`} className="text-base">{t.label}</Label>
                      <p className="text-sm text-muted-foreground">
                        {t.available ? t.description : 'Not available on your plan yet — ask BC Staffing 360 to enable it.'}
                      </p>
                    </div>
                    <Switch id={`dept-toggle-${t.key}`} checked={t.available && t.enabled} disabled={!t.available} onCheckedChange={(v) => handleAdminToggle(t.key, t.label, v)} data-testid={`dept-feature-toggle-${t.key}`} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {isAdmin && <CommandAccessSettings />}

          {isAdmin && <ShiftStartSettings />}

          {isAdmin && <EmailNotificationSettings />}

          {isAdmin && <RidingPositionSettings />}

          {isAdmin && <SecuritySettings />}

          {isAdmin && <Feature k="truck_checks"><TruckChecksSettings /></Feature>}

          {/* Connection Status Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {isConnected ? <Wifi className="h-5 w-5 text-green-500" /> : <WifiOff className="h-5 w-5 text-yellow-500" />}
                Connection Status
              </CardTitle>
              <CardDescription>
                Real-time connection information
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <div className={`h-3 w-3 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-yellow-500'}`}></div>
                <span className="text-sm">
                  {isConnected ? 'Connected - Live updates active' : 'Connecting... Attempting to establish connection'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                {isConnected 
                  ? 'Your browser maintains a persistent connection to receive instant updates. If disconnected, it will automatically reconnect.'
                  : 'The system will automatically attempt to reconnect. Real-time updates may be delayed until connected.'}
              </p>
            </CardContent>
          </Card>

          {/* Reset Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <RotateCcw className="h-5 w-5" />
                Reset Settings
              </CardTitle>
              <CardDescription>
                Restore all settings to their default values
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" onClick={handleReset}>
                Reset to Defaults
              </Button>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default SettingsPage;
