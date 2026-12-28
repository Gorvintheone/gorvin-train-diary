// A record's value is a plain number; minutes may also be typed and shown as "24:30".
const number = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 })

export const UNITS = ['kg', 'ismétlés', 'm', 'perc', 'mp']
export const isTime = (unit) => unit === 'perc' || unit === 'mp'

export function parseValue(text, unit) {
  const clock = unit === 'perc' && text.trim().match(/^(\d{1,3}):([0-5]\d)$/)
  return clock ? Number(clock[1]) + Number(clock[2]) / 60 : text
}

export function showValue(value, unit) {
  if (unit !== 'perc' || Number.isInteger(value)) return number.format(value)
  const seconds = Math.round(value * 60)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
