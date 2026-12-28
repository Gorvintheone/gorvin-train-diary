/** Heart rate and length from a TCX file, which both Garmin Connect and Polar Flow can export. */
export function readTcx(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagNameNS('*', 'TrainingCenterDatabase').length) {
    throw new Error('Ez nem TCX fájl. A Garmin Connectben vagy a Polar Flow-ban a TCX exportot válaszd.')
  }
  const beats = [...doc.getElementsByTagNameNS('*', 'Trackpoint')]
    .map((point) => Number(point.getElementsByTagNameNS('*', 'HeartRateBpm')[0]?.textContent))
    .filter((value) => value >= 30 && value <= 250)
  if (!beats.length) throw new Error('Ebben a fájlban nincs pulzusadat.')
  const seconds = [...doc.getElementsByTagNameNS('*', 'TotalTimeSeconds')].reduce((sum, el) => sum + Number(el.textContent), 0)
  return {
    hrAvg: Math.round(beats.reduce((sum, value) => sum + value, 0) / beats.length),
    hrMax: beats.reduce((max, value) => Math.max(max, value), 0),
    durationMin: seconds >= 60 ? Math.round(seconds / 60) : null,
  }
}
