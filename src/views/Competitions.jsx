import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { daysUntil, fullDate } from '../lib/dates'
import { ConfirmButton, ErrorText, Field, useAction, useLoad } from '../ui'

export const NO_HEALTH = 'Ide ne írj az egészségedről, például fájdalomról vagy sérülésről.'

export const countdown = (date) => {
  const days = daysUntil(date)
  return days === 0 ? 'Ma van' : days === 1 ? 'Holnap' : `${days} nap múlva`
}

const isOver = (competition) => daysUntil(competition.date) < 0 || (competition.result !== '' && daysUntil(competition.date) <= 0)

/** The one to count down to, or null. */
export const nextCompetition = (competitions) => competitions.find((competition) => !isOver(competition)) ?? null

const NEWS_DAYS = 3
/** Somebody else had the last word, not long ago. */
const hasNews = ({ comments }) => comments.length > 0 && !comments.at(-1).mine && Date.now() - comments.at(-1).at < NEWS_DAYS * 86_400_000

function Comments({ competition, own, noHealth, onChanged }) {
  const [text, setText] = useState('')
  const { busy, error, run } = useAction()
  const path = `/competitions/${competition.id}/comments`
  const submit = (event) => {
    event.preventDefault()
    run(async () => { await api('POST', path, { text }); setText(''); await onChanged() })
  }
  return (
    <div>
      <h4 className="mb-2 text-base">Kommentek</h4>
      <ul className="space-y-3 empty:hidden">
        {competition.comments.map((comment) => (
          <li key={comment.id} className={`rounded-md px-3 py-2.5 ${comment.mine ? 'bg-raised' : 'bg-violet-deep/45'}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
              <span className="font-semibold text-lilac">{comment.mine ? 'Te' : comment.author}</span>
              {comment.mine && <ConfirmButton question="Biztos?" disabled={busy} onConfirm={() => run(async () => { await api('DELETE', `${path}/${comment.id}`); await onChanged() })}>Törlöm</ConfirmButton>}
            </div>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.text}</p>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <Field label={own ? 'Komment, az edződ és a főadmin látja' : 'Komment, a kliens és a főadmin látja'} hint={noHealth ? NO_HEALTH : undefined}>
          <textarea className="field" rows={2} required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <button className="btn-quiet" disabled={busy || !text.trim()}>Elküldöm</button>
        <ErrorText>{error}</ErrorText>
      </form>
    </div>
  )
}

function EditForm({ competition, noHealth, onSaved, onCancel }) {
  const [form, setForm] = useState({ name: competition.name, date: competition.date, result: competition.result })
  const { busy, error, run } = useAction()
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('PUT', `/my/competitions/${competition.id}`, form); await onSaved() }) }}>
      <Field label="Verseny neve"><input className="field" required maxLength={80} {...bind('name')} /></Field>
      <Field label="Mikor lesz?"><input className="field" type="date" required {...bind('date')} /></Field>
      {daysUntil(form.date) <= 0 && <Field label="Végeredmény" hint={noHealth ? NO_HEALTH : undefined}><input className="field figure text-xl" maxLength={60} placeholder="Pl. 1:12:45" {...bind('result')} /></Field>}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-5">
        <button className="btn" disabled={busy}>Mentés</button>
        <button type="button" className="link" onClick={onCancel}>Mégse</button>
      </div>
    </form>
  )
}

function ResultForm({ competition, noHealth, onSaved }) {
  const [result, setResult] = useState('')
  const { busy, error, run } = useAction()
  const { name, date } = competition
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('PUT', `/my/competitions/${competition.id}`, { name, date, result }); await onSaved() }) }}>
      <Field label="Végeredmény" hint={noHealth ? NO_HEALTH : undefined}><input className="field figure text-xl" required maxLength={60} placeholder="Pl. 1:12:45" value={result} onChange={(e) => setResult(e.target.value)} /></Field>
      <button className="btn mt-3" disabled={busy}>Beírom</button>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}

function Competition({ competition, own, noHealth, onChanged }) {
  const [editing, setEditing] = useState(false)
  const { busy, error, run } = useAction()
  const days = daysUntil(competition.date)
  const saved = async () => { await onChanged(); setEditing(false) }
  return (
    <li className="grid gap-x-16 gap-y-6 border-b border-line py-8 lg:grid-cols-2">
      <div className="min-w-0">
        {editing ? <EditForm competition={competition} noHealth={noHealth} onSaved={saved} onCancel={() => setEditing(false)} /> : (
          <>
            {competition.result
              ? <p className="figure text-6xl leading-none text-lilac [overflow-wrap:anywhere]">{competition.result}</p>
              : days > 0 ? <p className="flex items-baseline gap-3"><span className="figure text-8xl leading-none text-lilac">{days}</span><span className="text-xl font-bold">nap múlva</span></p>
              : days === 0 ? <p className="figure text-6xl leading-none text-lilac">Ma van!</p>
              : <p className="text-dust">Még nincs beírva a végeredmény.</p>}
            <h3 className="mt-3 text-2xl [overflow-wrap:anywhere]">{competition.name}</h3>
            <p className="mt-1 text-dust">{fullDate(competition.date)}</p>
            {own && !competition.result && days <= 0 && <div className="mt-5 max-w-sm"><ResultForm competition={competition} noHealth={noHealth} onSaved={onChanged} /></div>}
            {own && (
              <div className="mt-3 flex flex-wrap items-center gap-x-6">
                <button className="link" onClick={() => setEditing(true)}>Módosítás</button>
                <ConfirmButton question="A kommentek is törlődnek." disabled={busy} onConfirm={() => run(async () => { await api('DELETE', `/my/competitions/${competition.id}`); await onChanged() })}>Törlöm</ConfirmButton>
              </div>
            )}
            <ErrorText>{error}</ErrorText>
          </>
        )}
      </div>
      <Comments competition={competition} own={own} noHealth={noHealth} onChanged={onChanged} />
    </li>
  )
}

/** The coming ones first, nearest on top, then the finished ones from the latest back. */
export function CompetitionList({ competitions, ...props }) {
  const coming = competitions.filter((competition) => !isOver(competition))
  const over = competitions.filter(isOver).toReversed()
  return (
    <ul className="border-t border-line">
      {[...coming, ...over].map((competition) => <Competition key={competition.id} competition={competition} {...props} />)}
    </ul>
  )
}

function NewCompetition({ onSaved }) {
  const [form, setForm] = useState({ name: '', date: '' })
  const { busy, error, run } = useAction()
  const submit = (event) => {
    event.preventDefault()
    run(async () => { await api('POST', '/my/competitions', form); setForm({ name: '', date: '' }); await onSaved() })
  }
  return (
    <form onSubmit={submit} className="mb-8 rounded-md bg-panel p-5">
      <div className="grid items-end gap-4 md:grid-cols-[1fr_200px_auto]">
        <Field label="Mire készülsz?"><input className="field" required maxLength={80} placeholder="A verseny neve" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Mikor lesz?"><input className="field" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <button className="btn" disabled={busy}>Felveszem</button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}

const useCompetitions = () => useLoad(useCallback(() => api('GET', '/my/competitions'), []))

export default function CompetitionsView({ healthConsent }) {
  const { data, error, reload } = useCompetitions()
  return (
    <>
      <h1 className="mb-3 text-4xl md:text-5xl">Verseny</h1>
      <p className="mb-8 text-dust">A versenyeidet te, a mostani edződ és a főadmin látja.</p>
      <NewCompetition onSaved={reload} />
      <ErrorText>{error}</ErrorText>
      {data && (data.competitions.length
        ? <CompetitionList competitions={data.competitions} own noHealth={!healthConsent} onChanged={reload} />
        : <p className="text-dust">Még nincs versenyed. Vedd fel a következőt, és számoljuk vissza a napokat.</p>)}
    </>
  )
}

/** On the client's first page: the days left, and whether somebody wrote or a result is missing. */
export function CompetitionBanner() {
  const { data } = useCompetitions()
  if (!data) return null
  const next = nextCompetition(data.competitions)
  const written = data.competitions.find(hasNews)
  const missing = data.competitions.findLast((competition) => isOver(competition) && !competition.result && daysUntil(competition.date) >= -30)
  if (!next && !written && !missing) return null
  return (
    <a href="#/verseny" className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md bg-panel px-5 py-4 hover:bg-raised">
      {next && (
        <>
          <span className="figure text-4xl leading-none text-lilac">{countdown(next.date)}</span>
          <span className="font-bold [overflow-wrap:anywhere]">{next.name}</span>
        </>
      )}
      {missing && !next && <span className="font-bold">{missing.name}: írd be a végeredményt!</span>}
      {written && <span className="w-full text-sm font-semibold text-lilac md:ml-auto md:w-auto">{written.comments.at(-1).author} írt a versenyedhez</span>}
    </a>
  )
}
