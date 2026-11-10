import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

const SPOT = { key: 'command_ai', title: 'Command With Confidence', sub: 'Accountability on every tablet' };

export const PlatformReel = () => {
  const [muted, setMuted] = useState(true);

  return (
    <section id="reel" className="py-20 sm:py-28 px-4 sm:px-6 lg:px-8" data-testid="platform-reel">
      <div className="max-w-7xl mx-auto">
        <div className="mb-10 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-red-500 mb-3" data-testid="reel-eyebrow">Beyond the staffing worksheet</p>
          <h3 className="text-3xl sm:text-4xl font-bold text-white mb-4" data-testid="reel-title">{SPOT.title}</h3>
          <p className="text-lg text-slate-400" data-testid="reel-copy">
            In addition to the daily staffing worksheet, leave and shift trades, BC Staffing 360 puts a live command board on every tablet.
            Tracking units, assignments, benchmarks and Personnel Accountability Reports from first due to overhaul, so command always knows where every crew is.
          </p>
        </div>

        <div className="relative rounded-2xl overflow-hidden border border-slate-700/60 bg-black shadow-2xl shadow-red-900/10">
          <video
            className="w-full aspect-video block"
            src={`/marketing/bc360_${SPOT.key}_landscape.mp4`}
            poster={`/marketing/posters/${SPOT.key}.jpg`}
            muted={muted}
            autoPlay
            loop
            playsInline
            data-testid="reel-video"
          />
          <div className="absolute bottom-4 left-4 rounded-full bg-black/60 backdrop-blur px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-200" data-testid="reel-caption">
            Story · {SPOT.sub}
          </div>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="absolute bottom-4 right-4 flex items-center gap-2 rounded-full bg-black/60 backdrop-blur px-4 py-2 text-sm font-semibold text-white hover:bg-black/80 transition-colors"
            data-testid="reel-sound-toggle"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {muted ? 'Tap for sound' : 'Mute'}
          </button>
        </div>
      </div>
    </section>
  );
};
