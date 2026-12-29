import { useCallback, useEffect, useState } from 'react'
import brand from '../brand.json'
import { api } from './lib/api'
import { Copyright, useLoad } from './ui'
import AuthView from './views/AuthView'
import BoardView from './views/BoardView'
import ClientPage from './views/ClientPage'
import ClientView from './views/ClientView'
import CompetitionsView from './views/Competitions'
import History from './views/History'
import Mark from './views/Mark'
import NoticesView, { Bell } from './views/Notices'
import OverviewView from './views/OverviewView'
import PeopleView from './views/PeopleView'
import PrivacyView from './views/PrivacyView'
import ProfileView, { profilePages } from './views/ProfileView'
import ProgressView from './views/ProgressView'
import { NoticeChanged, TermsView } from './views/Terms'
import WeekView from './views/WeekView'

const readHash = () => window.location.hash.replace(/^#\/?/, '')

const NOTICES_EVERY = 5 * 60 * 1000

/** Everything a signed-in user sees. */
function Main({ user, page, loadUser, onSignedOut }) {
  const notices = useLoad(useCallback(() => api('GET', '/notices'), []))
  const { reload: reloadNotices } = notices
  useEffect(() => {
    reloadNotices() // also on every page change, so that a tick just made shows up
    const timer = setInterval(reloadNotices, NOTICES_EVERY)
    return () => clearInterval(timer)
  }, [page, reloadNotices])

  const coach = user.role !== 'client'
  const links = coach
    ? [['', 'Heti terv'], ['attekintes', 'Áttekintő'], ['tabla', 'Tábla'], ['emberek', 'Emberek'], ['profil', 'Profil']]
    : [['', 'Edzéseim'], ['naplo', 'Napló'], ['fejlodes', 'Fejlődés'], ['verseny', 'Verseny'], ['profil', 'Profil']]
  const clientId = coach && page.match(/^kliens\/(\d+)$/)?.[1]
  const inProfile = profilePages(user).includes(page)
  const current = inProfile ? 'profil' : clientId ? 'emberek' : page === 'ertesitesek' || links.some(([key]) => key === page) ? page : ''

  if (coach && current === 'tabla') return <BoardView />

  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-8 px-4 md:px-8">
          <a href="#/" className="wordmark flex items-center gap-2.5 py-4 text-2xl text-violet"><Mark className="h-7 shrink-0" />{brand.shortName}</a>
          <nav aria-label="Fő menü" className="order-3 -mx-4 flex w-[calc(100%+2rem)] gap-6 overflow-x-auto px-4 md:order-none md:mx-0 md:w-auto md:px-0">
            {links.map(([key, label]) => (
              <a key={key} href={`#/${key}`} aria-current={current === key ? 'page' : undefined}
                className="flex min-h-12 items-center border-b-3 border-transparent text-[15px] font-semibold whitespace-nowrap text-dust hover:text-chalk aria-[current=page]:border-violet aria-[current=page]:text-chalk md:min-h-16">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <p className="text-sm text-dust">{user.name}</p>
            <Bell unseen={Boolean(notices.data?.unseen)} current={current === 'ertesitesek'} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-4 py-8 md:px-8 md:py-10">
        {user.noticeChanged && <NoticeChanged onSeen={loadUser} />}
        {inProfile ? <ProfileView user={user} page={page} onChanged={loadUser} onSignedOut={onSignedOut} />
          : current === 'ertesitesek' ? <NoticesView notices={notices} />
          : current === 'naplo' ? <><h1 className="mb-8 text-4xl md:text-5xl">Napló</h1><History path="/my/history" /></>
          : current === 'verseny' ? <CompetitionsView healthConsent={user.healthConsent} />
          : current === 'attekintes' ? <OverviewView user={user} />
          : current === 'fejlodes' ? <ProgressView />
          : !coach ? <ClientView user={user} onConsent={loadUser} />
          : clientId ? <ClientPage key={clientId} id={clientId} user={user} />
          : current === 'emberek' ? <PeopleView user={user} />
          : <WeekView user={user} />}
      </main>
      <footer className="mx-auto max-w-[1500px] px-4 pt-6 pb-8 md:px-8"><Copyright /></footer>
    </>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [page, setPage] = useState(readHash)
  const [problem, setProblem] = useState('')

  const loadUser = () =>
    api('GET', '/me')
      .then((data) => { setUser(data.user); setProblem('') })
      .catch((error) => (error.status === 401 ? setUser(null) : setProblem(error.message)))

  useEffect(() => {
    loadUser()
    const onHash = () => { setPage(readHash()); window.scrollTo(0, 0) }
    const onSignedOut = () => setUser(null)
    window.addEventListener('hashchange', onHash)
    window.addEventListener('gorvin:signed-out', onSignedOut)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('gorvin:signed-out', onSignedOut)
    }
  }, [])

  if (page === 'adatkezeles') return <PrivacyView />
  if (user === undefined) {
    return (
      <div className="grid min-h-svh place-content-center gap-4 p-6 text-center text-dust">
        <p>{problem || 'Betöltés…'}</p>
        {problem && <button className="btn" onClick={loadUser}>Újra</button>}
      </div>
    )
  }
  if (!user) return <AuthView onSignedIn={() => { window.location.hash = ''; loadUser() }} />

  if (user.needsTerms) return <TermsView user={user} onAccepted={loadUser} onSignedOut={() => setUser(null)} />

  return <Main key={user.id} user={user} page={page} loadUser={loadUser} onSignedOut={() => setUser(null)} />
}
