import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { addDays, fromIso, fullDate, monthDay, toIso, today, weekOf } from '../lib/dates'
import { drawShareImage, save, toFile } from '../lib/shareImage'
import { ErrorText, useAction, useLoad } from '../ui'
import { duration, km, kindLabel } from './OwnWorkouts'

const monthStart = (iso, shift = 0) => {
  const day = fromIso(iso)
  return toIso(new Date(day.getFullYear(), day.getMonth() + shift, 1))
}
const monthName = new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'long' })
const PERIODS = {
  week: { label: 'Heti', title: 'Heti összefoglaló', start: (iso) => weekOf(iso)[0], move: (from, by) => addDays(from, 7 * by), end: (from) => addDays(from, 6), name: (from, to) => `${from.slice(0, 4) === today().slice(0, 4) ? monthDay(from) : fullDate(from)} – ${monthDay(to)}` },
  month: { label: 'Havi', title: 'Havi összefoglaló', start: monthStart, move: monthStart, end: (from) => addDays(monthStart(from, 1), -1), name: (from) => monthName.format(fromIso(from)) },
}
const hours = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
const figuresOf = ({ km: distance, minutes }) => [
  distance > 0 && { value: distance.toLocaleString('hu'), label: 'km összesen' },
  minutes > 0 && { value: hours(minutes), label: 'óra edzésidő' },
].filter(Boolean)

function Summary({ summary }) {
  const { count, days, kinds, effort } = summary
  const most = Math.max(...kinds.map((row) => row.count))
  return (
    <>
      <div className="flex flex-wrap gap-x-12 gap-y-6">
        {[{ value: count, label: `edzés, ${days} napon` }, ...figuresOf(summary), ...(effort ? [{ value: effort.toLocaleString('hu'), label: 'átlagos nehézség a 10-ből' }] : [])].map(({ value, label }, i) => (
          <p key={label}>
            <span className={`figure block text-7xl leading-none ${i === 0 ? 'text-lilac' : ''}`}>{value}</span>
            <span className="mt-2 block text-dust">{label}</span>
          </p>
        ))}
      </div>
      <ul className="mt-8 max-w-2xl border-t border-line">
        {kinds.map((row) => (
          <li key={row.kind} className="grid grid-cols-[7rem_1fr] items-center gap-x-4 border-b border-line py-3 sm:grid-cols-[8rem_1fr_13rem]">
            <span className="font-bold">{kindLabel(row.kind)}</span>
            <span className="flex items-center gap-3">
              <span aria-hidden="true" className="h-2 rounded-r-[4px] bg-violet" style={{ width: `${(row.count / most) * 80}%` }} />
              <span className="figure text-xl">{row.count}</span>
            </span>
            <span className="col-start-2 text-sm text-dust empty:hidden sm:col-start-auto">{[row.km > 0 && km(row.km), row.minutes > 0 && duration(row.minutes)].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Next to the app's own name a trademark could look like a partnership, so the picture says it in general words. */
function shareKinds(kinds) {
  const counts = new Map()
  for (const { kind, count } of kinds) {
    const label = kind === 'hyrox' ? 'Funkcionális edzés' : kindLabel(kind || 'other')
    counts.set(label, (counts.get(label) ?? 0) + count)
  }
  return [...counts].map(([label, count]) => `${count} × ${label}`)
}

function Share({ summary, title, period }) {
  const canvas = useRef(null)
  const [open, setOpen] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => {
    if (!open) return
    drawShareImage(canvas.current, {
      caption: `${title}, ${period}`,
      count: summary.count,
      figures: figuresOf(summary),
      kinds: shareKinds(summary.kinds),
    })
  }, [open, summary, title, period])
  if (!open) return <button className="btn mt-8" onClick={() => setOpen(true)}>Megosztható kép</button>

  const shareable = navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] })
  const make = (use) => run(async () => use(await toFile(canvas.current, `gorvinws-${summary.from}.png`)))
  const share = async (file) => {
    try {
      await navigator.share({ files: [file] })
    } catch (problem) {
      if (problem.name !== 'AbortError') throw new Error('A megosztás nem sikerült. Mentsd el a képet, és onnan oszd meg.')
    }
  }
  return (
    <div className="mt-8 max-w-sm">
      <canvas ref={canvas} role="img" aria-label={`${title}, ${period}: ${summary.count} edzés`} className="aspect-4/5 w-full rounded-md border border-line" />
      <p className="mt-3 text-sm text-dust">A neved, a pulzusod és a nehézség nincs rajta. A kép a készülékeden készül, és csak az látja, akinek elküldöd.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {shareable && <button className="btn" disabled={busy} onClick={() => make(share)}>Megosztás</button>}
        <button className={shareable ? 'btn-quiet' : 'btn'} disabled={busy} onClick={() => make(save)}>Kép mentése</button>
        <button className="link" onClick={() => setOpen(false)}>Bezárás</button>
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

/** The client's weeks and months, back to the first one. */
export default function Report({ start = today() }) {
  const [unit, setUnit] = useState('week')
  const [from, setFrom] = useState(() => PERIODS.week.start(start))
  const period = PERIODS[unit]
  const to = period.end(from)
  const current = from === period.start(today())
  const { data, error } = useLoad(useCallback(() => api('GET', `/my/summary?from=${from}&to=${to}`), [from, to]))
  const name = period.name(from, to)
  // From a month back to its last week, but not into the future
  const change = (next) => { setUnit(next); setFrom(PERIODS[next].start(to > today() ? today() : to)) }
  const summary = data?.summary.from === from && data.summary.to === to ? data.summary : null
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4">
        <div role="group" aria-label="Időszak" className="flex rounded-md border border-line p-1">
          {Object.entries(PERIODS).map(([key, { label }]) => (
            <button key={key} aria-pressed={unit === key} onClick={() => unit !== key && change(key)} className="min-h-9 rounded-sm px-4 text-sm font-semibold text-dust hover:text-chalk aria-pressed:bg-violet aria-pressed:text-white">{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-quiet" aria-label="Előző" onClick={() => setFrom(period.move(from, -1))}>←</button>
          <button className="btn-quiet" aria-label="Következő" disabled={current} onClick={() => setFrom(period.move(from, 1))}>→</button>
        </div>
        <h2 className="text-2xl">{name}</h2>
      </div>
      <ErrorText>{error}</ErrorText>
      {!summary ? !error && <p className="text-dust">Betöltés…</p>
        : summary.count === 0 ? <p className="text-dust">Ebben az időszakban nincs kész edzésed.</p>
        : <><Summary summary={summary} /><Share key={`${from} ${unit}`} summary={summary} title={period.title} period={name} /></>}
    </>
  )
}
