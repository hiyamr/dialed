import { type BeanAggregate, median, type Shot, targetYield } from '@dialed/core'
import { pub } from './app'
import { type Blobs, type Change, SK, type Table, userPk } from './table'

// Rebuild each bag's totals from its shots instead of adjusting them.
// Repeated or late events then give the same result.
export async function recomputeAggregates(table: Table, changes: Change[]) {
  const touched = new Map<string, { pk: string; beanId: string }>()
  for (const c of changes) for (const i of [c.old, c.new]) if (i?.sk.startsWith(SK.shots)) touched.set(`${i.pk}|${i.beanId}`, { pk: i.pk, beanId: i.beanId as string })

  await Promise.all(
    [...touched.values()].map(async ({ pk, beanId }) => {
      const shots = (await table.query({ pk, index: 'byBean', prefix: `${beanId}#` })) as unknown as Shot[]
      const sk = SK.agg + beanId
      if (!shots.length) return table.delete(pk, sk)
      const rated = shots.filter((s) => s.rating !== undefined)
      const best = rated.reduce<Shot | undefined>((top, s) => (!top || (s.rating as number) >= (top.rating as number) ? s : top), undefined)
      const agg: BeanAggregate = {
        beanId,
        n: shots.length,
        medianSeconds: median(shots.map((s) => s.seconds)),
        ratedN: rated.length,
        avgRating: rated.length ? rated.reduce((sum, s) => sum + (s.rating as number), 0) / rated.length : undefined,
        bestShotId: best?.id,
        lastBrewedAt: (shots.at(-1) as Shot).brewedAt,
      }
      return table.put({ pk, sk, ...agg })
    }),
  )
}

// Writes the same key each time, so a repeated message does no harm.
export async function runExport(table: Table, blobs: Blobs, { sub, id }: { sub: string; id: string }, now = new Date()) {
  const pk = userPk(sub)
  const job = await table.get(pk, SK.exports + id)
  if (!job) return
  const list = async (prefix: string) => (await table.query({ pk, prefix })).map(pub)
  const [beans, setups, recipes, shots] = await Promise.all([list(SK.beans), list(SK.setups), list(SK.recipes), list(SK.shots)])
  await blobs.put(`exports/${sub}/${id}.json`, JSON.stringify({ exportedAt: now.toISOString(), beans, setups, recipes, shots }, null, 2), 'application/json')
  await table.put({ ...job, status: 'ready', readyAt: now.toISOString(), shotCount: shots.length })
}

export const datasetRow = (s: Shot) => ({
  shot_id: s.id,
  brewed_at: s.brewedAt,
  bean_id: s.beanId,
  bean_name: s.bean.name,
  roaster: s.bean.roaster,
  roast_date: s.bean.roastDate,
  setup_id: s.setupId,
  grinder: s.setup.grinder,
  machine: s.setup.machine,
  grind: s.grind,
  finer: s.setup.grindKind === 'number' ? s.setup.finer : null,
  dose_g: s.doseG,
  target_yield_g: targetYield(s),
  yield_g: s.yieldG,
  seconds: s.seconds,
  rating: s.rating ?? null,
  taste: s.taste ?? null,
  tds_pct: s.tdsPct ?? null,
  drink_style: s.drinkStyle ?? null,
})

const datasetKey = (sub: string) => `datasets/shots/user=${sub}/shots.jsonl`

export async function exportDataset(table: Table, blobs: Blobs, user?: string) {
  const items = user ? await table.query({ pk: userPk(user), prefix: SK.shots }) : await table.scan(SK.shots)
  const bySub = Map.groupBy(items, (i) => i.pk.slice(2))
  await Promise.all(
    [...bySub].map(([sub, rows]) => blobs.put(datasetKey(sub), rows.map((r) => JSON.stringify(datasetRow(r as unknown as Shot))).join('\n'), 'application/x-ndjson')),
  )
  // Someone with no shots left shouldn't keep an old snapshot.
  const stale = user ? (bySub.has(user) ? [] : [datasetKey(user)]) : (await blobs.list('datasets/shots/')).filter((k) => !bySub.has(k.split('user=')[1]?.split('/')[0] ?? ''))
  await Promise.all(stale.map((k) => blobs.delete(k)))
  return { users: bySub.size, count: items.length }
}

export const MIN_HOLDOUT = 5
export const MIN_IMPROVEMENT_S = 0.5
export type TrainMetrics = { status: 'ok' | 'insufficient_data'; n_train: number; n_holdout: number; baseline_mae?: number; candidate_mae?: number }

// Only use a trained model if it beat the median on this person's newest shots.
export async function acceptModel(blobs: Blobs, { user, runId }: { user: string; runId: string }) {
  const run = `models/${user}/runs/${runId}`
  const raw = await blobs.get(`${run}/metrics.json`)
  if (!raw) return { accepted: false, reason: 'no metrics were written by the training run' }
  const m = JSON.parse(raw) as TrainMetrics
  if (m.status !== 'ok') return { accepted: false, reason: 'insufficient history to train', metrics: m }
  if (m.n_holdout < MIN_HOLDOUT) return { accepted: false, reason: `only ${m.n_holdout} held-out shots, need ${MIN_HOLDOUT}`, metrics: m }
  if (m.candidate_mae === undefined || m.baseline_mae === undefined || m.candidate_mae > m.baseline_mae - MIN_IMPROVEMENT_S)
    return { accepted: false, reason: `candidate MAE ${m.candidate_mae} s did not beat baseline ${m.baseline_mae} s by ${MIN_IMPROVEMENT_S} s`, metrics: m }
  const model = await blobs.get(`${run}/model.json`)
  if (!model) return { accepted: false, reason: 'model file missing', metrics: m }
  await blobs.put(`models/${user}/current.json`, model, 'application/json')
  return { accepted: true, reason: `candidate MAE ${m.candidate_mae} s beat baseline ${m.baseline_mae} s`, metrics: m }
}
