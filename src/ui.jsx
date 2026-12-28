import { useCallback, useEffect, useRef, useState } from 'react'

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
    return () => { latest.current++ }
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

/** "5 × 5 · 80 kg" from the parts the coach filled in. */
export function dose({ sets, reps, weight }) {
  return [[sets, reps].filter(Boolean).join(' × '), weight].filter(Boolean).join(' · ')
}

export function Ticks({ value, onChange }) {
  const words = ['Nagyon könnyű', 'Könnyű', 'Pont jó', 'Nehéz', 'Nagyon nehéz']
  return (
    <fieldset>
      <legend className="label">Milyen nehéz volt?</legend>
      <div className="grid grid-cols-5 gap-1.5">
        {words.map((word, i) => (
          <label key={word} className="relative">
            <input type="radio" name="rating" className="peer sr-only" checked={value === i + 1} onChange={() => onChange(i + 1)} aria-label={`${i + 1}: ${word}`} />
            <span className="figure flex h-12 items-center justify-center rounded-md border border-line text-xl peer-checked:border-violet peer-checked:bg-violet peer-focus-visible:outline-2 peer-focus-visible:outline-lilac">{i + 1}</span>
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-sm text-dust">{value ? words[value - 1] : '1 nagyon könnyű, 5 nagyon nehéz'}</p>
    </fieldset>
  )
}
export const ratingWords = ['nagyon könnyű', 'könnyű', 'pont jó', 'nehéz', 'nagyon nehéz']
