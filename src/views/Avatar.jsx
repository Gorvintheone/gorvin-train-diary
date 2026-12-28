const initials = (name) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toLocaleUpperCase('hu')

/** The picture, or the initials where there is none (or it is not shared). */
export default function Avatar({ person, className = 'size-11 text-base' }) {
  return person.photoAt
    ? <img className={`${className} shrink-0 rounded-md object-cover`} src={`/api/users/${person.id}/photo?v=${person.photoAt}`} alt="" />
    : <span aria-hidden="true" className={`${className} figure grid shrink-0 place-items-center rounded-md bg-violet-deep text-lilac`}>{initials(person.name)}</span>
}
