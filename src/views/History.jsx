import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { fullDate, today } from '../lib/dates'
import { ErrorText, useLoad } from '../ui'
import { CheckinLine } from './Checkin'
import { effortFacts, kindLabel, OwnEntry } from './OwnWorkouts'
import { ReplyEditor, ReplyText } from './Reply'

const PAGE = 30

export const logFacts = (log) => [
  log.kind && kindLabel(log.kind),
  ...effortFacts(log),
  log.hrAvg && `átlagpulzus ${log.hrAvg}${log.zone ? ` (${log.zone}. zóna)` : ''}`,
  log.hrMax && `max ${log.hrMax}`,
].filter(Boolean).join(' · ')

const Own = ({ entry, coach }) => (
  <li className="border-b border-line py-5">
    <p className="mb-1 text-sm text-dust">{fullDate(entry.date)}, {coach ? 'saját edzése' : 'saját edzésed'}</p>
    <OwnEntry entry={entry} />
  </li>
)

function Entry({ workout, open, coach, onSaved }) {
  const { log } = workout
  const facts = logFacts(log)
  return (
    <li className="grid gap-x-10 gap-y-3 border-b border-line py-5 lg:grid-cols-2">
      <div className="min-w-0">
        <p className="text-sm text-dust">{fullDate(workout.date)}, edző: {workout.trainerName}</p>
        <h3 className="mt-1 text-2xl [overflow-wrap:anywhere]">{workout.title}</h3>
        <details open={open}>
          <summary className="py-3 text-sm font-semibold text-lilac">Edzésterv</summary>
          <p className="leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{workout.notes}</p>
        </details>
      </div>
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${log.status === 'done' ? 'text-lilac' : 'text-dust'}`}>{log.status === 'done' ? 'Kész' : 'Nem lett késznek jelölve'}</p>
        <CheckinLine checkin={workout.checkin} />
        {facts && <p className="figure mt-1 text-lg">{facts}</p>}
        {log.clientNote && <p className="mt-2 border-l-3 border-violet pl-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{log.clientNote}</p>}
        {coach && log.logged ? <ReplyEditor workoutId={workout.id} entry={log} onSaved={onSaved} /> : <ReplyText entry={log} />}
      </div>
    </li>
  )
}

/** Every workout so far, newest first, with search. `path` decides whose. */
export default function History({ path, coach = false }) {
  const [text, setText] = useState('')
  const [query, setQuery] = useState({ q: '', offset: 0 })
  useEffect(() => {
    const timer = setTimeout(() => setQuery((old) => (old.q === text.trim() ? old : { q: text.trim(), offset: 0 })), 250)
    return () => clearTimeout(timer)
  }, [text])
  const { data, error, reload } = useLoad(useCallback(
    () => api('GET', `${path}?today=${today()}&offset=${query.offset}&q=${encodeURIComponent(query.q)}`),
    [path, query],
  ))
  const turn = (offset) => { setQuery({ ...query, offset }); window.scrollTo(0, 0) }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-2">
        <label className="w-full max-w-lg">
          <span className="label">Keresés</span>
          <input className="field" type="search" maxLength={100} placeholder="Pl. guggolás, váll, 80 kg" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {data && <p role="status" className="pb-2.5 text-dust">{data.total} {query.q ? 'találat' : 'edzés'}</p>}
      </div>
      <ErrorText>{error}</ErrorText>
      {data?.total === 0 && <p className="text-dust">{query.q ? 'Erre nincs találat. Próbáld rövidebben.' : 'Még nincs edzés a naplóban.'}</p>}
      {data?.workouts.length > 0 && (
        <ul className="border-t border-line">
          {data.workouts.map((workout) => workout.own ? <Own key={`own ${workout.id}`} entry={workout} coach={coach} /> : <Entry key={`${workout.log.id} ${query.q}`} workout={workout} open={Boolean(query.q)} coach={coach} onSaved={reload} />)}
        </ul>
      )}
      {data?.total > PAGE && (
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn-quiet" disabled={query.offset === 0} onClick={() => turn(query.offset - PAGE)}>← Újabbak</button>
          <button className="btn-quiet" disabled={query.offset + PAGE >= data.total} onClick={() => turn(query.offset + PAGE)}>Régebbiek →</button>
        </div>
      )}
    </>
  )
}
