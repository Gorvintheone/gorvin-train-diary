import { useCallback, useState } from 'react'
import { estimateMaxHr } from '../../server/zones.js'
import { api } from '../lib/api'
import { fullDate, today } from '../lib/dates'
import { squareJpeg } from '../lib/photo'
import { ConfirmButton, ErrorText, Field, useAction, useLoad } from '../ui'
import AccountView from './AccountView'
import Avatar from './Avatar'
import { CoachCard, COACH_LABELS, SEX, ZoneTable } from './ProfileParts'
import { Chart } from './Records'

const CLIENT_PAGES = [['profil', 'Személyes adatok'], ['profil/pulzus', 'Pulzuszónák'], ['profil/testsuly', 'Testsúly'], ['profil/edzom', 'Edzőm'], ['fiok', 'Fiók']]
const COACH_PAGES = [['profil', 'Bemutatkozásom'], ['profil/elonezet', 'Így látnak'], ['fiok', 'Fiók']]
export const profilePages = (user) => (user.role === 'client' ? CLIENT_PAGES : COACH_PAGES).map(([key]) => key)

const NO_HEALTH = 'Ide ne írj az egészségedről, például fájdalomról vagy sérülésről.'

/** On a phone the tabs scroll sideways, so bring the open one into view. */
const showTab = (tab) => tab?.scrollIntoView({ block: 'nearest', inline: 'center' })

function Photo({ user, onChanged }) {
  const { busy, error, run } = useAction()
  const pick = (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (file) run(async () => { await api('PUT', '/me/photo', await squareJpeg(file)); await onChanged() })
  }
  return (
    <div className="flex items-center gap-5">
      <Avatar person={user} className="size-24 text-4xl" />
      <div>
        <div className="flex flex-wrap items-center gap-x-5">
          <label className="btn-quiet focus-within:border-lilac">
            {user.photoAt ? 'Másik kép' : 'Kép feltöltése'}
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={pick} />
          </label>
          {user.photoAt && <button type="button" className="link" disabled={busy} onClick={() => run(async () => { await api('DELETE', '/me/photo'); await onChanged() })}>Kép törlése</button>}
        </div>
        <p className="mt-2 text-sm text-dust">Csak olyan képet tölts fel, amelyen te vagy, más ne legyen rajta.</p>
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  )
}

/** Starts from the saved values, sends the listed fields, and says when it is done. */
function ProfileForm({ profile, fields, onSaved, children }) {
  const [form, setForm] = useState(() => Object.fromEntries(fields.map((key) => [key, profile[key] ?? ''])))
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  const bind = (key) => ({ value: form[key], onChange: (event) => { setForm({ ...form, [key]: event.target.value }); setSaved(false) } })
  const submit = (event) => {
    event.preventDefault()
    run(async () => { await api('PUT', '/me/profile', form); await onSaved(); setSaved(true) })
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      {children(bind)}
      <ErrorText>{error}</ErrorText>
      <div className="flex items-center gap-4">
        <button className="btn px-8" disabled={busy}>Mentés</button>
        <p role="status" className="text-sm text-lilac">{saved && 'Elmentve.'}</p>
      </div>
    </form>
  )
}

function Sharing({ shared, coachName, onSaved }) {
  const { busy, error, run } = useAction()
  return (
    <div className="mb-10 rounded-md bg-panel p-5">
      <label className="flex items-center justify-between gap-6">
        <span className="text-lg font-bold">Az edzőm láthatja</span>
        <input type="checkbox" role="switch" className="peer sr-only" checked={shared} disabled={busy}
          onChange={(event) => { const next = event.target.checked; run(async () => { await api('PUT', '/me/profile', { shared: next }); await onSaved() }) }} />
        <span aria-hidden="true" className="flex h-8 w-14 shrink-0 rounded-full border border-line bg-ink p-1 transition-colors peer-checked:justify-end peer-checked:border-violet peer-checked:bg-violet peer-focus-visible:outline-2 peer-focus-visible:outline-lilac"><span className="size-5.5 rounded-full bg-chalk" /></span>
      </label>
      <p className="mt-2 text-sm text-dust">
        {shared
          ? `${coachName ?? 'Az edződ'} most látja a képedet, a személyes adataidat, a pulzuszónáidat és a testsúlyodat. Ha edzőt váltasz, ez magától kikapcsol.`
          : 'A képedet, a személyes adataidat, a pulzuszónáidat és a testsúlyodat most csak te látod.'}
      </p>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

const NeedsConsent = () => (
  <p className="text-dust">Ehhez az egészségügyi adatokhoz való hozzájárulásod kell. A <a className="font-semibold text-lilac underline" href="#/fiok">Fiók</a> részben tudod megadni.</p>
)

function Personal({ user, profile, onSaved }) {
  return (
    <ProfileForm profile={profile} fields={['birthYear', 'sex', 'goal', ...(user.healthConsent ? ['heightCm'] : [])]} onSaved={onSaved}>
      {(bind) => (
        <>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Születési év"><input className="field figure text-xl" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear() - 18} {...bind('birthYear')} /></Field>
            <Field label="Nem"><select className="field" {...bind('sex')}><option value="">Nem adom meg</option>{Object.entries(SEX).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
            {user.healthConsent && <Field label="Magasság (cm)"><input className="field figure text-xl" type="number" inputMode="numeric" min={100} max={250} {...bind('heightCm')} /></Field>}
          </div>
          <Field label="Célom" hint={user.healthConsent ? undefined : NO_HEALTH}><textarea className="field" rows={3} maxLength={300} placeholder="Pl. márciusban versenyzem" {...bind('goal')} /></Field>
        </>
      )}
    </ProfileForm>
  )
}

function Zones({ profile, onSaved }) {
  const estimate = estimateMaxHr(profile.birthYear)
  const maxHr = profile.maxHr ?? estimate
  return (
    <div className="space-y-8">
      <ProfileForm profile={profile} fields={['maxHr']} onSaved={onSaved}>
        {(bind) => (
          <Field label="Maximális pulzusom" hint={estimate ? `Ha üresen hagyod, a korodból becsüljük: ${estimate}. Ez akár 10 ütéssel is eltérhet a valóditól.` : 'Ha nem tudod, add meg a születési évedet a Személyes adatoknál, és megbecsüljük.'}>
            <input className="field figure max-w-40 text-2xl" type="number" inputMode="numeric" min={100} max={230} placeholder={estimate ?? ''} {...bind('maxHr')} />
          </Field>
        )}
      </ProfileForm>
      {maxHr && <ZoneTable maxHr={maxHr} />}
      <p className="text-sm text-dust">Becslés, nem orvosi adat. Ha panaszod van, kérdezz orvost.</p>
    </div>
  )
}

function Weights({ weights, onSaved }) {
  const [form, setForm] = useState({ kg: '', date: today() })
  const { busy, error, run } = useAction()
  const submit = (event) => {
    event.preventDefault()
    run(async () => { await api('POST', '/my/weights', form); setForm({ kg: '', date: today() }); await onSaved() })
  }
  return (
    <div className="space-y-8">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
        <div className="w-32"><Field label="Testsúly (kg)"><input className="field figure text-xl" required inputMode="decimal" maxLength={6} value={form.kg} onChange={(e) => setForm({ ...form, kg: e.target.value })} /></Field></div>
        <div className="w-44"><Field label="Mikor?"><input className="field" type="date" required max={today()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field></div>
        <button className="btn px-8" disabled={busy}>Beírom</button>
      </form>
      <ErrorText>{error}</ErrorText>
      {weights.length > 1 && <Chart record={{ name: 'Testsúly', unit: 'kg', entries: weights }} surface="ring-ink" />}
      <ul className="border-t border-line empty:hidden">
        {weights.toReversed().map((entry) => (
          <li key={entry.id} className="flex min-h-12 flex-wrap items-center gap-x-4 border-b border-line">
            <span className="figure text-xl">{entry.value.toLocaleString('hu')} kg</span>
            <span className="text-sm text-dust">{fullDate(entry.date)}</span>
            <span className="ml-auto"><ConfirmButton question="Biztos?" disabled={busy} onConfirm={() => run(async () => { await api('DELETE', `/my/weights/${entry.id}`); await onSaved() })}>Törlöm</ConfirmButton></span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const CoachIntro = ({ profile, onSaved }) => (
  <ProfileForm profile={profile} fields={['headline', ...Object.keys(COACH_LABELS)]} onSaved={onSaved}>
    {(bind) => (
      <>
        <Field label="Összefoglaló" hint="Egy mondat, ez áll a neved alatt."><input className="field" maxLength={120} placeholder="Pl. Erő és állóképesség, kezdőknek is" {...bind('headline')} /></Field>
        <Field label={COACH_LABELS.bio}><textarea className="field" rows={6} maxLength={2000} {...bind('bio')} /></Field>
        <Field label={COACH_LABELS.specialties}><input className="field" maxLength={300} placeholder="Pl. HYROX, erő, futás" {...bind('specialties')} /></Field>
        <Field label={COACH_LABELS.qualifications} hint="Csak valós, igazolható végzettséget írj be."><textarea className="field" rows={3} maxLength={500} {...bind('qualifications')} /></Field>
        <Field label={COACH_LABELS.services} hint="Mit vállalsz, hol és hogyan. Árat egyelőre ne írj."><textarea className="field" rows={4} maxLength={1000} {...bind('services')} /></Field>
      </>
    )}
  </ProfileForm>
)

export default function ProfileView({ user, page, onChanged, onSignedOut }) {
  const { data, error, reload } = useLoad(useCallback(() => api('GET', '/me/profile'), []))
  const client = user.role === 'client'
  const pages = client ? CLIENT_PAGES : COACH_PAGES
  const title = pages.find(([key]) => key === page)[1]
  const health = page === 'profil/pulzus' || page === 'profil/testsuly'

  const content = () => {
    if (page === 'fiok') return <AccountView user={user} onChanged={() => Promise.all([onChanged(), reload()])} onSignedOut={onSignedOut} />
    if (!data) return <p className="text-dust">{error || 'Betöltés…'}</p>
    const props = { user, profile: data.profile, onSaved: reload }
    if (!client) {
      return page === 'profil/elonezet'
        ? <><div className="mb-6 flex items-center gap-5"><Avatar person={user} className="size-24 text-4xl" /><h3 className="text-3xl">{user.name}</h3></div><CoachCard coach={data.profile} /></>
        : <><p className="mb-8 text-dust">Minden mező önkéntes. Amit kitöltesz, azt a klienseid és a főadmin látják. Bármikor törölheted.</p><div className="mb-8"><Photo user={user} onChanged={onChanged} /></div><CoachIntro {...props} /></>
    }
    if (page === 'profil/edzom') {
      return data.coach
        ? <><div className="mb-6 flex items-center gap-5"><Avatar person={data.coach} className="size-24 text-4xl" /><h3 className="text-3xl">{data.coach.name}</h3></div><CoachCard coach={data.coach} /></>
        : <p className="text-dust">Most nincs edződ.</p>
    }
    return (
      <>
        <Sharing shared={data.profile.shared} coachName={data.coach?.name} onSaved={reload} />
        {page === 'profil' && <><p className="mb-8 text-dust">Minden mező önkéntes, és bármikor törölheted.</p><div className="mb-8"><Photo user={user} onChanged={onChanged} /></div></>}
        {health && !user.healthConsent ? <NeedsConsent />
          : page === 'profil/pulzus' ? <Zones {...props} />
          : page === 'profil/testsuly' ? <Weights weights={data.weights} onSaved={reload} />
          : <Personal {...props} />}
      </>
    )
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,42rem)] lg:gap-16">
      <nav aria-label="Profil részei" className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
        {pages.map(([key, label]) => (
          <a key={key} href={`#/${key}`} aria-current={key === page ? 'page' : undefined}
            ref={key === page ? showTab : undefined}
            className="flex min-h-11 items-center rounded-md px-4 text-[15px] font-semibold whitespace-nowrap text-dust hover:text-chalk aria-[current=page]:bg-raised aria-[current=page]:text-chalk">{label}</a>
        ))}
      </nav>
      <div className="min-w-0">
        <h1 className="mb-8 text-4xl">{title}</h1>
        {content()}
      </div>
    </div>
  )
}
