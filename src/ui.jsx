import { useCallback, useEffect, useRef, useState } from 'react'
import brand from '../brand.json'

export const Copyright = () => <p className="text-sm text-dust">© {new Date().getFullYear()} {brand.studio}</p>

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-sm text-dust">{hint}</span>}
    </label>
  )
}

export function ErrorText({ children }) {
  if (!children) return null
  return <p role="alert" className="text-sm font-semibold text-alarm">{children}</p>
}

/** Loads on mount and whenever `load` changes; answers of an older load are dropped. */
export function useLoad(load) {
  const [state, setState] = useState({ data: null, error: '' })
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++latest.current
    try {
      const data = await load()
      if (mine === latest.current) setState({ data, error: '' })
    } catch (error) {
      if (mine === latest.current) setState((old) => ({ ...old, error: error.message }))
    }
  }, [load])
  useEffect(() => {
    reload()
    // On a phone the app stays open for days, so coming back to it has to refresh
    const onReturn = () => { if (!document.hidden) reload() }
    document.addEventListener('visibilitychange', onReturn)
    return () => { latest.current++; document.removeEventListener('visibilitychange', onReturn) }
  }, [reload])
  return { ...state, reload }
}

/** Runs an action, keeping its busy state and its error. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (action) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

/** A setting that takes effect at once. */
export function Switch({ label, checked, disabled, onChange }) {
  return (
    <label className="flex items-center justify-between gap-6">
      <span className="text-lg font-bold">{label}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden="true" className="flex h-8 w-14 shrink-0 rounded-full border border-line bg-ink p-1 transition-colors peer-checked:justify-end peer-checked:border-violet peer-checked:bg-violet peer-focus-visible:outline-2 peer-focus-visible:outline-lilac"><span className="size-5.5 rounded-full bg-chalk" /></span>
    </label>
  )
}

/** First press asks, second press acts. */
export function ConfirmButton({ children, question, onConfirm, disabled }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return <button type="button" className="link text-alarm" disabled={disabled} onClick={() => setAsking(true)}>{children}</button>
  }
  return (
    <span className="flex flex-wrap items-center gap-x-4 text-sm">
      <span className="text-dust">{question}</span>
      <button type="button" autoFocus className="link text-alarm" onClick={() => { setAsking(false); onConfirm() }}>Igen, {String(children).toLowerCase()}</button>
      <button type="button" className="link" onClick={() => setAsking(false)}>Mégse</button>
    </span>
  )
}

export function CopyButton({ text, children }) {
  const [state, setState] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('Kimásolva')
    } catch {
      setState('Nem sikerült, jelöld ki kézzel')
    }
    setTimeout(() => setState(''), 2500)
  }
  return <button type="button" className="btn-quiet" onClick={copy}><span aria-live="polite">{state || children}</span></button>
}
