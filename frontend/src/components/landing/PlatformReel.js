import { useEffect, useRef, useState } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';

const SPOTS = [
  { key: 'staffing_real', title: 'Daily Staffing', sub: 'Live worksheet, leave & trades', label: 'Real app' },
  { key: 'command_real', title: 'Command Board', sub: 'Units, benchmarks, PAR', label: 'Real app' },
  { key: 'staffing_ai', title: 'Shift Change, Solved', sub: 'Project staffing days ahead', label: 'Story' },
  { key: 'command_ai', title: 'Command With Confidence', sub: 'Accountability on every tablet', label: 'Story' },
];

export const PlatformReel = () => {
  const [active, setActive] = useState(SPOTS[0]);
  const [muted, setMuted] = useState(true);
  const videoRef = useRef(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.load();
    v.play().catch(() => {});
  }, [active]);

  const next = () => setActive((cur) => SPOTS[(SPOTS.findIndex((s) => s.key === cur.key) + 1) % SPOTS.length]);

  return (
    <section id="reel" className="py-20 sm:py-28 px-4 sm:px-6 lg:px-8" data-testid="platform-reel">
      <div className="max-w-7xl mx-auto">
        <div className="mb-10 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-red-500 mb-3">15-second tours</p>
          <h3 className="text-3xl sm:text-4xl font-bold text-white mb-4">See the platform in action</h3>
          <p className="text-lg text-slate-400">From the morning worksheet to the command board on scene — this is what your officers see every shift.</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
          <div className="relative rounded-2xl overflow-hidden border border-slate-700/60 bg-black shadow-2xl shadow-red-900/10">
            <video
              ref={videoRef}
              key={active.key}
              className="w-full aspect-video block"
              src={`/marketing/bc360_${active.key}_landscape.mp4`}
              poster={`/marketing/posters/${active.key}.jpg`}
              muted={muted}
              autoPlay
              playsInline
              onEnded={next}
              data-testid="reel-video"
            />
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

          <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
            {SPOTS.map((s) => {
              const isActive = s.key === active.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActive(s)}
                  className={`group text-left rounded-xl border p-3 flex gap-3 items-center transition-all duration-200 ${isActive ? 'border-red-500/70 bg-red-500/10' : 'border-slate-700/60 bg-slate-800/40 hover:bg-slate-800 hover:border-slate-600'}`}
                  data-testid={`reel-pick-${s.key}`}
                >
                  <div className="relative w-24 shrink-0 aspect-video rounded-md overflow-hidden bg-slate-900">
                    <img src={`/marketing/posters/${s.key}.jpg`} alt="" className="w-full h-full object-cover" />
                    {!isActive && <Play className="absolute inset-0 m-auto h-5 w-5 text-white drop-shadow" />}
                  </div>
                  <div className="min-w-0">
                    <span className={`text-[10px] font-semibold uppercase tracking-wider ${isActive ? 'text-red-400' : 'text-slate-500'}`}>{s.label}</span>
                    <p className="text-sm font-bold text-white leading-tight truncate">{s.title}</p>
                    <p className="text-xs text-slate-400 truncate">{s.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
