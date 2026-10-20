import { toast } from 'sonner';

// Opens the full-window sketch pad (/command/sketch) so the IC can flip between the sketch tab and the board / ICS form tab.
export const sketchChannel = () => ('BroadcastChannel' in window ? new BroadcastChannel('ics-attachments') : null);

const openWindows = {}; // name -> { win, url } so a second tap focuses the open sketch instead of reloading it (and losing unsaved strokes)

export const openSketchWindow = ({ base, att, bg, un, mode = 'form', title = '' }) => {
  const q = new URLSearchParams({ base, mode, back: window.location.pathname + window.location.search });
  if (att) q.set('att', att);
  if (bg) q.set('bg', bg);
  if (un) q.set('un', un);
  if (title) q.set('title', title);
  const url = `/command/sketch?${q.toString()}`;
  const name = `sketch-${base.replace(/[^a-z0-9]/gi, '')}`;
  const cur = openWindows[name];
  if (cur?.win && !cur.win.closed) {
    cur.win.focus();
    if (cur.url !== url) toast.info('The sketch window is already open — save or close it before opening another sketch.');
    return cur.win;
  }
  const win = window.open(url, name);
  if (win) { win.focus(); openWindows[name] = { win, url }; }
  return win;
};
