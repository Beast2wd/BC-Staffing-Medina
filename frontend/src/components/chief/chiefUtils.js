import { tourRangeFrom } from '../../utils/tourUtils';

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
  throw new Error('Unknown order type');
};

export const matchVoiceAnswer = (text) => {
  const t = (text || '').toLowerCase();
  if (/\b(cancel|no\b|stop|never ?mind|abort|scratch that)/.test(t)) return 'cancel';
  if (/\b(edit|change|adjust|modify)/.test(t)) return 'edit';
  if (/\b(confirm|yes|yep|yeah|affirmative|go ahead|do it|record it|make it so|correct|roger|10-4|ten four|approved?)\b/.test(t)) return 'confirm';
  return null;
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
