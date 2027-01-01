import { compareShots, judge, type Shot } from '@dialed/core'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Button,
  Choice,
  Confirm,
  cn,
  Derived,
  Empty,
  Field,
  Figures,
  Icon,
  inputClass,
  LinkButton,
  Loading,
  Page,
  Panel,
  ShotRow,
  SpeedGauge,
  TASTE_BG,
  TasteBlock,
  useBack,
  when,
} from '../components/ui'
import { useApp, useShots } from '../lib/app'
import { nextGrind } from '../lib/gear'
import { newId } from '../lib/store'

export function Journal() {
  const shots = useShots()
  const navigate = useNavigate()
  // Filters are in the address, so Back keeps them.
  const [params, setParams] = useSearchParams()
  const change = (v: Record<string, string | undefined>) =>
    setParams(
      (p) => {
        for (const [k, x] of Object.entries(v)) x ? p.set(k, x) : p.delete(k)
        return p
      },
      { replace: true },
    )
  const get = (k: string) => params.get(k) ?? ''
  const filter = { bean: get('bean'), grinder: get('grinder'), from: get('from'), to: get('to') }
  const comparing = params.has('compare')
  const picked = get('pick').split(',').filter(Boolean)
  if (!shots) return <Loading />
  if (!shots.length)
    return (
      <Page title="Journal">
        <Empty title="No shots yet">
          <p>Log your next espresso: the grind, the weight in and out, the time, and how it tasted. Every one lands here, newest first.</p>
          <LinkButton to="/log">Log shot</LinkButton>
        </Empty>
      </Page>
    )

  // Built from old shots, so finished bags still show up.
  const beans = [...new Map(shots.map((s) => [s.beanId, s.bean.name])).entries()]
  const grinders = [...new Set(shots.map((s) => s.setup.grinder))]
  const visible = shots.filter(
    (s) =>
      (!filter.bean || s.beanId === filter.bean) &&
      (!filter.grinder || s.setup.grinder === filter.grinder) &&
      (!filter.from || s.brewedAt >= new Date(`${filter.from}T00:00`).toISOString()) &&
      (!filter.to || s.brewedAt < new Date(`${filter.to}T23:59:59.999`).toISOString()),
  )
  const on = (k: keyof typeof filter) => ({
    value: filter[k],
    onChange: (e: { target: { value: string } }) => change({ [k]: e.target.value }),
    className: inputClass,
  })
  const toggle = (id: string) => change({ pick: (picked.includes(id) ? picked.filter((x) => x !== id) : [...picked.slice(-1), id]).join(',') })

  return (
    <Page
      title="Journal"
      lead={visible.length === shots.length ? `${shots.length} ${shots.length === 1 ? 'shot' : 'shots'}` : `${visible.length} of ${shots.length} shots`}
      aside={
        shots.length > 1 ? (
          <Button variant="secondary" aria-pressed={comparing} onClick={() => change({ compare: comparing ? undefined : '1', pick: undefined })}>
            {comparing ? 'Stop comparing' : 'Compare two'}
          </Button>
        ) : null
      }
    >
      <form className="space-y-2" onSubmit={(e) => e.preventDefault()}>
        {beans.length > 1 ? <Choice legend="Beans" value={filter.bean} onChange={(v) => change({ bean: v })} options={[['', 'All'], ...beans]} /> : null}
        <details className="group" open={!!(filter.from || filter.to || filter.grinder) || undefined}>
          <summary className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent">
            {grinders.length > 1 ? 'Filter by date or grinder' : 'Filter by date'}
            <Icon name="down" className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-1 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="From">{(p) => <input {...p} {...on('from')} type="date" />}</Field>
            <Field label="To">{(p) => <input {...p} {...on('to')} type="date" />}</Field>
            {grinders.length > 1 ? (
              <Field label="Grinder">
                {(p) => (
                  <select {...p} {...on('grinder')}>
                    <option value="">All</option>
                    {grinders.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
          </div>
        </details>
      </form>
      {visible.length ? (
        <Panel className="py-1">
          <ul>
            {visible.map((s) => (
              <ShotRow
                key={s.id}
                shot={s}
                bag={beans.length > 1 && !filter.bean}
                action={
                  comparing ? (
                    <label className="-mr-2 flex size-12 shrink-0 cursor-pointer items-center justify-center">
                      <input type="checkbox" className="size-6" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
                      <span className="sr-only">Compare the shot from {when.format(new Date(s.brewedAt))}</span>
                    </label>
                  ) : null
                }
              />
            ))}
          </ul>
        </Panel>
      ) : (
        <Empty title="No shots match">
          <p>You have {shots.length} in the journal, but none fit these filters. Try a wider date range or another bag, or start again with all of them.</p>
          <Button variant="secondary" onClick={() => change({ bean: undefined, grinder: undefined, from: undefined, to: undefined })}>
            Clear filters
          </Button>
        </Empty>
      )}
      {comparing ? (
        <div className="on-plum sticky bottom-24 z-[5] flex items-center justify-between gap-3 rounded-3xl bg-plum p-3 pl-5 text-lg font-medium text-white shadow-panel md:bottom-6">
          <span id="pick-h" aria-live="polite">
            {picked.length === 2 ? 'Two picked' : picked.length === 1 ? 'Tick one more' : 'Tick two shots'}
          </span>
          <Button variant="light" aria-describedby="pick-h" disabled={picked.length !== 2} onClick={() => navigate(`/compare?a=${picked[0]}&b=${picked[1]}`)}>
            Compare
          </Button>
        </div>
      ) : null}
    </Page>
  )
}

export function ShotDetail() {
  const { id } = useParams()
  const { save } = useApp()
  const shots = useShots()
  const back = useBack('/journal')
  const justSaved = useLocation().state?.saved === true
  const [confirming, setConfirming] = useState(false)
  const [saved, setSaved] = useState(false)
  if (!shots) return <Loading />
  const shot = shots.find((s) => s.id === id)
  if (!shot)
    return (
      <Page title="Can’t find that shot" lead="It may have been deleted.">
        <LinkButton to="/journal">Open the journal</LinkButton>
      </Page>
    )
  // Compare with the shot this one repeated, or the one before it.
  const previous = shots.find((s) => s.id === shot.repeatOf) ?? shots.find((s) => s.beanId === shot.beanId && s.brewedAt < shot.brewedAt)

  const advice = nextGrind(shot)
  const latest = shots.find((s) => s.beanId === shot.beanId)?.id === shot.id
  const fix = latest && advice.turning ? advice.next : undefined
  const { mark, word } = judge(shot)

  const saveRecipe = async () => {
    const at = new Date().toISOString()
    const rid = newId()
    await save('recipes', rid, {
      id: rid,
      version: 0,
      createdAt: at,
      updatedAt: at,
      name: `${shot.bean.name}, grind ${shot.grind}`,
      beanId: shot.beanId,
      setupId: shot.setupId,
      grind: shot.grind,
      doseG: shot.doseG,
      yieldG: shot.yieldG,
      seconds: shot.seconds,
      tempC: shot.tempC,
    })
    setSaved(true)
  }

  return (
    <Page
      title={shot.bean.name}
      back="/journal"
      aside={
        <Button variant="quiet" className="-mr-2 text-plum-pale hover:text-white" onClick={() => setConfirming(true)}>
          Delete shot
        </Button>
      }
      lead={<time dateTime={shot.brewedAt}>{when.format(new Date(shot.brewedAt))}</time>}
      field={
        <div className="mt-6 space-y-5">
          {justSaved ? (
            <p role="status" className="pop flex items-center gap-2 text-xl font-semibold">
              <Icon name="check" className="[stroke-width:3]" />
              Shot saved
            </p>
          ) : null}
          <div>
            <h2 className="flex items-center gap-3 text-5xl">
              <span aria-hidden className={cn('size-8 shrink-0 rounded-full', TASTE_BG[mark])} />
              {word === 'Good' ? 'Good shot' : word}
            </h2>
            {latest ? (
              <p className="mt-2 text-xl text-plum-pale">{advice.turning ? `Next time, go ${advice.move}${fix ? `: ${fix}` : ''}` : 'Do the same again next time'}</p>
            ) : null}
          </div>
          <SpeedGauge field shot={shot} />
          <Figures shot={shot} className="gap-3 [&_dd]:text-[clamp(1.25rem,8.5cqi,3.75rem)] md:max-w-2xl" />
          <Derived {...shot} className="text-lg" />
          {shot.taste || shot.rating ? (
            <p className="flex flex-wrap gap-2 text-lg font-semibold text-plum">
              {shot.taste ? <span className={cn('rounded-xl px-4 py-1.5', TASTE_BG[shot.taste])}>Tasted {shot.taste}</span> : null}
              {shot.rating ? <span className="rounded-xl bg-white px-4 py-1.5">Liked it {shot.rating}/5</span> : null}
            </p>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        {fix ? (
          <LinkButton to={`/brew?repeat=${shot.id}&grind=${encodeURIComponent(fix)}`}>Make one at {fix}</LinkButton>
        ) : (
          <LinkButton to={`/brew?repeat=${shot.id}`}>Pull it again</LinkButton>
        )}
        {previous ? (
          <LinkButton variant="secondary" to={`/compare?a=${previous.id}&b=${shot.id}`}>
            Compare with the one before
          </LinkButton>
        ) : null}
      </div>
      {shot.notes || shot.drinkNotes ? (
        <Panel className="space-y-5">
          {shot.notes ? (
            <div>
              <h2 className="text-2xl">Notes</h2>
              <p className="mt-1 max-w-prose text-lg whitespace-pre-wrap">{shot.notes}</p>
            </div>
          ) : null}
          {shot.drinkNotes ? (
            <div>
              <h2 className="text-2xl">In the {shot.drinkStyle?.toLowerCase() || 'drink'}</h2>
              <p className="mt-1 max-w-prose text-lg whitespace-pre-wrap">{shot.drinkNotes}</p>
            </div>
          ) : null}
        </Panel>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        {(
          [
            ['Aimed for', shot.plan && `${shot.plan.yieldG} g${shot.plan.seconds ? ` in ${shot.plan.seconds} s` : ''}`],
            ['Grind time', shot.grindS && `${shot.grindS} s`],
            ['Temperature', shot.tempC && `${shot.tempC} °C`],
            ['Pre-infusion', shot.preinfusionS !== undefined && `${shot.preinfusionS} s`],
            ['TDS', shot.tdsPct && `${shot.tdsPct}%`],
            ['Drink', shot.drinkStyle],
            ['Grinder', shot.setup.grinder],
            ['Machine', shot.setup.machine],
          ] as const
        ).map(([k, v]) =>
          v ? (
            <div key={k} data-testid={k === 'Aimed for' ? 'planned' : undefined}>
              <dt className="text-muted">{k}</dt>
              <dd className="text-lg font-semibold">{v}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <div className="-ml-2 flex flex-wrap items-center gap-x-6 gap-y-2">
        <LinkButton variant="quiet" to={`/shots/${shot.id}/edit`}>
          Edit
        </LinkButton>
        <Button variant="quiet" onClick={saveRecipe} disabled={saved}>
          {saved ? 'Recipe saved' : 'Save as recipe'}
        </Button>
      </div>
      <p aria-live="polite" className="text-ok">
        {saved ? 'It’s on your Shelf.' : ''}
      </p>
      <Confirm
        open={confirming}
        title="Delete this shot?"
        body="It goes from your journal and charts on every device, and you can’t get it back."
        action="Delete shot"
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await save('shots', shot.id, null)
          back()
        }}
      />
    </Page>
  )
}

export function Compare() {
  const [params] = useSearchParams()
  const shots = useShots()
  if (!shots) return <Loading />
  const a = shots.find((s) => s.id === params.get('a'))
  const b = shots.find((s) => s.id === params.get('b'))
  if (!a || !b)
    return (
      <Page title="Compare" back="/journal">
        <Empty title="Pick two shots to compare">
          <p>Tap “Compare two” in the journal and tick a pair.</p>
          <LinkButton to="/journal">Open the journal</LinkButton>
        </Empty>
      </Page>
    )
  const { rows, preferred, liked } = compareShots(a, b)
  const shown = rows.filter((r) => r.changed || r.a !== '—').toSorted((x, y) => Number(y.changed) - Number(x.changed))
  const head = (s: Shot, side: 'a' | 'b') => (
    <th scope="col" className="w-[36%] px-2 pb-4 text-left align-top font-medium">
      <Link to={`/shots/${s.id}`} className="block w-fit hover:text-accent">
        <TasteBlock shot={s} />
        <time dateTime={s.brewedAt} className="mt-2 block leading-tight">
          {when.format(new Date(s.brewedAt))}
        </time>
      </Link>
      <span className="mt-1 block text-sm">{judge(s).word}</span>
      <span className="block min-h-6 text-sm font-bold">{preferred === side ? (liked ? 'You liked this one more' : 'The better one') : ''}</span>
    </th>
  )
  return (
    <Page title="Side by side" back="/journal">
      <Panel className="px-3 sm:px-5">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <td />
              {head(a, 'a')}
              {head(b, 'b')}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.label} className="border-t border-line">
                <th scope="row" className="py-3 pr-2 text-left font-medium text-muted">
                  {r.label}
                  {r.changed ? <span className="sr-only"> (changed)</span> : null}
                </th>
                <td className={cn('px-2', r.changed ? 'num text-xl' : 'text-muted')}>{r.a}</td>
                <td className={cn('px-2', r.changed ? 'num text-xl' : 'text-muted')}>{r.b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <LinkButton className="w-full sm:w-auto" to={`/brew?repeat=${(preferred === 'a' ? a : b).id}`}>
        {preferred ? 'Pull the better one again' : 'Pull the second one again'}
      </LinkButton>
    </Page>
  )
}
