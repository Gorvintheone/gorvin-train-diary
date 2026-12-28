import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { addDays, monthDay, today, weekday } from '../lib/dates'
import { useLoad } from '../ui'
import { ExerciseLine } from './WorkoutDetail'

/** The gym-wall view: today's workouts, readable from across the room. */
export default function BoardView() {
  const [now, setNow] = useState(today)
  const [offset, setOffset] = useState(0)
  const day = addDays(now, offset)
  const { data, error, reload } = useLoad(useCallback(() => api('GET', `/workouts?from=${day}&to=${day}`), [day]))

  useEffect(() => {
    const timer = setInterval(() => { setNow(today()); reload() }, 30_000)
    return () => clearInterval(timer)
  }, [reload])

  // Keeps the wall screen awake where the browser supports it
  useEffect(() => {
    let lock
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      try { lock = await navigator.wakeLock?.request('screen') } catch { /* not allowed on this device */ }
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { document.removeEventListener('visibilitychange', ask); lock?.release() }
  }, [])

  const workouts = data?.workouts ?? []
  return (
    <div className="flex min-h-svh flex-col text-[clamp(1rem,1.15vw,1.9rem)]">
      <header className="flex flex-wrap items-center justify-between gap-4 bg-violet px-5 py-4 text-ink md:px-8">
        <h1 className="wordmark pt-[0.12em] text-[clamp(2.2rem,5vw,6rem)] leading-none uppercase">{weekday(day)}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="figure mr-3 text-[1.6em]">{monthDay(day)}</span>
          <button className="h-11 w-11 rounded-md border-2 border-ink font-bold" aria-label="Előző nap" onClick={() => setOffset(offset - 1)}>←</button>
          <button className="h-11 w-11 rounded-md border-2 border-ink font-bold" aria-label="Következő nap" onClick={() => setOffset(offset + 1)}>→</button>
          {document.fullscreenEnabled && (
            <button className="h-11 rounded-md border-2 border-ink px-4 text-sm font-bold" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>Teljes képernyő</button>
          )}
          <a className="flex h-11 items-center rounded-md border-2 border-ink px-4 text-sm font-bold" href="#/">Bezárás</a>
        </div>
      </header>
      {error && <p role="alert" className="px-5 pt-4 text-alarm md:px-8">{error} A tábla lehet, hogy nem friss.</p>}
      {data && workouts.length === 0 && <p className="m-auto p-8 text-[1.5em] text-dust">Erre a napra nincs kiírt edzés.</p>}
      <div className="grid flex-1 lg:auto-cols-fr lg:grid-flow-col">
        {workouts.map((workout) => (
          <section key={workout.id} className="min-w-0 border-b border-line p-5 md:p-8 lg:border-r lg:border-b-0">
            <h2 className="text-[2.1em] [overflow-wrap:anywhere]">{workout.title}</h2>
            <ul className="mt-4 mb-6 flex flex-wrap gap-1.5">
              {workout.assignments.map((a) => (
                <li key={a.id} className={`rounded-md px-2.5 py-1 font-semibold ${a.status === 'done' ? 'bg-violet text-white' : 'bg-raised'}`}>{a.clientName}{a.status === 'done' && ' ✓'}</li>
              ))}
            </ul>
            <ol className="border-t border-line">
              {workout.exercises.map((exercise) => <li key={exercise.id} className="flex border-b border-line py-3"><ExerciseLine exercise={exercise} big /></li>)}
            </ol>
            {workout.notes && <p className="mt-5 whitespace-pre-wrap text-dust">{workout.notes}</p>}
          </section>
        ))}
      </div>
    </div>
  )
}
