import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { addDays, dayNumber, monthDay, today, weekday, weekOf } from '../lib/dates'
import { ErrorText, useLoad } from '../ui'
import WeekCopy from './WeekCopy'
import WorkoutEditor from './WorkoutEditor'
import WorkoutDetail from './WorkoutDetail'

export function WeekNav({ days, onMove }) {
  const thisWeek = days.includes(today())
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn-quiet w-11 px-0" aria-label="Előző hét" onClick={() => onMove(addDays(days[0], -7))}>←</button>
      <button className="btn-quiet w-11 px-0" aria-label="Következő hét" onClick={() => onMove(addDays(days[0], 7))}>→</button>
      {!thisWeek && <button className="btn-quiet" onClick={() => onMove(today())}>Erre a hétre</button>}
    </div>
  )
}

export default function WeekView({ user }) {
  const [anchor, setAnchor] = useState(today)
  const [open, setOpen] = useState(null) // { edit: draft } { show: id } or { copy: true }
  const days = weekOf(anchor)
  const [from, to] = [days[0], days[6]]
  const week = useLoad(useCallback(() => api('GET', `/workouts?from=${from}&to=${to}`), [from, to]))
  const people = useLoad(useCallback(() => api('GET', '/people'), []))
  const groups = useLoad(useCallback(() => api('GET', '/groups'), []))
  const [notice, setNotice] = useState('')
  const workouts = week.data?.workouts ?? []

  const close = () => { setOpen(null); window.scrollTo(0, 0) }
  const move = (date) => { setAnchor(date); setOpen(null); setNotice('') }
  const saved = (date) => { setAnchor(date); close(); week.reload() }

  if (open?.edit) {
    return <WorkoutEditor draft={open.edit} clients={people.data?.clients ?? []} groups={groups.data?.groups ?? []} trainers={people.data?.trainers ?? []} user={user} onSaved={saved} onCancel={close} />
  }
  const shown = open?.show && workouts.find((w) => w.id === open.show)
  if (shown) {
    return (
      <WorkoutDetail workout={shown} user={user} clients={people.data?.clients ?? []} onChanged={week.reload} onBack={close}
        onEdit={() => setOpen({ edit: shown })}
        onCopy={() => setOpen({ edit: { ...shown, id: null, date: addDays(shown.date, 7) } })}
        onDeleted={() => { close(); week.reload() }} />
    )
  }

  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-4xl md:text-5xl">{monthDay(from)} – {monthDay(to)}</h1>
        <div className="flex flex-wrap gap-2">
          {!open?.copy && <button className="btn-quiet" onClick={() => { setOpen({ copy: true }); setNotice('') }}>Hét másolása</button>}
          <WeekNav days={days} onMove={move} />
        </div>
      </div>
      {open?.copy && (
        <WeekCopy key={from} from={from} count={workouts.filter((w) => w.trainerId === user.id).length} onCancel={() => setOpen(null)}
          onCopied={(monday, { copied, skipped }) => {
            move(monday)
            setNotice(`${copied} edzés átmásolva.${skipped ? ` ${skipped} már itt volt, azokat nem másoltam még egyszer.` : ''}`)
          }} />
      )}
      <p role="status" className="mb-4 font-semibold text-lilac empty:hidden">{notice}</p>
      <ErrorText>{week.error || people.error || groups.error}</ErrorText>
      <div className="grid lg:grid-cols-7 lg:border-l lg:border-line">
        {days.map((day) => {
          const isToday = day === today()
          const list = workouts.filter((w) => w.date === day)
          return (
            <section key={day} aria-label={`${weekday(day)}, ${monthDay(day)}`} className="flex min-w-0 flex-col border-t border-line lg:min-h-[58vh] lg:border-r lg:border-b">
              <header className={`flex items-baseline justify-between px-3 py-2.5 ${isToday ? 'bg-violet text-white' : ''}`}>
                <span className={`text-sm font-semibold ${isToday ? '' : 'text-dust'}`}>{isToday ? 'ma' : weekday(day)}</span>
                <span className="figure text-3xl leading-none">{dayNumber(day)}</span>
              </header>
              <div className="flex flex-1 flex-col gap-2 p-2">
                {list.map((w) => {
                  const done = w.assignments.filter((a) => a.status === 'done').length
                  return (
                    <button key={w.id} onClick={() => { setOpen({ show: w.id }); window.scrollTo(0, 0) }} className="rounded-md bg-raised p-3 text-left transition-colors hover:bg-violet-deep">
                      <span className="block leading-tight font-bold [overflow-wrap:anywhere]">{w.title}</span>
                      <span className="mt-1.5 block text-sm text-dust">
                        {w.assignments.length ? w.assignments.map((a) => a.clientName).join(', ') : 'Még nincs kiosztva'}
                      </span>
                      {w.assignments.length > 0 && (
                        <span className="mt-2.5 flex items-center gap-2">
                          <span className="h-1 flex-1 bg-line"><span className="block h-full bg-lilac" style={{ width: `${(done / w.assignments.length) * 100}%` }} /></span>
                          <span className="figure text-sm text-lilac">{done}/{w.assignments.length} kész</span>
                        </span>
                      )}
                    </button>
                  )
                })}
                <button disabled={!people.data} aria-label={`Új edzés: ${weekday(day)}, ${monthDay(day)}`} onClick={() => setOpen({ edit: { date: day } })}
                  className="min-h-11 rounded-md px-3 text-left text-sm font-semibold text-dust transition-colors hover:bg-panel hover:text-lilac">
                  + Új edzés
                </button>
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
