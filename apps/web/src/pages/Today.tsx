import { type Bean, measure, nextMove, ruleSuggestion, type Setup, type Shot } from '@dialed/core'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AskAi } from '../components/AskAi'
import { BagPhoto, cn, daysOld, Figures, Icon, LinkButton, Loading, Page, Panel, ShotRow, SpeedGauge, Stats, TasteDial, Why } from '../components/ui'
import { useAggregates, useBeans, useSetups, useShots } from '../lib/app'
import { nextGrind, startFor, stepOf } from '../lib/gear'

const Step = ({ done, title, children }: { done: boolean; title: string; children: ReactNode }) => (
  <li className="flex min-h-20 items-center gap-4 border-b border-line last:border-0">
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', done ? 'bg-ok text-white' : 'ring-2 ring-line ring-inset')}>
      {done ? <Icon name="check" className="size-5 [stroke-width:3]" /> : null}
    </span>
    <span className="flex-1 text-xl font-semibold">
      {title}
      {done ? <span className="sr-only"> (done)</span> : null}
    </span>
    {children}
  </li>
)

const MOVE = { finer: 'Go finer', coarser: 'Go coarser', repeat: 'Do that again' }

function FirstShot({ bean, setup, shots }: { bean: Bean; setup: Setup; shots: Shot[] }) {
  const s = startFor(bean, setup, shots)
  const dial = s.grind && setup.grindKind === 'number' && Number.isFinite(Number(s.grind))
  return (
    <div className="mt-6 grid items-center gap-x-12 gap-y-6 md:mt-8 md:grid-cols-2">
      {s.grind && dial ? (
        <div className="md:order-last">
          <TasteDial first last={{ grind: s.grind, setup, setupId: setup.id }} step={stepOf(setup.grinder, s.grind)} shots={[]}>
            <span className="num text-7xl leading-none">{s.grind}</span>
            <span className="mt-1 text-plum-pale">grind</span>
          </TasteDial>
        </div>
      ) : null}
      <div className="space-y-5">
        <h2 className="text-5xl md:text-6xl">{s.grind ? `Start at ${s.grind}` : 'Start fine, like table salt'}</h2>
        <Stats
          className="grid-cols-[repeat(4,auto)] justify-between"
          items={[...(s.grindS ? ([['Grind for', String(s.grindS), 's']] as const) : []), ['In', String(s.doseG), 'g'], ['Out', String(s.yieldG), 'g'], ['Time', '25–30', 's']]}
        />
        <LinkButton variant="light" className="min-h-14 w-full text-xl md:w-auto md:px-8" to={`/brew?bean=${bean.id}`}>
          Make the first one
        </LinkButton>
        {s.why ? (
          <Why label={s.grind ? `Why ${s.grind}?` : 'Why?'} className="text-plum-pale">
            {s.why}
          </Why>
        ) : null}
      </div>
    </div>
  )
}

function NextShot({ last, shots }: { last: Shot; shots: Shot[] }) {
  const { move, step, turning, next } = nextGrind(last)
  const dial = last.setup.grindKind === 'number' && Number.isFinite(Number(last.grind))
  const advice = ruleSuggestion(last)
  return (
    <div className="mt-6 grid items-center gap-x-12 gap-y-6 md:mt-8 md:grid-cols-2">
      <div className="md:order-last">
        {dial ? (
          <TasteDial last={last} next={next} step={step} shots={shots}>
            <span className="num text-7xl leading-none">{next ?? last.grind}</span>
            <span className="mt-1 text-plum-pale">{!next ? 'as far as this dial goes' : next === last.grind ? 'same grind' : `was ${last.grind}`}</span>
          </TasteDial>
        ) : (
          <p className="rounded-2xl bg-plum-soft p-6 text-center">
            <span className="num block text-7xl leading-none">{last.grind}</span>
            <span className="mt-3 block text-lg text-plum-pale">
              {turning ? `Finer is ${last.setup.finerHint}${move === 'finer' ? '' : ', so go the other way'}` : 'same grind'}
            </span>
          </p>
        )}
      </div>
      <div className="space-y-5">
        <div>
          <h2 className="text-5xl md:text-6xl">{MOVE[move]}</h2>
          <SpeedGauge field shot={last} className="mt-4" />
        </div>
        <LinkButton
          variant="light"
          className="min-h-14 w-full text-xl md:w-auto md:px-8"
          to={`/brew?repeat=${last.id}${next && next !== last.grind ? `&grind=${encodeURIComponent(next)}` : ''}`}
        >
          {next ? `Make one at ${next}` : 'Make the next one'}
        </LinkButton>
        <Why className="text-plum-pale">
          {advice.why} Keep {advice.keepFixed.replace(/^Grind/, 'grind')}
        </Why>
      </div>
    </div>
  )
}

export function Today() {
  const beans = useBeans()
  const setups = useSetups()
  const shots = useShots()
  const aggregates = useAggregates()
  const [params, setParams] = useSearchParams()
  if (!beans || !setups || !shots) return <Loading />

  if (!beans.length || !setups.length || !shots.length)
    return (
      <Page title="Let’s get you set up" lead="Three quick steps.">
        <Panel className="py-1">
          <ol>
            <Step done={!!beans.length} title="Your beans">
              {beans.length ? null : <LinkButton to="/beans/new">Add beans</LinkButton>}
            </Step>
            <Step done={!!setups.length} title="Your machine and grinder">
              {setups.length ? null : (
                <LinkButton to="/setups/new" variant={beans.length ? 'primary' : 'secondary'}>
                  Pick them
                </LinkButton>
              )}
            </Step>
            <Step done={false} title="Your first shot">
              {beans.length && setups.length ? <LinkButton to="/brew">Make it</LinkButton> : null}
            </Step>
          </ol>
        </Panel>
      </Page>
    )

  const bean = beans.find((b) => b.id === (params.get('bag') ?? shots[0]?.beanId)) ?? (beans[0] as Bean)
  const mine = shots.filter((s) => s.beanId === bean.id)
  const agg = aggregates?.find((a) => a.beanId === bean.id)
  const good = mine.filter((s) => nextMove(s) === 'repeat')
  // The best shot is the favourite if it was on target, otherwise the closest to target.
  const best = good.find((s) => s.id === agg?.bestShotId) ?? good.toSorted((a, b) => Math.abs(measure(a).off) - Math.abs(measure(b).off))[0]
  const setup = setups.find((s) => s.id === shots[0]?.setupId) ?? (setups[0] as Setup)
  const last = mine[0]

  return (
    <Page
      title={bean.name}
      photo={<BagPhoto coffee={bean} className="size-20 rounded-xl bg-white p-1 md:size-24" />}
      lead={
        <>
          {bean.roaster}, {daysOld(bean.roastDate)}
          {bean.tastingNotes ? <span className="block text-base">{bean.tastingNotes}</span> : null}
        </>
      }
      aside={
        beans.length > 1 ? (
          // A real select on top, so phones open their own picker.
          <span className="relative flex size-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-plum-soft md:w-auto md:px-3.5 font-medium has-hover:bg-plum-soft/70 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-white">
            <span className="max-md:sr-only">Switch bag</span>
            <Icon name="down" className="size-4" />
            <select
              aria-label="Switch bag"
              name="bag"
              className="absolute inset-0 cursor-pointer bg-white text-plum opacity-0"
              value={bean.id}
              onChange={(e) => setParams({ bag: e.target.value }, { replace: true })}
            >
              {beans.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </span>
        ) : null
      }
      field={last ? <NextShot last={last} shots={mine} /> : <FirstShot bean={bean} setup={setup} shots={shots} />}
    >
      {last ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-6">
            <AskAi key={bean.id} bean={bean} shots={mine} />
            {best ? (
              <Panel aria-labelledby="best-h" className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="best-h" className="text-2xl">
                    Best so far
                  </h2>
                  {best.rating ? <span className="num text-lg">{best.rating}/5</span> : null}
                </div>
                <Figures shot={best} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <LinkButton variant="secondary" to={`/brew?repeat=${best.id}`}>
                    Pull it again
                  </LinkButton>
                  <LinkButton variant="quiet" to={`/shots/${best.id}`}>
                    See the shot
                  </LinkButton>
                </div>
              </Panel>
            ) : null}
          </div>
          <Panel aria-labelledby="recent-h" className="pb-2">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="recent-h" className="text-2xl">
                Recent shots
              </h2>
              {agg ? (
                <span className="text-muted">
                  {agg.n} so far, usually {agg.medianSeconds} s
                </span>
              ) : null}
            </div>
            <ul className="mt-1">
              {mine.slice(0, 5).map((s) => (
                <ShotRow key={s.id} shot={s} />
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}
    </Page>
  )
}
