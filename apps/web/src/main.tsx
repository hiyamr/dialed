import '@fontsource-variable/gabarito/index.css'
import './index.css'
import type { Shot } from '@dialed/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Button, Field, inputClass, showProblems, TasteDial } from './components/ui'
import { AppProvider } from './lib/app'
import { devSignIn, restoreSession, type Session, signIn } from './lib/auth'
import { Shell } from './Shell'

const queryClient = new QueryClient()

// Made-up shots for the sign-in page.
const sample = (grind: string, taste: Shot['taste']) => ({ grind, taste, setupId: 'sample', setup: { grindKind: 'number', finer: 'lower' } }) as Shot
const SAMPLE = [sample('11', 'sour'), sample('10', 'balanced'), sample('9', 'bitter'), sample('12', 'sour'), sample('13', 'sour')]

const NAME = /^[a-z0-9-]{1,32}$/
function SignIn({ error }: { error?: string }) {
  const [name, setName] = useState('demo')
  return (
    <main className="on-plum min-h-dvh bg-plum text-white">
      <div className="mx-auto grid min-h-dvh max-w-5xl content-center items-center gap-10 px-6 py-10 md:grid-cols-2 md:gap-16">
        <div className="space-y-6">
          <div>
            <p translate="no" className="text-3xl font-bold tracking-tight">
              Dialed
            </p>
            <h1 className="mt-6 text-4xl md:text-6xl">Know which way to turn the grinder tomorrow</h1>
            <p className="mt-4 max-w-md text-xl text-plum-pale">Log how each espresso tasted. Dialed tells you the setting to try next with that bag.</p>
          </div>
          {error ? (
            <p role="alert" className="rounded-xl bg-white p-4 font-medium text-danger">
              {error}
            </p>
          ) : null}
          {import.meta.env.DEV ? (
            <form
              className="max-w-md space-y-4 rounded-2xl bg-white p-5 text-plum"
              onSubmit={(e) => {
                e.preventDefault()
                if (!NAME.test(name)) return showProblems(e.currentTarget)
                devSignIn(name)
                location.reload()
              }}
            >
              <p className="text-muted">Development sign-in. No password, and the data stays on this computer.</p>
              <Field label="Name" error={NAME.test(name) ? undefined : 'Use lowercase letters, numbers and hyphens, like demo-2'}>
                {(p) => <input {...p} name="name" autoComplete="off" spellCheck={false} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}
              </Field>
              <Button type="submit" className="w-full">
                Sign in as {name || '…'}
              </Button>
            </form>
          ) : (
            <Button variant="light" className="min-h-14 w-full max-w-md text-xl" onClick={() => void signIn()}>
              Sign in
            </Button>
          )}
        </div>
        <figure>
          <TasteDial last={SAMPLE[0] as Shot} next="10" step={1} shots={SAMPLE}>
            <span className="num text-7xl leading-none">10</span>
            <span className="mt-1 text-plum-pale">was 11</span>
          </TasteDial>
          <figcaption className="mt-3 text-center text-plum-pale">An example: 11 tasted sour, so go one finer.</figcaption>
        </figure>
      </div>
    </main>
  )
}

function Root({ session, error }: { session?: Session; error?: string }) {
  if (!session) return <SignIn error={error} />
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider session={session}>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  )
}

history.scrollRestoration = 'manual' // Page restores the scroll itself
const root = createRoot(document.getElementById('root') as HTMLElement)
restoreSession()
  .then((session) =>
    root.render(
      <StrictMode>
        <Root session={session} />
      </StrictMode>,
    ),
  )
  .catch((e: Error) =>
    root.render(
      <StrictMode>
        <Root error={e.message} />
      </StrictMode>,
    ),
  )
