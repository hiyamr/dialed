import { lazy, Suspense } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { cn, Icon, LinkButton, Loading, Page } from './components/ui'
import { useApp, useOutbox } from './lib/app'
import { Account } from './pages/Account'
import { BeanForm, Bench, SetupForm } from './pages/Bench'
import { Brew } from './pages/Brew'
import { Compare, Journal, ShotDetail } from './pages/Journal'
import { LogShot } from './pages/LogShot'
import { Today } from './pages/Today'

// Recharts is big and only this page needs it.
const Lab = lazy(() => import('./pages/Lab'))
const preloadLab = () => void import('./pages/Lab')

const tab = ({ isActive }: { isActive: boolean }) =>
  cn(
    'press flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-medium whitespace-nowrap max-md:[&_svg]:h-7 max-md:[&_svg]:w-12 max-md:[&_svg]:rounded-full max-md:[&_svg]:p-0.5 md:min-h-12 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-3 md:text-lg',
    isActive
      ? 'font-bold text-plum max-md:[&_svg]:bg-plum-pale md:bg-plum-soft md:text-white'
      : 'text-muted hover:text-plum md:text-plum-pale md:hover:bg-plum-soft/60 md:hover:text-white',
  )

function SyncChip() {
  const { syncState } = useApp()
  const outbox = useOutbox()
  const pending = outbox?.length ?? 0
  const failed = outbox?.some((o) => o.error)
  const waiting = pending || ['offline', 'failed', 'signed-out'].includes(syncState)
  const text = failed
    ? 'Needs a look'
    : pending
      ? `${pending} waiting`
      : syncState === 'offline'
        ? 'Offline'
        : syncState === 'failed'
          ? 'Not synced'
          : syncState === 'signed-out'
            ? 'Sign in to sync'
            : syncState === 'synced'
              ? 'Synced'
              : 'Syncing…'
  return (
    <Link to="/account" className="flex min-h-11 items-center gap-2 rounded-xl px-3 font-medium text-plum-pale hover:bg-plum-soft hover:text-white">
      <span aria-hidden className={cn('size-2.5 rounded-full', failed ? 'bg-white ring-2 ring-white/40' : waiting ? 'ring-2 ring-plum-pale ring-inset' : 'bg-plum-pale')} />
      <span aria-live="polite">{text}</span>
    </Link>
  )
}

export function Shell() {
  const { pathname } = useLocation()
  const focused = pathname === '/log' || pathname === '/brew' || pathname.endsWith('/edit') || /^\/(beans|setups)\//.test(pathname)
  return (
    <div className="flex min-h-dvh flex-col md:grid md:grid-cols-[14rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:rounded-xl focus:bg-white focus:p-3">
        Skip to content
      </a>
      <div className="on-plum bg-plum text-white md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:p-4">
        <header className="flex items-center justify-between py-1 pt-[max(0.25rem,env(safe-area-inset-top))] pr-1 pl-4 md:mb-6 md:p-0">
          <Link to="/" translate="no" className="flex min-h-11 items-center gap-2.5 text-2xl font-bold tracking-tight md:px-3 md:text-3xl">
            Dialed
          </Link>
          <div className="md:hidden">
            <SyncChip />
          </div>
        </header>
        <nav
          aria-label="Primary"
          className={cn(
            'fixed inset-x-0 bottom-0 z-10 items-center gap-1 border-t border-line bg-white px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:static md:flex md:flex-1 md:flex-col md:items-stretch md:border-0 md:bg-transparent md:p-0',
            focused ? 'hidden' : 'flex',
          )}
        >
          <NavLink to="/" end className={tab}>
            <Icon name="today" />
            Today
          </NavLink>
          <NavLink to="/journal" className={tab}>
            <Icon name="journal" />
            Journal
          </NavLink>
          <NavLink
            to="/brew"
            className="press flex min-h-14 shrink-0 items-center justify-center gap-1 rounded-2xl bg-accent pr-4 pl-3 font-semibold md:gap-1.5 whitespace-nowrap text-white hover:bg-accent-deep md:order-first md:mb-4 md:flex-none md:bg-white md:text-lg md:text-plum md:hover:bg-plum-pale"
          >
            <Icon name="plus" className="size-5 [stroke-width:2.75]" />
            Make coffee
          </NavLink>
          <NavLink to="/lab" className={tab} onPointerEnter={preloadLab} onFocus={preloadLab}>
            <Icon name="charts" />
            Charts
          </NavLink>
          <NavLink to="/bench" className={tab}>
            <Icon name="shelf" />
            Shelf
          </NavLink>
        </nav>
        <div className="hidden md:block">
          <SyncChip />
        </div>
      </div>
      <main id="main" className={cn('flex min-w-0 flex-1 flex-col overflow-x-clip md:pb-0', focused ? '' : 'pb-24')}>
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/brew" element={<Brew />} />
          <Route path="/log" element={<LogShot />} />
          <Route path="/shots/:id" element={<ShotDetail />} />
          <Route path="/shots/:id/edit" element={<LogShot />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/compare" element={<Compare />} />
          <Route
            path="/lab"
            element={
              <Suspense fallback={<Loading />}>
                <Lab />
              </Suspense>
            }
          />
          <Route path="/bench" element={<Bench />} />
          <Route path="/beans/:id" element={<BeanForm />} />
          <Route path="/setups/:id" element={<SetupForm />} />
          <Route path="/account" element={<Account />} />
          <Route
            path="*"
            element={
              <Page title="Nothing here" lead="That address does not match a page in Dialed.">
                <LinkButton to="/">Go to Today</LinkButton>
              </Page>
            }
          />
        </Routes>
      </main>
    </div>
  )
}
