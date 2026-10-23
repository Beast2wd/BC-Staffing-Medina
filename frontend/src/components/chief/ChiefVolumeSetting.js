import { useState } from 'react';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Slider } from '../ui/slider';
import { Volume2, Loader2 } from 'lucide-react';
import { useChiefAudio, setChiefVolume } from './useChiefAudio';

const LEVELS = ['normal', 'loud', 'bay'];
const LABEL = { normal: 'Normal — office / day room', loud: 'Loud — iPad on the command board', bay: 'Apparatus bay — in the truck, engines running' };

// Chief voice volume: 3-stop slider (normal / loud / apparatus bay) with a test line.
export const ChiefVolumeSetting = ({ value, onChange }) => {
  const audio = useChiefAudio();
  const [testing, setTesting] = useState(false);
  const idx = Math.max(0, LEVELS.indexOf(value));
  const pick = (v) => { setChiefVolume(v); onChange(v); };
  const test = async () => { setTesting(true); await audio.speak('Chief here. Command, this is your volume check.'); setTesting(false); };
  return (
    <div className="border-t pt-4 space-y-3" data-testid="chief-volume-setting">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <Label className="text-base">Chief voice volume</Label>
          <p className="text-sm text-muted-foreground">How loud Chief talks back. Turn it up for the bay or the cab; the device volume buttons still apply on top.</p>
        </div>
        <Button variant="outline" size="sm" onClick={test} disabled={testing} className="gap-1.5 shrink-0" data-testid="chief-volume-test">{testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />} Test</Button>
      </div>
      <div className="px-1">
        <Slider value={[idx]} min={0} max={2} step={1} onValueChange={([i]) => pick(LEVELS[i])} aria-label="Chief voice volume" data-testid="chief-volume-slider" />
        <div className="mt-2 grid grid-cols-3 text-xs text-muted-foreground">
          <span className={idx === 0 ? 'text-foreground font-medium' : ''}>Normal</span>
          <span className={`text-center ${idx === 1 ? 'text-foreground font-medium' : ''}`}>Loud</span>
          <span className={`text-right ${idx === 2 ? 'text-foreground font-medium' : ''}`}>Apparatus bay</span>
        </div>
        <p className="mt-1 text-sm" data-testid="chief-volume-label">{LABEL[LEVELS[idx]]}</p>
      </div>
    </div>
  );
};
