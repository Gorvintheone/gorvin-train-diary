import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, Field, useAction } from '../ui'
import MyData from './MyData'

const roles = { admin: 'Főadmin', trainer: 'Edző', client: 'Kliens' }

// Safari has its own flag, the other browsers answer the media query
const installed = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches

export default function AccountView({ user, onChanged, onSignedOut }) {
  const [form, setForm] = useState({ current: '', next: '' })
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  const signOut = useAction()

  const submit = (event) => {
    event.preventDefault()
    setSaved(false)
    run(async () => {
      await api('POST', '/me/password', form)
      setForm({ current: '', next: '' })
      setSaved(true)
    })
  }

  return (
    <div className="max-w-md space-y-10">
      <div>
        <h1 className="text-4xl">{user.name}</h1>
        <p className="mt-3 text-dust">
          {roles[user.role]}, felhasználónév: {user.username}
          {user.trainerName && <>. Edződ: {user.trainerName}</>}
        </p>
      </div>
      {!installed && (
        <section className="rounded-md bg-panel p-5 md:hidden">
          <h2 className="text-xl">Tedd ki a telefonodra</h2>
          <p className="mt-2 text-dust">Ikonként a kezdőképernyőre kerül, és úgy nyílik, mint egy app. Az első megnyitáskor még egyszer be kell lépned.</p>
          <h3 className="mt-4 text-base">iPhone, Safari</h3>
          <p className="mt-1">Koppints a cím melletti három pontra, majd a Megosztásra. Görgess lejjebb, válaszd a „Hozzáadás a Főképernyőhöz” sort, és hagyd bekapcsolva a „Megnyitás webappként” kapcsolót.</p>
          <h3 className="mt-4 text-base">Android, Chrome</h3>
          <p className="mt-1">Koppints a három pontra, majd a „Hozzáadás a kezdőképernyőhöz” sorra, és válaszd a telepítést.</p>
        </section>
      )}
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-xl">Jelszó cseréje</h2>
        <input type="text" hidden readOnly autoComplete="username" value={user.username} />
        <Field label="Jelenlegi jelszó"><input className="field" type="password" required autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></Field>
        <Field label="Új jelszó" hint="Legalább 8 karakter. A többi eszközödön ki fogunk léptetni."><input className="field" type="password" required minLength={8} autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} /></Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-4">
          <button className="btn" disabled={busy}>Jelszó mentése</button>
          <p role="status" className="text-sm text-lilac">{saved && 'Az új jelszó él.'}</p>
        </div>
      </form>
      <MyData user={user} onChanged={onChanged} onDeleted={onSignedOut} />
      <div>
        <button className="btn-quiet" disabled={signOut.busy} onClick={() => signOut.run(async () => { await api('POST', '/logout'); onSignedOut() })}>Kilépés</button>
        <ErrorText>{signOut.error}</ErrorText>
      </div>
    </div>
  )
}
