import { useEffect, useState } from 'react';

// Approved shift trades for one date: [{off_personnel_id, off_name, working_personnel_id, working_name, working_rank, station_id, shift, ...}]
export const useDayTrades = (api, date) => {
  const [trades, setTrades] = useState([]);
  useEffect(() => {
    if (!date) return;
    let live = true;
    api.get('/requests/trades/day', { params: { date } }).then(r => live && setTrades(r.data)).catch(() => live && setTrades([]));
    return () => { live = false; };
  }, [api, date]);
  return trades;
};

export const tradeTag = (p) => p?.isTrade ? `Trade for ${p.tradeFor}` : p?.isTradedOff ? `Off · trade (${p.coveredBy} covering)` : null;

// "Rank Name" of the member who is off / who is covering
export const offLabel = (t) => [t.off_rank, t.off_name].filter(Boolean).join(' ');
export const workingLabel = (t) => [t.working_rank, t.working_name].filter(Boolean).join(' ');

// Tag home crew touched by a trade: the member who is off stays rostered (isTradedOff); a same-crew partner covering is tagged isTrade
export const markTradedOff = (people, dayTrades, stationId) => people.map(p => {
  const off = dayTrades.find(x => x.off_personnel_id === p.id && x.station_id === stationId);
  if (off) return { ...p, isTradedOff: true, coveredBy: workingLabel(off) };
  const work = dayTrades.find(x => x.working_personnel_id === p.id && x.station_id === stationId);
  return work ? { ...p, isTrade: true, tradeFor: offLabel(work) } : p;
});
