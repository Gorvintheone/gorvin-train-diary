import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { today } from '../lib/dates'
import { isTime, parseValue, UNITS } from '../lib/records'
import { ErrorText, Field, useAction, useLoad } from '../ui'
import Records from './Records'
import Report from './Report'

function RecordForm({ records, onSaved }) {
  const empty = { name: '', value: '', unit: 'kg', lowerIsBetter: true, date: today() }
  const [form, setForm] = useState(empty)
  const { busy, error, run } = useAction()
  const patch = (change) => setForm((old) => ({ ...old, ...change }))

  // A known exercise brings its unit along, so that results stay in one line
  const rename = (name) => {
    const known = records.find((record) => record.name.toLocaleLowerCase('hu') === name.trim().toLocaleLowerCase('hu'))
    patch(known ? { name, unit: known.unit, lowerIsBetter: known.lowerIsBetter } : { name })
  }
  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      await api('POST', '/my/records', { ...form, value: parseValue(form.value, form.unit) })
      setForm({ ...empty, unit: form.unit, lowerIsBetter: form.lowerIsBetter })
      await onSaved()
    })
  }
  return (
    <form onSubmit={submit} className="mb-6 rounded-md bg-panel p-5">
      <div className="grid grid-cols-2 items-end gap-4 lg:grid-cols-[1fr_130px_130px_170px_auto]">
        <div className="col-span-2 lg:col-span-1">
          <Field label="Gyakorlat"><input className="field" required maxLength={60} list="exercises" placeholder="Pl. Guggolás" value={form.name} onChange={(e) => rename(e.target.value)} /></Field>
          <datalist id="exercises">{records.map((record) => <option key={`${record.name} ${record.unit}`} value={record.name} />)}</datalist>
        </div>
        <Field label="Eredmény"><input className="field figure text-xl" required maxLength={10} inputMode={form.unit === 'perc' ? 'text' : 'decimal'} placeholder={form.unit === 'perc' ? '24:30' : '120'} value={form.value} onChange={(e) => patch({ value: e.target.value })} /></Field>
        <Field label="Egység"><select className="field" value={form.unit} onChange={(e) => patch({ unit: e.target.value })}>{UNITS.map((unit) => <option key={unit}>{unit}</option>)}</select></Field>
        <Field label="Mikor?"><input className="field" type="date" required max={today()} value={form.date} onChange={(e) => patch({ date: e.target.value })} /></Field>
        <button className="btn" disabled={busy}>Beírom</button>
      </div>
      {isTime(form.unit) && (
        <label className="mt-3 flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" checked={form.lowerIsBetter} onChange={(e) => patch({ lowerIsBetter: e.target.checked })} />
          A kevesebb a jobb, például futásnál. Planknál vedd ki a pipát.
        </label>
      )}
      <ErrorText>{error}</ErrorText>
    </form>
  )
}

function Badges({ badges }) {
  const next = badges.filter((badge, i) => !badge.earned && badges.findIndex((other) => !other.earned && kind(other) === kind(badge)) === i)
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {[...badges.filter((badge) => badge.earned), ...next].map((badge) => (
        <li key={badge.id} className={`flex min-h-28 flex-col justify-between rounded-md p-4 ${badge.earned ? 'bg-violet-deep' : 'border border-line text-dust'}`}>
          <span className="leading-tight font-bold">{badge.label}</span>
          {badge.earned ? <span className="text-sm font-semibold text-lilac">Megvan ✓</span> : (
            <span className="flex items-center gap-2">
              <span className="h-1 flex-1 bg-line"><span className="block h-full bg-lilac" style={{ width: `${(badge.value / badge.goal) * 100}%` }} /></span>
              <span className="figure">{badge.value}/{badge.goal}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}
const kind = (badge) => badge.id.split('-')[0]

export default function ProgressView() {
  const { data, error, reload } = useLoad(useCallback(() => api('GET', `/my/progress?today=${today()}`), []))
  const removal = useAction()
  if (!data) return <p className="text-dust">{error || 'Betöltés…'}</p>
  return (
    <>
      <h1 className="mb-8 text-4xl md:text-5xl">Fejlődés</h1>
      <div className="mb-12 grid max-w-3xl grid-cols-3 gap-x-4 md:gap-x-10">
        {[[data.streak, 'hete minden edzés kész'], [data.bestStreak, 'hét a leghosszabb sorozatod'], [data.done, 'kész edzés összesen']].map(([value, label], i) => (
          <p key={label}>
            <span className={`figure block text-7xl leading-none ${i === 0 ? 'text-lilac' : ''}`}>{value}</span>
            <span className="mt-2 block text-sm leading-snug text-dust md:text-base">{label}</span>
          </p>
        ))}
      </div>
      <section className="mb-14"><Report /></section>
      <section className="mb-14">
        <h2 className="mb-2 text-2xl">Egyéni csúcsok</h2>
        <p className="mb-4 text-dust">Írd be, ha új eredményed van. A mostani edződ és a főadmin is látja.</p>
        <RecordForm records={data.records} onSaved={reload} />
        <ErrorText>{removal.error}</ErrorText>
        <Records records={data.records} onDelete={(id) => removal.run(async () => { await api('DELETE', `/my/records/${id}`); await reload() })} />
      </section>
      <section>
        <h2 className="mb-4 text-2xl">Jelvények</h2>
        <Badges badges={data.badges} />
        <p className="mt-4 max-w-prose text-sm text-dust">Egy hét akkor számít bele a sorozatba, ha minden kiírt edzésed kész lett. Az a hét, amikor nem kaptál edzést, nem szakítja meg.</p>
      </section>
    </>
  )
}
