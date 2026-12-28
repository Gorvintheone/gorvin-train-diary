import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { ConfirmButton, CopyButton, ErrorText, Field, useAction, useLoad } from '../ui'
import Avatar from './Avatar'
import Groups from './Groups'

const inviteUrl = (code) => `${window.location.origin}/?meghivo=${code}`
const expiry = new Intl.DateTimeFormat('hu-HU', { month: 'long', day: 'numeric' })

function InviteForm({ admin, trainers, onCreated }) {
  const [form, setForm] = useState({ role: 'client', label: '', trainerId: trainers[0]?.id })
  const { busy, error, run } = useAction()
  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      await api('POST', '/invites', { ...form, trainerId: Number(form.trainerId) })
      setForm({ ...form, label: '' })
      onCreated()
    })
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {admin && (
        <fieldset>
          <legend className="label">Kit hívsz meg?</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {[['client', 'Klienst'], ['trainer', 'Edzőt']].map(([role, label]) => (
              <label key={role}>
                <input type="radio" name="role" className="peer sr-only" checked={form.role === role} onChange={() => setForm({ ...form, role })} />
                <span className="flex min-h-11 items-center justify-center rounded-md border border-line font-semibold peer-checked:border-violet peer-checked:bg-violet peer-focus-visible:outline-2 peer-focus-visible:outline-lilac">{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Kinek szól?"><input className="field" maxLength={60} placeholder="Név" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Field>
      {admin && form.role === 'client' && (
        <Field label="Melyik edzőhöz kerül?">
          <select className="field" value={form.trainerId} onChange={(e) => setForm({ ...form, trainerId: e.target.value })}>
            {trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      )}
      <ErrorText>{error}</ErrorText>
      <button className="btn w-full" disabled={busy}>Meghívó készítése</button>
    </form>
  )
}

/** Only for a request of the person; the username has to be typed, so a slip can't delete anyone. */
function DeletePerson({ person, onDeleted, onCancel }) {
  const [username, setUsername] = useState('')
  const { busy, error, run } = useAction()
  return (
    <form className="mt-2 space-y-3 rounded-md bg-raised p-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('DELETE', `/users/${person.id}`, { username }); await onDeleted() }) }}>
      <p>Csak akkor töröld, ha {person.name} kérte. {person.role === 'client' ? 'A teljes naplója elvész, és nem hozható vissza.' : 'A kliensei naplója megmarad a neve nélkül, a kliensek pedig hozzád kerülnek. Nem vonható vissza.'}</p>
      <Field label={`Írd be a felhasználónevét: ${person.username}`}><input className="field max-w-xs" required autoFocus autoComplete="off" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-5">
        <button className="btn-quiet border-alarm text-alarm" disabled={busy}>Végleg törlöm</button>
        <button type="button" className="link" onClick={onCancel}>Mégse</button>
      </div>
    </form>
  )
}

function Person({ person, admin, trainers, onChanged }) {
  const [temporary, setTemporary] = useState('')
  const [deleting, setDeleting] = useState(false)
  const { busy, error, run } = useAction()
  const change = (body) => run(async () => { await api('PATCH', `/users/${person.id}`, body); onChanged() })
  return (
    <li className="border-b border-line py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Avatar person={person} />
        <div className="min-w-40 flex-1">
          <p className={`text-lg font-bold ${person.active ? '' : 'text-dust line-through'}`}>
            {person.role === 'client' ? <a className="underline decoration-line decoration-2 underline-offset-4 hover:decoration-violet" href={`#/kliens/${person.id}`}>{person.name}</a> : person.name}
          </p>
          <p className="text-sm text-dust">{person.username}{!person.active && ', letiltva'}</p>
        </div>
        {admin && person.role === 'client' && (
          <select aria-label={`${person.name} edzője`} className="field w-auto max-w-48 text-sm" disabled={busy} value={person.trainerId ?? ''} onChange={(e) => change({ trainerId: Number(e.target.value) })}>
            {trainers.filter((t) => t.active || t.id === person.trainerId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        {person.role !== 'admin' && (
          <button className="link" disabled={busy} onClick={() => run(async () => setTemporary((await api('POST', `/users/${person.id}/reset-password`)).password))}>Új jelszó</button>
        )}
        {admin && person.role !== 'admin' && (person.active
          ? <ConfirmButton disabled={busy} question="Nem tud majd belépni." onConfirm={() => change({ active: false })}>Letiltom</ConfirmButton>
          : <button className="link" disabled={busy} onClick={() => change({ active: true })}>Visszaengedem</button>)}
        {admin && person.role !== 'admin' && !deleting && <button className="link text-alarm" onClick={() => setDeleting(true)}>Törlés</button>}
      </div>
      <ErrorText>{error}</ErrorText>
      {deleting && <DeletePerson person={person} onDeleted={onChanged} onCancel={() => setDeleting(false)} />}
      {temporary && (
        <div className="mt-2 flex flex-wrap items-center gap-3 rounded-md bg-raised p-3">
          <p className="text-sm">Ideiglenes jelszó, csak most látod: <strong className="figure text-lg tracking-wider select-all">{temporary}</strong></p>
          <CopyButton text={temporary}>Másolás</CopyButton>
        </div>
      )}
    </li>
  )
}

export default function PeopleView({ user }) {
  const admin = user.role === 'admin'
  const people = useLoad(useCallback(() => api('GET', '/people'), []))
  const invites = useLoad(useCallback(() => api('GET', '/invites'), []))
  const removal = useAction()
  if (!people.data || !invites.data) return <p className="text-dust">{people.error || invites.error || 'Betöltés…'}</p>
  const { clients, trainers } = people.data
  const activeTrainers = trainers.filter((t) => t.active)

  return (
    <>
      <h1 className="mb-8 text-4xl md:text-5xl">Emberek</h1>
      <div className="grid gap-12 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-12">
          <section>
            <h2 className="mb-2 text-xl">{admin ? 'Kliensek' : 'Klienseim'} <span className="figure text-lilac">{clients.length}</span></h2>
            {clients.length ? (
              <ul className="border-t border-line">{clients.map((p) => <Person key={p.id} person={p} admin={admin} trainers={trainers} onChanged={people.reload} />)}</ul>
            ) : <p className="text-dust">Még nincs kliens. Készíts egy meghívót, és küldd el neki.</p>}
          </section>
          <Groups clients={clients} />
          {admin && (
            <section>
              <h2 className="mb-2 text-xl">Edzők <span className="figure text-lilac">{trainers.length}</span></h2>
              <ul className="border-t border-line">{trainers.map((p) => <Person key={p.id} person={p} admin trainers={trainers} onChanged={people.reload} />)}</ul>
            </section>
          )}
        </div>
        <aside className="space-y-8">
          <div className="rounded-md bg-panel p-5">
            <h2 className="mb-4 text-xl">Új meghívó</h2>
            <InviteForm admin={admin} trainers={activeTrainers} onCreated={invites.reload} />
          </div>
          <section>
            <h2 className="mb-2 text-xl">Élő meghívók</h2>
            <ErrorText>{removal.error}</ErrorText>
            {invites.data.invites.length === 0 && <p className="text-sm text-dust">Nincs kint meghívó. Egy meghívó 14 napig él, és egyszer használható.</p>}
            <ul>
              {invites.data.invites.map((invite) => (
                <li key={invite.id} className="border-t border-line py-4">
                  <p className="font-bold">{invite.label || 'Név nélkül'}</p>
                  <p className="text-sm text-dust">{invite.role === 'trainer' ? 'Edző' : `Kliens, edzője: ${invite.trainerName}`}. Lejár: {expiry.format(invite.expiresAt)}</p>
                  <p className="figure my-2 text-2xl tracking-wider text-lilac select-all">{invite.code}</p>
                  <div className="flex flex-wrap items-center gap-4">
                    <CopyButton text={inviteUrl(invite.code)}>Link másolása</CopyButton>
                    <button className="link" disabled={removal.busy} onClick={() => removal.run(async () => { await api('DELETE', `/invites/${invite.id}`); invites.reload() })}>Visszavonom</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </>
  )
}
