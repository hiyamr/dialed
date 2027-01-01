import { DOSE_TOLERANCE_G, judge, median, type Shot, type TASTES, targetYield, YIELD_TOLERANCE_G } from '@dialed/core'
import { useSearchParams } from 'react-router-dom'
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts'
import { cn, colourKey, Empty, Field, inputClass, LinkButton, Loading, Page, Panel, when } from '../components/ui'
import { useShots } from '../lib/app'

const INK = '#35123f'
const MUTED = '#62526b'
// Shape as well as colour, so the chart works without colour.
const MARKS = [
  { taste: 'sour', fill: '#ffd034', shape: 'triangle' },
  { taste: 'balanced', fill: '#74cf8d', shape: 'circle' },
  { taste: 'bitter', fill: '#f0714a', shape: 'square' },
] as const satisfies { taste: (typeof TASTES)[number]; fill: string; shape: string }[]
const OUTLINE: Record<string, string> = { triangle: 'M8 2 15 14H1Z', circle: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', square: 'M2.500 2.500h11v11h-11Z' }
const axis = { stroke: '#d8cfdf', tick: { fill: MUTED, fontSize: 14 }, tickLine: false } as const
const label = (value: string, y = false) => ({
  value,
  fill: MUTED,
  fontSize: 14,
  ...(y ? { angle: -90, position: 'insideLeft' as const, style: { textAnchor: 'middle' as const } } : { position: 'insideBottom' as const, offset: -6 }),
})

type Point = { x: number | string; y: number; shot: Shot }
function Tip({ active, payload, xLabel, yLabel }: { active?: boolean; payload?: { payload: Point }[]; xLabel: string; yLabel: string }) {
  const p = active ? payload?.[0]?.payload : undefined
  if (!p) return null
  return (
    <div className="rounded-xl bg-plum px-3 py-2 text-sm text-white">
      <p className="font-medium">{when.format(new Date(p.shot.brewedAt))}</p>
      <p>
        {xLabel}: {p.x}
      </p>
      <p>
        {yLabel}: {p.y}
      </p>
    </div>
  )
}

function Chart({
  id,
  title,
  n,
  hint,
  points,
  xLabel,
  yLabel,
  numericX,
  yDomain,
}: {
  id: string
  title: string
  n: number
  hint: string
  points: Point[]
  xLabel: string
  yLabel: string
  numericX: boolean
  yDomain?: [number, number]
}) {
  return (
    <figure aria-labelledby={id} className="rounded-2xl bg-panel p-4 shadow-panel">
      <figcaption id={id} className="mb-3 flex items-baseline justify-between gap-3 text-2xl font-bold">
        {title}
        <span className="shrink-0 text-base font-normal text-muted">
          {n} {n === 1 ? 'shot' : 'shots'}
        </span>
      </figcaption>
      {n < 2 ? (
        <p className="max-w-prose py-8 text-muted">{hint}</p>
      ) : (
        <div className="h-64" role="img" aria-label={`${title}. Scatter plot of ${n} shots; the table below lists the same data by grind setting.`}>
          <ResponsiveContainer>
            <ScatterChart accessibilityLayer={false} margin={{ top: 8, right: 12, bottom: 22, left: 8 }}>
              <CartesianGrid stroke="#d8cfdf" vertical={false} />
              <XAxis dataKey="x" type={numericX ? 'number' : 'category'} allowDuplicatedCategory={false} domain={['auto', 'auto']} label={label(xLabel)} {...axis} />
              <YAxis dataKey="y" type="number" domain={yDomain ?? ['auto', 'auto']} allowDecimals={false} label={label(yLabel, true)} {...axis} />
              <Tooltip animationDuration={120} cursor={{ stroke: '#8b7a95' }} content={<Tip xLabel={xLabel} yLabel={yLabel} />} />
              {MARKS.map((m) => (
                <Scatter
                  key={m.shape}
                  data={points.filter((p) => judge(p.shot).mark === m.taste)}
                  shape={m.shape}
                  fill={m.fill}
                  stroke={INK}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  )
}

export default function Lab() {
  const shots = useShots()
  const [params, setParams] = useSearchParams()
  const pick = { bean: params.get('bean') ?? undefined, setup: params.get('setup') ?? undefined }
  if (!shots) return <Loading />
  if (!shots.length)
    return (
      <Page title="Charts">
        <Empty title="Nothing to draw yet">
          <p>Log a few shots with the same bag and you’ll see how the grind changes the time.</p>
          <LinkButton to="/log">Log shot</LinkButton>
        </Empty>
      </Page>
    )

  const beans = [...new Map(shots.map((s) => [s.beanId, s.bean.name])).entries()]
  const beanId = pick.bean ?? (shots[0] as Shot).beanId
  const ofBean = shots.filter((s) => s.beanId === beanId)
  const setups = [...new Map(ofBean.map((s) => [s.setupId, s.setup.grinder])).entries()]
  const setupId = setups.some(([id]) => id === pick.setup) ? pick.setup : setups[0]?.[0]
  const group = ofBean.filter((s) => s.setupId === setupId)
  // Same bag and grinder, with a similar dose and target weight.
  const ref = group[0]
  const comparable = ref ? group.filter((s) => Math.abs(s.doseG - ref.doseG) <= DOSE_TOLERANCE_G && Math.abs(targetYield(s) - targetYield(ref)) <= YIELD_TOLERANCE_G) : []
  const numeric = ref?.setup.grindKind === 'number' && comparable.every((s) => Number.isFinite(Number(s.grind)))
  const rated = comparable.filter((s) => s.rating !== undefined)
  const byGrind = [...Map.groupBy(comparable, (s) => s.grind)].sort(([a], [b]) => (numeric ? Number(a) - Number(b) : a.localeCompare(b)))

  return (
    <Page title="Charts">
      <form className="grid max-w-2xl grid-cols-2 gap-3" onSubmit={(e) => e.preventDefault()}>
        <Field label="Beans">
          {(p) => (
            <select {...p} className={inputClass} value={beanId} onChange={(e) => setParams({ bean: e.target.value }, { replace: true })}>
              {beans.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Grinder">
          {(p) => (
            <select {...p} className={inputClass} value={setupId} onChange={(e) => setParams({ bean: beanId, setup: e.target.value }, { replace: true })}>
              {setups.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </form>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 font-medium" aria-label="Key">
        {colourKey(comparable).map(({ mark, words }) => {
          const m = MARKS.find((x) => x.taste === mark) as (typeof MARKS)[number]
          return (
            <li key={m.shape} className="flex items-center gap-2">
              <svg aria-hidden viewBox="0 0 16 16" className="size-4 overflow-visible">
                <path d={OUTLINE[m.shape]} fill={m.fill} stroke={INK} strokeWidth={1.5} />
              </svg>
              {words}
            </li>
          )
        })}
      </ul>
      <div className={cn('grid gap-x-6 gap-y-4', rated.length > 1 && 'lg:grid-cols-2')}>
        <Chart
          id="c-time"
          title="Grind and time"
          n={comparable.length}
          hint="Log one more shot with this bag and grinder and you’ll see how the setting changes the time."
          numericX={numeric}
          xLabel={ref?.setup.finer ? `Grind (${ref.setup.finer} is finer)` : 'Grind'}
          yLabel="Time (s)"
          points={comparable
            .toSorted((a, b) => a.grind.localeCompare(b.grind, undefined, { numeric: true }))
            .map((s) => ({ x: numeric ? Number(s.grind) : s.grind, y: s.seconds, shot: s }))}
        />
        {rated.length > 1 ? (
          <Chart
            id="c-taste"
            title="Time and liking"
            n={rated.length}
            hint=""
            numericX
            xLabel="Time (s)"
            yLabel="Liking (out of 5)"
            yDomain={[1, 5]}
            points={rated.map((s) => ({ x: s.seconds, y: s.rating as number, shot: s }))}
          />
        ) : null}
      </div>
      <Panel className="overflow-x-auto">
        <table className={cn('w-full border-collapse text-left', rated.length && 'min-w-[26rem]')}>
          <caption className="mb-2 text-left text-2xl font-bold">Each grind setting</caption>
          <thead>
            <tr className="border-b border-edge text-muted">
              {['Grind', 'Shots', 'Usual time', 'Range', ...(rated.length ? ['Liking'] : [])].map((h) => (
                <th key={h} scope="col" className="py-2 pr-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num text-lg [&_td]:font-medium">
            {byGrind.map(([grind, ss]) => {
              const secs = ss.map((s) => s.seconds)
              const likes = ss.flatMap((s) => s.rating ?? [])
              return (
                <tr key={grind} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 pr-3 font-semibold">
                    {grind}
                  </th>
                  <td>{ss.length}</td>
                  <td>{median(secs)} s</td>
                  <td>{Math.min(...secs) === Math.max(...secs) ? '–' : `${Math.min(...secs)} to ${Math.max(...secs)} s`}</td>
                  {rated.length ? <td>{likes.length ? `${(likes.reduce((a, b) => a + b, 0) / likes.length).toFixed(1)}/5` : '–'}</td> : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      </Panel>
      {ref ? (
        <p className="max-w-prose text-muted">
          {comparable.length === group.length ? 'Showing every shot' : `Showing ${comparable.length} of ${group.length} shots`} with this bag and grinder
          {comparable.length === group.length
            ? '.'
            : `. The others used a different recipe: more than ${DOSE_TOLERANCE_G} g off ${ref.doseG} g in, or ${YIELD_TOLERANCE_G} g off ${targetYield(ref)} g out.`}
        </p>
      ) : null}
    </Page>
  )
}
