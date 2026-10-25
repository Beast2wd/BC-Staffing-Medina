import { tourRangeFrom } from '../../utils/tourUtils';
import { benchmarksFor } from '../tactical/BenchmarksBar';

// Runs one validated Chief order through the regular endpoints (same paths as drag / right-click).
export const executeOrder = async (api, o) => {
  if (o.type === 'fill_in') {
    const { data } = await api.post('/fill-ins', {
      personnel_id: o.personnel_id, to_station_id: o.to_station_id, start_date: o.date,
      end_date: o.duration === 'tour' ? tourRangeFrom(o.date).end : o.date,
      reason: o.reason, notes: o.notes, apparatus_name: o.apparatus_name, position: o.position,
    });
    return { record_type: 'fill_in', record_id: data.id, warning: data.warning };
  }
  if (o.type === 'reroute') {
    const { data } = await api.post(`/fill-ins/${o.fill_in.id}/reroute`, { to_station_id: o.to_station_id, date: o.date, reason: o.reason, notes: o.notes });
    return { record_type: 'fill_in', record_id: data.id || o.fill_in.id, warning: data.warning };
  }
  if (o.type === 'return') {
    const { data } = await api.post(`/fill-ins/${o.fill_in.id}/return`, { date: o.date, notes: o.notes, apparatus_name: o.apparatus_name, position: o.position });
    return { record_type: 'fill_in', record_id: o.fill_in.id, warning: data.warning };
  }
  if (o.type === 'leave') {
    const { data } = await api.post('/leave-records', { personnel_id: o.personnel_id, leave_type: o.leave_type, start_date: o.date, end_date: o.end_date || o.date, hours: 24, status: 'approved', notes: o.notes || '' });
    return { record_type: 'leave', record_id: data.id };
  }
  if (o.type === 'overtime') {
    const { data } = await api.post('/overtime', { personnel_id: o.personnel_id, date: o.date, hours: o.hours, station_id: o.station_id, battalion_id: o.battalion_id, status: o.status, notes: o.notes || '' });
    return { record_type: 'overtime', record_id: data.id };
  }
  if (o.type?.startsWith('tactical_')) return executeTactical(api, o);
  if (o.type === 'ics_share') { // moves the open personal form to Shared ICS Forms, tagged to the spoken incident
    const { data } = await api.post('/tactical/shared-ics-forms', { from_personal_id: o.form_id, incident_id: o.incident_id, incident_label: o.incident_label });
    return { record_type: 'shared_ics_form', record_id: data.id, navigate_to: `/personnel/shared-ics-forms?doc=${data.id}` };
  }
  throw new Error('Unknown order type');
};

// Fireground orders hit the Tactical Worksheet board; the board listens for 'tactical-updated' to refresh instantly.
const spokenElapsed = (sec) => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return [h ? `${h} hour${h > 1 ? 's' : ''}` : '', m ? `${m} minute${m > 1 ? 's' : ''}` : '', (!h && s) || (!h && !m) ? `${s} second${s === 1 ? '' : 's'}` : ''].filter(Boolean).join(' '); };
// "Tapped out at 18 minutes 34 seconds. Still open: Primary All Clear, Loss Stopped."
export const tapOutAnnouncement = (inc) => {
  const stamp = inc.tapped_out_at || new Date().toISOString();
  const elapsed = inc.started_at ? `Tapped out at ${spokenElapsed(Math.max(0, Math.floor((new Date(stamp) - new Date(inc.started_at)) / 1000)))} elapsed.` : 'Tapped out. The incident timer was never started.';
  const done = new Set((inc.benchmarks || []).map(b => b.key));
  const open = benchmarksFor(inc).filter(([key]) => !done.has(key)).map(([, label]) => label);
  return `${elapsed} ${open.length ? `Benchmarks still open: ${open.join(', ')}.` : 'All tactical benchmarks are complete.'}`;
};

const executeTactical = async (api, o) => {
  const done = (data, extra = {}) => { window.dispatchEvent(new CustomEvent('tactical-updated', { detail: data })); return { record_type: 'tactical', record_id: data?.id || o.incident_id, ...extra }; };
  if (o.type === 'tactical_start') {
    const d = new Date(); const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const { data } = await api.post('/tactical/incidents', { date, address: o.address || '', template: 'standard', start_timer: true });
    return done(data, { navigate_to: `/command/tactical?id=${data.id}` });
  }
  const base = `/tactical/incidents/${o.incident_id}`;
  const nav = { navigate_to: `/command/tactical?id=${o.incident_id}` };
  if (o.type === 'tactical_assign') return done((await api.post(`${base}/units/${o.unit_id}/assign`, { group_id: o.group_id })).data);
  if (o.type === 'tactical_release') return done((await api.post(`${base}/units/${o.unit_id}/assign`, { group_id: 'released' })).data);
  if (o.type === 'tactical_par') return done((await api.post(`${base}/par/start`)).data, { ...nav, open: 'par' });
  if (o.type === 'tactical_benchmark') return done((await api.post(`${base}/benchmarks/${o.key}/complete`)).data);
  if (o.type === 'tactical_check') return done((await api.post(`${base}/checks/complete`, { kind: o.kind, key: o.key })).data);
  if (o.type === 'tactical_strategy') return done((await api.patch(base, { strategy: o.strategy })).data, { ...nav, open: 'par' });
  if (o.type === 'tactical_mayday') { const { data } = await api.post(`${base}/mayday`, { unit_id: o.unit_id, member: o.member }); await api.post(`${base}/par/start`).catch(() => {}); return done(data, { ...nav, open: 'par' }); }
  if (o.type === 'tactical_rit_deploy') return done((await api.post(`${base}/mayday/rit/deploy`, { team: o.team || null })).data, nav);
  if (o.type === 'tactical_rit_out') return done((await api.post(`${base}/mayday/rit/out`, { team: o.team || null })).data, nav);
  if (o.type === 'tactical_command') return done((await api.post(`${base}/command`, { unit_id: o.unit_id })).data);
  if (o.type === 'tactical_tapout') { const { data } = await api.post(`${base}/tap-out`); return done(data, { announce: tapOutAnnouncement(data) }); }
  if (o.type === 'tactical_terminate') return done((await api.post(`${base}/terminate`)).data);
  if (o.type === 'tactical_note') return done((await api.post(`${base}/notes`, { text: o.text })).data);
  if (o.type === 'tactical_patient_add') return done((await api.post(`${base}/mvc/patients`, { vehicle: o.vehicle, triage: o.triage, entrapped: o.entrapped, condition: o.condition })).data);
  if (o.type === 'tactical_patient') {
    if (o.action === 'triage') return done((await api.patch(`${base}/mvc/patients/${o.patient_id}`, { triage: o.triage })).data);
    if (o.action === 'transported') return done((await api.post(`${base}/mvc/patients/${o.patient_id}/transported`, { unit: o.unit || '', destination: o.destination || '' })).data);
    return done((await api.post(`${base}/mvc/patients/${o.patient_id}/${o.action}`)).data);
  }
  if (o.type === 'tactical_reminders') return done((await api.post(`${base}/reminders`, { kind: o.kind, enabled: o.enabled })).data);
  if (o.type === 'tactical_irpg') { window.dispatchEvent(new CustomEvent('tactical-irpg', { detail: { target: o.target || '' } })); return { record_type: 'tactical', record_id: o.incident_id, lookup: true }; }
  if (o.type === 'tactical_niosh') { window.dispatchEvent(new CustomEvent('tactical-niosh', { detail: { target: o.target || '' } })); return { record_type: 'tactical', record_id: o.incident_id, lookup: true }; }
  if (o.type === 'tactical_ics') {
    if (o.incident_id) { window.dispatchEvent(new CustomEvent('tactical-ics', { detail: { code: o.code } })); return { record_type: 'tactical', record_id: o.incident_id, lookup: true }; }
    const { data } = await api.post('/tactical/personal-ics-forms', { code: o.code }); // off the board: a new form under My ICS Forms
    return { record_type: 'personal_ics_form', record_id: data.id, lookup: true, navigate_to: `/personnel/my-ics-forms?doc=${data.id}` };
  }
  throw new Error('Unknown tactical order');
};

export const matchVoiceAnswer = (text) => {
  const t = (text || '').toLowerCase();
  if (/\b(cancel|no\b|stop|never ?mind|abort|scratch that)/.test(t)) return 'cancel';
  if (/\b(edit|change|adjust|modify)/.test(t)) return 'edit';
  if (/\b(confirm|yes|yep|yeah|affirmative|go ahead|do it|record it|make it so|correct|roger|10-4|ten four|approved?)\b/.test(t)) return 'confirm';
  return null;
};

// Hands-free follow-up after a clarification or a recorded order:
// 'close' → dismiss Chief · 'retry' → reopen the mic · 'confirm' → accept Chief's suggestion · 'command' → treat as the next order
export const classifyFollowUp = (text) => {
  const t = (text || '').toLowerCase().replace(/[^a-z0-9' -]/g, ' ').trim();
  if (!t) return null;
  const words = t.split(/\s+/).filter(Boolean);
  if (/\b(close ?out|close (it|the window|chief)|that'?s all|that is all|that'?s it|we'?re done|all done|all set|dismiss|goodbye|good ?bye)\b/.test(t) || (words.length <= 2 && /\bclose\b/.test(t))) return 'close';
  if (/\b(try again|say again|start over|redo|repeat that|again)\b/.test(t) && words.length <= 4) return 'retry';
  if (words.length <= 3 && /^(no|nope|negative|cancel|never ?mind|wrong|no that'?s wrong|that'?s wrong|no no)$/.test(t)) return 'retry'; // bare "no" only — "cancel weather checks" is a command
  if (words.length <= 4 && /\b(confirm|yes|yep|yeah|affirmative|go ahead|do it|correct|roger|10-4|ten four|approved?|that'?s right)\b/.test(t)) return 'confirm';
  return 'command';
};

// "Do you want Medic 41 moved to Staging?" → "Medic 41 moved to Staging" (so a spoken "yes" can be turned back into an order)
export const proposalFromClarification = (text) => {
  const m = (text || '').trim().match(/^(?:do you (?:want|mean)(?: me to)?|did you mean|should i|would you like(?: me)? to|shall i|do you want me to)\s+(.+?)\??$/i);
  return m ? m[1].trim() : null;
};

export const pickMimeType = () => {
  if (typeof MediaRecorder === 'undefined') return '';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  return '';
};

export const blobToFile = (blob) => {
  const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('webm') ? 'webm' : 'wav';
  return new File([blob], `chief.${ext}`, { type: blob.type || 'audio/webm' });
};

// Same location the weather widget is showing: department city by default, or this device's override
// ({type:'device'} GPS / {type:'city'} custom) — so Chief and the widget always report the same weather.
export const weatherWidgetLocation = () => {
  try {
    const o = JSON.parse(localStorage.getItem('weather.override') || 'null');
    if (o?.type === 'city' && o.latitude && o.longitude) return { latitude: o.latitude, longitude: o.longitude };
    if (o?.type === 'device') {
      const c = JSON.parse(localStorage.getItem('weather.deviceLocation') || 'null');
      return c?.latitude && c?.longitude ? { latitude: c.latitude, longitude: c.longitude } : null;
    }
  } catch { /* ignore */ }
  return null;
};
