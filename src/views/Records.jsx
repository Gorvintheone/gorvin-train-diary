import { useState } from 'react'
import { fullDate } from '../lib/dates'
import { showValue } from '../lib/records'
import { ConfirmButton } from '../ui'

/** Progress over time. Points sit at their real dates; hover, touch or focus reads one. */
export function Chart({ record, surface = 'ring-panel' }) {
  const [active, setActive] = useState(null)
  const { entries, unit } = record
  const times = entries.map((entry) => Date.parse(entry.date))
  const values = entries.map((entry) => entry.value)
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const span = times.at(-1) - times[0]
  const points = entries.map((entry, i) => ({
    ...entry,
    x: span ? ((times[i] - times[0]) / span) * 100 : (i / (entries.length - 1)) * 100,
    y: high === low ? 50 : ((high - entry.value) / (high - low)) * 100,
  }))
  const shown = active === null ? null : points[active]
  const follow = (event) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * 100
    setActive(points.reduce((best, point, i) => (Math.abs(point.x - x) < Math.abs(points[best].x - x) ? i : best), 0))
  }

  return (
    <div className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 text-sm text-dust">
      <div className="figure flex h-32 flex-col justify-between text-right" aria-hidden="true">
        <span className="-translate-y-1/2">{showValue(high, unit)}</span>
        {high !== low && <span className="translate-y-1/2">{showValue(low, unit)}</span>}
      </div>
      <div className="relative mr-3 h-32 touch-pan-y" role="group" aria-label={`${record.name} fejlődése`} onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setActive(null)}>
        <span className="absolute inset-x-0 top-0 border-t border-line" />
        <span className="absolute inset-x-0 bottom-0 border-t border-line" />
        {shown && <span className="absolute inset-y-0 border-l border-dust" style={{ left: `${shown.x}%` }} />}
        <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke="var(--color-violet)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((point, i) => (
          <button key={point.id} type="button" aria-label={`${fullDate(point.date)}: ${showValue(point.value, unit)} ${unit}`} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
            className="absolute grid size-6 -translate-1/2 place-items-center rounded-full" style={{ left: `${point.x}%`, top: `${point.y}%` }}>
            <span className={`size-2.5 rounded-full ring-2 ${surface} ${active === i ? 'bg-chalk' : 'bg-violet'}`} />
          </button>
        ))}
        {shown && (
          <p className="pointer-events-none absolute z-10 rounded-md border border-line bg-raised px-3 py-1.5 whitespace-nowrap text-dust"
            style={{ left: `${shown.x}%`, top: `${shown.y}%`, transform: `translate(${-shown.x}%, ${shown.y < 50 ? '14px' : 'calc(-100% - 14px)'})` }}>
            <strong className="figure text-lg text-chalk">{showValue(shown.value, unit)} {unit}</strong> {fullDate(shown.date)}
          </p>
        )}
      </div>
      <p className="col-start-2 mt-3 mr-3 flex justify-between gap-4"><span>{fullDate(entries[0].date)}</span><span>{fullDate(entries.at(-1).date)}</span></p>
    </div>
  )
}

function Record({ record, onDelete }) {
  const { entries, unit, best } = record
  const change = Math.abs(best.value - entries[0].value)
  return (
    <li className="min-w-0 rounded-md bg-panel p-5">
      <h3 className="text-xl [overflow-wrap:anywhere]">{record.name}</h3>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-3">
        <span className="figure text-5xl leading-none">{showValue(best.value, unit)}<span className="ml-1.5 text-2xl text-dust">{unit}</span></span>
        {record.improved && <span className="font-semibold text-lilac">{showValue(change, unit)} {unit} {record.lowerIsBetter ? 'javulás' : 'fejlődés'} az első óta</span>}
      </p>
      <p className="mt-2 text-sm text-dust">Legjobb: {fullDate(best.date)}{record.lowerIsBetter && ', itt a kevesebb a jobb'}</p>
      {entries.length > 1 && <Chart record={record} />}
      <details className="mt-3">
        <summary className="py-3 text-sm font-semibold text-lilac">Minden eredmény ({entries.length})</summary>
        <ul>
          {entries.toReversed().map((entry) => (
            <li key={entry.id} className="flex min-h-11 flex-wrap items-center gap-x-4 border-t border-line">
              <span className="figure text-lg">{showValue(entry.value, unit)} {unit}</span>
              <span className="text-sm text-dust">{fullDate(entry.date)}</span>
              {onDelete && <span className="ml-auto"><ConfirmButton question="Biztos?" onConfirm={() => onDelete(entry.id)}>Törlöm</ConfirmButton></span>}
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

export default function Records({ records, onDelete }) {
  return (
    <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {records.map((record) => <Record key={`${record.name} ${record.unit}`} record={record} onDelete={onDelete} />)}
    </ul>
  )
}
