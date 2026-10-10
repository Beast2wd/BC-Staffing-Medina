import { useState, useEffect } from 'react';
import { Card, CardContent } from '../ui/card';
import { useAuth } from '../../context/AuthContext';
import { 
  Sun, 
  Cloud, 
  CloudRain, 
  CloudSnow, 
  CloudLightning, 
  CloudDrizzle,
  CloudFog,
  CloudSun,
  Wind,
  Droplets,
  Thermometer,
  MapPin,
  RefreshCw,
  Settings2,
  Radar,
  ExternalLink,
  AlertTriangle,
  X,
  ChevronDown,
  ChevronUp,
  Flame
} from 'lucide-react';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../ui/tooltip';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../ui/popover';

// Icon mapping
const WEATHER_ICONS = {
  'sun': Sun,
  'cloud': Cloud,
  'cloud-sun': CloudSun,
  'cloud-rain': CloudRain,
  'cloud-snow': CloudSnow,
  'cloud-lightning': CloudLightning,
  'cloud-drizzle': CloudDrizzle,
  'cloud-fog': CloudFog
};

const getWeatherIcon = (iconName, className = "h-6 w-6") => {
  const IconComponent = WEATHER_ICONS[iconName] || Cloud;
  return <IconComponent className={className} />;
};

// Format date to day name
const formatDayName = (dateStr, index) => {
  if (index === 0) return 'Today';
  const date = new Date(dateStr + 'T12:00:00');
  return date.toLocaleDateString('en-US', { weekday: 'short' });
};

// Format last updated timestamp
const formatLastUpdated = (isoString) => {
  if (!isoString) return null;
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

// Heat index danger levels for firefighter safety
const getHeatWarning = (feelsLike) => {
  if (feelsLike >= 125) {
    return {
      level: 'extreme',
      label: 'EXTREME DANGER',
      message: 'Heat stroke highly likely. Limit outdoor operations.',
      color: 'bg-red-600 text-white',
      borderColor: 'border-red-600',
      iconColor: 'text-red-600'
    };
  }
  if (feelsLike >= 103) {
    return {
      level: 'danger',
      label: 'DANGER',
      message: 'Heat exhaustion/stroke risk. Mandatory hydration & rest cycles.',
      color: 'bg-orange-700 text-white',
      borderColor: 'border-orange-700',
      iconColor: 'text-orange-700'
    };
  }
  if (feelsLike >= 90) {
    return {
      level: 'extreme-caution',
      label: 'EXTREME CAUTION',
      message: 'Heat cramps & exhaustion possible. Increase hydration.',
      color: 'bg-orange-500 text-white',
      borderColor: 'border-orange-500',
      iconColor: 'text-orange-500'
    };
  }
  if (feelsLike >= 80) {
    return {
      level: 'caution',
      label: 'CAUTION',
      message: 'Fatigue possible with prolonged exposure.',
      color: 'bg-yellow-400 text-black',
      borderColor: 'border-yellow-400',
      iconColor: 'text-yellow-500'
    };
  }
  return null;
};

export const WeatherWidget = () => {
  const { api, user } = useAuth();
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [locationDialog, setLocationDialog] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [alertsDismissed, setAlertsDismissed] = useState(false);
  const [heatIndexOpen, setHeatIndexOpen] = useState(false);

  const isAdmin = user?.role === 'admin' || user?.role === 'battalion_chief' || user?.is_super_admin;

  const fetchWeather = async (lat, lon, showToast = false) => {
    try {
      setLoading(true);
      setError(null);
      const params = {};
      if (lat !== undefined && lon !== undefined) {
        params.latitude = lat;
        params.longitude = lon;
      }
      const response = await api.get('/weather/forecast', { params });
      setWeather(response.data);
      if (response.data?.location) {
        setCurrentLocation(response.data.location);
      }
      // Show notice if using cached data
      if (response.data?.rate_limited) {
        setError('Using cached data (service busy)');
      } else if (showToast) {
        toast.success('Weather updated');
      }
    } catch (err) {
      console.error('Failed to fetch weather:', err);
      const errorMsg = err.response?.data?.detail || 'Unable to load weather data';
      if (errorMsg.includes('rate limit')) {
        setError('Weather service busy - try again later');
      } else {
        setError('Unable to load weather data');
      }
    } finally {
      setLoading(false);
    }
  };

  // Per-device view override on top of the department's saved city: {type:'device'} or {type:'city', latitude, longitude, name}.
  // Sticks across reloads / pull-to-refresh; the widget ↻ button clears it and goes back to the department city.
  const OVERRIDE_KEY = 'weather.override';
  const DEVICE_LOC_KEY = 'weather.deviceLocation';
  const readOverride = () => { try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || 'null'); } catch { return null; } };
  const [override, setOverrideState] = useState(readOverride);
  const setOverride = (o) => { if (o) localStorage.setItem(OVERRIDE_KEY, JSON.stringify(o)); else localStorage.removeItem(OVERRIDE_KEY); setOverrideState(o); };
  const usingDeviceLocation = override?.type === 'device';

  const locateOnce = (opts) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, opts));

  // Wi-Fi-only iPads have no GPS chip: a precise fix often fails with POSITION_UNAVAILABLE, so try the
  // network/low-accuracy fix first, then a precise retry, then the last known position on this device.
  const locateDevice = async (opts = {}) => {
    if (!navigator.geolocation) throw new Error('unsupported');
    let lastErr = null;
    for (const o of [{ enableHighAccuracy: false, timeout: 20000, maximumAge: 5 * 60 * 1000 }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }]) {
      try {
        const pos = await locateOnce({ ...o, ...opts });
        const { latitude, longitude } = pos.coords;
        localStorage.setItem(DEVICE_LOC_KEY, JSON.stringify({ latitude, longitude, at: Date.now() }));
        return { latitude, longitude };
      } catch (e) { lastErr = e; if (e?.code === 1) break; }
    }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(DEVICE_LOC_KEY) || 'null'); } catch { cached = null; }
    if (cached?.latitude && Date.now() - (cached.at || 0) < 24 * 60 * 60 * 1000 && lastErr?.code !== 1) return { latitude: cached.latitude, longitude: cached.longitude, stale: true };
    throw lastErr || new Error('unavailable');
  };

  const loadWeather = async (showToast = false) => {
    const o = readOverride();
    if (o?.type === 'city' && o.latitude && o.longitude) { fetchWeather(o.latitude, o.longitude, showToast); return; }
    if (o?.type === 'device') {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(DEVICE_LOC_KEY) || 'null'); } catch { cached = null; }
      if (cached?.latitude) fetchWeather(cached.latitude, cached.longitude);   // instant, then refine
      try {
        const { latitude, longitude } = await locateDevice();
        const moved = !cached || Math.abs(cached.latitude - latitude) > 0.01 || Math.abs(cached.longitude - longitude) > 0.01;
        if (moved || !cached || showToast) fetchWeather(latitude, longitude, showToast);
      } catch { if (!cached) { toast.error('Location unavailable — showing the department city.'); setOverride(null); fetchWeather(); } }
      return;
    }
    fetchWeather(undefined, undefined, showToast);
  };

  // ↻ — refresh and go back to the department's saved city.
  const resetToDepartment = () => { setOverride(null); fetchWeather(undefined, undefined, true); };

  useEffect(() => {
    loadWeather();
    
    // Auto-refresh weather every 30 minutes
    const refreshInterval = setInterval(() => {
      loadWeather();
    }, 30 * 60 * 1000); // 30 minutes in milliseconds
    
    return () => clearInterval(refreshInterval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [saveAsDefault, setSaveAsDefault] = useState(false);

  // "Use My Current Location" — switches this device to GPS weather; the department's saved city is left alone.
  const handleDetectLocation = async () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser');
      return;
    }
    setDetecting(true);
    toast.info('Detecting your location...');
    try {
      const { latitude, longitude, stale } = await locateDevice();
      setOverride({ type: 'device' });
      setLocationDialog(false);
      toast.success(stale ? 'Using your last known location (GPS fix unavailable right now)' : 'Showing weather for your current location');
      await fetchWeather(latitude, longitude);
    } catch (err) {
      console.error('Geolocation error:', err);
      if (err.code === 1) toast.error('Location access denied', { description: 'iPhone/iPad: Settings → Privacy & Security → Location Services → Safari Websites → “While Using”. Then reload and try again.', duration: 10000 });
      else if (err.code === 2) toast.error('Location unavailable', { description: 'Your device couldn’t get a position fix. Check that Location Services is on (Settings → Privacy & Security → Location Services) and Wi-Fi is connected, then try again — or enter the city below.', duration: 10000 });
      else toast.error('Location request timed out. Try again, or enter the city below.');
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveManualLocation = async () => {
    if (!locationName.trim()) {
      toast.error('Please enter a location name');
      return;
    }

    try {
      setDetecting(true);
      toast.info('Looking up location...');
      
      // Use backend proxy for geocoding
      const geoResponse = await api.get('/weather/geocode', {
        params: { query: locationName.trim() }
      });
      
      const results = geoResponse.data.results;
      if (!results || results.length === 0) {
        toast.error('Location not found. Try a different city name or ZIP code.');
        return;
      }
      
      // Use the first result
      const location = results[0];
      const { latitude, longitude, display_name, name, region } = location;
      const locationDisplayName = display_name || `${name}, ${region}`;
      
      if (isAdmin && saveAsDefault) {
        await api.put('/weather/location', null, { params: { latitude, longitude, location_name: locationDisplayName } });
        setOverride(null);
        toast.success(`Department weather city set to ${locationDisplayName}`);
      } else {
        setOverride({ type: 'city', latitude, longitude, name: locationDisplayName });
        toast.success(`Showing weather for ${locationDisplayName}`);
      }
      setLocationDialog(false);
      setLocationName('');
      setSaveAsDefault(false);
      
      // Refresh weather with new location
      await fetchWeather(latitude, longitude);
    } catch (err) {
      console.error('Manual location error:', err);
      if (err.response?.status === 404) {
        toast.error('Location not found. Try a different city name or ZIP code.');
      } else {
        toast.error('Failed to find location. Please check your entry and try again.');
      }
    } finally {
      setDetecting(false);
    }
  };

  if (loading) {
    return (
      <Card className="bg-gradient-to-r from-sky-500/10 to-blue-500/10 border-sky-200/50 dark:border-sky-800/50">
        <CardContent className="p-4">
          <div className="flex items-center justify-center gap-2 text-muted-foreground">
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span className="text-sm">Loading weather...</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="bg-gradient-to-r from-amber-500/10 to-orange-500/10 border-amber-200/50 dark:border-amber-800/50">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{error}</span>
            <Button variant="ghost" size="sm" onClick={resetToDepartment}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!weather) return null;

  const { current, forecast, alerts } = weather;
  const hasAlerts = alerts && alerts.length > 0 && !alertsDismissed;

  // Get alert severity color
  const getAlertColor = (severity) => {
    switch (severity?.toLowerCase()) {
      case 'extreme':
        return 'bg-red-600 border-red-700 text-white';
      case 'severe':
        return 'bg-orange-500 border-orange-600 text-white';
      case 'moderate':
        return 'bg-yellow-500 border-yellow-600 text-black';
      case 'minor':
        return 'bg-blue-500 border-blue-600 text-white';
      default:
        return 'bg-amber-500 border-amber-600 text-white';
    }
  };

  return (
    <>
      {/* Weather Alerts Banner */}
      {hasAlerts && (
        <Card className={`mb-2 ${getAlertColor(alerts[0]?.severity)} border-2 overflow-hidden`} data-testid="weather-alerts">
          <CardContent className="p-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-sm truncate">
                    {alerts[0]?.event || alerts[0]?.headline || 'Weather Alert'}
                  </h4>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {alerts.length > 1 && (
                      <span className="text-xs opacity-80 px-1.5 py-0.5 rounded bg-black/20">
                        +{alerts.length - 1} more
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 hover:bg-black/20"
                      onClick={() => setAlertsExpanded(!alertsExpanded)}
                    >
                      {alertsExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 hover:bg-black/20"
                      onClick={() => setAlertsDismissed(true)}
                      title="Dismiss alerts"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                
                {!alertsExpanded && alerts[0]?.headline && (
                  <p className="text-xs opacity-90 mt-1 line-clamp-1">
                    {alerts[0].headline}
                  </p>
                )}
                
                {alertsExpanded && (
                  <div className="mt-2 space-y-3">
                    {alerts.map((alert, index) => (
                      <div key={index} className={`${index > 0 ? 'pt-3 border-t border-white/20' : ''}`}>
                        {index > 0 && (
                          <h5 className="font-semibold text-sm mb-1">
                            {alert.event || alert.headline || 'Weather Alert'}
                          </h5>
                        )}
                        {alert.headline && (
                          <p className="text-xs opacity-90 mb-1">{alert.headline}</p>
                        )}
                        {alert.areas && (
                          <p className="text-xs opacity-80 mb-1">
                            <strong>Areas:</strong> {alert.areas}
                          </p>
                        )}
                        {alert.expires && (
                          <p className="text-xs opacity-80 mb-1">
                            <strong>Expires:</strong> {new Date(alert.expires).toLocaleString()}
                          </p>
                        )}
                        {alert.description && (
                          <p className="text-xs opacity-90 mt-2 whitespace-pre-line">
                            {alert.description.substring(0, 500)}{alert.description.length > 500 ? '...' : ''}
                          </p>
                        )}
                        {alert.instruction && (
                          <p className="text-xs opacity-90 mt-2 font-medium">
                            <strong>Instructions:</strong> {alert.instruction}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="bg-gradient-to-r from-sky-500/10 via-blue-500/10 to-indigo-500/10 border-sky-200/50 dark:border-sky-800/50 overflow-hidden" data-testid="weather-widget">
        <CardContent className="p-3 sm:p-4">
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            {/* Current Weather - with heat warning background */}
            {(() => {
              const heatWarning = current.feels_like ? getHeatWarning(current.feels_like) : null;
              const currentWeatherContent = (
                <div 
                  className={`flex items-center gap-4 lg:pr-4 p-3 -m-3 lg:mr-0 rounded-lg transition-colors ${
                    heatWarning 
                      ? `${heatWarning.color} cursor-help` 
                      : ''
                  }`}
                  data-testid={heatWarning ? "heat-warning" : undefined}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-full ${heatWarning ? 'bg-black/20' : 'bg-sky-500/20'} ${heatWarning ? 'text-current' : 'text-sky-600 dark:text-sky-400'}`}>
                      {heatWarning ? <Flame className="h-8 w-8 animate-pulse" /> : getWeatherIcon(current.icon, "h-8 w-8")}
                    </div>
                    <div>
                      {weather.location && (
                        <p className={`text-xs font-medium flex items-center gap-1 mb-0.5 ${heatWarning ? 'opacity-90' : 'text-sky-600 dark:text-sky-400'}`}>
                          <MapPin className="h-3 w-3" />
                          {override?.type === 'city' && override.name ? override.name
                            : weather.location.city && weather.location.region 
                            ? `${weather.location.city}, ${weather.location.region}`
                            : weather.location.name || 'Unknown Location'}
                          {usingDeviceLocation && <span className="ml-1 rounded-full border border-current/40 px-1.5 text-[10px] uppercase tracking-wide opacity-80" title="Weather for where this device is right now — press ↻ to go back to the department city" data-testid="weather-current-location-badge">Current location</span>}
                          {override?.type === 'city' && <span className="ml-1 rounded-full border border-current/40 px-1.5 text-[10px] uppercase tracking-wide opacity-80" title="Custom city on this device — press ↻ to go back to the department city" data-testid="weather-custom-city-badge">Custom</span>}
                        </p>
                      )}
                      <div className="flex items-baseline gap-1">
                        <span className={`text-3xl font-bold ${heatWarning ? '' : 'text-foreground'}`}>{current.temperature}°</span>
                        <span className={`text-sm ${heatWarning ? 'opacity-80' : 'text-muted-foreground'}`}>F</span>
                      </div>
                      <p className={`text-xs ${heatWarning ? 'opacity-80' : 'text-muted-foreground'}`}>{current.description}</p>
                    </div>
                  </div>
                  
                  {/* Current Details */}
                  <div className={`flex flex-col gap-1 text-xs ${heatWarning ? '' : ''}`}>
                    {heatWarning && (
                      <div className={`flex items-center gap-1.5 font-semibold`}>
                        <span>{heatWarning.label}</span>
                      </div>
                    )}
                    {current.feels_like !== undefined && (
                      <div className={`flex items-center gap-1.5 ${heatWarning ? 'opacity-90' : 'text-muted-foreground'}`}>
                        <Thermometer className={`h-3.5 w-3.5 ${heatWarning ? '' : 'text-orange-500'}`} />
                        <span>Feels {current.feels_like}°</span>
                      </div>
                    )}
                    <div className={`flex items-center gap-1.5 ${heatWarning ? 'opacity-90' : 'text-muted-foreground'}`}>
                      <Droplets className={`h-3.5 w-3.5 ${heatWarning ? '' : 'text-blue-500'}`} />
                      <span>{current.humidity}%</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${heatWarning ? 'opacity-90' : 'text-muted-foreground'}`}>
                      <Wind className={`h-3.5 w-3.5 ${heatWarning ? '' : 'text-slate-500'}`} />
                      <span>{current.wind_direction} {current.wind_speed} mph</span>
                    </div>
                  </div>
                </div>
              );

              // Heat Index Safety Chart content
              const heatIndexChartContent = (
                <div className="p-3">
                  <p className="font-semibold text-white text-sm mb-2">Heat Index Safety Levels</p>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded bg-yellow-400 flex-shrink-0"></div>
                      <span className="text-xs text-slate-300">
                        <span className="font-medium text-yellow-400">80-89°F</span> - Caution: Fatigue possible
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded bg-orange-500 flex-shrink-0"></div>
                      <span className="text-xs text-slate-300">
                        <span className="font-medium text-orange-500">90-102°F</span> - Extreme Caution: Cramps/exhaustion
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded bg-orange-700 flex-shrink-0"></div>
                      <span className="text-xs text-slate-300">
                        <span className="font-medium text-orange-600">103-124°F</span> - Danger: Heat stroke risk
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded bg-red-600 flex-shrink-0"></div>
                      <span className="text-xs text-slate-300">
                        <span className="font-medium text-red-500">125°F+</span> - Extreme Danger: Heat stroke likely
                      </span>
                    </div>
                  </div>
                  {heatWarning && (
                    <p className="text-xs text-slate-400 mt-2 pt-2 border-t border-slate-700">
                      Current: {heatWarning.message}
                    </p>
                  )}
                  {!heatWarning && (
                    <p className="text-xs text-slate-400 mt-2 pt-2 border-t border-slate-700">
                      Current conditions are within safe heat index levels.
                    </p>
                  )}
                </div>
              );

              // Use Popover for click support (mobile) with hover behavior on desktop
              return (
                <div className="lg:border-r lg:border-sky-200/30 dark:lg:border-sky-700/30 lg:pr-4">
                  {/* Desktop: Tooltip on hover */}
                  <div className="hidden sm:block">
                    <TooltipProvider>
                      <Tooltip delayDuration={300}>
                        <TooltipTrigger asChild>
                          {currentWeatherContent}
                        </TooltipTrigger>
                        <TooltipContent 
                          side="bottom" 
                          className="w-72 p-0 bg-slate-900 border border-slate-700"
                          data-testid="heat-index-tooltip"
                        >
                          {heatIndexChartContent}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  {/* Mobile: Popover on click/tap */}
                  <div className="sm:hidden">
                    <Popover open={heatIndexOpen} onOpenChange={setHeatIndexOpen}>
                      <PopoverTrigger asChild>
                        <div className="cursor-pointer">
                          {currentWeatherContent}
                        </div>
                      </PopoverTrigger>
                      <PopoverContent 
                        side="bottom" 
                        className="w-72 p-0 bg-slate-900 border border-slate-700"
                        data-testid="heat-index-popover"
                      >
                        {heatIndexChartContent}
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              );
            })()}

            {/* 3-Day Forecast */}
            <div className="flex-1 grid grid-cols-3 gap-2 sm:gap-3">
              {forecast.map((day, index) => {
                const isToday = index === 0;
                const radarUrl = isToday && weather.location 
                  ? `https://www.windy.com/?${weather.location.latitude},${weather.location.longitude},10,radar`
                  : null;
                
                return (
                  <div 
                    key={day.date} 
                    className={`text-center p-2 rounded-lg transition-all ${
                      isToday 
                        ? 'bg-sky-500/20 dark:bg-sky-500/10 cursor-pointer hover:bg-sky-500/30 dark:hover:bg-sky-500/20 hover:scale-105' 
                        : 'bg-white/50 dark:bg-slate-800/50'
                    }`}
                    onClick={() => {
                      if (isToday && radarUrl) {
                        window.open(radarUrl, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    title={isToday ? "Click to view live radar" : ""}
                    role={isToday ? "button" : undefined}
                  >
                    <p className="text-xs font-medium text-muted-foreground mb-1 flex items-center justify-center gap-1">
                      {formatDayName(day.date, index)}
                      {isToday && (
                        <ExternalLink className="h-2.5 w-2.5 text-sky-500" />
                      )}
                    </p>
                    <div className="flex justify-center mb-1 text-sky-600 dark:text-sky-400">
                      {getWeatherIcon(day.icon, "h-5 w-5")}
                    </div>
                    <div className="flex justify-center items-baseline gap-1 text-sm">
                      <span className="font-semibold">{day.temp_high}°</span>
                      <span className="text-muted-foreground text-xs">{day.temp_low}°</span>
                    </div>
                    <div className="flex justify-center gap-2 mt-1 text-[10px] text-muted-foreground">
                      <span className="flex items-center gap-0.5">
                        <Droplets className="h-2.5 w-2.5 text-blue-400" />
                        {day.humidity}%
                      </span>
                      {day.precipitation_chance > 0 && (
                        <span className="flex items-center gap-0.5">
                          <CloudRain className="h-2.5 w-2.5 text-blue-400" />
                          {day.precipitation_chance}%
                        </span>
                      )}
                    </div>
                    {isToday && (
                      <p className="text-[9px] text-sky-500 mt-1 font-medium">
                        Live Radar
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Action Buttons & Last Updated */}
            <div className="flex flex-col items-end gap-1 lg:ml-2">
              <div className="flex items-center gap-1">
                {/* Refresh Button */}
                <Button 
                  variant="ghost" 
                  size="sm"
                  onClick={resetToDepartment}
                  disabled={loading}
                  data-testid="weather-refresh-btn"
                  title={override ? "Refresh — back to the department's saved city" : 'Refresh weather'}
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </Button>
                
                {/* Settings Button (Admin only) */}
                {isAdmin && (
                  <Button 
                    variant="ghost" 
                    size="sm"
                    onClick={() => setLocationDialog(true)}
                    data-testid="weather-settings-btn"
                    title="Weather location settings"
                  >
                    <Settings2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              
              {/* Last Updated Timestamp */}
              {weather.updated_at && (
                <span className="text-[10px] text-muted-foreground/70" title={new Date(weather.updated_at).toLocaleString()}>
                  Updated {formatLastUpdated(weather.updated_at)}
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Location Settings Dialog */}
      <Dialog open={locationDialog} onOpenChange={setLocationDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5" />
              Weather Location Settings
            </DialogTitle>
            <DialogDescription>
              Your department&apos;s saved city is the default. Pick a different view for this device — it sticks through page refreshes until you press ↻ on the widget.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {override && (
              <div className="flex items-center justify-between rounded-md border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-sm" data-testid="weather-override-status">
                <span>Showing: <span className="font-medium">{override.type === 'device' ? 'your current location' : override.name}</span></span>
                <Button size="sm" variant="ghost" onClick={() => { resetToDepartment(); setLocationDialog(false); }} data-testid="weather-back-to-department-btn"><RefreshCw className="h-3.5 w-3.5 mr-1" /> Department city</Button>
              </div>
            )}
            {/* Auto-detect option */}
            <div className="space-y-2">
              <Label>Auto-Detect Location</Label>
              <Button 
                onClick={handleDetectLocation} 
                disabled={detecting}
                className="w-full"
                variant="outline"
                data-testid="weather-use-current-location-btn"
              >
                {detecting ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Detecting...
                  </>
                ) : (
                  <>
                    <MapPin className="h-4 w-4 mr-2" />
                    Use My Current Location
                  </>
                )}
              </Button>
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">Or</span>
              </div>
            </div>

            {/* Manual entry */}
            <div className="space-y-2">
              <Label htmlFor="location">Enter Location</Label>
              <div className="flex gap-2">
                <Input
                  id="location"
                  placeholder="e.g., San Antonio, TX or 78205"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveManualLocation()}
                  data-testid="weather-city-input"
                />
                <Button 
                  onClick={handleSaveManualLocation}
                  disabled={detecting || !locationName.trim()}
                  data-testid="weather-set-city-btn"
                >
                  {detecting ? <RefreshCw className="h-4 w-4 animate-spin" /> : 'Set'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Enter a city name, ZIP code, or address
              </p>
              {isAdmin && (
                <label className="flex items-center gap-2 text-sm cursor-pointer" data-testid="weather-save-default-label">
                  <input type="checkbox" className="h-4 w-4 accent-sky-600" checked={saveAsDefault} onChange={(e) => setSaveAsDefault(e.target.checked)} data-testid="weather-save-default-checkbox" />
                  Save as the department&apos;s default city (everyone)
                </label>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setLocationDialog(false)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default WeatherWidget;
