// Dates travel as local "YYYY-MM-DD" text; toISOString would shift them to UTC.
export const toIso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const fromIso = (iso) => {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export const today = () => toIso(new Date())

export const addDays = (iso, days) => {
  const d = fromIso(iso)
  d.setDate(d.getDate() + days)
  return toIso(d)
}

export const weekOf = (iso) => {
  const monday = addDays(iso, -((fromIso(iso).getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

const format = (options) => {
  const formatter = new Intl.DateTimeFormat('hu-HU', options)
  return (iso) => formatter.format(fromIso(iso))
}
export const weekday = format({ weekday: 'long' })
export const weekdayShort = format({ weekday: 'short' })
export const monthDay = format({ month: 'long', day: 'numeric' })
export const fullDate = format({ year: 'numeric', month: 'long', day: 'numeric' })
export const dayNumber = (iso) => String(fromIso(iso).getDate())

/** Whole days from today; negative once it is over. */
export const daysUntil = (iso) => Math.round((Date.parse(iso) - Date.parse(today())) / 86_400_000)
