// Shared by the server and the pages. Five zones by share of the maximum heart rate.
export const ZONES = [
  { zone: 1, name: 'Nagyon könnyű', from: 0.5 },
  { zone: 2, name: 'Könnyű', from: 0.6 },
  { zone: 3, name: 'Közepes', from: 0.7 },
  { zone: 4, name: 'Nehéz', from: 0.8 },
  { zone: 5, name: 'Maximális', from: 0.9 },
];

/** Tanaka's formula, 208 - 0.7 * age. Only a guess: people of one age differ by 10 beats or more. */
export const estimateMaxHr = (birthYear, year = new Date().getFullYear()) =>
  birthYear ? Math.round(208 - 0.7 * (year - birthYear)) : null;

export const zoneTable = (maxHr) =>
  ZONES.map(({ zone, name, from }, i) => ({
    zone,
    name,
    from: Math.round(maxHr * from),
    to: i === ZONES.length - 1 ? maxHr : Math.round(maxHr * ZONES[i + 1].from) - 1,
  }));

export function zoneOf(hr, maxHr) {
  if (!hr || !maxHr) return null;
  return zoneTable(maxHr).findLast((row) => hr >= row.from)?.zone ?? 1;
}
