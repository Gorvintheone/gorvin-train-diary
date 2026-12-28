import { useState } from 'react'
import { api } from '../lib/api'
import { ErrorText, useAction } from '../ui'

const STRONG = '💪'

export function ReplyText({ entry }) {
  if (!entry.reply) return null
  return (
    <div className="mt-3 rounded-md bg-violet-deep/45 px-3 py-2.5">
      <p className="text-sm font-semibold text-lilac">{entry.replyBy ?? 'Az edző'} válasza</p>
      <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${entry.reply === STRONG ? 'text-3xl' : ''}`}>{entry.reply}</p>
    </div>
  )
}

/** The coach's answer under a client's log: one tap for a 💪, or a few words. */
export function ReplyEditor({ workoutId, entry, onSaved }) {
  const [draft, setDraft] = useState(null)
  const { busy, error, run } = useAction()
  const send = (reply) => run(async () => {
    await api('PUT', `/workouts/${workoutId}/reply/${entry.id}`, { reply })
    await onSaved()
    setDraft(null)
  })

  return (
    <div>
      {draft === null ? (
        <>
          <ReplyText entry={entry} />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {!entry.reply && <button type="button" className="btn-quiet text-xl" aria-label={`${STRONG} küldése ${entry.clientName ?? ''}`} disabled={busy} onClick={() => send(STRONG)}>{STRONG}</button>}
            <button type="button" className={entry.reply ? 'link' : 'btn-quiet'} disabled={busy} onClick={() => setDraft(entry.reply)}>{entry.reply ? 'Válasz módosítása' : 'Válaszolok'}</button>
          </div>
        </>
      ) : (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); send(draft) }}>
          <label>
            <span className="label">Válaszod{entry.clientName ? `, ${entry.clientName} és a főadmin látja` : ''}</span>
            <textarea className="field" rows={3} maxLength={1000} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <button className="btn" disabled={busy || (!entry.reply && !draft.trim())}>{entry.reply && !draft.trim() ? 'Válasz törlése' : 'Válasz küldése'}</button>
            <button type="button" className="link" onClick={() => setDraft(null)}>Mégse</button>
          </div>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
