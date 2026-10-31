# BC Staffing 360 — marketing video pipeline

Outputs land in `/app/frontend/public/marketing/` and are served at `<app-url>/marketing/index.html`.

| Script | What it does |
|---|---|
| `gen_audio.py` | Narrator VO (OpenAI TTS `tts-1-hd`, voice onyx, via Emergent key) for the 6 scripts in `SCRIPTS`, plus a 30 s instrumental bed (Fal `fal-ai/lyria2`). Skips files that exist. |
| `gen_ai_clips.py [--h|--v] [names]` | 15 s multi-shot cinematic clips with Fal `fal-ai/kling-video/v3/pro/text-to-video` (≈ $0.14/s → ≈ $2.10 per clip). Prompts in `CONCEPTS`. |
| `seed_demo_day.py [--cleanup]` | Seeds a fully-staffed B-shift demo day (34 personnel, leave, pending requests, riding assignments) tagged `demo_marketing: true`; `--cleanup` removes it all. **Run cleanup before publishing.** |
| `record_screens.py [--vertical] [scenes]` | Playwright recordings of the live app (BC login 100002) at 1920×1080, or 810×1440 tablet-portrait with `--vertical`. Opens a command board and assigns units for the tactical scene. |
| `build.py [--h|--v] [names]` | ffmpeg assembly: segments/zoom, lower-third captions (PIL PNGs), watermark, end card, VO + ducked music, loudnorm −16 LUFS. |

Re-render everything: `python build.py`. Change a caption → edit `CAPTIONS` in `build.py`; change narration → edit `SCRIPTS` in `gen_audio.py`, delete the matching `raw/vo_*.mp3`, rerun `gen_audio.py` then `build.py`.

Long-running generation must be detached: `setsid nohup python -u gen_ai_clips.py --v > /tmp/log 2>&1 < /dev/null &`.
