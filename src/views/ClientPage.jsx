import { useCallback } from 'react'
import { api } from '../lib/api'
import { useLoad } from '../ui'
import History from './History'
import Records from './Records'

/** Everything a coach may see about one client. */
export default function ClientPage({ id, user }) {
  const { data, error } = useLoad(useCallback(() => api('GET', `/clients/${id}`), [id]))
  return (
    <>
      <a href="#/emberek" className="link mb-4 inline-flex items-center">← Emberek</a>
      {!data ? <p className="text-dust">{error || 'Betöltés…'}</p> : (
        <>
          <h1 className="mb-10 text-4xl md:text-5xl">{data.client.name}</h1>
          <section className="mb-14">
            <h2 className="mb-4 text-2xl">Egyéni csúcsok</h2>
            {data.records.length ? <Records records={data.records} /> : <p className="text-dust">Még nem írt be egyet sem.</p>}
          </section>
          <section>
            <h2 className="mb-1 text-2xl">Edzések</h2>
            {user.role !== 'admin' && <p className="mb-4 text-sm text-dust">Azokat az edzéseket látod, amelyeket te írtál neki.</p>}
            <History path={`/clients/${id}/history`} coach />
          </section>
        </>
      )}
    </>
  )
}
