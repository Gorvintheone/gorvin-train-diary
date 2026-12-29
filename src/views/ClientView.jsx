import { useCallback, useEffect, useRef, useState } from 'react'
import { KINDS } from '../../server/kinds.js'
import { api } from '../lib/api'
import { dayNumber, monthDay, today, weekday, weekdayShort, weekOf } from '../lib/dates'
import { readTcx } from '../lib/tcx'
import { ErrorText, Field, useAction, useLoad } from '../ui'
import { CheckinForm } from './Checkin'
import { CompetitionBanner } from './Competitions'
import OwnWorkouts, { EffortField, KindPicker, KmField } from './OwnWorkouts'
import { ReplyText } from './Reply'
import { WeekNav } from './WeekView'

function WorkoutLog({ workout, onSaved, onReplySeen, unsaved, user, onConsent }) {
  const { healthConsent } = user
  const { log } = workout
  const [form, setForm] = useState({
    clientNote: log.clientNote,
    hrAvg: log.hrAvg ?? '',
    hrMax: log.hrMax ?? '',
    durationMin: log.durationMin ?? '',
    effort: log.effort ?? '',
    kind: log.kind,
    km: log.km?.toLocaleString('hu', { useGrouping: false }) ?? '',
  })
  const [message, setMessage] = useState('')
  const { busy, error, setError, run } = useAction()
  const unseen = Boolean(log.reply) && !log.replySeen
  useEffect(() => {
    // Only a marker: if it fails, the reply is announced once more next time
    if (unseen) api('PUT', `/my/${log.id}/reply-seen`).then(onReplySeen, () => {})
  }, [unseen, log.id, onReplySeen])
  const done = log.status === 'done'
  const patch = (change) => { setForm((old) => ({ ...old, ...change })); setMessage(''); unsaved.current = true }

  const save = (status) => run(async () => {
    await api('PUT', `/my/${log.id}`, { ...form, status })
    unsaved.current = false
    setMessage(status === 'done' ? 'Elmentve, az edződ és a főadmin látja.' : 'Elmentve, később folytathatod.')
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
        <p className="mt-6 border-t border-line pt-5 text-xl leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{workout.notes}</p>
      </div>

      <form className="space-y-6 self-start rounded-md bg-panel p-5" onSubmit={(e) => { e.preventDefault(); save('done') }}>
        <h3 className="text-xl">Hogy ment?</h3>
        <ReplyText entry={log} />
        <EffortField user={user} onConsent={onConsent} name={`effort-${log.id}`} value={form.effort} onChange={(effort) => patch({ effort })} />
        <Field label="Komment" hint={healthConsent ? 'Az edződ és a főadmin látja, a többiek nem.' : 'Az edződ és a főadmin látja, a többiek nem. Ide ne írj az egészségedről, például fájdalomról vagy sérülésről.'}><textarea className="field" rows={6} maxLength={2000} placeholder="Milyen volt, mekkora súllyal ment" value={form.clientNote} onChange={(e) => patch({ clientNote: e.target.value })} /></Field>
        <KindPicker optional name={`kind-${log.id}`} value={form.kind} onChange={(kind) => patch({ kind })} />
        {KINDS[form.kind]?.distance && <KmField value={form.km} onChange={(km) => patch({ km })} />}
        <div>
          <div className="grid grid-cols-3 gap-2">
            {[['durationMin', 'Perc', 1, 600], ['hrAvg', 'Átlagpulzus', 30, 250], ['hrMax', 'Max pulzus', 30, 250]].filter(([key]) => healthConsent || key === 'durationMin').map(([key, label, min, max]) => (
              <label key={key} className="flex flex-col justify-end">
                <span className="label">{label}</span>
                <input className="field figure text-xl" type="number" inputMode="numeric" min={min} max={max} value={form[key]} onChange={(e) => patch({ [key]: e.target.value })} />
              </label>
            ))}
          </div>
          {healthConsent && <>
          <label className="btn-quiet mt-3 w-full focus-within:border-lilac">
            Pulzus beolvasása óráról (TCX)
            <input type="file" accept=".tcx" className="sr-only" onChange={importFile} />
          </label>
          <details className="mt-2 text-sm text-dust">
            <summary className="py-1 font-semibold text-lilac">Honnan szerzek TCX fájlt?</summary>
            <p className="mt-1">Garmin: a Garmin Connect weboldalán nyisd meg az edzést, és a fogaskeréknél válaszd a TCX exportot.</p>
            <p className="mt-1">Polar: a Polar Flow weboldalán, a Naplóban nyisd meg az edzést, és az Exportálásnál válaszd a TCX-et.</p>
          </details>
          </>}
        </div>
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

export default function ClientView({ user, onConsent }) {
  const { healthConsent } = user
  const [day, setDay] = useState(today)
  const days = weekOf(day)
  const [from, to] = [days[0], days[6]]
  const { data, error, reload } = useLoad(useCallback(() => api('GET', `/my?from=${from}&to=${to}`), [from, to]))
  const workouts = data?.workouts ?? []
  // Left open overnight, it moves on to the new day, unless a comment is half written
  const unsaved = useRef(false)
  const lastSeen = useRef(day)
  useEffect(() => {
    const onReturn = () => {
      if (document.hidden || lastSeen.current === today()) return
      lastSeen.current = today()
      if (!unsaved.current) setDay(today())
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
  }, [])
  const list = workouts.filter((w) => w.date === day)
  const own = (data?.own ?? []).filter((entry) => entry.date === day)
  const replies = useLoad(useCallback(() => api('GET', '/my/replies'), []))
  const progress = useLoad(useCallback(() => api('GET', `/my/progress?today=${today()}`), []))
  const news = (replies.data?.replies ?? []).filter((reply) => reply.date !== day)
  const pick = (date) => { unsaved.current = false; setDay(date) }
  const { streak = 0 } = progress.data ?? {}
  const asks = healthConsent && day === today() && list.some((w) => w.checkin || w.log.status !== 'done')

  return (
    <>
      {news.length > 0 && (
        <ul className="mb-8 space-y-2">
          {news.map((reply) => (
            <li key={reply.id} className="rounded-md bg-violet-deep p-4">
              <p className="text-sm font-semibold text-lilac">Új válasz, {reply.replyBy ?? 'az edződ'}</p>
              <p className="my-1 text-lg whitespace-pre-wrap [overflow-wrap:anywhere]">{reply.reply}</p>
              <button className="link text-left" onClick={() => pick(reply.date)}>Megnézem: {reply.title}, {monthDay(reply.date)}</button>
            </li>
          ))}
        </ul>
      )}
      <CompetitionBanner />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl">{day === today() ? 'Mai edzés' : `${monthDay(day)}, ${weekday(day)}`}</h1>
          {streak > 0 && <a href="#/fejlodes" className="mt-1 block text-sm font-semibold text-lilac hover:underline">{streak} hete minden edzés kész</a>}
        </div>
        <WeekNav days={days} onMove={pick} />
      </div>
      <div className="mb-10 grid grid-cols-7 border-y border-line">
        {days.map((d) => {
          const planned = workouts.filter((w) => w.date === d)
          const busy = planned.length > 0 || data?.own.some((entry) => entry.date === d)
          const allDone = busy && planned.every((w) => w.log.status === 'done')
          const state = allDone ? 'kész' : busy ? 'van edzés' : 'pihenőnap'
          return (
            <button key={d} onClick={() => pick(d)} aria-pressed={d === day} aria-label={`${weekday(d)}, ${monthDay(d)}, ${state}`}
              className={`flex flex-col items-center gap-1 py-3 transition-colors ${d === day ? 'bg-violet text-white' : busy ? 'hover:bg-raised' : 'text-dust hover:bg-raised'}`}>
              <span className="text-sm font-semibold">{d === today() ? 'ma' : weekdayShort(d)}</span>
              <span className="figure text-3xl leading-none">{dayNumber(d)}</span>
              <span aria-hidden="true" className={`h-4 text-xs leading-4 font-bold ${d === day ? '' : 'text-lilac'}`}>{allDone ? '✓' : busy ? '●' : ''}</span>
            </button>
          )
        })}
      </div>
      <ErrorText>{error}</ErrorText>
      {data && list.length === 0 && own.length === 0 && (
        <div>
          <h2 className="text-4xl md:text-5xl">Pihenőnap</h2>
          <p className="mt-3 text-dust">Erre a napra nem írt ki edzést az edződ.</p>
        </div>
      )}
      {asks && <CheckinForm checkin={list[0].checkin} date={day} onSaved={reload} />}
      <div className="space-y-20">{list.map((workout) => <WorkoutLog key={workout.log.id} workout={workout} onSaved={() => Promise.all([reload(), progress.reload()])} onReplySeen={replies.reload} unsaved={unsaved} user={user} onConsent={onConsent} />)}</div>
      {data && <OwnWorkouts key={day} entries={own} date={day} open={list.some((w) => w.log.status !== 'done')} user={user} onConsent={onConsent}
        onSaved={async (date) => { await Promise.all([reload(), progress.reload()]); if (date !== day) pick(date) }} />}
    </>
  )
}
