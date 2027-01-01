import { type Bean, type Setup, type Shot, shotInput, snapshot, targetYield, topUp } from '@dialed/core'
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BagAndKit, DoseBar, FIX, num, prefill, Stepper, str, TwoThingsFirst } from '../components/brewing'
import { ActionBar, Button, GearPhoto, LinkButton, Loading, Page, Panel, Problems, saveProblem, showProblems, Why } from '../components/ui'
import { useApp, useBeans, useSetups, useShots } from '../lib/app'
import { dosingOf, startFor, stepOf } from '../lib/gear'
import { newId } from '../lib/store'

const DRAFT = 'draft:brew'
const STALE_MS = 2 * 3_600_000
const LONGEST_S = 180

type Step = 1 | 2 | 3
type Making = {
  step: Step
  beanId: string
  setupId: string
  grind: string
  grindS: string
  doseG: string
  targetG: string
  yieldG: string
  seconds: string
  repeatOf?: string
  // A clock time, so it survives a locked phone or a reload.
  startedAt?: number
}
type Draft = Making & { savedAt: number; from: string }

function plan(bean: Bean, setup: Setup, shots: Shot[], repeat?: Shot, grind?: string) {
  const from = repeat ?? shots.find((s) => s.beanId === bean.id && s.setupId === setup.id)
  const next = prefill(bean, setup, shots)
  if (!repeat)
    return { grind: next.grind, grindS: next.grindS, doseG: next.doseG, targetG: from ? str(targetYield(from)) : next.targetG || str(startFor(bean, setup, shots).yieldG) }
  return { grind: grind ?? repeat.grind, grindS: str(repeat.grindS) || next.grindS, doseG: str(repeat.doseG), targetG: str(targetYield(repeat)) }
}

const SPAN = 40 // seconds across the dial
const TURN = 252 // degrees
const at = (s: number) => {
  const a = (((Math.min(s, SPAN) / SPAN - 0.5) * TURN - 90) * Math.PI) / 180
  return [140 + 118 * Math.cos(a), 140 + 118 * Math.sin(a)] as const
}
const arc = (from: number, to: number) => {
  const [x1, y1] = at(from)
  const [x2, y2] = at(to)
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A 118 118 0 ${((to - from) / SPAN) * TURN > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

function Timer({ seconds }: { seconds: number }) {
  const [x, y] = at(seconds)
  const shown = Math.round(seconds)
  return (
    <div className="@container relative mx-auto aspect-[280/236] w-full max-w-[clamp(8.5rem,calc((100dvh-29.5rem)*1.18),23rem)]">
      <svg viewBox="0 0 280 236" aria-hidden className="size-full">
        <path d={arc(0, 24.6)} fill="none" stroke="var(--color-plum-soft)" strokeWidth={34} />
        <path d={arc(25.2, 31.8)} fill="none" stroke="var(--color-plum-pale)" strokeWidth={34} />
        <path d={arc(32.4, SPAN)} fill="none" stroke="var(--color-plum-soft)" strokeWidth={34} />
        <circle cx={x} cy={y} r={14} fill="white" stroke="var(--color-plum)" strokeWidth={5} />
      </svg>
      <div className="absolute inset-x-[20%] top-[26%] bottom-[14%] flex flex-col items-center justify-center text-center">
        <span role="timer" aria-label={`${shown} seconds`} className="num text-[28cqi] leading-none">
          {shown}
        </span>
        <span className="mt-1 text-plum-pale">seconds</span>
      </div>
    </div>
  )
}

function useElapsed(startedAt?: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!startedAt) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [startedAt])
  return startedAt ? Math.max(0, (now - startedAt) / 1000) : 0
}

function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return
    let lock: WakeLockSentinel | undefined
    let over = false
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        if (over) void l.release()
        else lock = l
      })
      .catch(() => {}) // phones refuse this on low battery
    return () => {
      over = true
      void lock?.release()
    }
  }, [on])
}

function Making({ initial, beans, setups, shots, from }: { initial: Making; beans: Bean[]; setups: Setup[]; shots: Shot[]; from: string }) {
  const { db, save } = useApp()
  const navigate = useNavigate()
  const [m, setM] = useState(initial)
  const [weighed, setWeighed] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const elapsed = useElapsed(m.startedAt)
  useAwake(!!m.startedAt)

  const touched = useRef(false)
  const done = useRef(false)
  const patch = (p: Partial<Making>) => {
    touched.current = true
    setM((old) => ({ ...old, ...p }))
    setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !(k in p))))
  }
  // Save every change, since a phone can lock mid-shot.
  useEffect(() => {
    if (touched.current && !done.current) void db.kv.put({ key: DRAFT, value: { ...m, savedAt: Date.now(), from } satisfies Draft })
  }, [m, db, from])
  useEffect(() => {
    if (elapsed > LONGEST_S) setM((old) => ({ ...old, startedAt: undefined }))
  }, [elapsed])

  const bean = beans.find((b) => b.id === m.beanId)
  const setup = setups.find((s) => s.id === m.setupId)
  const dosing = setup && dosingOf(setup)
  const timed = dosing === 'time'
  const fresh = bean && setup && !shots.some((s) => s.beanId === bean.id && s.setupId === setup.id)
  const first = fresh ? startFor(bean, setup, shots) : undefined
  const before = shots.find((s) => s.beanId === m.beanId && s.setupId === m.setupId)

  const got = num(weighed)
  const want = num(m.doseG)
  const ran = num(m.grindS)
  const fix = timed && got && want && ran && got > 1 ? topUp(ran, got, want) : undefined
  const applyFix = () => {
    patch({ grindS: str(fix?.totalS) })
    setWeighed('')
    form.current?.querySelector<HTMLInputElement>('[name=weighed]')?.focus()
  }

  const change = (k: 'beanId' | 'setupId', v: string) => {
    const b = beans.find((x) => x.id === (k === 'beanId' ? v : m.beanId))
    const s = setups.find((x) => x.id === (k === 'setupId' ? v : m.setupId))
    setWeighed('')
    patch({ [k]: v, repeatOf: undefined, ...(b && s ? plan(b, s, shots) : {}) })
  }

  const numbers = () => ({
    brewedAt: new Date().toISOString(),
    beanId: m.beanId,
    setupId: m.setupId,
    repeatOf: m.repeatOf,
    plan: num(m.targetG) === undefined ? undefined : { grind: m.grind, doseG: num(m.doseG), yieldG: num(m.targetG), seconds: 28 },
    grind: m.grind,
    grindS: timed ? num(m.grindS) : undefined,
    doseG: num(m.doseG),
    yieldG: num(m.yieldG),
    seconds: num(m.seconds),
  })
  const check = (fields: string[]) => {
    const parsed = shotInput.safeParse(numbers())
    const wrong: Record<string, string> = {}
    for (const i of parsed.error?.issues ?? []) {
      const k = i.path[0] === 'plan' && i.path[1] === 'yieldG' ? 'targetG' : String(i.path[0])
      if (fields.includes(k)) wrong[k] ??= FIX[k] ?? i.message
    }
    // The bag or kit may have been deleted since.
    if (!bean && fields.includes('beanId')) wrong.beanId = 'Pick the bag you’re using'
    if (!setup && fields.includes('setupId')) wrong.setupId = 'Pick the grinder and machine you’re using'
    setErrors(wrong)
    if (Object.keys(wrong).length) showProblems(form.current)
    return Object.keys(wrong).length ? undefined : (parsed.data ?? true)
  }

  const stop = () => patch({ seconds: String(Math.max(1, Math.round(elapsed))), startedAt: undefined, step: 3 })

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (m.step === 1) {
      if (!check(['beanId', 'setupId', 'grind', 'grindS', 'doseG', 'targetG'])) return
      // Use a typed weight even if it wasn't confirmed.
      patch({ step: 2, ...(fix ? { grindS: str(fix.totalS) } : {}) })
      setWeighed('')
      return
    }
    if (m.step === 2) {
      // A double tap on Start must not stop it too.
      if (m.startedAt) return elapsed < 1 ? undefined : stop()
      return patch(m.seconds ? { step: 3 } : { startedAt: Date.now() })
    }
    const data = check(['beanId', 'setupId', 'grind', 'grindS', 'doseG', 'targetG', 'yieldG', 'seconds'])
    if (!data || data === true || !bean || !setup || saving) return
    setSaving(true)
    done.current = true
    const id = newId()
    const now = new Date().toISOString()
    try {
      await save('shots', id, { ...data, ...snapshot(bean, setup), id, version: 0, createdAt: now, updatedAt: now })
    } catch (e) {
      done.current = false
      setSaving(false)
      setErrors({ save: saveProblem(e) })
      return
    }
    await db.kv.delete(DRAFT)
    navigate(`/shots/${id}`, { replace: true, state: { saved: true } })
  }

  const field = (k: 'grind' | 'grindS' | 'doseG' | 'targetG' | 'yieldG' | 'seconds') => ({
    name: k,
    value: m[k],
    onChange: (v: string) => patch({ [k]: v }),
    error: errors[k],
  })
  const running = m.step === 2 && !!m.startedAt
  const titles = { 1: 'Grind it', 2: 'Brew it', 3: 'Weigh the cup' }
  const action = m.step === 1 ? 'Next: brew it' : m.step === 3 ? (saving ? 'Saving…' : 'Save shot') : running ? 'Stop' : m.seconds ? 'Next: weigh the cup' : 'Start'

  return (
    <Page
      title={titles[m.step]}
      step={m.step}
      back="/"
      onBack={m.step === 1 ? undefined : () => patch({ step: (m.step - 1) as Step, startedAt: undefined })}
      aside={
        m.step === 1 ? (
          <LinkButton variant="quiet" to={`/log${from}`} className="-mr-2 text-base">
            Already made it?
          </LinkButton>
        ) : m.step === 2 ? (
          <Button
            variant="quiet"
            className="-mr-2 text-base text-white hover:text-plum-pale"
            onClick={() => patch(m.startedAt || m.seconds ? { startedAt: undefined, seconds: '' } : { step: 3 })}
          >
            {m.startedAt || m.seconds ? 'Time it again' : 'Type the time'}
          </Button>
        ) : null
      }
      field={
        m.step === 2 ? (
          <div className="mt-3 max-w-2xl space-y-4 text-center">
            <Timer seconds={running ? elapsed : (num(m.seconds) ?? 0)} />
            <div>
              <p className="text-4xl font-bold">{m.targetG ? `Stop at ${m.targetG} g` : 'Stop at 25–30 s'}</p>
              <p className="mt-2 text-lg text-plum-pale">
                {running ? 'Watch the scale, not the clock' : m.seconds ? 'Timed. Now weigh the cup.' : 'Zero the scale, then start both together'}
              </p>
            </div>
          </div>
        ) : undefined
      }
    >
      <form ref={form} noValidate onSubmit={submit} className="flex w-full max-w-2xl flex-1 flex-col space-y-6">
        <Problems errors={errors} />
        {m.step === 1 ? (
          <>
            <Panel aria-label="Your grinder" className="space-y-5 px-4">
              <div className="flex items-center gap-2">
                {setup ? <GearPhoto name={setup.grinder} kind="grinder" className="-ml-2 size-20 shrink-0" /> : null}
                <p className="text-2xl leading-tight font-bold">
                  {!m.grind
                    ? 'Start fine, like table salt'
                    : before && before.grind !== m.grind
                      ? `Turn it from ${before.grind} to ${m.grind}`
                      : `${before ? 'Keep it at' : 'Set it to'} ${m.grind}`}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8">
                <Stepper
                  {...field('grind')}
                  label="Grind"
                  text={setup?.grindKind === 'label'}
                  step={setup?.grindKind === 'label' ? undefined : stepOf(setup?.grinder ?? '', m.grind)}
                  start={num(shots[0]?.grind ?? '') || 10}
                  unit={setup ? (setup.grindKind === 'number' ? `${setup.finer} is finer` : `finer: ${setup.finerHint}`) : undefined}
                />
                {timed ? (
                  <>
                    <Stepper {...field('grindS')} label="Grind time" unit="seconds" step={0.2} start={10} />
                    <Stepper name="weighed" label="It weighed" unit="grams on the scale" value={weighed} onChange={setWeighed} />
                    {fix ? null : <p className="self-center text-muted">Grind, then type what came out</p>}
                    {want ? <DoseBar got={fix && got} want={want} fix={fix} onDone={applyFix} /> : null}
                  </>
                ) : (
                  <Stepper {...field('doseG')} label={dosing === 'weigh' ? 'Weigh in beans' : 'Coffee in'} unit="grams" step={0.1} start={18} />
                )}
              </div>
              {first?.why && first.grind === m.grind ? (
                <Why label={first.grind ? `Why ${first.grind}?` : 'Why?'} className="-my-2 text-muted">
                  {first.why}
                </Why>
              ) : null}
            </Panel>

            <BagAndKit bean={bean} setup={setup} beans={beans} setups={setups} ids={m} errors={errors} onChange={change} note={`${m.doseG} g in, ${m.targetG} g out`}>
              <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8">
                {timed ? <Stepper {...field('doseG')} label="Coffee in" unit="grams" step={0.5} start={18} /> : null}
                <Stepper {...field('targetG')} label="Stop at" unit="grams in the cup" step={1} start={36} />
              </div>
            </BagAndKit>
          </>
        ) : m.step === 3 ? (
          <Panel aria-label="What came out" className="px-4">
            <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8">
              <Stepper {...field('yieldG')} label="Coffee out" unit="grams" step={0.5} start={num(m.targetG) || 36} />
              <Stepper {...field('seconds')} label="Brew time" unit="seconds" step={1} start={28} />
            </div>
          </Panel>
        ) : null}

        <ActionBar>
          <Button
            type="submit"
            className={m.step === 2 && !m.seconds ? 'min-h-20 w-full text-3xl [@media(max-height:36rem)]:min-h-14' : 'min-h-14 w-full text-xl'}
            disabled={saving}
          >
            {action}
          </Button>
        </ActionBar>
      </form>
    </Page>
  )
}

export function Brew() {
  const { db } = useApp()
  const [params] = useSearchParams()
  const { search } = useLocation()
  const beans = useBeans()
  const setups = useSetups()
  const shots = useShots()
  const draft = useQuery({
    queryKey: ['draft-brew', search],
    queryFn: async () => ((await db.kv.get(DRAFT))?.value as Draft | undefined) ?? null,
    networkMode: 'always',
    gcTime: 0,
  })
  if (!beans || !setups || !shots || draft.isPending) return <Loading />
  if (!beans.length || !setups.length)
    return (
      <Page title="Make coffee" back="/">
        <TwoThingsFirst beans={beans} setups={setups} />
      </Page>
    )

  const old = draft.data
  const resumed = old && Date.now() - old.savedAt < STALE_MS && (!search || search === old.from) ? old : undefined
  const repeat = shots.find((s) => s.id === params.get('repeat') && beans.some((b) => b.id === s.beanId) && setups.some((x) => x.id === s.setupId))
  const bean = beans.find((b) => b.id === (repeat?.beanId ?? params.get('bean') ?? shots[0]?.beanId)) ?? (beans[0] as Bean)
  const setup = setups.find((s) => s.id === (repeat ?? shots[0])?.setupId) ?? (setups[0] as Setup)
  const initial: Making = resumed ?? {
    step: 1,
    beanId: bean.id,
    setupId: setup.id,
    ...plan(bean, setup, shots, repeat, params.get('grind') ?? undefined),
    yieldG: '',
    seconds: '',
    repeatOf: repeat?.id,
  }
  return <Making key={search} initial={initial} beans={beans} setups={setups} shots={shots} from={search} />
}
