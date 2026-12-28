import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, Field, useAction } from '../ui'

const blank = () => ({ id: Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => n.toString(16).padStart(2, '0')).join(''), name: '', sets: '', reps: '', weight: '', note: '' })

export default function WorkoutEditor({ draft, clients, trainers, user, onSaved, onCancel }) {
  const [form, setForm] = useState({
    date: draft.date,
    title: draft.title ?? '',
    notes: draft.notes ?? '',
    exercises: draft.exercises?.length ? draft.exercises : [blank()],
    clientIds: draft.assignments?.map((a) => a.clientId) ?? [],
  })
  const { busy, error, run } = useAction()
  const patch = (change) => setForm((old) => ({ ...old, ...change }))

  // Someone already on this workout stays listed even if they moved or were locked out since
  const locked = new Set(draft.id ? draft.assignments.filter((a) => a.status === 'done').map((a) => a.clientId) : [])
  const listed = clients.filter((c) => c.active)
  if (draft.id) {
    for (const a of draft.assignments) if (!listed.some((c) => c.id === a.clientId)) listed.push({ id: a.clientId, name: a.clientName, trainerId: null })
  }
  const available = new Set(listed.map((c) => c.id))
  const chosen = form.clientIds.filter((id) => available.has(id))
  const everyone = listed.length > 0 && chosen.length === listed.length

  const toggle = (id) => patch({ clientIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] })
  const setExercise = (index, key, value) => patch({ exercises: form.exercises.map((e, i) => (i === index ? { ...e, [key]: value } : e)) })
  const move = (index, step) => {
    const next = [...form.exercises]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    patch({ exercises: next })
  }

  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      const body = {
        ...form,
        clientIds: chosen,
        exercises: form.exercises.filter((e) => e.name.trim() || e.sets || e.reps || e.weight || e.note),
      }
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

          <div>
            <h2 className="mb-3 text-xl">Gyakorlatok</h2>
            <ol className="border-t border-line">
              {form.exercises.map((exercise, i) => {
                const label = exercise.name || `${i + 1}. gyakorlat`
                return (
                  <li key={exercise.id} className="grid grid-cols-3 gap-2 border-b border-line py-3 md:grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_7rem_auto]">
                    <input aria-label={`${i + 1}. gyakorlat neve`} className="field col-span-3 font-semibold md:col-span-1" maxLength={80} placeholder="Gyakorlat" value={exercise.name} onChange={(e) => setExercise(i, 'name', e.target.value)} />
                    <input aria-label={`${label}: sorozat`} className="field" maxLength={12} placeholder="Sorozat" value={exercise.sets} onChange={(e) => setExercise(i, 'sets', e.target.value)} />
                    <input aria-label={`${label}: ismétlés`} className="field" maxLength={20} placeholder="Ismétlés" value={exercise.reps} onChange={(e) => setExercise(i, 'reps', e.target.value)} />
                    <input aria-label={`${label}: súly`} className="field" maxLength={20} placeholder="Súly" value={exercise.weight} onChange={(e) => setExercise(i, 'weight', e.target.value)} />
                    <div className="col-span-3 flex md:col-span-1">
                      <button type="button" className="h-11 w-10 text-dust hover:text-chalk" disabled={i === 0} aria-label={`${label} feljebb`} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" className="h-11 w-10 text-dust hover:text-chalk" disabled={i === form.exercises.length - 1} aria-label={`${label} lejjebb`} onClick={() => move(i, 1)}>↓</button>
                      <button type="button" className="h-11 w-10 text-dust hover:text-alarm" aria-label={`${label} törlése`} onClick={() => patch({ exercises: form.exercises.filter((_, x) => x !== i) })}>✕</button>
                    </div>
                    <input aria-label={`${label}: megjegyzés`} className="col-span-3 min-h-9 bg-transparent px-3 text-sm text-dust placeholder:text-dust/60 focus:text-chalk md:col-span-5" maxLength={200} placeholder="Megjegyzés ehhez a gyakorlathoz (nem kötelező)" value={exercise.note} onChange={(e) => setExercise(i, 'note', e.target.value)} />
                  </li>
                )
              })}
            </ol>
            <button type="button" className="btn-quiet mt-4" disabled={form.exercises.length >= 40} onClick={() => patch({ exercises: [...form.exercises, blank()] })}>+ Gyakorlat</button>
          </div>

          <Field label="Megjegyzés az egész edzéshez"><textarea className="field" rows={4} maxLength={2000} placeholder="Bemelegítés, pihenőidők, amire figyeljenek" value={form.notes} onChange={(e) => patch({ notes: e.target.value })} /></Field>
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
                          <span className="ml-auto shrink-0 text-sm text-dust">{locked.has(client.id) ? 'már kész' : trainer ? trainer.name : ''}</span>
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
