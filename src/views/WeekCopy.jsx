import { useState } from 'react'
import { api } from '../lib/api'
import { addDays, monthDay, today, weekOf } from '../lib/dates'
import { ErrorText, Field, useAction } from '../ui'

/** Copies the coach's own workouts of the week starting at `from`. */
export default function WeekCopy({ from, count, onCopied, onCancel }) {
  const thisMonday = weekOf(today())[0]
  const targets = Array.from({ length: 9 }, (_, i) => addDays(thisMonday, i * 7)).filter((monday) => monday !== from)
  const [to, setTo] = useState(targets.find((monday) => monday > from) ?? targets[0])
  const { busy, error, run } = useAction()
  const submit = (event) => {
    event.preventDefault()
    run(async () => onCopied(to, await api('POST', '/workouts/copy-week', { from, to })))
  }
  return (
    <form onSubmit={submit} className="mb-8 rounded-md bg-panel p-5">
      <h2 className="text-xl">Hét másolása</h2>
      <p className="mt-1 mb-4 text-sm text-dust">
        {count ? `A héten írt ${count} edzésedet teszi át ugyanazokra a napokra, ugyanazoknak. A kommentek és a pulzusok nem mennek át.` : 'Ezen a héten még nincs saját edzésed, amit át lehetne másolni.'}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-80">
          <Field label="Melyik hétre?">
            <select className="field" value={to} onChange={(e) => setTo(e.target.value)}>
              {targets.map((monday) => <option key={monday} value={monday}>{monthDay(monday)} – {monthDay(addDays(monday, 6))}{monday === thisMonday ? ' (ez a hét)' : ''}</option>)}
            </select>
          </Field>
        </div>
        <button className="btn" disabled={busy || !count}>{busy ? 'Másolás…' : 'Átmásolom'}</button>
        <button type="button" className="link px-2" onClick={onCancel}>Mégse</button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}
