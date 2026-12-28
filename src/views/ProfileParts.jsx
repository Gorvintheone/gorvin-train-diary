import { zoneTable } from '../../server/zones.js'

export const SEX = { no: 'nő', ferfi: 'férfi', egyeb: 'egyéb' }
export const COACH_LABELS = { bio: 'Bemutatkozás', specialties: 'Szakterület', qualifications: 'Végzettség', services: 'Szolgáltatások' }

export function ZoneTable({ maxHr }) {
  return (
    <ul className="border-t border-line">
      {zoneTable(maxHr).map(({ zone, name, from, to }) => (
        <li key={zone} className="flex items-center gap-4 border-b border-line py-2.5">
          <span className="figure w-6 text-2xl text-lilac">{zone}</span>
          <span className="flex-1 font-semibold">{name}</span>
          <span className="figure text-xl">{from} – {to}</span>
        </li>
      ))}
    </ul>
  )
}

/** A coach's introduction, as the clients read it. */
export function CoachCard({ coach }) {
  const parts = Object.entries(COACH_LABELS).filter(([key]) => coach[key])
  return (
    <div className="space-y-6">
      {coach.headline && <p className="text-xl font-semibold text-lilac">{coach.headline}</p>}
      {parts.map(([key, label]) => (
        <section key={key}>
          <h3 className="mb-1 text-lg">{label}</h3>
          <p className="leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{coach[key]}</p>
          {key === 'qualifications' && <p className="mt-1 text-sm text-dust">Az edző saját közlése.</p>}
        </section>
      ))}
      {!coach.headline && parts.length === 0 && <p className="text-dust">Még nem írt magáról.</p>}
    </div>
  )
}
