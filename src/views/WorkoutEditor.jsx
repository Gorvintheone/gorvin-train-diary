import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, Field, useAction } from '../ui'

export default function WorkoutEditor({ draft, clients, groups, trainers, user, onSaved, onCancel }) {
  const [form, setForm] = useState({
    date: draft.date,
    title: draft.title ?? '',
    notes: draft.notes ?? '',
    clientIds: draft.assignments?.map((a) => a.clientId) ?? [],
  })
  const { busy, error, run } = useAction()
  const patch = (change) => setForm((old) => ({ ...old, ...change }))

  // Someone already on this workout stays listed even if they moved or were locked out since
  const locked = new Set(draft.id ? draft.assignments.filter((a) => a.logged).map((a) => a.clientId) : [])
  const listed = clients.filter((c) => c.active)
  if (draft.id) {
    for (const a of draft.assignments) if (!listed.some((c) => c.id === a.clientId)) listed.push({ id: a.clientId, name: a.clientName, trainerId: null })
  }
  const available = new Set(listed.map((c) => c.id))
  const chosen = form.clientIds.filter((id) => available.has(id))
  const everyone = listed.length > 0 && chosen.length === listed.length

  const toggle = (id) => patch({ clientIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] })

  const crews = groups
    .map((group) => ({ ...group, clientIds: group.clientIds.filter((id) => available.has(id)) }))
    .filter((group) => group.clientIds.length > 0)
    .map((group) => ({ ...group, on: group.clientIds.every((id) => chosen.includes(id)) }))
  const toggleGroup = ({ clientIds, on }) => patch({
    clientIds: on ? chosen.filter((id) => locked.has(id) || !clientIds.includes(id)) : [...new Set([...chosen, ...clientIds])],
  })

  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      const body = { ...form, clientIds: chosen }
      await (draft.id ? api('PUT', `/workouts/${draft.id}`, body) : api('POST', '/workouts', body))
      onSaved(form.date)
    })
  }

  return (
    <form onSubmit={submit}>
      <button type="button" className="link mb-4" onClick={onCancel}>← Vissza a hétre</button>
      <h1 className="mb-8 text-4xl md:text-5xl">{draft.id ? 'Edzés szerkesztése' : 'Új edzés'}</h1>
      <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_190px]">
            <Field label="Edzés neve"><input className="field text-lg font-bold" required maxLength={80} placeholder="Pl. Alsótest, nehéz nap" value={form.title} onChange={(e) => patch({ title: e.target.value })} /></Field>
            <Field label="Nap"><input className="field" type="date" required value={form.date} onChange={(e) => patch({ date: e.target.value })} /></Field>
          </div>

          <Field label="Az edzés" hint="Írd úgy, ahogy a táblára írnád. A sortörések megmaradnak.">
            <textarea className="field min-h-[50vh] p-4 text-lg leading-relaxed" required maxLength={5000} placeholder={'Bemelegítés: 8 perc evezőpad\n\nGuggolás 5x5, 80 kg\nRomán felhúzás 4x8, 70 kg\nPlank 3x45 mp'} value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
          </Field>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <fieldset className="rounded-md bg-panel p-4">
            <legend className="sr-only">Kié ez az edzés?</legend>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-xl">Kié ez az edzés?</h2>
              <span className="figure text-lg text-lilac">{chosen.length} fő</span>
            </div>
            {listed.length === 0 ? (
              <p className="text-sm text-dust">Még nincs kliensed. Az <a className="font-semibold text-lilac underline" href="#/emberek">Emberek</a> oldalon tudsz meghívni.</p>
            ) : (
              <>
                {crews.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {crews.map((group) => (
                      <button key={group.id} type="button" aria-pressed={group.on} onClick={() => toggleGroup(group)}
                        className="btn-quiet aria-pressed:border-violet aria-pressed:bg-violet">
                        {group.name} <span className="figure text-base">{group.clientIds.length}</span>
                      </button>
                    ))}
                  </div>
                )}
                <label className="flex min-h-11 items-center gap-3 border-b border-line font-semibold">
                  <input type="checkbox" className="size-5" checked={everyone} onChange={() => patch({ clientIds: everyone ? [...locked] : listed.map((c) => c.id) })} />
                  Mindenki
                </label>
                <ul className="max-h-[46vh] overflow-y-auto">
                  {listed.map((client) => {
                    const trainer = user.role === 'admin' && trainers.find((t) => t.id === client.trainerId)
                    return (
                      <li key={client.id}>
                        <label className="flex min-h-11 items-center gap-3">
                          <input type="checkbox" className="size-5 shrink-0" checked={chosen.includes(client.id)} disabled={locked.has(client.id)} onChange={() => toggle(client.id)} />
                          <span className="min-w-0 truncate">{client.name}</span>
                          <span className="ml-auto shrink-0 text-sm text-dust">{locked.has(client.id) ? 'már naplózta' : trainer ? trainer.name : ''}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </fieldset>
          <div className="mt-4 space-y-3">
            <ErrorText>{error}</ErrorText>
            <button className="btn w-full" disabled={busy}>{busy ? 'Mentés…' : 'Edzés mentése'}</button>
          </div>
        </aside>
      </div>
    </form>
  )
}
