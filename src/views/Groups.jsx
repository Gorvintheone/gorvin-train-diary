import { useCallback, useState } from 'react'
import { api } from '../lib/api'
import { ConfirmButton, ErrorText, Field, useAction, useLoad } from '../ui'

function GroupForm({ group, clients, onSaved, onCancel }) {
  const [name, setName] = useState(group.name ?? '')
  const [clientIds, setClientIds] = useState(group.clientIds ?? [])
  const { busy, error, run } = useAction()
  const toggle = (id) => setClientIds((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]))
  const submit = (event) => {
    event.preventDefault()
    run(async () => {
      const body = { name, clientIds: clientIds.filter((id) => clients.some((c) => c.id === id)) }
      await (group.id ? api('PUT', `/groups/${group.id}`, body) : api('POST', '/groups', body))
      await onSaved()
    })
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-md bg-panel p-5">
      <Field label="Csoport neve" hint="Ne írj bele egészségi adatot, például sérülést."><input className="field" autoFocus required maxLength={40} placeholder="Pl. Reggeli csoport" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <fieldset>
        <legend className="label">Kik vannak benne?</legend>
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {clients.map((client) => (
            <li key={client.id}>
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5 shrink-0" checked={clientIds.includes(client.id)} onChange={() => toggle(client.id)} />
                <span className="min-w-0 truncate">{client.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn" disabled={busy}>Csoport mentése</button>
        <button type="button" className="link" onClick={onCancel}>Mégse</button>
      </div>
    </form>
  )
}

export default function Groups({ clients }) {
  const { data, error, reload } = useLoad(useCallback(() => api('GET', '/groups'), []))
  const [editing, setEditing] = useState(null) // a group, or {} for a new one
  const removal = useAction()
  const active = clients.filter((c) => c.active)
  const groups = data?.groups ?? []
  const saved = async () => { await reload(); setEditing(null) }

  return (
    <section>
      <h2 className="mb-2 text-xl">Csoportok <span className="figure text-lilac">{groups.length}</span></h2>
      <p className="mb-3 text-sm text-dust">Edzésíráskor egy kattintással az egész csoportnak kiosztod.</p>
      <ErrorText>{error || removal.error}</ErrorText>
      <ul className="border-t border-line">
        {groups.map((group) => (
          <li key={group.id} className="border-b border-line py-3">
            {editing?.id === group.id ? <GroupForm group={group} clients={active} onSaved={saved} onCancel={() => setEditing(null)} /> : (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <div className="min-w-40 flex-1">
                  <p className="text-lg font-bold">{group.name}</p>
                  <p className="text-sm text-dust">{active.filter((c) => group.clientIds.includes(c.id)).map((c) => c.name).join(', ') || 'Még nincs benne senki'}</p>
                </div>
                <button className="link" onClick={() => setEditing(group)}>Módosítás</button>
                <ConfirmButton disabled={removal.busy} question="Csak a csoport tűnik el, az emberek nem." onConfirm={() => removal.run(async () => { await api('DELETE', `/groups/${group.id}`); await reload() })}>Törlöm</ConfirmButton>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4">
        {editing && !editing.id ? <GroupForm group={editing} clients={active} onSaved={saved} onCancel={() => setEditing(null)} />
          : active.length > 0 && <button className="btn-quiet" onClick={() => setEditing({})}>+ Új csoport</button>}
      </div>
    </section>
  )
}
