// Opens the full-window sketch pad (/command/sketch) so the IC can flip between the sketch tab and the board / ICS form tab.
export const sketchChannel = () => ('BroadcastChannel' in window ? new BroadcastChannel('ics-attachments') : null);

export const openSketchWindow = ({ base, att, bg, un, mode = 'form', title = '' }) => {
  const q = new URLSearchParams({ base, mode, back: window.location.pathname + window.location.search });
  if (att) q.set('att', att);
  if (bg) q.set('bg', bg);
  if (un) q.set('un', un);
  if (title) q.set('title', title);
  const win = window.open(`/command/sketch?${q.toString()}`, `sketch-${base.replace(/[^a-z0-9]/gi, '')}`);
  if (win) win.focus();
  return win;
};
