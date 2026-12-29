import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'

/** Where the links of the letters lead; they work without signing in. */
function MailLink({ path, body, title, done }) {
  const [state, setState] = useState({ title: 'Egy pillanat…', text: '' })
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    api('POST', path, body).then(
      () => setState({ title, text: done }),
      (error) => setState({ title: 'Nem sikerült', text: error.message }),
    )
  }, [path, body, title, done])
  return (
    <main role="status" className="mx-auto grid min-h-svh max-w-lg content-center gap-4 p-6">
      <h1 className="text-4xl">{state.title}</h1>
      <p className="text-lg text-dust">{state.text}</p>
      <p><a className="btn" href="#/">Az appba</a></p>
    </main>
  )
}

export const ConfirmMail = ({ token }) => <MailLink path="/mail/confirm" body={{ token }} title="Megerősítve" done="Este 9 körül írunk, naponta legfeljebb egyszer, és csak akkor, ha van miről." />
export const Unsubscribe = ({ token }) => <MailLink path={`/mail/unsubscribe/${token}`} title="Leiratkoztál" done="Több levelet nem küldünk, és az e-mail-címedet töröltük az appból. A Profil oldalon bármikor újra megadhatod." />
