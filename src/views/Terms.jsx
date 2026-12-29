import { useState } from 'react'
import { api } from '../lib/api'
import legal from '../../server/legal.json'
import { ErrorText, useAction } from '../ui'

export const NO_TERMS = { adult: false, notice: false, health: false }

const Check = ({ checked, onChange, required, children }) => (
  <label className="flex items-start gap-3 text-sm leading-snug">
    <input type="checkbox" className="mt-px size-5 shrink-0" required={required} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
)

export const PrivacyLink = ({ children = 'Adatkezelési tájékoztató' }) => (
  <a className="font-semibold text-lilac underline underline-offset-4" href="/#/adatkezeles" target="_blank" rel="noreferrer">{children}</a>
)

export const HEALTH_TEXT = 'Hozzájárulok, hogy az app kezelje az egészségemre utaló adataimat (pulzus, maximális pulzus, pulzuszónák, testsúly, magasság, alvás, energia, izomláz, mennyire volt nehéz az edzés, és amit a kommentben, a saját edzésem megjegyzésében vagy a célomnál erről írok), hogy az edzőm hozzám igazítsa az edzést, és én is követhessem a fejlődésemet. Az edzőm és az app főadminja látja, a profilom adatait viszont csak az edzőm, és csak akkor, ha ezt külön bekapcsolom. Bármikor visszavonhatom a Fiók oldalon.'

/** The boxes nobody may tick on the user's behalf, so each starts empty. */
export function TermsFields({ value, onChange, client }) {
  const set = (key) => (checked) => onChange({ ...value, [key]: checked })
  return (
    <div className="space-y-4">
      <Check required checked={value.adult} onChange={set('adult')}>Elmúltam 18 éves.</Check>
      <Check required checked={value.notice} onChange={set('notice')}>Elolvastam az <PrivacyLink>adatkezelési tájékoztatót</PrivacyLink>.</Check>
      {client && (
        <div className="rounded-md border border-line p-3">
          <p className="mb-2 text-sm font-semibold text-dust">Nem kötelező</p>
          <Check checked={value.health} onChange={set('health')}>{HEALTH_TEXT}</Check>
        </div>
      )}
    </div>
  )
}

/** For accounts older than the notice, or when its text changes. */
export function TermsView({ user, onAccepted, onSignedOut }) {
  const [terms, setTerms] = useState(NO_TERMS)
  const { busy, error, run } = useAction()
  const client = user.role === 'client'
  const submit = (event) => {
    event.preventDefault()
    run(async () => { await api('POST', '/me/terms', terms); await onAccepted() })
  }
  return (
    <form onSubmit={submit} className="mx-auto max-w-lg space-y-6 px-5 py-10">
      <h1 className="text-4xl">Mielőtt továbblépsz</h1>
      <p className="text-dust">Leírtuk, milyen adataidat kezeli az app, és ki látja őket. Ezt egyszer kell elfogadnod.</p>
      <TermsFields value={terms} onChange={setTerms} client={client} />
      {client && <p className="text-sm text-dust">Hozzájárulás nélkül is használhatod a naplót, csak a pulzus, a „Hogy vagy ma?”, a testsúly és a magasság marad ki. Ha nem jelölöd be, és korábban már megadtál ilyet, a Tovább gombbal törlődik.</p>}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-6">
        <button className="btn px-8" disabled={busy}>Tovább</button>
        <button type="button" className="link" disabled={busy} onClick={() => run(async () => { await api('POST', '/logout'); onSignedOut() })}>Kilépés</button>
      </div>
    </form>
  )
}

/** Small changes are only told; the earlier acceptance stays valid (see stillAccepted in server/legal.json). */
export function NoticeChanged({ onSeen }) {
  const { busy, error, run } = useAction()
  return (
    <div className="mb-8 rounded-md bg-panel px-5 py-4">
      <p>Frissült az <a className="font-semibold text-lilac underline" href="#/adatkezeles">adatkezelési tájékoztató</a>: {legal.change}.</p>
      <button className="link" disabled={busy} onClick={() => run(async () => { await api('POST', '/me/notice-seen'); await onSeen() })}>Rendben</button>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
