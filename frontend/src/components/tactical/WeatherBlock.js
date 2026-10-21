import { CloudSun } from 'lucide-react';
import { WeatherLog, Block } from './BrushPanel';
import { wxOf } from './BenchmarksBar';

// Structure fire / MVC boards: weather log with "Pull current weather" (brush and hazmat panels carry their own).
export const WeatherBlock = ({ incident, act }) => {
  const wx = wxOf(incident);
  const last = (wx.weather_log || []).slice(-1)[0];
  const title = last ? `Weather · ${[last.temp, last.rh && `RH ${last.rh}`, last.wind].filter(Boolean).join(' · ')}` : 'Weather';
  return (
    <Block title={title} icon={CloudSun} testid="board-weather-block" defaultOpen={false} tone="text-sky-400">
      <WeatherLog brush={wx} act={act} closed={incident.status !== 'active'} hint="Wind drives fire spread, smoke and traffic hazards — pull or log a reading at size-up and on each change." />
    </Block>
  );
};
