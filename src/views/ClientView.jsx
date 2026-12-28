import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { dayNumber, monthDay, today, weekday, weekdayShort, weekOf } from '../lib/dates'
import { readTcx } from '../lib/tcx'
import { ErrorText, Field, Ticks, useAction, useLoad } from '../ui'
import { WeekNav } from './WeekView'
import { ExerciseLine } from './WorkoutDetail'

function WorkoutLog({ workout, onSaved }) {
  const { log } = workout
  const [form, setForm] = useState({
    results: log.results,
    rating: log.rating,
    clientNote: log.clientNote,
    hrAvg: log.hrAvg ?? '',
    hrMax: log.hrMax ?? '',
    durationMin: log.durationMin ?? '',
  })
  const [message, setMessage] = useState('')
  const { busy, error, setError, run } = useAction()
  const done = log.status === 'done'
  const patch = (change) => { setForm((old) => ({ ...old, ...change })); setMessage('') }
  const setResult = (id, change) => patch({ results: { ...form.results, [id]: { done: false, weight: '', ...form.results[id], ...change } } })

  const save = (status) => run(async () => {
    await api('PUT', `/my/${log.id}`, { ...form, status })
    setMessage(status === 'done' ? 'Elmentve, az edződ is látja.' : 'Elmentve, később folytathatod.')
    await onSaved()
  })

  const importFile = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setError('')
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('Ez a fájl túl nagy.')
      const found = readTcx(await file.text())
      patch({ hrAvg: found.hrAvg, hrMax: found.hrMax, durationMin: found.durationMin ?? form.durationMin })
      setMessage('Pulzus beolvasva. Ne felejtsd el menteni.')
    } catch (problem) {
      setError(problem.message)
    }
  }

  return (
    <article className="grid gap-10 lg:grid-cols-[1fr_380px] lg:gap-16">
      <div className="min-w-0">
        <h2 className="text-4xl md:text-5xl">{workout.title}</h2>
        <p className="mt-3 text-dust">Edző: {workout.trainerName}{done && <span className="font-semibold text-lilac">. Kész!</span>}</p>
        <ol className="mt-6 border-t border-line">
          {workout.exercises.map((exercise) => {
            const result = form.results[exercise.id]
            return (
              <li key={exercise.id} className="border-b border-line py-3">
                <label className="flex items-start gap-4">
                  <input type="checkbox" className="mt-0.5 size-7 shrink-0" checked={result?.done ?? false} onChange={(e) => setResult(exercise.id, { done: e.target.checked })} />
                  <ExerciseLine exercise={exercise} />
                </label>
                <label className="mt-1 flex items-center gap-3 pl-11 text-sm text-dust">
                  Ezzel csináltam
                  <input className="field w-32" maxLength={20} placeholder={exercise.weight || 'súly'} value={result?.weight ?? ''} onChange={(e) => setResult(exercise.id, { weight: e.target.value })} />
                </label>
              </li>
            )
          })}
        </ol>
        {workout.notes && <p className="mt-5 border-l-3 border-violet pl-4 whitespace-pre-wrap">{workout.notes}</p>}
      </div>

      <form className="space-y-6 self-start rounded-md bg-panel p-5" onSubmit={(e) => { e.preventDefault(); save('done') }}>
        <h3 className="text-xl">Hogy ment?</h3>
        <Ticks value={form.rating} onChange={(rating) => patch({ rating })} />
        <div>
          <div className="grid grid-cols-3 gap-2">
            {[['durationMin', 'Perc', 1, 600], ['hrAvg', 'Átlagpulzus', 30, 250], ['hrMax', 'Max pulzus', 30, 250]].map(([key, label, min, max]) => (
              <label key={key} className="flex flex-col justify-end">
                <span className="label">{label}</span>
                <input className="field figure text-xl" type="number" inputMode="numeric" min={min} max={max} value={form[key]} onChange={(e) => patch({ [key]: e.target.value })} />
              </label>
            ))}
          </div>
          <label className="btn-quiet mt-3 w-full focus-within:border-lilac">
            Pulzus beolvasása óráról (TCX)
            <input type="file" accept=".tcx" className="sr-only" onChange={importFile} />
          </label>
          <details className="mt-2 text-sm text-dust">
            <summary className="py-1 font-semibold text-lilac">Honnan szerzek TCX fájlt?</summary>
            <p className="mt-1">Garmin: a Garmin Connect weboldalán nyisd meg az edzést, és a fogaskeréknél válaszd a TCX exportot.</p>
            <p className="mt-1">Polar: a Polar Flow weboldalán, a Naplóban nyisd meg az edzést, és az Exportálásnál válaszd a TCX-et.</p>
          </details>
        </div>
        <Field label="Üzenet az edződnek"><textarea className="field" rows={3} maxLength={1000} value={form.clientNote} onChange={(e) => patch({ clientNote: e.target.value })} /></Field>
        <ErrorText>{error}</ErrorText>
        <p role="status" className="text-sm font-semibold text-lilac empty:hidden">{message}</p>
        <div className="space-y-2">
          <button className="btn w-full" disabled={busy}>{done ? 'Módosítás mentése' : 'Kész az edzés'}</button>
          {!done && <button type="button" className="btn-quiet w-full" disabled={busy} onClick={() => save('pending')}>Mentés, még folytatom</button>}
        </div>
      </form>
    </article>
  )
}

export default function ClientView() {
  const [day, setDay] = useState(today)
  const days = weekOf(day)
  const [from, to] = [days[0], days[6]]
  const { data, error, reload } = useLoad(useCallback(() => api('GET', `/my?from=${from}&to=${to}`), [from, to]))
  const workouts = data?.workouts ?? []
  const list = workouts.filter((w) => w.date === day)

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl">{day === today() ? 'Mai edzés' : `${monthDay(day)}, ${weekday(day)}`}</h1>
        <WeekNav days={days} onMove={setDay} />
      </div>
      <div className="mb-10 grid grid-cols-7 border-y border-line">
        {days.map((d) => {
          const own = workouts.filter((w) => w.date === d)
          const allDone = own.length > 0 && own.every((w) => w.log.status === 'done')
          const state = allDone ? 'kész' : own.length ? 'van edzés' : 'pihenőnap'
          return (
            <button key={d} onClick={() => setDay(d)} aria-pressed={d === day} aria-label={`${weekday(d)}, ${monthDay(d)}, ${state}`}
              className={`flex flex-col items-center gap-1 py-3 transition-colors ${d === day ? 'bg-violet text-white' : own.length ? 'hover:bg-raised' : 'text-dust hover:bg-raised'}`}>
              <span className="text-sm font-semibold">{d === today() ? 'ma' : weekdayShort(d)}</span>
              <span className="figure text-3xl leading-none">{dayNumber(d)}</span>
              <span aria-hidden="true" className={`h-4 text-xs leading-4 font-bold ${d === day ? '' : 'text-lilac'}`}>{allDone ? '✓' : own.length ? '●' : ''}</span>
            </button>
          )
        })}
      </div>
      <ErrorText>{error}</ErrorText>
      {data && list.length === 0 && (
        <div>
          <h2 className="text-4xl md:text-5xl">Pihenőnap</h2>
          <p className="mt-3 text-dust">Erre a napra nem írt ki edzést az edződ.</p>
        </div>
      )}
      <div className="space-y-20">{list.map((workout) => <WorkoutLog key={workout.log.id} workout={workout} onSaved={reload} />)}</div>
    </>
  )
}
