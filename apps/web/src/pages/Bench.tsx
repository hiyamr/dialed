import { type Bean, beanInput, type Setup, setupInput } from '@dialed/core'
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { z } from 'zod'
import {
  ActionBar,
  BagPhoto,
  Button,
  Choice,
  Confirm,
  cn,
  daysOld,
  Field,
  GearPhoto,
  Icon,
  inputClass,
  LinkButton,
  Loading,
  Page,
  Panel,
  Problems,
  showProblems,
  Tick,
  useBack,
} from '../components/ui'
import { useApp, useBeans, useRecipes, useSetups, useShots } from '../lib/app'
import { type Coffee, pastCoffees, useCoffees } from '../lib/coffees'
import { dosingOf, search as find, findGear, type Gear, GRINDERS, MACHINES, photoOf } from '../lib/gear'
import { newId } from '../lib/store'

const dialText = (s: { grindKind?: string; finer?: string; finerHint?: string }) =>
  s.grindKind === 'number' ? `${s.finer === 'lower' ? 'Lower' : 'Higher'} numbers are finer` : `Finer is ${s.finerHint}`

const DOSING = { weigh: 'I weigh the beans in', time: 'It runs on a timer', auto: 'It stops at a weight' }

const Head = ({ id, title, to, add }: { id: string; title: string; to?: string; add?: string }) => (
  <div className="mb-3 flex min-h-12 items-center justify-between gap-3">
    <h2 id={id} className="text-2xl">
      {title}
    </h2>
    {to ? (
      <LinkButton variant="secondary" to={to}>
        <Icon name="plus" className="size-5" />
        {add}
      </LinkButton>
    ) : null}
  </div>
)

export function Bench() {
  const beans = useBeans()
  const setups = useSetups()
  const recipes = useRecipes()
  const { save } = useApp()
  const [removing, setRemoving] = useState<{ id: string; name: string }>()
  if (!beans || !setups || !recipes) return <Loading />
  return (
    <Page title="Shelf">
      <section aria-labelledby="gear-h">
        <Head id="gear-h" title="Kit" to="/setups/new" add="Add kit" />
        {setups.length ? (
          <ul className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
            {setups.map((s) => (
              <li key={s.id}>
                <Link to={`/setups/${s.id}`} className="press group flex h-full flex-col justify-between rounded-2xl bg-panel p-4 shadow-panel ring-plum hover:ring-2">
                  <span className="grid grid-cols-2 gap-4">
                    {(['machine', 'grinder'] as const).map((kind) => (
                      <span key={kind} className="min-w-0">
                        <GearPhoto name={s[kind]} kind={kind} className="mx-auto w-full max-w-44" />
                        <span className="mt-2 block text-center text-lg leading-tight font-semibold break-words">{s[kind]}</span>
                      </span>
                    ))}
                  </span>
                  <span className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
                    <span className="text-muted">{dialText(s)}</span>
                    <span className="font-medium text-accent underline">Edit</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Panel>
            <p className="max-w-prose text-muted">Pick your machine and grinder from the photos. Dialed then knows which way your dial goes finer.</p>
          </Panel>
        )}
      </section>
      <div className="grid grid-cols-1 gap-x-6 gap-y-8 lg:grid-cols-2">
        <section aria-labelledby="beans-h" className="flex flex-col">
          <Head id="beans-h" title="Beans" to="/beans/new" add="Add beans" />
          <Panel className="flex-1 py-1">
            {beans.length ? (
              <ul>
                {beans
                  .toSorted((a, b) => b.roastDate.localeCompare(a.roastDate))
                  .map((b) => (
                    <li key={b.id} className="border-b border-line last:border-0">
                      <Link to={`/beans/${b.id}`} className="group flex min-h-18 items-center gap-3 py-2">
                        <BagPhoto coffee={b} className="w-14" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xl font-semibold group-hover:text-accent">{b.name}</span>
                          <span className="block text-muted">
                            {b.roaster}, {daysOld(b.roastDate)}
                          </span>
                        </span>
                        <Icon name="right" className="size-5 text-muted" />
                      </Link>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="flex min-h-18 items-center py-2 text-muted">No beans yet. Tap “Add beans” and enter the bag you’re on, with its roast date.</p>
            )}
          </Panel>
        </section>
        <section aria-labelledby="recipes-h" className="flex flex-col">
          <Head id="recipes-h" title="Recipes" />
          <Panel className="flex-1 py-1">
            {recipes.length ? (
              <ul>
                {recipes.map((r) => (
                  <li key={r.id} className="flex min-h-18 items-center justify-between gap-x-4 border-b border-line py-2 last:border-0">
                    <span className="min-w-0">
                      <span className="block truncate text-xl font-semibold">{r.name}</span>
                      <span className="block text-muted">
                        {r.doseG} g to {r.yieldG} g{r.seconds ? ` in ${r.seconds} s` : ''}
                      </span>
                      <Button variant="quiet" className="-ml-2 min-h-11 text-base font-medium text-danger" onClick={() => setRemoving(r)}>
                        Remove<span className="sr-only"> {r.name}</span>
                      </Button>
                    </span>
                    <LinkButton variant="secondary" to={`/log?recipe=${r.id}`}>
                      Use<span className="sr-only"> {r.name}</span>
                    </LinkButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex min-h-18 items-center py-2 text-muted">Open a good shot in the Journal and tap “Save as recipe”. Then one tap here sets up the same shot again.</p>
            )}
          </Panel>
        </section>
      </div>
      <Confirm
        open={!!removing}
        title="Remove this recipe?"
        body={`“${removing?.name ?? ''}” goes, but the shots you logged with it stay.`}
        action="Remove recipe"
        onClose={() => setRemoving(undefined)}
        onConfirm={async () => {
          if (removing) await save('recipes', removing.id, null)
          setRemoving(undefined)
        }}
      />
    </Page>
  )
}

function EntityForm<S extends z.ZodType>({
  title,
  schema,
  fix,
  later = [],
  step,
  value,
  onSave,
  onDelete,
  deleteNote,
  children,
}: {
  title: string
  fix: Record<string, string>
  later?: string[]
  step?: number
  schema: S
  value: unknown
  onSave: (data: z.infer<S>) => Promise<void>
  onDelete?: () => Promise<void>
  deleteNote: string
  children: (errors: Record<string, string>) => ReactNode
}) {
  const [tried, setTried] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const parsed = schema.safeParse(value)
  // Show errors only after the first try at saving.
  const errors =
    tried && !parsed.success
      ? Object.fromEntries(parsed.error.issues.flatMap(({ path: [k], message }) => (later.includes(String(k)) ? [] : [[String(k), fix[String(k)] ?? message]])))
      : {}
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (parsed.success) return onSave(parsed.data)
    setTried(true)
    showProblems(form.current)
  }
  return (
    <Page
      title={title}
      back="/bench"
      step={step}
      aside={
        onDelete ? (
          <Button variant="quiet" className="-mr-2 text-danger" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        ) : null
      }
    >
      <form ref={form} noValidate onSubmit={submit} className="flex w-full flex-1 flex-col max-w-2xl space-y-6">
        <Problems errors={errors} />
        {children(errors)}
        <ActionBar>
          <Button type="submit" className="min-h-14 w-full text-xl">
            {step ? 'Save and continue' : 'Save'}
          </Button>
        </ActionBar>
      </form>
      <Confirm
        open={confirming}
        title={`Delete ${title.toLowerCase().replace('edit', 'this').replace('this beans', 'these beans')}?`}
        body={deleteNote}
        action="Delete"
        onClose={() => setConfirming(false)}
        onConfirm={() => onDelete?.()}
      />
    </Page>
  )
}

const meta = (existing?: { id: string; version: number; createdAt: string }) => {
  const at = new Date().toISOString()
  return { id: existing?.id ?? newId(), version: existing?.version ?? 0, createdAt: existing?.createdAt ?? at, updatedAt: at }
}

export function BeanForm() {
  const { id } = useParams()
  const beans = useBeans()
  const setups = useSetups()
  const shots = useShots()
  if (!beans || !setups || !shots) return <Loading />
  const existing = beans.find((b) => b.id === id)
  return <BeanFields key={id} existing={existing} firstRun={!shots.length} hasSetup={setups.length > 0} past={pastCoffees(beans, shots)} />
}
const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toLocaleDateString('sv') // Swedish dates are already yyyy-mm-dd
}
const BLANK = { name: '', roaster: '', origin: '', process: '', tastingNotes: '' }

function BeanFields({ existing, firstRun, hasSetup, past }: { existing?: Bean; firstRun: boolean; hasSetup: boolean; past: Coffee[] }) {
  const { save } = useApp()
  const navigate = useNavigate()
  const back = useBack('/bench')
  const coffees = useCoffees()
  const [how, setHow] = useState<'list' | 'typed' | undefined>(existing && 'typed')
  const [f, setF] = useState<Record<keyof typeof BLANK | 'roastDate', string> & Pick<Bean, 'roastLevel'>>({ ...BLANK, roastDate: '', ...existing })
  const on = (k: keyof typeof BLANK | 'roastDate') => ({
    name: k,
    value: f[k],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
    className: inputClass,
  })
  if (!coffees) return <Loading />
  const roasters = [...new Set([...past, ...coffees].map((c) => c.roaster))]
  return (
    <EntityForm
      title={existing ? 'Edit beans' : 'Add beans'}
      schema={beanInput}
      step={!existing && firstRun ? 1 : undefined}
      later={how ? [] : ['roaster', 'roastDate']}
      fix={{
        name: how ? 'Enter the name on the bag, like Red Brick' : 'Tap your coffee, or type the name on the bag',
        roaster: 'Enter who roasted it, like Square Mile',
        roastDate: 'Pick the roast date printed on the bag',
      }}
      value={{ ...f, origin: f.origin || undefined, process: f.process || undefined, tastingNotes: f.tastingNotes || undefined }}
      deleteNote="Shots you already logged keep the bag’s name and roast date."
      onDelete={
        existing &&
        (async () => {
          await save('beans', existing.id, null)
          back()
        })
      }
      onSave={async (data) => {
        const m = meta(existing) // once, or it would make a second id
        await save('beans', m.id, { ...data, ...m })
        if (existing) back()
        else navigate(hasSetup ? `/log?bean=${m.id}` : '/setups/new', { replace: true })
      }}
    >
      {(errors) => {
        const basics = (
          <>
            <Field label="Name" error={errors.name}>
              {(p) => <input {...p} {...on('name')} maxLength={80} autoComplete="off" />}
            </Field>
            <Field label="Roaster" error={errors.roaster}>
              {(p) => (
                <>
                  <input {...p} {...on('roaster')} maxLength={80} autoComplete="off" list="roasters" />
                  <datalist id="roasters">
                    {roasters.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
          </>
        )
        return (
          <>
            {existing ? null : (
              <CoffeePicker
                chosen={how && f}
                past={past}
                coffees={coffees}
                error={how ? undefined : errors.name}
                onPick={(c, from) => {
                  setHow(from)
                  setF({ ...BLANK, roastLevel: undefined, ...c, roastDate: f.roastDate })
                }}
              />
            )}
            {how === 'typed' ? basics : null}
            {how ? (
              <>
                <div className="space-y-3">
                  <Choice
                    legend="When was it roasted?"
                    value={f.roastDate}
                    onChange={(v) => setF({ ...f, roastDate: v ?? '' })}
                    options={[
                      [daysAgo(0), 'Today'],
                      [daysAgo(3), '3 days ago'],
                      [daysAgo(7), '1 week ago'],
                      [daysAgo(14), '2 weeks ago'],
                    ]}
                  />
                  <Field label="Roast date" error={errors.roastDate}>
                    {(p) => <input {...p} {...on('roastDate')} type="date" max={daysAgo(0)} />}
                  </Field>
                </div>
                <details className="group rounded-2xl bg-panel p-5 shadow-panel" open={!!existing || undefined}>
                  <summary className="flex min-h-11 items-center justify-between gap-3 text-xl font-semibold">
                    More about it
                    <Icon name="down" className="size-5 text-accent transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-5 pt-4">
                    {how === 'list' ? basics : null}
                    <Field label="Origin" optional error={errors.origin}>
                      {(p) => <input {...p} {...on('origin')} maxLength={80} autoComplete="off" />}
                    </Field>
                    <Field label="Process" optional hint="Like washed or natural" error={errors.process}>
                      {(p) => <input {...p} {...on('process')} maxLength={80} autoComplete="off" />}
                    </Field>
                    <Field label="Tasting notes on the bag" optional error={errors.tastingNotes}>
                      {(p) => <input {...p} {...on('tastingNotes')} maxLength={200} autoComplete="off" />}
                    </Field>
                    <Choice
                      legend="Roast level"
                      optional
                      value={f.roastLevel}
                      onChange={(v) => setF({ ...f, roastLevel: v })}
                      options={
                        [
                          ['light', 'Light'],
                          ['medium', 'Medium'],
                          ['dark', 'Dark'],
                        ] as const
                      }
                    />
                  </div>
                </details>
              </>
            ) : null}
          </>
        )
      }}
    </EntityForm>
  )
}

const about = (c: Partial<Coffee>) => [c.origin === 'Blend' ? 'blend' : c.origin, c.roastLevel && `${c.roastLevel} roast`].filter(Boolean).join(', ')

function CoffeeRow({ coffee: c, roaster, onPick }: { coffee: Coffee; roaster?: boolean; onPick: () => void }) {
  return (
    <li className="border-b border-line last:border-0">
      <button type="button" onClick={onPick} className="group flex min-h-16 w-full items-center gap-3 py-2.5 text-left">
        <BagPhoto coffee={c} className="w-16" />
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight font-semibold group-hover:text-accent">{c.name}</span>
          <span className="block text-muted">{[roaster && c.roaster, about(c)].filter(Boolean).join(', ')}</span>
          {c.tastingNotes ? <span className="block text-sm text-muted">{c.tastingNotes}</span> : null}
        </span>
        <Icon name="plus" className="size-5 text-accent" />
      </button>
    </li>
  )
}

function usePicker<A extends unknown[]>(chosen: boolean, onPick: (...choice: A) => void) {
  const [changing, setChanging] = useState(false)
  const [query, setQuery] = useState('')
  const change = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const moved = useRef(false)
  const open = !chosen || changing
  // That control is gone now, so move focus to the new one.
  useEffect(() => {
    if (moved.current) (open ? search : change).current?.focus()
    moved.current = false
  }, [open])
  const reopen = () => {
    moved.current = true
    setChanging(true)
  }
  const pick = (...choice: A) => {
    moved.current = true
    onPick(...choice)
    setChanging(false)
    setQuery('')
  }
  return { open, change, search, query, setQuery, reopen, pick }
}

function SearchBox({
  id,
  what,
  picker: { search, query, setQuery },
  error,
  onEnter,
  className,
}: {
  id: string
  what: 'coffee' | 'machine' | 'grinder'
  picker: Pick<ReturnType<typeof usePicker>, 'search' | 'query' | 'setQuery'>
  error?: string
  onEnter: () => void
  className?: string
}) {
  return (
    <div className={cn('relative', className)}>
      <label htmlFor={`${id}-s`} className="mb-1.5 block font-medium">
        Search {what}s, or type yours
      </label>
      <Icon name="search" className="pointer-events-none absolute bottom-3 left-3 text-muted" />
      <input
        ref={search}
        id={`${id}-s`}
        type="search"
        name={`${what}-search`}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-e` : undefined}
        autoComplete="off"
        maxLength={80}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault() // Enter picks, it shouldn't submit
          onEnter()
        }}
        className={cn(inputClass, 'pl-11')}
      />
    </div>
  )
}

function CoffeePicker({
  chosen,
  past,
  coffees,
  onPick,
  error,
}: {
  chosen?: Partial<Coffee>
  past: Coffee[]
  coffees: Coffee[]
  onPick: (c: Partial<Coffee>, from: 'list' | 'typed') => void
  error?: string
}) {
  const id = useId()
  const picker = usePicker(!!chosen, onPick)
  const { open, change, query, reopen, pick } = picker

  if (!open)
    return (
      <Panel aria-labelledby={id} className="flex items-center gap-4">
        <BagPhoto coffee={{ name: chosen?.name ?? '', roaster: chosen?.roaster ?? '' }} className="w-28 sm:w-36" />
        <div className="min-w-0">
          <h2 id={id} className="text-2xl break-words">
            {chosen?.name || 'Your coffee'}
          </h2>
          <p className="text-muted">{[chosen?.roaster, about(chosen ?? {})].filter(Boolean).join(', ')}</p>
          {chosen?.tastingNotes ? <p className="text-muted">{chosen.tastingNotes}</p> : null}
          <Button ref={change} variant="quiet" className="-mb-2 -ml-2" onClick={reopen}>
            Change<span className="sr-only"> coffee</span>
          </Button>
        </div>
      </Panel>
    )

  const typed = query.trim()
  const words = (c: Coffee) => `${c.name} ${c.roaster} ${c.origin ?? ''} ${c.tastingNotes ?? ''}`
  const mine = find(past, query, words)
  const had = new Set(past.map((c) => `${c.roaster}|${c.name}`))
  const shop = find(coffees, query, words)
  const found = [...mine, ...shop.filter((c) => !had.has(`${c.roaster}|${c.name}`))]
  return (
    <Panel aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-2xl">
        Which coffee is it?
      </h2>
      <SearchBox
        id={id}
        what="coffee"
        picker={picker}
        error={error}
        onEnter={() => {
          if (found.length === 1 && found[0]) pick(found[0], 'list')
          else if (!found.length && typed) pick({ name: typed }, 'typed')
        }}
      />
      {error ? (
        <p id={`${id}-e`} className="font-medium text-danger">
          {error}
        </p>
      ) : null}
      {typed ? (
        <>
          <ul>
            {found.map((c) => (
              <CoffeeRow key={`${c.roaster}|${c.name}`} coffee={c} roaster onPick={() => pick(c, 'list')} />
            ))}
          </ul>
          <div>
            <p className="mb-2 text-muted">{found.length ? 'Not one of these?' : 'Not in the list. Add it yourself and it’ll be one tap next time.'}</p>
            <Button variant="secondary" className="max-w-full" onClick={() => pick({ name: typed }, 'typed')}>
              <Icon name="plus" className="size-5" />
              <span className="min-w-0 break-words">Use “{typed}”</span>
            </Button>
          </div>
        </>
      ) : (
        <>
          {past.length ? (
            <div>
              <h3 className="text-lg">Coffees you’ve had</h3>
              <ul>
                {past.map((c) => (
                  <CoffeeRow key={`${c.roaster}|${c.name}`} coffee={c} roaster onPick={() => pick(c, 'list')} />
                ))}
              </ul>
            </div>
          ) : null}
          {coffees.length ? (
            <div>
              <h3 className="text-lg">By roaster</h3>
              {[...Map.groupBy(coffees, (c) => c.roaster)].map(([roaster, list]) => (
                <details key={roaster} className="group/r border-b border-line last:border-0">
                  <summary className="flex min-h-14 items-center justify-between gap-3 text-lg font-semibold">
                    {roaster}
                    <span className="flex items-center gap-2 text-base font-normal text-muted">
                      {list.length} {list.length === 1 ? 'coffee' : 'coffees'}
                      <Icon name="down" className="size-5 text-accent transition-transform group-open/r:rotate-180" />
                    </span>
                  </summary>
                  <ul className="border-t border-line pl-4">
                    {list.map((c) => (
                      <CoffeeRow key={c.name} coffee={c} onPick={() => pick(c, 'list')} />
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          ) : null}
        </>
      )}
    </Panel>
  )
}

function GearPicker({
  kind,
  title,
  list,
  value,
  onPick,
  error,
}: {
  kind: 'machine' | 'grinder'
  title: string
  list: Gear[]
  value: string
  onPick: (name: string) => void
  error?: string
}) {
  const id = useId()
  const picker = usePicker(!!value, onPick)
  const { open, change, query, reopen, pick } = picker

  if (!open)
    return (
      <Panel aria-labelledby={id} className="flex items-center gap-4 p-4">
        <GearPhoto key={value} name={value} kind={kind} className="w-28 shrink-0 sm:w-36" />
        <div className="min-w-0 flex-1">
          <h2 id={id} className="font-medium text-muted">
            {title}
          </h2>
          <p className="text-2xl leading-tight font-bold break-words">{value}</p>
          <Button ref={change} variant="quiet" className="-ml-2" onClick={reopen}>
            Change<span className="sr-only"> {kind}</span>
          </Button>
        </div>
      </Panel>
    )

  const found = find(list, query, (g) => g.name)
  const typed = query.trim()
  return (
    <Panel aria-labelledby={id} className="px-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-2xl">
          {title}
        </h2>
        <SearchBox
          id={id}
          what={kind}
          picker={picker}
          error={error}
          onEnter={() => {
            const only = found.length === 1 ? found[0]?.name : found.length ? undefined : typed
            if (only) pick(only)
          }}
          className="w-full sm:w-72"
        />
      </div>
      {error ? (
        <p id={`${id}-e`} className="mb-3 font-medium text-danger">
          {error}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {found.map((g) => (
          <li key={g.name}>
            <button
              type="button"
              aria-pressed={photoOf(g.name) === photoOf(value) && findGear(value)?.name === g.name}
              onClick={() => pick(g.name)}
              className="group relative flex size-full flex-col items-center gap-2 rounded-xl p-3 ring-1 ring-line ring-inset hover:ring-2 hover:ring-plum aria-pressed:ring-3 aria-pressed:ring-plum"
            >
              <GearPhoto name={g.name} kind={kind} className="w-full max-w-36" />
              <span className="text-center leading-tight font-semibold">{g.name}</span>
              <span className="hidden group-aria-pressed:block">
                <Tick />
              </span>
            </button>
          </li>
        ))}
        {typed && !found.some((g) => g.name.toLowerCase() === typed.toLowerCase()) ? (
          <li>
            <button type="button" onClick={() => pick(typed)} className="flex size-full min-h-32 flex-col items-center justify-center gap-2 rounded-xl bg-ground p-3 hover:bg-line">
              <Icon name="plus" className="size-8" />
              <span className="max-w-full text-center leading-tight font-semibold break-words">Use “{typed}”</span>
            </button>
          </li>
        ) : null}
      </ul>
      {typed ? null : <p className="mt-4 text-muted">Yours isn’t here? Type its name in the search box.</p>}
    </Panel>
  )
}

export function SetupForm() {
  const { id } = useParams()
  const setups = useSetups()
  const beans = useBeans()
  const shots = useShots()
  if (!setups || !beans || !shots) return <Loading />
  return <SetupFields key={id} existing={setups.find((s) => s.id === id)} firstRun={!shots.length} hasBeans={beans.length > 0} />
}
function SetupFields({ existing, firstRun, hasBeans }: { existing?: Setup; firstRun: boolean; hasBeans: boolean }) {
  const { save } = useApp()
  const navigate = useNavigate()
  const back = useBack('/bench')
  const [f, setF] = useState({
    machine: existing?.machine ?? '',
    grinder: existing?.grinder ?? '',
    grindKind: existing?.grindKind,
    finer: existing?.finer,
    finerHint: existing?.finerHint ?? '',
    dosing: existing && dosingOf(existing),
  })
  const pickGrinder = (name: string, prev = f) => {
    const g = findGear(name)
    const dial = g?.dial
    return { ...prev, grinder: name, dosing: g?.dosing, grindKind: dial?.grindKind, finer: dial?.finer, finerHint: dial?.finerHint ?? '' }
  }
  const pickMachine = (name: string) => {
    const builtIn = findGear(name)?.builtIn
    const next = { ...f, machine: name }
    setF(builtIn && !f.grinder ? pickGrinder(builtIn, next) : next)
  }
  const known = findGear(f.grinder)?.dial
  const value = {
    machine: f.machine,
    grinder: f.grinder,
    grindKind: f.grindKind,
    finer: f.grindKind === 'number' ? f.finer : undefined,
    finerHint: f.grindKind === 'label' ? f.finerHint || undefined : undefined,
    dosing: f.dosing,
  }
  return (
    <EntityForm
      title={existing ? 'Edit kit' : 'What do you brew with?'}
      schema={setupInput}
      later={f.machine ? (f.grinder ? [] : ['grindKind']) : ['grinder', 'grindKind']}
      step={!existing && firstRun ? 2 : undefined}
      fix={{
        machine: 'Tap your machine, or type its name in the search box',
        grinder: 'Tap your grinder, or type its name in the search box',
        grindKind: 'Look at your grinder’s dial and pick what’s printed on it',
        finer: 'Pick the direction that makes the coffee finer',
        finerHint: 'Say which way is finer, like “towards A”',
      }}
      value={value}
      deleteNote="Shots you already logged keep its details."
      onDelete={
        existing &&
        (async () => {
          await save('setups', existing.id, null)
          back()
        })
      }
      onSave={async (data) => {
        const m = meta(existing)
        await save('setups', m.id, { ...data, ...m })
        if (existing || !firstRun) back()
        else navigate(hasBeans ? '/log' : '/', { replace: true })
      }}
    >
      {(errors) => (
        <>
          <GearPicker kind="machine" title="Machine" list={MACHINES} value={f.machine} onPick={pickMachine} error={errors.machine} />
          {f.machine ? <GearPicker kind="grinder" title="Grinder" list={GRINDERS} value={f.grinder} onPick={(name) => setF(pickGrinder(name))} error={errors.grinder} /> : null}
          {f.grinder ? (
            <details key={f.grinder} className="group rounded-2xl bg-panel p-5 shadow-panel" open={!known || undefined}>
              <summary className="flex min-h-11 items-center justify-between gap-3">
                <span>
                  <span className="block text-2xl font-bold">Settings</span>
                  <span className="block text-muted">{f.finer || f.finerHint ? dialText(f) : 'Which way does it go finer?'}</span>
                  {f.dosing ? <span className="block text-muted">{DOSING[f.dosing]}</span> : null}
                </span>
                <span className="flex items-center gap-1 font-medium text-accent">
                  Change
                  <Icon name="down" className="size-4 transition-transform group-open:rotate-180" />
                </span>
              </summary>
              <div className="mt-4 space-y-5">
                <Choice
                  legend="What’s on the dial?"
                  error={errors.grindKind}
                  value={f.grindKind}
                  onChange={(v) => setF({ ...f, grindKind: v })}
                  options={
                    [
                      ['number', 'Numbers'],
                      ['label', 'Letters or words'],
                    ] as const
                  }
                />
                {f.grindKind === 'number' ? (
                  <Choice
                    legend="Which numbers are finer?"
                    error={errors.finer}
                    value={f.finer}
                    onChange={(v) => setF({ ...f, finer: v })}
                    options={
                      [
                        ['lower', 'Lower'],
                        ['higher', 'Higher'],
                      ] as const
                    }
                  />
                ) : null}
                {f.grindKind === 'label' ? (
                  <Field label="Finer is…" error={errors.finerHint} hint="For example: towards A">
                    {(p) => (
                      <input
                        {...p}
                        name="finerHint"
                        value={f.finerHint}
                        onChange={(e) => setF({ ...f, finerHint: e.target.value })}
                        className={inputClass}
                        maxLength={80}
                        autoComplete="off"
                      />
                    )}
                  </Field>
                ) : null}
                <Choice
                  legend="How do you measure a dose?"
                  optional
                  value={f.dosing}
                  onChange={(v) => setF({ ...f, dosing: v })}
                  options={Object.entries(DOSING) as [keyof typeof DOSING, string][]}
                />
              </div>
            </details>
          ) : null}
        </>
      )}
    </EntityForm>
  )
}
