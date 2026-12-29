import { useState } from 'react'
import { KINDS, pace } from '../../server/kinds.js'
import { api } from '../lib/api'
import { today } from '../lib/dates'
import { ConfirmButton, ErrorText, Field, useAction } from '../ui'
import { HEALTH_TEXT } from './Terms'

export const kindLabel = (kind) => KINDS[kind]?.label ?? 'Típus nélkül'
export const km = (value) => `${value.toLocaleString('hu', { maximumFractionDigits: 2 })} km`
export const duration = (minutes) => (minutes < 60 ? `${minutes} perc` : `${Math.floor(minutes / 60)} óra${minutes % 60 ? ` ${minutes % 60} perc` : ''}`)

export const effortFacts = ({ kind, km: distance, durationMin, effort }) =>
  [distance && km(distance), durationMin && duration(durationMin), pace(kind, distance, durationMin), effort && `nehézség ${effort}/10`].filter(Boolean)

/** One press each, because this is filled in at the gym, on a phone. */
export function KindPicker({ value, onChange, optional, name }) {
  const kinds = Object.entries(KINDS)
  return (
    <fieldset>
      <legend className="label">Milyen edzés volt?{optional && ' (nem kötelező)'}</legend>
      <div className="flex flex-wrap gap-2">
        {kinds.map(([kind, { label }]) => (
          <label key={kind} className="flex min-h-11 items-center rounded-md border border-line px-3.5 text-sm font-semibold transition-colors hover:border-lilac has-checked:border-violet has-checked:bg-violet has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-lilac">
            <input type="radio" className="sr-only" name={name} required={!optional} checked={value === kind} onChange={() => onChange(kind)} onClick={() => optional && value === kind && onChange('')} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export const KmField = ({ value, onChange }) => (
  <Field label="Táv (km)"><input className="field figure text-xl" inputMode="decimal" maxLength={7} placeholder="5,2" value={value} onChange={(e) => onChange(e.target.value)} /></Field>
)

/** Pressing the chosen one again takes it back. */
function EffortPicker({ value, onChange, name }) {
  return (
    <fieldset>
      <legend className="label">Mennyire volt nehéz? (nem kötelező)</legend>
      <div className="grid grid-cols-10 gap-1">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((step) => (
          <label key={step} className="figure grid h-11 place-content-center rounded-md border border-line text-lg transition-colors hover:border-lilac has-checked:border-violet has-checked:bg-violet has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-lilac">
            <input type="radio" className="sr-only" name={name} aria-label={`${step} a 10-ből`} checked={Number(value) === step} onChange={() => onChange(step)} onClick={() => Number(value) === step && onChange('')} />
            {step}
          </label>
        ))}
      </div>
      <p className="mt-1.5 flex justify-between text-sm text-dust"><span>Nagyon könnyű</span><span>Teljes erőből</span></p>
    </fieldset>
  )
}

/** Those who agreed to the health text before this was in it are asked here, the first time they want to fill it in. */
export function EffortField({ user, onConsent, ...picker }) {
  const [asking, setAsking] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const { busy, error, run } = useAction()
  if (user.effortConsent) return <EffortPicker {...picker} />
  if (!user.healthConsent) return null
  if (!asking) return <button type="button" className="link" onClick={() => setAsking(true)}>+ Mennyire volt nehéz?</button>
  return (
    <div className="space-y-3 rounded-md border border-line p-4">
      <p className="text-sm text-dust">Ez új egészségügyi adat, ezért kell hozzá a hozzájárulásod. Nem kötelező, ha kihagyod, minden más marad, ahogy volt.</p>
      <label className="flex items-start gap-3 text-sm leading-snug">
        <input type="checkbox" className="mt-px size-5 shrink-0" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{HEALTH_TEXT}</span>
      </label>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className="btn-quiet" disabled={busy || !agreed} onClick={() => run(async () => { await api('POST', '/me/effort-consent', { granted: true }); await onConsent() })}>Hozzájárulok</button>
        <button type="button" className="link" onClick={() => setAsking(false)}>Most nem</button>
      </div>
    </div>
  )
}

function OwnForm({ entry, date, user, onConsent, onSaved, onCancel }) {
  const [form, setForm] = useState({
    date: entry?.date ?? date, kind: entry?.kind ?? '', km: entry?.km?.toLocaleString('hu', { useGrouping: false }) ?? '', durationMin: entry?.durationMin ?? '', effort: entry?.effort ?? '', note: entry?.note ?? '',
  })
  const { busy, error, run } = useAction()
  const patch = (change) => setForm((old) => ({ ...old, ...change }))
  const distance = KINDS[form.kind]?.distance
  const minutes = Number(form.durationMin)
  const tempo = distance && pace(form.kind, Number(String(form.km).replace(',', '.')), minutes)
  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      await (entry ? api('PUT', `/my/own/${entry.id}`, form) : api('POST', '/my/own', form))
      await onSaved(form.date)
    })
  }
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-5 rounded-md bg-panel p-5">
      <h3 className="text-xl">{entry ? 'Saját edzés módosítása' : 'Saját edzés'}</h3>
      <KindPicker name="own-kind" value={form.kind} onChange={(kind) => patch({ kind })} />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {distance && <KmField value={form.km} onChange={(value) => patch({ km: value })} />}
        <Field label="Perc"><input className="field figure text-xl" type="number" inputMode="numeric" min={1} max={1440} value={form.durationMin} onChange={(e) => patch({ durationMin: e.target.value })} /></Field>
        <Field label="Mikor?"><input className="field" type="date" required max={today()} value={form.date} onChange={(e) => patch({ date: e.target.value })} /></Field>
      </div>
      {tempo && <p className="figure text-lg text-lilac">{tempo}</p>}
      <EffortField user={user} onConsent={onConsent} name="own-effort" value={form.effort} onChange={(effort) => patch({ effort })} />
      <Field label="Megjegyzés" hint={user.effortConsent ? 'Az edződ és a főadmin látja, a többiek nem.' : 'Az edződ és a főadmin látja, a többiek nem. Ide ne írj az egészségedről, például fájdalomról vagy sérülésről.'}>
        <textarea className="field" rows={3} maxLength={2000} value={form.note} onChange={(e) => patch({ note: e.target.value })} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn px-8" disabled={busy}>Mentés</button>
        <button type="button" className="link" onClick={onCancel}>Mégse</button>
      </div>
    </form>
  )
}

export function OwnEntry({ entry }) {
  const facts = effortFacts(entry)
  return (
    <>
      <h3 className="text-2xl">{kindLabel(entry.kind)}</h3>
      {facts.length > 0 && <p className="figure mt-1 text-lg">{facts.join(' · ')}</p>}
      {entry.note && <p className="mt-2 border-l-3 border-violet pl-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.note}</p>}
    </>
  )
}

/** The client's own workouts on one day, next to the coach's. `open` says that one is still to be done there. */
export default function OwnWorkouts({ entries, date, open, user, onConsent, onSaved }) {
  const [editing, setEditing] = useState(null) // an entry's id, or 'new'
  const { busy, error, run } = useAction()
  const close = () => setEditing(null)
  const saved = async (savedDate) => { await onSaved(savedDate); close() }
  if (date > today()) return null
  return (
    <section className="mt-14">
      {entries.length > 0 && <h2 className="mb-2 text-xl">Saját edzéseim</h2>}
      <ul className="mb-5 border-t border-line empty:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="border-b border-line py-4">
            {editing === entry.id ? <OwnForm entry={entry} user={user} onConsent={onConsent} onSaved={saved} onCancel={close} /> : (
              <div className="flex flex-wrap items-start justify-between gap-x-6">
                <div className="min-w-0"><OwnEntry entry={entry} /></div>
                <div className="flex flex-wrap items-center gap-x-5">
                  <button className="link" onClick={() => setEditing(entry.id)}>Módosítás</button>
                  <ConfirmButton question="Biztos?" disabled={busy} onConfirm={() => run(async () => { await api('DELETE', `/my/own/${entry.id}`); await onSaved(date) })}>Törlöm</ConfirmButton>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{error}</ErrorText>
      {editing === 'new' ? <OwnForm date={date} user={user} onConsent={onConsent} onSaved={saved} onCancel={close} /> : (
        <>
          <button className="btn-quiet" onClick={() => setEditing('new')}>+ Saját edzés felvétele</button>
          {open && <p className="mt-2 text-sm text-dust">Ha az edződ által kiírt edzést csináltad, azt fent jelöld késznek, ide ne vedd fel még egyszer.</p>}
        </>
      )}
    </section>
  )
}
