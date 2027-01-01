import { type Bean, baselinePredict, predictInput, type Recipe, type Setup, type Shot, shotInput, snapshot, TASTES, targetYield, topUp } from '@dialed/core'
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { BagAndKit, DoseBar, FIX, num, prefill, Stepper, str, TwoThingsFirst } from '../components/brewing'
import {
  ActionBar,
  Button,
  Choice,
  Derived,
  Field,
  GearPhoto,
  Icon,
  inputClass,
  LinkButton,
  Loading,
  Page,
  Panel,
  Problems,
  SpeedGauge,
  saveProblem,
  showProblems,
  TASTE_BG,
  tasteWord,
  useBack,
  Why,
} from '../components/ui'
import { useApp, useBeans, useRecipes, useSetups, useShots } from '../lib/app'
import { dosingOf, startFor, stepOf } from '../lib/gear'
import { api, newId } from '../lib/store'

type Form = {
  brewedAt: string
  beanId: string
  setupId: string
  grind: string
  grindS: string
  doseG: string
  targetG: string
  targetS: string
  yieldG: string
  seconds: string
  tempC: string
  preinfusionS: string
  tdsPct: string
  notes: string
  drinkStyle: string
  drinkNotes: string
  rating?: number
  taste?: (typeof TASTES)[number]
  repeatOf?: string
}
type Draft = Form & { from?: string; dated?: boolean }
const DRAFT = 'draft:shot'
const LIKE = { sour: 'lemony', balanced: 'neither', bitter: 'burnt' }
const DRINKS = ['Espresso', 'Flat white', 'Latte', 'Iced latte', 'Cappuccino', 'Cortado', 'Americano']
const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const text = (s: string) => s.trim() || undefined

function toInput(f: Form) {
  const target = num(f.targetG)
  return {
    brewedAt: f.brewedAt ? new Date(f.brewedAt).toISOString() : '',
    beanId: f.beanId,
    setupId: f.setupId,
    repeatOf: f.repeatOf,
    plan: target === undefined ? undefined : { grind: f.grind, doseG: num(f.doseG), yieldG: target, seconds: num(f.targetS) },
    grind: f.grind,
    grindS: num(f.grindS),
    doseG: num(f.doseG),
    yieldG: num(f.yieldG),
    seconds: num(f.seconds),
    tempC: num(f.tempC),
    preinfusionS: num(f.preinfusionS),
    tdsPct: num(f.tdsPct),
    notes: text(f.notes),
    rating: f.rating,
    taste: f.taste,
    drinkStyle: text(f.drinkStyle),
    drinkNotes: text(f.drinkNotes),
  }
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

// Uses the personal model if there is one, otherwise the median.
function Expected({ f, shots }: { f: Form; shots: Shot[] }) {
  const q = predictInput.safeParse({ beanId: f.beanId, setupId: f.setupId, grind: f.grind.trim(), doseG: num(f.doseG), yieldG: num(f.targetG) ?? num(f.yieldG) })
  const key = useDebounced(q.success ? JSON.stringify(q.data) : '', 400)
  const remote = useQuery({
    queryKey: ['predict', key],
    queryFn: () => api<{ source: string; seconds?: number; n: number; maeS?: number }>('POST', '/predict', JSON.parse(key)),
    enabled: !!key,
    retry: false,
    staleTime: 60_000,
  }).data
  if (!q.success) return null
  const local = baselinePredict(shots, q.data)
  const r = remote && key === JSON.stringify(q.data) ? remote : { source: local.seconds === undefined ? 'insufficient_history' : 'baseline', ...local, maeS: undefined }
  return (
    <p aria-live="polite" className="empty:hidden">
      {r.source === 'insufficient_history' ? null : (
        <>
          Expect about <span className="num text-xl">{r.seconds} s</span>
          <span className="text-muted">{r.source === 'model' ? `, give or take ${r.maeS} s (learned from ${r.n} shots)` : `, going by ${r.n} similar shots`}</span>
        </>
      )}
    </p>
  )
}

function Reveal({ when, children }: { when: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [asked] = useState(when)
  useEffect(() => {
    if (asked) box.current?.scrollIntoView({ block: 'nearest' })
  }, [asked])
  return <div ref={box}>{children}</div>
}

function ShotForm({
  guided,
  initial,
  existing,
  beans,
  setups,
  shots,
  isDraft,
}: {
  guided: boolean
  initial: Draft
  existing?: Shot
  beans: Bean[]
  setups: Setup[]
  shots: Shot[]
  isDraft: boolean
}) {
  const { db, save } = useApp()
  const navigate = useNavigate()
  const back = useBack(existing ? `/shots/${existing.id}` : '/')
  const { search } = useLocation()
  const [start] = useState(initial) // a sync changes `initial`, but the form keeps its own
  const [f, setF] = useState<Draft>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const [wasDraft] = useState(isDraft)
  const [startOpen] = useState(() => !!(existing || initial.notes || initial.drinkNotes))
  const set =
    <K extends keyof Form>(k: K) =>
    (v: Form[K]) => {
      setF((p) => ({ ...p, [k]: v }))
      setErrors(({ [k]: _fixed, ...rest }) => rest)
    }
  const input = (k: keyof Form) => ({
    name: k,
    value: (f[k] ?? '') as string,
    onChange: (e: { target: { value: string } }) => set(k)(e.target.value as never),
    className: inputClass,
  })
  const decimal = { inputMode: 'decimal', autoComplete: 'off', enterKeyHint: 'next' } as const

  // Keep a half-finished shot through a reload.
  const debounced = useDebounced(f, 500)
  useEffect(() => {
    if (existing || debounced === start) return // nothing typed yet, so keep the earlier draft
    void db.kv.put({ key: DRAFT, value: { ...debounced, from: search, dated: start.dated || debounced.brewedAt !== start.brewedAt } })
  }, [debounced, existing, start, search, db])

  const setup = setups.find((s) => s.id === f.setupId)
  const bean = beans.find((b) => b.id === f.beanId)
  const timed = !!setup && dosingOf(setup) === 'time'
  const fresh = guided && bean && setup && !shots.some((s) => s.beanId === bean.id && s.setupId === setup.id)

  // Refill suggestions for the new bag or grinder, but never typed values.
  const filled = useRef<Partial<Form>>(guided && !isDraft ? initial : {})
  function change(k: 'beanId' | 'setupId', v: string) {
    set(k)(v)
    const b = beans.find((x) => x.id === (k === 'beanId' ? v : f.beanId))
    const s = setups.find((x) => x.id === (k === 'setupId' ? v : f.setupId))
    if (!b || !s) return
    const next = prefill(b, s, shots)
    const mine = (x: string) => f[x as keyof Form] !== filled.current[x as keyof Form]
    const kitOnly = (x: string) => k === 'setupId' && (x === 'grind' || x === 'grindS')
    const refill = Object.fromEntries(Object.entries(next).filter(([x]) => kitOnly(x) || !mine(x)))
    setF((p) => ({ ...p, ...refill }))
    filled.current = { ...filled.current, ...next }
  }

  const [weighed, setWeighed] = useState('')
  const got = num(weighed)
  const want = num(f.doseG)
  const ran = num(f.grindS)
  const fix = timed && got && want && ran && got > 1 ? topUp(ran, got, want) : undefined
  const applyFix = () => {
    set('grindS')(str(fix?.totalS))
    setWeighed('')
    form.current?.querySelector<HTMLInputElement>('[name=weighed]')?.focus()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    // Use a typed weight even if it wasn't confirmed.
    const parsed = shotInput.safeParse(toInput(fix ? { ...f, grindS: str(fix.totalS) } : f))
    if (!parsed.success || !bean || !setup) {
      const next: Record<string, string> = {}
      for (const i of parsed.error?.issues ?? []) {
        const k = i.path[0] === 'plan' ? (i.path[1] === 'seconds' ? 'targetS' : 'targetG') : String(i.path[0])
        next[k] ??= FIX[k] ?? i.message
      }
      // The bag or grinder may have been deleted since.
      if (!bean) next.beanId = 'Pick the bag you used'
      if (!setup) next.setupId = 'Pick the grinder and machine you used'
      setErrors(next)
      showProblems(form.current)
      return
    }
    if (saving) return // a double tap must not save twice
    setSaving(true)
    const id = existing?.id ?? newId()
    const at = new Date().toISOString()
    const keep = existing && existing.beanId === parsed.data.beanId && existing.setupId === parsed.data.setupId
    const snap = keep ? { bean: existing.bean, setup: existing.setup } : snapshot(bean, setup)
    try {
      await save('shots', id, { ...parsed.data, ...snap, id, version: existing?.version ?? 0, createdAt: existing?.createdAt ?? at, updatedAt: at })
    } catch (e) {
      setSaving(false)
      setErrors({ save: saveProblem(e) })
      window.scrollTo(0, 0)
      return
    }
    await db.kv.delete(DRAFT)
    // Back should skip the form.
    if (existing) back()
    else navigate(`/shots/${id}`, { replace: true, state: { saved: true } })
  }

  const last = shots[0]
  const parsed = shotInput.safeParse(toInput(f))
  const first = fresh ? startFor(bean, setup, shots) : undefined
  const aim = num(f.targetG)
  const stepper = (k: 'grind' | 'grindS' | 'doseG' | 'yieldG' | 'seconds') => ({ name: k, value: f[k], onChange: set(k), error: errors[k] })
  return (
    <form ref={form} noValidate onSubmit={submit} className="flex w-full flex-1 flex-col max-w-2xl space-y-6">
      {wasDraft ? (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-plum-pale px-4 py-1.5 font-medium">
          Picked up where you left off.
          <Button
            variant="quiet"
            onClick={async () => {
              await db.kv.delete(DRAFT)
              location.reload()
            }}
          >
            Start over
          </Button>
        </p>
      ) : null}
      <Problems errors={errors} />

      <BagAndKit bean={bean} setup={setup} beans={beans} setups={setups} ids={f} errors={errors} onChange={change} note={setup?.grinder ?? 'Pick your kit'} />

      <Panel aria-labelledby="grind-h" className="space-y-4 px-4">
        <h2 id="grind-h" className="flex items-center gap-1 text-2xl">
          {setup ? <GearPhoto name={setup.grinder} kind="grinder" className="-ml-2 size-20 shrink-0" /> : null}
          Grind it
        </h2>
        {first && !first.grind ? <p className="text-lg">Start fine, like table salt.</p> : null}
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8">
          <Stepper
            {...stepper('grind')}
            label="Grind"
            text={setup?.grindKind === 'label'}
            step={setup?.grindKind === 'label' ? undefined : stepOf(setup?.grinder ?? '', f.grind)}
            start={num(last?.grind ?? '') || 10}
            unit={setup ? (setup.grindKind === 'number' ? `${setup.finer} is finer` : `finer: ${setup.finerHint}`) : undefined}
          />
          {timed ? <Stepper {...stepper('grindS')} label="Grind time" unit="seconds" step={0.2} start={10} /> : null}
          <Stepper {...stepper('doseG')} label="Coffee in" unit="grams" step={0.1} start={last?.doseG ?? 18} />
          {timed ? (
            <>
              <Stepper name="weighed" label="It weighed" unit="on the scale" value={weighed} onChange={setWeighed} />
              {want ? <DoseBar got={fix && got} want={want} fix={fix} onDone={applyFix} /> : null}
            </>
          ) : null}
        </div>
        {first?.why ? (
          <Why label={first.grind ? `Why ${first.grind}?` : 'Why?'} className="-my-2 text-muted">
            {first.why}
          </Why>
        ) : null}
      </Panel>

      <Panel aria-labelledby="brew-h" className="flex flex-col gap-4 px-4">
        <div className="flex items-center gap-1">
          {setup ? <GearPhoto name={setup.machine} kind="machine" className="-ml-2 size-20 shrink-0" /> : null}
          <div>
            <h2 id="brew-h" className="text-2xl">
              Brew it
            </h2>
            <p className="text-muted">{aim ? `Stop at ${aim} g, in 25–30 s` : 'Aim for 25–30 s'}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8">
          <Stepper {...stepper('yieldG')} label="Coffee out" unit="grams" step={0.5} start={num(f.targetG) || last?.yieldG || 36} />
          <Stepper {...stepper('seconds')} label="Brew time" unit="seconds from start" step={1} start={num(f.targetS) || last?.seconds || 28} />
        </div>
        {parsed.success ? (
          <Reveal when={f !== start}>
            <SpeedGauge shot={parsed.data} className="mx-auto pt-2" />
          </Reveal>
        ) : (
          <Expected f={f} shots={shots} />
        )}
      </Panel>

      <details className="group rounded-2xl bg-panel shadow-panel" open={startOpen || undefined}>
        <summary className="flex min-h-16 items-center justify-between rounded-2xl px-4 text-xl font-semibold">
          Notes and extras
          <Icon name="down" className="size-5 text-accent transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-5 px-4 pt-1 pb-5">
          <Field label="Tasting notes" optional error={errors.notes}>
            {(p) => <textarea {...p} {...input('notes')} rows={2} maxLength={1000} className={`${inputClass} h-auto py-2`} />}
          </Field>
          <Choice
            legend="How did it taste?"
            grow
            value={f.taste}
            onChange={set('taste')}
            optional
            tint={TASTE_BG}
            options={TASTES.map((t) => [t, tasteWord(t), LIKE[t]] as const)}
          />
          <Choice legend="How much did you like it?" grow value={f.rating} optional onChange={set('rating')} options={[1, 2, 3, 4, 5].map((n) => [n, String(n)] as const)} />
          <Choice
            legend="What did you make?"
            optional
            value={DRINKS.includes(f.drinkStyle) ? f.drinkStyle : undefined}
            onChange={(v) => set('drinkStyle')(v ?? '')}
            options={DRINKS.map((d) => [d, d] as const)}
          />
          <Field label="Some other drink" optional error={errors.drinkStyle}>
            {(p) => <input {...p} {...input('drinkStyle')} maxLength={40} value={DRINKS.includes(f.drinkStyle) ? '' : f.drinkStyle} autoComplete="off" />}
          </Field>
          <Field label="How was it in the drink?" optional error={errors.drinkNotes}>
            {(p) => <textarea {...p} {...input('drinkNotes')} rows={2} maxLength={500} className={`${inputClass} h-auto py-2`} />}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Aimed for" unit="g out" optional error={errors.targetG}>
              {(p) => <input {...p} {...input('targetG')} {...decimal} />}
            </Field>
            <Field label="Aimed for" unit="s" optional error={errors.targetS}>
              {(p) => <input {...p} {...input('targetS')} {...decimal} />}
            </Field>
            <Field label="Temperature" unit="°C" optional error={errors.tempC}>
              {(p) => <input {...p} {...input('tempC')} {...decimal} />}
            </Field>
            <Field label="Pre-infusion" unit="s" optional error={errors.preinfusionS}>
              {(p) => <input {...p} {...input('preinfusionS')} {...decimal} />}
            </Field>
          </div>
          <Field label="TDS" unit="%" optional error={errors.tdsPct} hint="If you own a refractometer. This is what extraction is worked out from.">
            {(p) => <input {...p} {...input('tdsPct')} {...decimal} />}
          </Field>
          {num(f.doseG) && num(f.yieldG) ? (
            <Derived doseG={num(f.doseG) as number} yieldG={num(f.yieldG) as number} seconds={num(f.seconds) ?? Number.NaN} tdsPct={num(f.tdsPct)} />
          ) : null}
          <Field label="When" error={errors.brewedAt}>
            {(p) => <input {...p} {...input('brewedAt')} type="datetime-local" />}
          </Field>
        </div>
      </details>

      <ActionBar>
        <Button type="submit" className="min-h-14 w-full text-xl" disabled={saving}>
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Save shot'}
        </Button>
      </ActionBar>
    </form>
  )
}

export function LogShot() {
  const { db } = useApp()
  const { id } = useParams()
  const [params] = useSearchParams()
  const { search } = useLocation()
  const beans = useBeans()
  const setups = useSetups()
  const shots = useShots()
  const recipes = useRecipes()
  const draft = useQuery({
    queryKey: ['draft', params.toString()],
    queryFn: async () => ((await db.kv.get(DRAFT))?.value as Draft | undefined) ?? null,
    networkMode: 'always',
    gcTime: 0,
  })
  if (!beans || !setups || !shots || !recipes || draft.isPending) return <Loading />

  const existing = id ? shots.find((s) => s.id === id) : undefined
  const title = existing ? 'Edit shot' : 'Log shot'
  if (id && !existing)
    return (
      <Page title="Can’t find that shot" lead="It may have been deleted.">
        <LinkButton to="/journal">Open the journal</LinkButton>
      </Page>
    )
  if (!beans.length || !setups.length)
    return (
      <Page title={title} back="/">
        <TwoThingsFirst beans={beans} setups={setups} />
      </Page>
    )

  const repeat = shots.find((s) => s.id === params.get('repeat'))
  const recipe: Recipe | undefined = recipes.find((r) => r.id === params.get('recipe'))
  const last = shots[0]
  const blank: Form = {
    brewedAt: toLocal(new Date()),
    beanId: beans.find((b) => b.id === params.get('bean'))?.id ?? (last?.beanId && beans.some((b) => b.id === last.beanId) ? last.beanId : beans[0]?.id) ?? '',
    setupId: (last?.setupId && setups.some((s) => s.id === last.setupId) ? last.setupId : setups[0]?.id) ?? '',
    grind: '',
    grindS: '',
    doseG: '',
    targetG: '',
    targetS: '',
    yieldG: '',
    seconds: '',
    tempC: '',
    preinfusionS: '',
    tdsPct: '',
    notes: '',
    drinkStyle: '',
    drinkNotes: '',
  }
  const prior = shots.find((s) => s.beanId === blank.beanId)
  const bean = beans.find((b) => b.id === blank.beanId)
  const kit = setups.find((s) => s.id === blank.setupId)
  if (bean && kit) Object.assign(blank, prefill(bean, kit, shots))
  const advised = prior?.setupId === blank.setupId ? blank.grind : undefined
  const saved = !existing && draft.data && (!search || search === draft.data.from) ? draft.data : undefined
  const initial: Draft = existing
    ? {
        ...blank,
        ...existing,
        brewedAt: toLocal(new Date(existing.brewedAt)),
        grindS: str(existing.grindS),
        doseG: str(existing.doseG),
        yieldG: str(existing.yieldG),
        seconds: str(existing.seconds),
        targetG: str(existing.plan?.yieldG),
        targetS: str(existing.plan?.seconds),
        tempC: str(existing.tempC),
        preinfusionS: str(existing.preinfusionS),
        tdsPct: str(existing.tdsPct),
        notes: existing.notes ?? '',
        drinkStyle: existing.drinkStyle ?? '',
        drinkNotes: existing.drinkNotes ?? '',
      }
    : saved
      ? { ...blank, ...saved, brewedAt: saved.dated ? saved.brewedAt : blank.brewedAt }
      : repeat
        ? {
            ...blank,
            beanId: repeat.beanId,
            setupId: repeat.setupId,
            grind: params.get('grind') ?? repeat.grind,
            grindS: str(repeat.grindS),
            doseG: str(repeat.doseG),
            targetG: str(targetYield(repeat)),
            targetS: str(repeat.seconds),
            tempC: str(repeat.tempC),
            preinfusionS: str(repeat.preinfusionS),
            drinkStyle: repeat.drinkStyle ?? '',
            repeatOf: repeat.id,
          }
        : recipe
          ? {
              ...blank,
              beanId: recipe.beanId ?? blank.beanId,
              setupId: recipe.setupId ?? blank.setupId,
              grind: recipe.grind,
              grindS: str(shots.find((s) => s.setupId === (recipe.setupId ?? blank.setupId) && s.grind === recipe.grind)?.grindS),
              doseG: str(recipe.doseG),
              targetG: str(recipe.yieldG),
              targetS: str(recipe.seconds),
              tempC: str(recipe.tempC),
            }
          : blank
  const lead = saved
    ? undefined
    : repeat
      ? `From your ${repeat.seconds} s shot at grind ${repeat.grind}.`
      : recipe
        ? `Using “${recipe.name}”.`
        : !existing && prior && advised && advised !== prior.grind
          ? `Set to ${advised}. Your last one was ${prior.grind}.`
          : undefined

  return (
    <Page title={title} lead={lead} back={id ? `/shots/${id}` : '/'} step={shots.length ? undefined : 3}>
      <ShotForm
        key={`${id}|${repeat?.id}|${recipe?.id}|${params.get('bean')}`}
        guided={!existing && !repeat && !recipe}
        initial={initial}
        existing={existing}
        beans={beans}
        setups={setups}
        shots={shots}
        isDraft={!!saved}
      />
    </Page>
  )
}
