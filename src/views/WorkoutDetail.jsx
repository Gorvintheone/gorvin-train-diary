import { api } from '../lib/api'
import { monthDay, weekday } from '../lib/dates'
import { ConfirmButton, dose, ErrorText, ratingWords, useAction } from '../ui'

function Result({ entry, exercises }) {
  const changed = exercises.filter((e) => entry.results[e.id]?.weight)
  const skipped = exercises.filter((e) => !entry.results[e.id]?.done)
  const facts = [
    entry.durationMin && `${entry.durationMin} perc`,
    entry.hrAvg && `átlagpulzus ${entry.hrAvg}`,
    entry.hrMax && `max ${entry.hrMax}`,
    entry.rating && ratingWords[entry.rating - 1],
  ].filter(Boolean)
  return (
    <li className="border-b border-line py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-bold">{entry.clientName}</span>
        <span className={`text-sm font-semibold ${entry.status === 'done' ? 'text-lilac' : 'text-dust'}`}>{entry.status === 'done' ? 'Kész' : 'Még nincs kész'}</span>
      </div>
      {facts.length > 0 && <p className="figure mt-1 text-lg">{facts.join(' · ')}</p>}
      {changed.length > 0 && <p className="mt-1 text-sm text-dust">Ezzel dolgozott: {changed.map((e) => `${e.name} ${entry.results[e.id].weight}`).join(', ')}</p>}
      {entry.status === 'done' && skipped.length > 0 && <p className="mt-1 text-sm text-dust">Kimaradt: {skipped.map((e) => e.name).join(', ')}</p>}
      {entry.clientNote && <p className="mt-2 border-l-3 border-violet pl-3 whitespace-pre-wrap">{entry.clientNote}</p>}
    </li>
  )
}

export function ExerciseLine({ exercise, big }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className={`${big ? 'text-[1.5em]' : 'text-lg'} leading-tight font-bold [overflow-wrap:anywhere]`}>{exercise.name}</span>
        <span className={`figure text-lilac ${big ? 'text-[1.7em] leading-tight' : 'text-2xl'}`}>{dose(exercise)}</span>
      </div>
      {exercise.note && <p className={`text-dust ${big ? '' : 'text-sm'}`}>{exercise.note}</p>}
    </div>
  )
}

export default function WorkoutDetail({ workout, user, onBack, onEdit, onCopy, onDeleted }) {
  const { busy, error, run } = useAction()
  const logged = workout.assignments.filter((a) => a.status === 'done').length
  return (
    <>
      <button className="link mb-4" onClick={onBack}>← Vissza a hétre</button>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl md:text-5xl">{workout.title}</h1>
          <p className="mt-3 text-dust">{monthDay(workout.date)}, {weekday(workout.date)}{workout.trainerId !== user.id && `. Edző: ${workout.trainerName}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={onEdit}>Szerkesztés</button>
          <button className="btn-quiet" onClick={onCopy}>Másolás másik napra</button>
        </div>
      </div>
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
        <section>
          <h2 className="mb-2 text-xl">Edzésterv</h2>
          <ol className="border-t border-line">
            {workout.exercises.map((exercise) => <li key={exercise.id} className="flex border-b border-line py-3"><ExerciseLine exercise={exercise} /></li>)}
          </ol>
          {workout.notes && <p className="mt-4 whitespace-pre-wrap text-dust">{workout.notes}</p>}
        </section>
        <section>
          <h2 className="mb-2 text-xl">Eredmények</h2>
          {workout.assignments.length ? (
            <ul className="border-t border-line">{workout.assignments.map((entry) => <Result key={entry.id} entry={entry} exercises={workout.exercises} />)}</ul>
          ) : <p className="text-dust">Ezt az edzést még senki sem kapta meg. A Szerkesztésnél tudod kiosztani.</p>}
        </section>
      </div>
      <div className="mt-12">
        <ErrorText>{error}</ErrorText>
        <ConfirmButton disabled={busy} question={logged ? `${logged} ember naplója is elvész. Biztos?` : 'Biztos? Nem lehet visszahozni.'}
          onConfirm={() => run(async () => { await api('DELETE', `/workouts/${workout.id}`); onDeleted() })}>
          Törlöm az edzést
        </ConfirmButton>
      </div>
    </>
  )
}
