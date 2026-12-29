import { useCallback } from 'react'
import { api } from '../lib/api'
import { estimateMaxHr } from '../../server/zones.js'
import { useLoad } from '../ui'
import Avatar from './Avatar'
import { CompetitionList } from './Competitions'
import History from './History'
import { SEX, ZoneTable } from './ProfileParts'
import Records, { Chart } from './Records'

/** Only there if the client lets this coach see it. */
function SharedProfile({ profile, weights }) {
  const maxHr = profile.maxHr ?? estimateMaxHr(profile.birthYear)
  const facts = [
    profile.birthYear && `${new Date().getFullYear() - profile.birthYear} éves`,
    SEX[profile.sex],
    profile.heightCm && `${profile.heightCm} cm`,
    weights.length > 0 && `${weights.at(-1).value.toLocaleString('hu')} kg`,
  ].filter(Boolean)
  return (
    <section className="mb-14 space-y-8">
      {facts.length > 0 && <p className="figure text-2xl">{facts.join(' · ')}</p>}
      {profile.goal && <p className="max-w-2xl border-l-3 border-violet pl-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{profile.goal}</p>}
      <div className="grid gap-10 md:grid-cols-2">
        {maxHr && <div><h2 className="mb-3 text-xl">Pulzuszónák</h2><ZoneTable maxHr={maxHr} /><p className="mt-2 text-sm text-dust">{profile.maxHr ? 'A saját maximális pulzusából.' : 'A korából becsülve.'} Nem orvosi adat.</p></div>}
        {weights.length > 1 && <div><h2 className="mb-3 text-xl">Testsúly</h2><Chart record={{ name: 'Testsúly', unit: 'kg', entries: weights }} surface="ring-ink" /></div>}
      </div>
    </section>
  )
}

/** Everything a coach may see about one client. */
export default function ClientPage({ id, user }) {
  const { data, error, reload } = useLoad(useCallback(() => api('GET', `/clients/${id}`), [id]))
  return (
    <>
      <a href="#/emberek" className="link mb-4 inline-flex items-center">← Emberek</a>
      {!data ? <p className="text-dust">{error || 'Betöltés…'}</p> : (
        <>
          <div className="mb-8 flex items-center gap-5">
            <Avatar person={data.client} className="size-20 text-3xl" />
            <h1 className="text-4xl md:text-5xl">{data.client.name}</h1>
          </div>
          {data.profile ? <SharedProfile profile={data.profile} weights={data.weights} />
            : <p className="mb-14 text-sm text-dust">A profilját nem osztotta meg veled.</p>}
          {data.competitions.length > 0 && (
            <section className="mb-14">
              <h2 className="mb-4 text-2xl">Verseny</h2>
              <CompetitionList competitions={data.competitions} onChanged={reload} />
            </section>
          )}
          <section className="mb-14">
            <h2 className="mb-4 text-2xl">Egyéni csúcsok</h2>
            {data.records.length ? <Records records={data.records} /> : <p className="text-dust">Még nem írt be egyet sem.</p>}
          </section>
          <section>
            <h2 className="mb-1 text-2xl">Edzések</h2>
            {user.role !== 'admin' && <p className="mb-4 text-sm text-dust">Azokat az edzéseket látod, amelyeket te írtál neki, és amelyeket ő vett fel, mióta te vagy az edzője.</p>}
            <History path={`/clients/${id}/history`} coach />
          </section>
        </>
      )}
    </>
  )
}
