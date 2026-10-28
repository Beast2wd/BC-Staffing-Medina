// Highest rank first, then by name. Mirrors backend RANK_ORDER (auth.py) plus common aliases.
const RANK_WEIGHT = {
  'Fire Chief': 1, 'Chief': 1,
  'Asst. Chief': 2, 'Assistant Chief': 2,
  'Deputy Chief': 3,
  'Battalion Chief': 4,
  'Captain': 5,
  'Lieutenant': 6,
  'Engineer': 7, 'Driver Operator': 7,
  'Firefighter': 8,
  'Part-Time': 9, 'Part-Time Firefighter': 9,
  'Volunteer': 10, 'Volunteer Firefighter': 10,
};

export const rankWeight = (rank) => RANK_WEIGHT[rank] ?? 50;

export const sortByRank = (people) => [...people].sort((a, b) =>
  rankWeight(a.rank) - rankWeight(b.rank) || (a.name || '').localeCompare(b.name || ''));
