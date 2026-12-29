// Shared by the server and the pages
export const KINDS = {
  run: { label: 'Futás', distance: true },
  hyrox: { label: 'HYROX' },
  strength: { label: 'Erősítés' },
  bike: { label: 'Kerékpár', distance: true },
  row: { label: 'Evezés', distance: true },
  other: { label: 'Egyéb' },
};

const clock = (minutes) => {
  const seconds = Math.round(minutes * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** In the unit each sport is used to; empty if the distance or the time is missing. */
export function pace(kind, km, minutes) {
  if (!km || !minutes) return '';
  if (kind === 'run') return `${clock(minutes / km)} perc/km`;
  if (kind === 'row') return `${clock(minutes / km / 2)} perc/500 m`;
  if (kind === 'bike') return `${(km / (minutes / 60)).toLocaleString('hu', { maximumFractionDigits: 1 })} km/h`;
  return '';
}
