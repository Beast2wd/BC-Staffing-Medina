import { getRidingPositions, posLabel } from './ridingPositions';

// Which job a seat code carries under the department's riding-position names
export const seatRole = (code) => {
  if (!code || code === '-') return null;
  if (getRidingPositions().mode === 'letters') return code === 'A' ? 'officer' : code === 'D' ? 'engineer' : null;
  const n = posLabel(code).toLowerCase();
  if (/officer|captain|lieutenant|\blt\b|capt/.test(n)) return 'officer';
  if (/engineer|driver|operator|chauffeur/.test(n)) return 'engineer';
  return null;
};

export const isMedicUnit = (name = '') => /medic|ambulance|\bems\b|\brescue\b/i.test(name);
export const isChiefUnit = (name = '') => /battalion|chief|command|\bbc\b|\bcar\b/i.test(name);

const r = (p) => (p?.rank || '').toLowerCase();
const isChiefRank = (p) => /chief/.test(r(p));
const isOfficerRank = (p) => isChiefRank(p) || /captain|lieutenant/.test(r(p));
const isEngineerRank = (p) => isOfficerRank(p) || /engineer|driver|operator/.test(r(p));
export const isMedicOnly = (p) => /paramedic|\bemt\b/.test(r(p)) && !/firefighter|engineer|officer|captain|lieutenant|chief/.test(r(p));

// Hard stop: paramedic-only members never ride fire apparatus
export const fireApparatusBlock = (person, apparatusName) =>
  person && apparatusName && !isMedicUnit(apparatusName) && isMedicOnly(person)
    ? `${person.name} is a ${person.rank} and is not qualified to ride on fire apparatus (${apparatusName}). Assign them to a medic unit or ambulance.`
    : null;

// Soft flag: seat needs a rank or a Personnel Management approval the member doesn't have
export const seatIssue = (person, code, apparatusName = '') => {
  if (!person || !person.rank || isMedicUnit(apparatusName)) return null;
  const role = seatRole(code);
  if (isChiefUnit(apparatusName) && role !== 'engineer') {
    return isChiefRank(person) || person.can_ride_bc ? null : `${person.rank} in the Battalion Chief seat: not approved to ride as acting Battalion Chief`;
  }
  if (role === 'officer' && !isOfficerRank(person) && !person.can_ride_officer) return `${person.rank} in the ${posLabel(code)} seat: not approved to ride as acting officer`;
  if (role === 'engineer' && !isEngineerRank(person) && !person.can_ride_engineer) return `${person.rank} in the ${posLabel(code)} seat: not approved to ride as acting engineer`;
  return null;
};
