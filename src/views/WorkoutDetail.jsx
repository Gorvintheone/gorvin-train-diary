import { api } from '../lib/api'
import { monthDay, weekday } from '../lib/dates'
import { ConfirmButton, ErrorText, useAction } from '../ui'
import { CheckinLine } from './Checkin'
import { logFacts } from './History'
import { ReplyEditor } from './Reply'

function Result({ entry, workoutId, linked, onSaved }) {
  const facts = logFacts(entry)
  return (
    <li className="border-b border-line py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-bold">
          {linked ? <a className="underline decoration-line decoration-2 underline-offset-4 hover:decoration-violet" href={`#/kliens/${entry.clientId}`}>{entry.clientName}</a> : entry.clientName}
        </span>
        <span className={`text-sm font-semibold ${entry.status === 'done' ? 'text-lilac' : 'text-dust'}`}>{entry.status === 'done' ? 'Kész' : 'Még nincs kész'}</span>
      </div>
      <CheckinLine checkin={entry.checkin} />
      {facts && <p className="figure mt-1 text-lg">{facts}</p>}
      {entry.clientNote && <p className="mt-2 border-l-3 border-violet pl-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.clientNote}</p>}
      {entry.logged && <ReplyEditor workoutId={workoutId} entry={entry} onSaved={onSaved} />}
    </li>
  )
}

export default function WorkoutDetail({ workout, user, clients, onChanged, onBack, onEdit, onCopy, onDeleted }) {
  const { busy, error, run } = useAction()
  const logged = workout.assignments.some((a) => a.logged)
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
          <p className="border-t border-line pt-4 text-lg leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{workout.notes}</p>
        </section>
        <section>
          <h2 className="mb-2 text-xl">Hogy ment?</h2>
          {workout.assignments.length ? (
            <ul className="border-t border-line">{workout.assignments.map((entry) => 
              <Result key={entry.id} entry={entry} workoutId={workout.id} linked={clients.some((c) => c.id === entry.clientId)} onSaved={onChanged} />
            )}</ul>
          ) : <p className="text-dust">Ezt az edzést még senki sem kapta meg. A Szerkesztésnél tudod kiosztani.</p>}
        </section>
      </div>
      <div className="mt-12">
        <ErrorText>{error}</ErrorText>
        {logged ? <p className="text-sm text-dust">Ezt az edzést már naplózta valaki, ezért nem törölhető.</p> : (
          <ConfirmButton disabled={busy} question="Biztos? Nem lehet visszahozni."
            onConfirm={() => run(async () => { await api('DELETE', `/workouts/${workout.id}`); onDeleted() })}>
            Törlöm az edzést
          </ConfirmButton>
        )}
      </div>
    </>
  )
}
