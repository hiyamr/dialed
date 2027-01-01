import type { Bean, Setup, Shot, topUp } from '@dialed/core'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { dosingOf, nextGrind, startFor } from '../lib/gear'
import { BagPhoto, Button, cn, Empty, Field, Icon, inputClass, LinkButton } from './ui'

export const str = (n?: number) => (n === undefined ? '' : String(n))
export const num = (s: string) => (s.trim() === '' ? undefined : Number(s.replace(',', '.')))

export const FIX: Record<string, string> = {
  brewedAt: 'Pick the date and time',
  grind: 'Enter the setting on your grinder’s dial',
  grindS: 'Enter seconds up to 120, like 10, or clear it',
  doseG: 'Enter the grams of coffee, up to 40, like 18',
  yieldG: 'Weigh the cup and enter grams, up to 200, like 36',
  seconds: 'Enter the seconds it ran, up to 180, like 28',
  targetG: 'Enter grams up to 200, like 36, or clear it',
  targetS: 'Enter seconds up to 180, like 28, or clear it',
  tempC: 'Enter 70 to 110, like 93, or clear it',
  preinfusionS: 'Enter 0 to 60, like 5, or clear it',
  tdsPct: 'Enter a percentage up to 25, like 9.2, or clear it',
}

export function prefill(bean: Bean, setup: Setup, shots: Shot[]) {
  const prior = shots.find((s) => s.beanId === bean.id)
  const start = startFor(bean, setup, shots)
  const grindS = dosingOf(setup) === 'time' ? str(prior?.setupId === setup.id ? (prior.grindS ?? start.grindS) : start.grindS) : ''
  if (prior?.setupId === setup.id) return { grind: nextGrind(prior).next ?? prior.grind, grindS, doseG: str(prior.doseG), targetG: '', targetS: '' }
  return { grind: start.grind ?? '', grindS, doseG: str(start.doseG), targetG: str(start.yieldG), targetS: '28' }
}

export function BagAndKit({
  bean,
  setup,
  beans,
  setups,
  ids,
  errors,
  onChange,
  note,
  children,
}: {
  bean?: Bean
  setup?: Setup
  beans: Bean[]
  setups: Setup[]
  ids: { beanId: string; setupId: string }
  errors: Record<string, string>
  onChange: (k: 'beanId' | 'setupId', id: string) => void
  note: string
  children?: ReactNode
}) {
  return (
    <details className="group rounded-2xl bg-panel shadow-panel" open={!bean || !setup || undefined}>
      <summary className="flex min-h-20 items-center gap-3 rounded-2xl px-4 py-2">
        {bean ? <BagPhoto coffee={bean} className="size-14" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xl font-semibold">{bean?.name ?? 'Pick a bag'}</span>
          <span className="block truncate text-muted">{note}</span>
        </span>
        <span className="flex items-center gap-1 font-medium text-accent">
          Change
          <Icon name="down" className="size-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="space-y-5 px-4 pt-2 pb-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Beans" error={errors.beanId}>
            {(p) => (
              <select {...p} name="beanId" className={inputClass} value={ids.beanId} onChange={(e) => onChange('beanId', e.target.value)}>
                {bean ? null : <option value={ids.beanId}>Pick a bag</option>}
                {beans.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.roaster})
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Kit" error={errors.setupId}>
            {(p) => (
              <select {...p} name="setupId" className={inputClass} value={ids.setupId} onChange={(e) => onChange('setupId', e.target.value)}>
                {setup ? null : <option value={ids.setupId}>Pick your kit</option>}
                {setups.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.grinder} + {s.machine}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {children}
      </div>
    </details>
  )
}

export const TwoThingsFirst = ({ beans, setups }: { beans: Bean[]; setups: Setup[] }) => (
  <Empty title="Two things first">
    <p>Dialed needs your beans and your grinder to work out the numbers.</p>
    <div className="flex flex-wrap gap-3">
      {beans.length ? null : <LinkButton to="/beans/new">Add beans</LinkButton>}
      {setups.length ? null : (
        <LinkButton to="/setups/new" variant={beans.length ? 'primary' : 'secondary'}>
          Pick your kit
        </LinkButton>
      )}
    </div>
  </Empty>
)

export function Stepper({
  label,
  unit,
  step,
  start,
  value,
  onChange,
  error,
  name,
  text: isText,
}: {
  label: string
  unit?: string
  step?: number
  start?: number
  value: string
  onChange: (v: string) => void
  error?: string
  name: string
  text?: boolean
}) {
  const id = useId()
  const now = num(value)
  const nudge = (d: number) => onChange(now === undefined || Number.isNaN(now) ? str(start) : String(Math.max(0, +(now + d).toFixed(2))))
  const nudger = 'flex h-14 w-11 max-[22rem]:w-9 shrink-0 items-center justify-center rounded-xl bg-ground hover:bg-line active:bg-plum active:text-white'
  return (
    <div className="max-w-60 min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      <div className="flex items-center gap-1">
        {step ? (
          <button type="button" className={nudger} aria-label={`Decrease ${label.toLowerCase()}`} onClick={() => nudge(-step)}>
            <Icon name="minus" className="size-5" />
          </button>
        ) : null}
        <span className="relative min-w-0 flex-1">
          <input
            id={id}
            name={name}
            value={value}
            onChange={(e) => onChange(isText ? e.target.value : e.target.value.replace(',', '.'))} // some phones only offer a comma
            placeholder="–"
            maxLength={20}
            inputMode={isText ? 'text' : 'decimal'}
            autoCapitalize="characters"
            autoComplete="off"
            enterKeyHint="next"
            spellCheck={false}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-e` : undefined}
            className={cn(
              'num h-14 w-full rounded-xl bg-transparent text-center placeholder:text-muted hover:bg-ground/60 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger',
              step ? '' : 'ring-1 ring-edge ring-inset',
              value.length > 3 && !isText ? 'text-2xl max-[22rem]:text-lg' : 'text-3xl max-[22rem]:text-2xl',
            )}
          />
        </span>
        {step ? (
          <button type="button" className={nudger} aria-label={`Increase ${label.toLowerCase()}`} onClick={() => nudge(step)}>
            <Icon name="plus" className="size-5" />
          </button>
        ) : null}
      </div>
      {unit ? <p className="mt-1.5 text-center text-sm text-muted">{unit}</p> : null}
      {error ? (
        <p id={`${id}-e`} className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function DoseBar({ got, want, fix, onDone }: { got?: number; want: number; fix?: ReturnType<typeof topUp>; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const left = fix?.leftG ?? want
  const state = !fix ? 'empty' : Math.abs(left) < 0.3 || !fix.moreS ? 'close' : left > 0 ? 'short' : 'over'
  // Scroll the answer out from behind the Save bar.
  useEffect(() => {
    if (state !== 'empty') box.current?.scrollIntoView({ block: 'nearest' })
  }, [state])
  const full = state === 'close' ? 1 : got ? Math.min(got / want, want / got) : 0
  return (
    <div ref={box} className="col-span-2">
      <div aria-hidden className="relative h-11 overflow-hidden rounded-xl bg-plum-pale">
        <span className="absolute inset-0 bg-plum transition-[translate] duration-300 ease-out" style={{ translate: `${(full - 1) * 100}%` }} />
        <span className="num absolute inset-0 flex items-center justify-between px-3">
          <span className="text-white">{got && full > 0.2 ? `${state === 'over' ? want : got} g` : ''}</span>
          <span className={full > 0.75 && state !== 'close' ? 'rounded-md bg-white px-1.5' : ''}>
            {state === 'close' ? '' : state === 'over' ? `${-left} g over` : `${left} g to go`}
          </span>
        </span>
      </div>
      <div aria-live="polite">
        {!fix ? null : state === 'close' ? (
          <p className="mt-3 flex items-center gap-2 text-2xl font-bold">
            <Icon name="check" className="[stroke-width:3]" />
            Good, brew it
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 basis-40">
              <p className="text-2xl leading-tight font-bold">{state === 'short' ? `Grind ${fix.moreS} s more` : `Take ${-left} g out`}</p>
              <p className="text-muted">{state === 'short' ? 'Same setting, then weigh again' : `${fix.totalS} s next time`}</p>
            </div>
            <Button variant="secondary" className="px-4" onClick={onDone}>
              {state === 'short' ? 'I’ve added it' : 'I’ve taken it out'}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
