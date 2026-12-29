import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, useAction } from '../ui'

const QUESTIONS = [
  { key: 'sleep', label: 'Alvás', low: 'rossz', high: 'remek', warns: (value) => value <= 2 },
  { key: 'energy', label: 'Energia', low: 'lemerült', high: 'tele', warns: (value) => value <= 2 },
  { key: 'soreness', label: 'Izomláz', low: 'semmi', high: 'erős', warns: (value) => value >= 4 },
]

export const isTired = (checkin) => Boolean(checkin) && QUESTIONS.some(({ key, warns }) => warns(checkin[key]))

/** One line for the coach; what calls for a lighter day stands out. */
export function CheckinLine({ checkin }) {
  if (!checkin) return null
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-dust">
      {QUESTIONS.map(({ key, label, warns }) => (
        <span key={key} className={warns(checkin[key]) ? 'font-bold text-alarm' : ''}>
          {warns(checkin[key]) && <span aria-label="Figyelj rá: ">! </span>}{label} {checkin[key]}/5
        </span>
      ))}
    </p>
  )
}

export function CheckinForm({ checkin, date, onSaved }) {
  const [form, setForm] = useState(checkin ?? {})
  const [open, setOpen] = useState(!checkin)
  const { busy, error, run } = useAction()

  if (!open) {
    return (
      <div className="mb-10 flex flex-wrap items-center gap-x-6 rounded-md bg-panel px-5 py-2">
        <p><span className="font-bold">Ma így vagy:</span> <span className="text-dust">{QUESTIONS.map(({ key, label }) => `${label.toLowerCase()} ${checkin[key]}/5`).join(', ')}</span></p>
        <button className="link" onClick={() => setOpen(true)}>Módosítás</button>
      </div>
    )
  }

  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      await api('PUT', '/my/checkin', { ...form, date })
      await onSaved()
      setOpen(false)
    })
  }
  return (
    <form onSubmit={submit} className="mb-10 rounded-md bg-panel p-5">
      <h2 className="text-xl">Hogy vagy ma?</h2>
      <p className="mt-1 mb-5 text-sm text-dust">Az edződ és a főadmin látja. Az edződ ebből tudja, mennyire terhelhet.</p>
      <div className="grid gap-5 md:grid-cols-3 md:gap-8">
        {QUESTIONS.map(({ key, label, low, high }) => (
          <fieldset key={key}>
            <legend className="mb-1.5 font-bold">{label}</legend>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value}>
                  <input type="radio" name={key} className="peer sr-only" aria-label={`${label} ${value}`} checked={form[key] === value} onChange={() => setForm({ ...form, [key]: value })} />
                  <span className="figure flex min-h-12 items-center justify-center rounded-md border border-line text-2xl peer-checked:border-violet peer-checked:bg-violet peer-focus-visible:outline-2 peer-focus-visible:outline-lilac">{value}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 flex justify-between text-sm text-dust"><span>{low}</span><span>{high}</span></p>
          </fieldset>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <button className="btn mt-4 w-full md:w-auto md:px-10" disabled={busy || QUESTIONS.some(({ key }) => !form[key])}>Mehet az edzés</button>
    </form>
  )
}
