import { extractionYieldPct, finerBy, flowGps, formatRatio, judge, landed, measure, readShot, type Shot, type TASTES } from '@dialed/core'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx } from 'clsx'
import { type ComponentProps, type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { useCoffeePhoto } from '../lib/coffees'
import { photoOf } from '../lib/gear'

export const cn = (...c: Parameters<typeof clsx>) => twMerge(clsx(c))

const button = cva(
  'press inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-lg font-semibold leading-tight has-[>svg:first-child]:pl-4 disabled:opacity-60',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-white hover:bg-accent-deep',
        secondary: 'bg-white text-plum ring-1 ring-inset ring-edge hover:bg-ground hover:ring-plum',
        light: 'bg-white text-plum hover:bg-plum-pale',
        quiet: 'px-2 text-accent underline underline-offset-4 hover:text-plum',
        danger: 'bg-white text-danger ring-2 ring-inset ring-danger hover:bg-danger/10',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
)
type ButtonProps = VariantProps<typeof button>
export const Button = ({ variant, className, ...p }: ComponentProps<'button'> & ButtonProps) => <button type="button" {...p} className={cn(button({ variant }), className)} />
export const LinkButton = ({ variant, className, ...p }: ComponentProps<typeof Link> & ButtonProps) => <Link {...p} className={cn(button({ variant }), className)} />

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const showProblems = (form: HTMLFormElement | null) =>
  requestAnimationFrame(() => {
    const wrong = [...(form?.querySelectorAll<HTMLElement>('[aria-invalid="true"]') ?? [])]
    wrong[0]?.closest('details')?.setAttribute('open', '') // can't focus a field in a closed section
    wrong[0]?.focus()
    if (!calm()) for (const el of wrong) (el.closest('fieldset') ?? el).animate({ translate: ['0', '-6px', '6px', '-4px', '4px', '0'] }, { duration: 320, easing: 'ease-out' })
  })

// Browsers refuse to store anything once the device is full.
export const saveProblem = (e: unknown) =>
  /quota|space/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`) ? 'Not saved: this device is out of space. Free some up, then save again.' : 'Not saved. Try again.'

export const Problems = ({ errors }: { errors: Record<string, string> }) => {
  const { save, ...fields } = errors
  const all = Object.values(fields)
  if (save)
    return (
      <p role="alert" className="rounded-xl bg-danger p-4 font-medium text-white">
        {save}
      </p>
    )
  return all.length ? (
    <p role="alert" className="rounded-xl bg-danger p-4 font-medium text-white">
      {all.length === 1 ? `One thing to fix, marked in red. ${all[0]}.` : `${all.length} things to fix, marked in red.`}
    </p>
  ) : null
}

export const useBack = (fallback: string) => {
  const navigate = useNavigate()
  return () => (window.history.state?.idx ? navigate(-1) : navigate(fallback, { replace: true }))
}

export const ActionBar = ({ children }: { children: ReactNode }) => (
  <div data-bar className="sticky bottom-0 z-[5] mt-auto -mx-4 bg-ground px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:mx-0 md:px-0">
    {children}
  </div>
)

export const Tick = () => (
  <span aria-hidden className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-plum text-white ring-2 ring-white">
    <Icon name="check" className="size-3.5 [stroke-width:3.5]" />
  </span>
)

export const inputClass =
  'h-12 w-full rounded-xl border border-edge bg-panel px-3 text-lg text-plum placeholder:text-muted hover:border-plum aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger'

export function Field({
  label,
  unit,
  error,
  hint,
  optional,
  children,
}: {
  label: string
  unit?: string
  error?: string
  hint?: string
  optional?: boolean
  children: (p: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode
}) {
  const id = useId()
  const describedBy = [unit && `${id}-u`, error && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex items-baseline justify-between font-medium">
        <span>{label}</span>
        {optional ? <span className="text-sm font-normal text-muted">optional</span> : null}
      </label>
      <div className="relative">
        {children({ id, 'aria-invalid': !!error, 'aria-describedby': describedBy })}
        {unit ? (
          <span id={`${id}-u`} className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">
            {unit}
          </span>
        ) : null}
      </div>
      {hint ? (
        <p id={`${id}-h`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-e`} className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function Choice<T extends string | number>({
  legend,
  value,
  options,
  onChange,
  optional,
  error,
  tint,
  grow,
}: {
  legend: string
  value: T | undefined
  options: readonly (readonly [T, string, string?])[]
  onChange: (v: T | undefined) => void
  optional?: boolean
  error?: string
  tint?: Partial<Record<T, string>>
  grow?: boolean
}) {
  const name = useId()
  return (
    <fieldset aria-describedby={error ? `${name}-e` : undefined}>
      <legend className="mb-1.5 flex w-full items-baseline justify-between font-medium">
        <span>{legend}</span>
        {optional ? <span className="text-sm font-normal text-muted">optional</span> : null}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, label, means]) => (
          <label
            key={v}
            className={cn(
              'press relative flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-edge bg-panel px-4 text-lg font-medium hover:border-plum has-checked:border-plum has-checked:ring-1 has-checked:ring-plum has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
              grow && 'flex-1 px-1',
              tint?.[v] ? (value === v ? tint[v] : '') : 'has-checked:bg-plum has-checked:text-white',
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              aria-invalid={!!error}
              checked={value === v}
              onChange={() => onChange(v)}
              onClick={() => optional && value === v && onChange(undefined)}
            />
            {tint?.[v] && value !== v ? <span aria-hidden className={cn('size-3 rounded-full', tint[v])} /> : null}
            {means ? (
              <span className="py-1.5 text-center leading-tight">
                {label}
                <span className={cn('block text-sm font-normal', value === v ? '' : 'text-muted')}>{means}</span>
              </span>
            ) : (
              label
            )}
            {value === v ? <Tick /> : null}
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${name}-e`} className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

const fmt = (n: number) => (Number.isFinite(n) ? String(+n.toFixed(1)) : '–')

export function Stats({ items, className }: { items: readonly (readonly [string, string, string])[]; className?: string }) {
  return (
    <dl className={cn('@container grid w-full max-w-lg grid-cols-4 gap-2', className)}>
      {items.map(([label, value, unit]) => (
        <div key={label} className="flex min-w-0 flex-col-reverse">
          <dt className="text-sm opacity-80">{label}</dt>
          <dd className="num truncate text-[clamp(1.125rem,8cqi,2rem)] leading-tight">
            {value}
            {unit ? <span className="ml-0.5 text-base font-medium opacity-80">{unit}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export const Figures = ({ shot, className }: { shot: Pick<Shot, 'grind' | 'doseG' | 'yieldG' | 'seconds'>; className?: string }) => (
  <Stats
    className={className}
    items={[
      ['Grind', shot.grind, ''],
      ['In', fmt(shot.doseG), 'g'],
      ['Out', fmt(shot.yieldG), 'g'],
      ['Time', fmt(shot.seconds), 's'],
    ]}
  />
)

export function SpeedGauge({ shot, field, className }: { shot: Parameters<typeof measure>[0]; field?: boolean; className?: string }) {
  const { verdict, off, ey } = measure(shot)
  const words = ey === undefined ? ['Too fast', 'Good', 'Too slow'] : ['Under 18%', '18 to 22%', 'Over 22%']
  const here = { under: 0, on: 1, over: 2 }[verdict]
  return (
    <div role="img" aria-label={readShot(shot)} className={cn('max-w-md', className)}>
      <p className="num text-xl">{landed(shot)}</p>
      <div className="relative mt-3 grid h-3 grid-cols-3 gap-1">
        {words.map((w, i) => (
          <span key={w} className={cn('first:rounded-l-full last:rounded-r-full', field ? (i === 1 ? 'bg-plum-pale' : 'bg-plum-soft') : i === 1 ? 'bg-edge' : 'bg-line')} />
        ))}
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center transition-[translate] duration-300 ease-out"
          style={{ translate: `${Math.max(-46, Math.min(46, off * 33.3))}%` }}
        >
          <span className={cn('size-7 rounded-full border-4', field ? 'border-plum bg-white' : 'border-white bg-plum')} />
        </span>
      </div>
      <p className="mt-3 grid grid-cols-3">
        {words.map((w, i) => (
          <span key={w} className={cn('text-center first:text-left last:text-right', i === here ? 'text-lg leading-tight font-semibold' : field ? 'text-plum-pale' : 'text-muted')}>
            {w}
          </span>
        ))}
      </p>
    </div>
  )
}

export const Why = ({ label = 'Why?', className, children }: { label?: string; className?: string; children: ReactNode }) => (
  <details className={cn('group', className)}>
    <summary className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-medium">
      {label}
      <Icon name="down" className="size-4 transition-transform group-open:rotate-180" />
    </summary>
    <p className="max-w-prose">{children}</p>
  </details>
)

export function Derived({ doseG, yieldG, seconds, tdsPct, className }: Pick<Shot, 'doseG' | 'yieldG' | 'seconds'> & { tdsPct?: number; className?: string }) {
  const ok = doseG > 0 && yieldG > 0
  const ey = ok ? extractionYieldPct(doseG, yieldG, tdsPct) : undefined
  return (
    <dl data-testid="readout" className={cn('flex flex-wrap gap-x-5 gap-y-1', className)}>
      {(
        [
          ['Ratio', ok ? formatRatio(doseG, yieldG) : '–'],
          ['Flow', ok && seconds > 0 ? `${flowGps(yieldG, seconds).toFixed(2)} g/s` : '–'],
          // Only shown when TDS was measured.
          ['Extraction', ey === undefined ? undefined : `${ey.toFixed(1)}%`],
        ] as const
      ).map(([label, value]) =>
        value === undefined ? null : (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="opacity-80">{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ),
      )}
    </dl>
  )
}

type Taste = (typeof TASTES)[number]
export const TASTE_BG: Record<Taste, string> = { sour: 'bg-sour', balanced: 'bg-balanced', bitter: 'bg-bitter' }
const TASTE_VAR: Record<Taste, string> = { sour: 'var(--color-sour)', balanced: 'var(--color-balanced)', bitter: 'var(--color-bitter)' }
export const tasteWord = (t: Taste) => t[0]?.toUpperCase() + t.slice(1)
export const colourKey = (shots: Shot[]) => {
  const said = shots.map(judge)
  return (['sour', 'balanced', 'bitter'] as const).flatMap((mark) => {
    const words = [...new Set(said.filter((j) => j.mark === mark).map((j) => j.word))]
    return words.length ? [{ mark, words: words.join(' or ') }] : []
  })
}

const R = 118
const SWEEP = 28 // degrees per setting
const at = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return `${(140 + r * Math.cos(a)).toFixed(1)} ${(140 + r * Math.sin(a)).toFixed(1)}`
}
const arc = (mid: number, r: number, gap: number) => `M ${at(mid - SWEEP / 2 + gap, r)} A ${r} ${r} 0 0 1 ${at(mid + SWEEP / 2 - gap, r)}`
// Nine settings around the last shot, finest on the left.
export function TasteDial({
  last,
  next,
  step,
  shots,
  first,
  children,
}: {
  last: Pick<Shot, 'grind' | 'setup' | 'setupId'>
  next?: string
  step: number
  shots: Shot[]
  first?: boolean
  children?: ReactNode
}) {
  const slots = [4, 3, 2, 1, 0, -1, -2, -3, -4].map((n) => {
    const grind = n ? finerBy(last.setup, last.grind, n * step) : last.grind
    const here = grind === undefined ? [] : shots.filter((s) => s.setupId === last.setupId && Number(s.grind) === Number(grind))
    return { n, grind, shot: here[0], mark: here[0] && judge(here[0]).mark }
  })
  const seen = slots.flatMap((s) => s.shot ?? [])
  return (
    <div className="mx-auto w-full max-w-[21rem] md:max-w-[25rem]">
      <div className="relative aspect-[280/236]">
        <svg
          viewBox="0 0 280 236"
          role="img"
          className="size-full"
          aria-label={`Grind settings from finer to coarser. ${first ? 'Start' : 'Last shot'} at ${last.grind}${next && next !== last.grind ? `, next at ${next}` : ''}. ${seen.length ? `So far: ${seen.map((s) => `${s.grind} ${judge(s).word.toLowerCase()}`).join(', ')}.` : ''}`}
        >
          {slots.map(({ n, grind, mark }) => {
            const mid = -n * SWEEP
            const target = grind !== undefined && grind === (next ?? last.grind)
            return (
              <g key={n} opacity={grind === undefined ? 0.35 : 1}>
                {n === 0 && !first ? <path d={arc(mid, R, 0.4)} fill="none" stroke="white" strokeWidth={38} /> : null}
                <path d={arc(mid, R, n === 0 ? 1.6 : 1.4)} fill="none" stroke={mark ? TASTE_VAR[mark] : 'var(--color-plum-soft)'} strokeWidth={34} />
                {target ? <path d={arc(mid, R - 25, 1.4)} fill="none" stroke="white" strokeWidth={5} /> : null}
                <text
                  x={at(mid, R).split(' ')[0]}
                  y={at(mid, R).split(' ')[1]}
                  dy="0.36em"
                  textAnchor="middle"
                  fontSize={grind && grind.length > 3 ? 13 : 17}
                  fontWeight={n === 0 || target ? 800 : 500}
                  fill={mark ? 'var(--color-plum)' : 'var(--color-plum-pale)'}
                >
                  {grind}
                </text>
              </g>
            )
          })}
        </svg>
        <div className="absolute inset-x-[22%] top-[26%] bottom-[14%] flex flex-col items-center justify-center text-center">{children}</div>
        <span aria-hidden className="absolute bottom-0 left-[6%] text-sm text-plum-pale">
          Finer
        </span>
        <span aria-hidden className="absolute right-[5%] bottom-0 text-sm text-plum-pale">
          Coarser
        </span>
      </div>
      {seen.length ? (
        <p aria-hidden className="mt-2 flex justify-center gap-4 text-sm text-plum-pale">
          {colourKey(seen).map(({ mark, words }) => (
            <span key={mark} className="flex items-center gap-1.5">
              <span className={cn('size-3 rounded-full', TASTE_BG[mark])} />
              {words}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  )
}

const ICONS = {
  today: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9Zm11 1h1.5a2.5 2.5 0 0 1 0 5H16M8.500 3v2.500M12.500 3v2.500',
  journal: 'M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10',
  charts: 'M4 4v16h16M9 15.500v.01M12 11v.01M16 12.500v.01M18.500 6.500v.01',
  shelf: 'M7 3h10l1.500 4v13a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V7L7 3ZM5.500 7.500h13M9.500 14h5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13ZM15.500 15.500 20 20',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  down: 'M5 9l7 7 7-7',
  machine: 'M5 4h14v5H5V4Zm1 5v9m12-9v9M4 20h16v-2H4v2Zm6-11v3h4V9m-2 3v2',
  grinder: 'M7 3h10l-2 6H9L7 3Zm1 6h8v9H8V9Zm-2 12h12v-3H6v3Zm4-8h4',
} as const
export const Icon = ({ name, className }: { name: keyof typeof ICONS; className?: string }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cn('size-6 shrink-0', className)}>
    <path d={ICONS[name]} />
  </svg>
)

export function GearPhoto({ name, kind, className }: { name: string; kind: 'machine' | 'grinder'; className?: string }) {
  const src = photoOf(name)
  return src ? (
    <img src={src} alt="" width={480} height={480} loading="lazy" decoding="async" className={cn('aspect-square object-contain', className)} />
  ) : (
    <span className={cn('flex aspect-square items-center justify-center text-edge', className)}>
      <Icon name={kind} className="size-1/2 [stroke-width:1.25]" />
    </span>
  )
}

export function BagPhoto({ coffee, className }: { coffee: { name: string; roaster: string }; className?: string }) {
  const src = useCoffeePhoto(coffee)
  return src ? (
    <img src={src} alt="" width={240} height={240} loading="lazy" decoding="async" className={cn('aspect-square shrink-0 rounded-lg object-contain', className)} />
  ) : (
    <span className={cn('flex aspect-square shrink-0 items-center justify-center text-edge', className)}>
      {src === null ? <Icon name="shelf" className="size-1/2 [stroke-width:1.25]" /> : null}
    </span>
  )
}

export const when = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
export const daysOld = (roastDate: string) => {
  const n = Math.max(0, Math.floor((Date.now() - new Date(roastDate).getTime()) / 86_400_000))
  return n === 0 ? 'roasted today' : `${n} ${n === 1 ? 'day' : 'days'} old`
}

export const TasteBlock = ({ shot, className }: { shot: Shot; className?: string }) => (
  <span className={cn('num flex size-14 shrink-0 items-center justify-center rounded-xl', shot.grind.length > 3 ? 'text-base' : 'text-2xl', TASTE_BG[judge(shot).mark], className)}>
    <span className="sr-only">Grind </span>
    {shot.grind}
  </span>
)

export function ShotRow({ shot, bag, action }: { shot: Shot; bag?: boolean; action?: ReactNode }) {
  return (
    <li className="flex items-center border-b border-line last:border-0">
      <Link to={`/shots/${shot.id}`} className="group flex min-w-0 flex-1 items-center gap-4 py-3">
        <TasteBlock shot={shot} />
        <span className="min-w-0 flex-1">
          <span className="num block text-lg leading-snug group-hover:text-accent sm:text-xl">
            {fmt(shot.doseG)} g to {fmt(shot.yieldG)} g in {fmt(shot.seconds)} s
          </span>
          <span className="block truncate text-muted">
            {action ? <span className="sm:hidden">{judge(shot).word}, </span> : null}
            {bag && !action ? `${shot.bean.name}, ` : ''}
            <time dateTime={shot.brewedAt}>{(bag ? shortDay : when).format(new Date(shot.brewedAt))}</time>
            {bag && action ? `, ${shot.bean.name}` : ''}
          </span>
        </span>
        <span className={cn('shrink-0 text-right text-sm', action && 'hidden sm:block')}>
          <span className="block font-medium">{judge(shot).word}</span>
          {shot.rating ? <span className="num block text-muted">{shot.rating}/5</span> : null}
        </span>
      </Link>
      {action}
    </li>
  )
}

export const Panel = ({ className, ...p }: ComponentProps<'section'>) => <section {...p} className={cn('rounded-2xl bg-panel p-5 shadow-panel', className)} />

export const Empty = ({ title, children }: { title: string; children: ReactNode }) => (
  <Panel>
    <h2 className="text-2xl">{title}</h2>
    <div className="mt-2 max-w-prose space-y-4 text-muted">{children}</div>
  </Panel>
)

const wrap = 'mx-auto w-full max-w-5xl px-4 md:px-10'
let shown: { key: string; pathname: string } | undefined
let lastStep: number | undefined
const STEPS = 3

export const Loading = () => (
  <div role="status" className={cn(wrap, 'late space-y-6 pt-10')}>
    <span className="sr-only">Loading…</span>
    <div className="h-10 w-48 animate-pulse rounded-xl bg-line" />
    <div className="h-48 animate-pulse rounded-2xl bg-line" />
    <div className="h-32 animate-pulse rounded-2xl bg-line" />
  </div>
)

export const Page = ({
  title,
  children,
  aside,
  lead,
  field,
  back,
  onBack,
  step,
  photo,
}: {
  title: string
  photo?: ReactNode
  children?: ReactNode
  aside?: ReactNode
  lead?: ReactNode
  field?: ReactNode
  back?: string
  onBack?: () => void
  step?: number
}) => {
  // Screen readers need focus on the new page's heading.
  const h = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const { key, pathname } = useLocation()
  const how = useNavigationType()
  const goBack = useBack(back ?? '/')
  useEffect(() => {
    document.title = `${title} – Dialed`
  }, [title])
  useLayoutEffect(() => {
    // Going back returns to the same spot. Changing a filter doesn't scroll.
    const store = `scroll:${key}`
    const moved = shown?.pathname !== pathname || how === 'PUSH'
    if (shown?.key !== key) {
      if (how === 'POP') window.scrollTo(0, Number(sessionStorage.getItem(store)))
      else if (moved) window.scrollTo(0, 0)
      // The skip link comes first on the first load.
      if (shown && moved) h.current?.focus({ preventScroll: true })
    }
    shown = { key, pathname }
    const keep = () => sessionStorage.setItem(store, String(window.scrollY))
    keep()
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [key, pathname, how])
  useLayoutEffect(() => {
    if (step && lastStep && step !== lastStep) {
      window.scrollTo(0, 0)
      h.current?.focus({ preventScroll: true })
      if (!calm()) body.current?.animate({ translate: [step > lastStep ? '100%' : '-100%', '0'] }, { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    }
    lastStep = step
  }, [step])
  return (
    <div ref={body} className="flex flex-1 flex-col">
      <div className={field ? 'on-plum bg-plum pb-8 text-white md:pb-12' : undefined}>
        <div className={cn(wrap, back ? 'pt-2 md:pt-6' : 'pt-5 md:pt-10')}>
          {back ? (
            <button
              type="button"
              onClick={onBack ?? goBack}
              className={cn(
                '-ml-2 mb-1 flex min-h-11 items-center gap-1 rounded-lg pr-3 pl-1 font-medium',
                field ? 'text-plum-pale hover:text-white' : 'text-accent hover:text-plum',
              )}
            >
              <Icon name="left" className="size-5" />
              Back
            </button>
          ) : null}
          {step ? (
            <div className="mb-4 max-w-xs">
              <p className={cn('mb-1.5 font-medium', field ? 'text-plum-pale' : 'text-muted')}>
                Step {step} of {STEPS}
              </p>
              <div aria-hidden className="flex gap-1.5">
                {[1, 2, 3].map((n) => (
                  <span key={n} className={cn('h-1.5 flex-1 rounded-full', n <= step ? (field ? 'bg-white' : 'bg-plum') : field ? 'bg-plum-soft' : 'bg-line')} />
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex items-center gap-4">
            {photo}
            <div className="min-w-0 flex-1">
              <div className={cn('flex items-center justify-between gap-x-4 gap-y-3', photo ? '' : 'flex-wrap')}>
                <h1 ref={h} tabIndex={-1} className={cn('min-w-0 break-words outline-none', photo ? 'text-3xl md:text-4xl' : 'text-4xl')}>
                  {title}
                </h1>
                {aside}
              </div>
              {lead ? <p className={cn('mt-1.5 max-w-prose text-lg leading-snug', field ? 'text-plum-pale' : 'text-muted')}>{lead}</p> : null}
            </div>
          </div>
          {field}
        </div>
      </div>
      <div className={cn(wrap, 'space-y-8 pt-6 pb-10 has-[[data-bar]]:flex has-[[data-bar]]:flex-1 has-[[data-bar]]:flex-col has-[[data-bar]]:space-y-0 has-[[data-bar]]:pb-0')}>
        {children}
      </div>
    </div>
  )
}

export function Confirm({
  open,
  title,
  body,
  action,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  body: string
  action: string
  onConfirm: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    if (open) ref.current?.showModal()
    else ref.current?.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-b`}
      className="m-auto w-[min(92vw,26rem)] overscroll-contain rounded-2xl bg-panel p-6 text-plum"
    >
      <h2 id={`${id}-t`} className="text-2xl">
        {title}
      </h2>
      <p id={`${id}-b`} className="mt-2 text-muted">
        {body}
      </p>
      <div className="mt-6 flex justify-between gap-6">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </dialog>
  )
}
