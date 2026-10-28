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

export const tradeTag = (p) => p?.isTrade ? `Trade for ${p.tradeFor}` : null;
