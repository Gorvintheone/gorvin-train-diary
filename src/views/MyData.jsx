import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, Field, useAction } from '../ui'
import { HEALTH_TEXT, PrivacyLink } from './Terms'

function HealthConsent({ granted, onChanged }) {
  const [asking, setAsking] = useState(false)
  const [deleteComments, setDeleteComments] = useState(false)
  const { busy, error, run } = useAction()
  const send = (body) => run(async () => {
    await api('PUT', '/me/health-consent', body)
    await onChanged()
    setAsking(false)
    setDeleteComments(false)
  })
  return (
    <section>
      <h2 className="mb-2 text-xl">Egészségügyi adatok</h2>
      {!granted ? (
        <>
          <p className="text-dust">Most nem járulsz hozzá, ezért nincs pulzus, „Hogy vagy ma?”, testsúly és magasság.</p>
          <p className="my-4 text-sm">{HEALTH_TEXT}</p>
          <button className="btn-quiet" disabled={busy} onClick={() => send({ granted: true })}>Hozzájárulok</button>
        </>
      ) : !asking ? (
        <>
          <p className="mb-4 text-dust">Hozzájárultál, hogy az app kezelje a pulzusodat, a testméreteidet és azt, hogy hogy vagy.</p>
          <button className="btn-quiet" onClick={() => setAsking(true)}>Visszavonom</button>
        </>
      ) : (
        <div className="space-y-4 rounded-md bg-panel p-5">
          <p>A pulzusaid, a testsúlyod, a magasságod, az edzéseid nehézsége és a „Hogy vagy ma?” válaszaid törlődnek, és nem hozhatók vissza. A napló többi része marad.</p>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={deleteComments} onChange={(e) => setDeleteComments(e.target.checked)} />
            Töröljük az összes kommentedet, a saját edzéseid megjegyzéseit és a célodat is, az edződ válaszaival együtt. Akkor kell, ha írtál bennük az egészségedről.
          </label>
          <div className="flex flex-wrap items-center gap-5">
            <button className="btn" disabled={busy} onClick={() => send({ granted: false, deleteComments })}>Visszavonom és törlöm</button>
            <button className="link" onClick={() => setAsking(false)}>Mégse</button>
          </div>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </section>
  )
}

function DeleteAccount({ client, onDeleted }) {
  const [password, setPassword] = useState(null)
  const { busy, error, run } = useAction()
  if (password === null) return <button className="link text-alarm" onClick={() => setPassword('')}>Törlöm a fiókomat</button>
  return (
    <form className="space-y-4 rounded-md bg-panel p-5" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('DELETE', '/me', { password }); onDeleted() }) }}>
      <h3 className="text-lg">Fiók törlése</h3>
      <p>{client
        ? 'A teljes naplód, a saját edzéseid, a profilod, a kommentjeid, a csúcsaid, a versenyeid és a belépésed törlődik. Nem hozható vissza, ezért előtte töltsd le az adataidat.'
        : 'A belépésed, a neved, a profilod és a csoportjaid törlődnek, és nem hozhatók vissza. A klienseid naplója megmarad, a neved nélkül, és ők a főadminhoz kerülnek.'}</p>
      <Field label="A jelszavad"><input className="field" type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-5">
        <button className="btn-quiet border-alarm text-alarm" disabled={busy}>Végleg törlöm</button>
        <button type="button" className="link" onClick={() => setPassword(null)}>Mégse</button>
      </div>
    </form>
  )
}

export default function MyData({ user, onChanged, onDeleted }) {
  return (
    <>
      {user.role === 'client' && <HealthConsent granted={user.healthConsent} onChanged={onChanged} />}
      <section className="space-y-4">
        <h2 className="text-xl">Az adataid</h2>
        <p><PrivacyLink /></p>
        <a className="btn-quiet" href="/api/me/export" download>Adataim letöltése</a>
        {user.role !== 'admin' && <div><DeleteAccount client={user.role === 'client'} onDeleted={onDeleted} /></div>}
      </section>
    </>
  )
}
