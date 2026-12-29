import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { ConfirmButton, ErrorText, Field, Switch, useAction, useLoad } from '../ui'

const MODES = [['missed', 'Csak ha valaki kihagyta'], ['daily', 'Minden edzésnapon'], ['off', 'Soha']]

function Mode({ label, value, disabled, onChange }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-3">
      <span className="min-w-0 font-bold [overflow-wrap:anywhere]">{label}</span>
      <select aria-label={`${label}: mikor kérsz róla összefoglalót?`} className="field w-auto" disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        {MODES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </li>
  )
}

export default function MailSettings({ client }) {
  const { data, error, reload } = useLoad(useCallback(() => api('GET', '/me/mail'), []))
  const [email, setEmail] = useState('')
  const [asking, setAsking] = useState(false)
  const action = useAction()
  if (!data) return <p className="text-dust">{error || 'Betöltés…'}</p>

  const change = (method, body) => action.run(async () => { await api(method, '/me/mail', body); await reload() })
  const submit = (event) => {
    event.preventDefault()
    action.run(async () => { await api('POST', '/me/mail', { email }); await reload(); setEmail(''); setAsking(false) })
  }
  const form = (
    <form onSubmit={submit} className="max-w-md space-y-4">
      <Field label="E-mail-cím" hint="Csak az app értesítéseit küldjük ide, reklámot nem. Előbb egy levélben meg kell erősítened. Bármikor törölheted, vagy leiratkozhatsz a levélben.">
        <input className="field" type="email" required maxLength={200} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-5">
        <button className="btn" disabled={action.busy}>Megerősítő levelet kérek</button>
        {asking && <button type="button" className="link" onClick={() => setAsking(false)}>Mégse</button>}
      </div>
    </form>
  )

  return (
    <div className="space-y-8">
      <p className="text-dust">
        {client
          ? 'Este 9 körül egy levélben megírjuk, ha új edzést kaptál, vagy válaszolt az edződ. Naponta legfeljebb egy jön, és csak akkor, ha van újdonság.'
          : 'Este 9 körül egy levélben megkapod, ki végezte el a mai edzést és ki nem, csoportonként. Naponta legfeljebb egy jön.'}
      </p>
      {(!data.email || asking) ? form : (
        <div className="space-y-2">
          <p className="text-lg font-bold [overflow-wrap:anywhere]">{data.email}</p>
          {!data.confirmed && <p className="text-dust">Még nincs megerősítve. Nyisd meg a levelet, amit erre a címre küldtünk, és koppints a gombra. Ha nem találod, nézd meg a spam mappát is.</p>}
          <div className="flex flex-wrap items-center gap-x-6">
            <button className="link" onClick={() => { setEmail(data.confirmed ? '' : data.email); setAsking(true) }}>{data.confirmed ? 'Másik cím' : 'Új levelet kérek'}</button>
            <ConfirmButton question="Több levelet nem küldünk." disabled={action.busy} onConfirm={() => change('DELETE')}>Törlöm</ConfirmButton>
          </div>
        </div>
      )}
      {data.confirmed && (
        <div className="rounded-md bg-panel p-5">
          <Switch label="Esti levél" checked={data.enabled} disabled={action.busy} onChange={(enabled) => change('PUT', { enabled })} />
          <p className="mt-2 text-sm text-dust">{data.enabled ? 'Be van kapcsolva.' : 'Ki van kapcsolva, semmilyen levél nem jön.'}</p>
        </div>
      )}
      {!client && data.confirmed && data.enabled && (
        <section>
          <h2 className="mb-1 text-xl">Miről szóljon?</h2>
          <p className="mb-3 text-sm text-dust">A csoport neve az e-mailbe is bekerül, ezért ne írj bele egészségi adatot, például sérülést. Átnevezni az <a className="font-semibold text-lilac underline" href="#/emberek">Emberek</a> oldalon tudod.</p>
          <ul className="border-t border-line">
            {data.groups.map((group) => <Mode key={group.id} label={group.name} value={group.mail} disabled={action.busy} onChange={(mail) => change('PUT', { group: { id: group.id, mail } })} />)}
            <Mode label={data.groups.length ? 'Akik nincsenek csoportban' : 'Klienseim'} value={data.ungrouped} disabled={action.busy} onChange={(ungrouped) => change('PUT', { ungrouped })} />
          </ul>
        </section>
      )}
      <ErrorText>{action.error}</ErrorText>
    </div>
  )
}
