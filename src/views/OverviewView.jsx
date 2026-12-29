import { useCallback } from 'react'
import { api } from '../lib/api'
import { monthDay, today, weekday } from '../lib/dates'
import { ErrorText, useLoad } from '../ui'
import Avatar from './Avatar'
import { CheckinLine, isTired } from './Checkin'
import { countdown } from './Competitions'

const needsCare = (client) => client.missed >= 2 || isTired(client.checkin)

function Today({ workouts }) {
  if (!workouts.length) return <span className="text-dust">Ma nincs edzése</span>
  const done = workouts.filter((workout) => workout.done).length
  if (done === workouts.length) return <span className="font-bold text-lilac">✓ Kész a mai</span>
  return <span className="font-bold">{done ? `Mából ${done}/${workouts.length} kész` : 'Mai még nincs kész'}</span>
}

function Row({ client, admin }) {
  const missed = client.missed > 0 && `${client.missed} edzés maradt ki${client.lastDone ? `, utoljára ${monthDay(client.lastDone)} végzett el egyet` : ''}`
  return (
    <li className="flex gap-4 border-b border-line py-4">
      <Avatar person={client} />
      <div className="grid min-w-0 flex-1 gap-x-8 gap-y-1 md:grid-cols-[1fr_1fr_1.4fr]">
        <div className="min-w-0">
          <a className="text-lg font-bold underline decoration-line decoration-2 underline-offset-4 hover:decoration-violet" href={`#/kliens/${client.id}`}>{client.name}</a>
          {admin && <p className="text-sm text-dust">Edző: {client.trainerName}</p>}
        </div>
        <div className="min-w-0">
          <p><Today workouts={client.today} /></p>
          {client.today.length > 0 && <p className="text-sm text-dust [overflow-wrap:anywhere]">{client.today.map((workout) => workout.title).join(', ')}</p>}
        </div>
        <div className="min-w-0">
          {missed && <p className={client.missed >= 2 ? 'font-bold text-alarm' : 'text-dust'}>{missed}</p>}
          <CheckinLine checkin={client.checkin} />
          {client.competition && <p className="text-sm [overflow-wrap:anywhere]"><span className="font-semibold text-lilac">{countdown(client.competition.date)}:</span> {client.competition.name}</p>}
          {client.waiting && <a className="link inline-flex items-center" href={`#/kliens/${client.id}`}>Írt a versenyéhez, válaszolj</a>}
        </div>
      </div>
    </li>
  )
}

/** Who did today's workout, who has been missing and who is tired, on one page. */
export default function OverviewView({ user }) {
  const { data, error } = useLoad(useCallback(() => api('GET', `/overview?today=${today()}`), []))
  if (!data) return <p className="text-dust">{error || 'Betöltés…'}</p>
  const planned = data.clients.filter((client) => client.today.length > 0)
  const done = planned.filter((client) => client.today.every((workout) => workout.done))
  const care = data.clients.filter(needsCare).sort((a, b) => b.missed - a.missed)
  const others = data.clients.filter((client) => !needsCare(client))
  const list = (clients) => <ul className="border-t border-line">{clients.map((client) => <Row key={client.id} client={client} admin={user.role === 'admin'} />)}</ul>

  return (
    <>
      <h1 className="text-4xl md:text-5xl">Áttekintő</h1>
      <p className="mt-3 mb-10 text-dust">{monthDay(today())}, {weekday(today())}</p>
      <ErrorText>{error}</ErrorText>
      {data.clients.length === 0 ? <p className="text-dust">Még nincs kliensed. Az Emberek oldalon tudsz meghívni valakit.</p> : (
        <>
          <p className="mb-12 flex items-baseline gap-4">
            <span className="figure text-7xl leading-none text-lilac">{done.length}/{planned.length}</span>
            <span className="max-w-48 leading-snug text-dust">{planned.length ? 'kliens végzett a mai edzésével' : 'mára senkinek nincs edzés kiírva'}</span>
          </p>
          {care.length > 0 && <section className="mb-12"><h2 className="mb-2 text-2xl">Figyelj rájuk <span className="figure text-lilac">{care.length}</span></h2>{list(care)}</section>}
          {others.length > 0 && <section><h2 className="mb-2 text-2xl">{care.length ? 'A többiek' : 'Klienseim'} <span className="figure text-lilac">{others.length}</span></h2>{list(others)}</section>}
          <p className="mt-6 max-w-prose text-sm text-dust">Fent az van, akinek legalább két edzése maradt ki egymás után, vagy ma rosszul aludt, fáradt, illetve erős az izomláza. {user.role !== 'admin' && 'Csak az általad kiírt edzéseket számoljuk.'}</p>
        </>
      )}
    </>
  )
}
