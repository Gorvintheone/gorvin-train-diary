/** The logo with fewer details than in lib/mark.js, for small sizes. */
const Mark = ({ className }) => (
  <svg viewBox="1 11 94 81" className={className} fill="currentColor" aria-hidden="true">
    <circle cx="45" cy="22" r="10.5" />
    <g fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
      <path d="M42 46L24 56" strokeWidth="17" />
      <path d="M24 57L38 70L32 86M22 57L17 72L7 81" strokeWidth="12" />
      <path d="M42 46L64 49" strokeWidth="10" />
    </g>
    <path d="M61 24H72V54H95V92H61Z" />
  </svg>
)
export default Mark
