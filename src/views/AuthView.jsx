import { useEffect, useState } from 'react'
import brand from '../../brand.json'
import { api } from '../lib/api'
import { Copyright, ErrorText, Field, useAction } from '../ui'
import { NO_TERMS, PrivacyLink, TermsFields } from './Terms'

export default function AuthView({ onSignedIn }) {
  const [linkCode] = useState(() => new URLSearchParams(window.location.search).get('meghivo') ?? '')
  const [mode, setMode] = useState(linkCode ? 'invite' : 'login')
  const [code, setCode] = useState(linkCode)
  const [invite, setInvite] = useState(null)
  const [form, setForm] = useState({ name: '', username: '', password: '' })
  const [terms, setTerms] = useState(NO_TERMS)
  const { busy, error, setError, run } = useAction()
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })

  const openInvite = (value) => run(async () => {
    const found = await api('GET', `/invite/${encodeURIComponent(value.trim())}`)
    setInvite(found)
    setForm((old) => ({ ...old, name: old.name || found.label }))
    setMode('register')
  })

  useEffect(() => { if (linkCode) openInvite(linkCode) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event) => {
    event.preventDefault()
    if (mode === 'invite') return openInvite(code)
    run(async () => {
      if (mode === 'login') await api('POST', '/login', { username: form.username, password: form.password })
      else await api('POST', '/register', { ...form, ...terms, code })
      window.history.replaceState(null, '', window.location.pathname)
      onSignedIn()
    })
  }
  const switchTo = (next) => { setMode(next); setError('') }

  return (
    <div className="grid min-h-svh lg:grid-cols-[1.35fr_1fr]">
      <div className="flex flex-col justify-between gap-10 overflow-hidden bg-violet p-6 text-ink md:p-10">
        <div lang="en">
          <p className="text-2xl leading-tight font-extrabold tracking-tight lg:text-[3.1vw]">{brand.motto.map((line) => <span key={line} className="block">{line}</span>)}</p>
          <p className="mt-3 font-semibold lg:mt-5 lg:text-xl">{brand.submotto}</p>
        </div>
        <p aria-hidden="true" className="wordmark -ml-[0.05em] text-[clamp(4rem,19vw,8rem)] lg:text-[13.2vw]">
          {brand.wordmark.map((line) => <span key={line} className="block">{line}</span>)}
        </p>
      </div>
      <div className="flex flex-col gap-10 p-6 md:p-10">
        <form onSubmit={submit} className="m-auto w-full max-w-sm space-y-5">
          {mode === 'login' && (
            <>
              <h1 className="text-3xl">Belépés</h1>
              <Field label="Felhasználónév"><input className="field" required autoComplete="username" autoCapitalize="none" value={form.username} onChange={set('username')} /></Field>
              <Field label="Jelszó"><input className="field" type="password" required autoComplete="current-password" value={form.password} onChange={set('password')} /></Field>
            </>
          )}
          {mode === 'invite' && (
            <>
              <h1 className="text-3xl">Meghívóval jöttél?</h1>
              <Field label="Meghívókód" hint="Az edződtől kapod."><input className="field figure text-xl tracking-widest uppercase" required autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} /></Field>
            </>
          )}
          {mode === 'register' && (
            <>
              <div>
                <h1 className="text-3xl">Regisztráció</h1>
                <p className="mt-2 text-dust">{invite.role === 'trainer' ? 'Edzőként csatlakozol.' : `Edződ: ${invite.trainerName}.`}</p>
              </div>
              <Field label="Neved"><input className="field" required autoComplete="name" value={form.name} onChange={set('name')} /></Field>
              <Field label="Felhasználónév" hint="Ezzel lépsz majd be."><input className="field" required minLength={3} autoComplete="username" autoCapitalize="none" value={form.username} onChange={set('username')} /></Field>
              <Field label="Jelszó" hint="Legalább 8 karakter."><input className="field" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} /></Field>
              <TermsFields value={terms} onChange={setTerms} client={invite.role === 'client'} />
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <button className="btn w-full" disabled={busy}>{mode === 'login' ? 'Belépek' : mode === 'invite' ? 'Tovább' : 'Regisztrálok'}</button>
          <button type="button" className="link" onClick={() => switchTo(mode === 'login' ? 'invite' : 'login')}>
            {mode === 'login' ? 'Meghívókódom van' : 'Már van fiókom'}
          </button>
          {mode === 'login' && <p className="text-sm text-dust">Elfelejtetted a jelszavad? Az edződ tud újat adni.</p>}
          {mode !== 'register' && <p className="text-sm"><PrivacyLink /></p>}
        </form>
        <footer className="mx-auto w-full max-w-sm"><Copyright /></footer>
      </div>
    </div>
  )
}
