import { useEffect } from 'react'
import { api } from '../lib/api'
import { monthDay, weekday } from '../lib/dates'
import { ErrorText, Switch, useAction } from '../ui'
import Report from './Report'

const MODES = [['daily', 'Minden edzésnapon'], ['missed', 'Csak ha valaki kihagyta'], ['off', 'Soha']]

export function Bell({ unseen, current }) {
  return (
    <a href="#/ertesitesek" aria-label={unseen ? 'Értesítések, van új' : 'Értesítések'} aria-current={current ? 'page' : undefined}
      className="relative grid size-11 place-content-center rounded-md text-dust hover:text-chalk aria-[current=page]:text-chalk">
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
      </svg>
      {unseen && <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-3 rounded-full border-2 border-ink bg-lilac" />}
    </a>
  )
}

const People = ({ label, people, className }) => people.length > 0 && (
  <p className="mt-1"><span className={`font-semibold ${className}`}>{label}:</span>{' '}
    {people.map((person, i) => <span key={person.id}>{i > 0 && ', '}<a className="underline decoration-line decoration-2 underline-offset-4 hover:decoration-violet" href={`#/kliens/${person.id}`}>{person.name}</a></span>)}
  </p>
)

function Evening({ date, parts }) {
  return (
    <section className="border-t border-line py-6">
      <h2 className="mb-4 text-2xl">{monthDay(date)}, {weekday(date)}</h2>
      <ul className="space-y-5">
        {parts.map((part, i) => (
          <li key={i} className="grid gap-x-6 sm:grid-cols-[5rem_1fr]">
            <span className="figure text-4xl leading-none text-lilac">{part.done.length}/{part.done.length + part.missed.length}</span>
            <div className="min-w-0">
              <h3 className="text-lg [overflow-wrap:anywhere]">{part.name}</h3>
              <People label="Nincs késznek jelölve" people={part.missed} className="text-chalk" />
              <People label="Kész" people={part.done} className="text-lilac" />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Settings({ settings, onSaved }) {
  const { busy, error, run } = useAction()
  const save = (body) => run(async () => { await api('PUT', '/notices/settings', body); await onSaved() })
  const row = (key, label, mode, change) => (
    <label key={key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-3">
      <span className="min-w-0 font-bold [overflow-wrap:anywhere]">{label}</span>
      <select className="field w-60" value={mode} disabled={busy} onChange={(event) => save(change(event.target.value))}>
        {MODES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  )
  return (
    <section className="mt-8 max-w-2xl rounded-md bg-panel p-5">
      <Switch label="Esti összefoglaló" checked={settings.enabled} disabled={busy} onChange={(enabled) => save({ enabled })} />
      <p className="mt-2 text-sm text-dust">Este 9-től itt látod, ki végzett az aznapi edzésével és ki nem.</p>
      {settings.enabled && (
        <div className="mt-4 border-t border-line">
          {settings.groups.map((group) => row(group.id, group.name, group.mode, (mode) => ({ group: { id: group.id, mode } })))}
          {row('rest', settings.groups.length ? 'Akik nincsenek csoportban' : 'Minden kliensem', settings.ungrouped, (mode) => ({ ungrouped: mode }))}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </section>
  )
}

export default function NoticesView({ notices: { data, error, reload } }) {
  const { unseen, latest } = data ?? {}
  useEffect(() => {
    // Only a marker: if it fails, the bell stays lit until next time
    if (unseen) api('PUT', '/notices/seen', { latest }).then(reload, () => {})
  }, [unseen, latest, reload])
  if (!data) return <p className="text-dust">{error || 'Betöltés…'}</p>
  if (data.week) {
    return (
      <>
        <h1 className="mb-8 text-4xl md:text-5xl">Összefoglaló</h1>
        <Report start={data.week} />
        <p className="mt-8 text-sm text-dust">A heti összefoglalód vasárnap este 6-tól jelenik meg itt.</p>
      </>
    )
  }
  return (
    <>
      <h1 className="mb-8 text-4xl md:text-5xl">Értesítések</h1>
      {data.days.map((day) => <Evening key={day.date} {...day} />)}
      {data.settings.enabled && data.days.length === 0 && <p className="text-dust">Az elmúlt napokról nincs mit összefoglalni.</p>}
      <Settings settings={data.settings} onSaved={reload} />
    </>
  )
}
