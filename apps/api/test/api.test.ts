import { beforeEach, expect, test } from 'vitest'
import { type Deps, makeApi, type Provider } from '../src/app'
import { acceptModel, exportDataset, recomputeAggregates, runExport } from '../src/jobs'
import { type Change, MemoryBlobs, MemoryTable } from '../src/table'

let table: MemoryTable
let blobs: MemoryBlobs
let changes: Change[]
let queued: { sub: string; id: string }[]
let deps: Deps
let api: ReturnType<typeof makeApi>

beforeEach(() => {
  table = new MemoryTable()
  blobs = new MemoryBlobs()
  changes = []
  queued = []
  table.onChange = (c) => changes.push(c)
  deps = { table, blobs, enqueueExport: async (m) => void queued.push(m), now: () => new Date('2026-12-09T08:00:00Z') }
  api = makeApi(deps)
})

async function call(sub: string | undefined, method: string, path: string, body?: unknown) {
  const res = await api({
    rawPath: path,
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: { http: { method }, authorizer: sub ? { jwt: { claims: { sub } } } : undefined },
  } as never)
  return { status: res.statusCode, body: res.body && res.headers?.['content-type'] === 'application/json' ? JSON.parse(res.body) : res.body }
}
// Delivers everything twice, like a real stream might.
async function drainStream() {
  const batch = changes.splice(0)
  await recomputeAggregates(table, batch)
  await recomputeAggregates(table, batch)
  changes.length = 0
}

const bean = { name: 'Red Brick', roaster: 'Square Mile', roastDate: '2026-11-20' }
const setup = { machine: 'Gaggia Classic', grinder: 'Niche Zero', grindKind: 'number', finer: 'lower' }
const shot = (over = {}) => ({ brewedAt: '2026-12-09T07:30:00.000Z', beanId: 'bean-0001', setupId: 'setup-0001', grind: '12', doseG: 18, yieldG: 36, seconds: 28, ...over })

async function seed(sub = 'sam') {
  await call(sub, 'PUT', '/api/beans/bean-0001', { data: bean, opId: 'opid-000-bean-1' })
  await call(sub, 'PUT', '/api/setups/setup-0001', { data: setup, opId: 'opid-000-setup-1' })
}
const aggregate = async (sub = 'sam') => (await call(sub, 'GET', '/api/state')).body.aggregates[0]

test('rejects requests without a verified subject', async () => {
  expect((await call(undefined, 'GET', '/api/state')).status).toBe(401)
})

test('the shop coffee list is only for signed-in people, and empty until one is uploaded', async () => {
  expect((await call('sam', 'GET', '/api/coffees')).body).toEqual({ list: [], photos: {} })
  await blobs.put('shared/coffees.json', JSON.stringify({ list: [bean], photos: {} }))
  expect((await call(undefined, 'GET', '/api/coffees')).status).toBe(401)
  expect((await call('eve', 'GET', '/api/coffees')).body.list).toEqual([bean])
})

test('replaying an offline save creates exactly one shot', async () => {
  await seed()
  const write = { data: shot(), opId: 'opid-000-shot-1' }
  const first = await call('sam', 'PUT', '/api/shots/shot-0001', write)
  const replay = await call('sam', 'PUT', '/api/shots/shot-0001', write)
  expect(first.status).toBe(200)
  expect(replay.body).toEqual(first.body)
  expect(replay.body.version).toBe(1)
  expect((await call('sam', 'GET', '/api/shots')).body.shots).toHaveLength(1)
})

test('validates input and unknown references with field-level errors', async () => {
  await seed()
  const bad = await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ doseG: -1 }), opId: 'opid-000-shot-1' })
  expect(bad.status).toBe(400)
  expect(bad.body.issues[0].path).toBe('data.doseG')
  const orphan = await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ beanId: 'bean-9999' }), opId: 'opid-000-shot-2' })
  expect(orphan.body.issues[0].path).toBe('beanId')
})

test('a stale edit is a conflict, not a silent overwrite', async () => {
  await seed()
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot(), opId: 'opid-000-1' })
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ seconds: 30 }), opId: 'opid-000-2', baseVersion: 1 })
  const stale = await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ seconds: 99 }), opId: 'opid-000-3', baseVersion: 1 })
  expect(stale.status).toBe(409)
  expect(stale.body.current.seconds).toBe(30)
})

test('shots keep the bean and grinder as they were when brewed', async () => {
  await seed()
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot(), opId: 'opid-000-1' })
  await call('sam', 'PUT', '/api/setups/setup-0001', { data: { ...setup, grinder: 'DF64', finer: 'higher' }, opId: 'opid-000-setup-2' })
  await call('sam', 'DELETE', '/api/beans/bean-0001')
  const edited = await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ notes: 'still editable' }), opId: 'opid-000-2' })
  expect(edited.body.setup.grinder).toBe('Niche Zero')
  expect(edited.body.bean.name).toBe('Red Brick')
})

test('editing or deleting a shot updates analytics, even with duplicate stream delivery', async () => {
  await seed()
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ rating: 3 }), opId: 'opid-000-1' })
  await call('sam', 'PUT', '/api/shots/shot-0002', { data: shot({ brewedAt: '2026-12-09T07:45:00.000Z', seconds: 32, rating: 5 }), opId: 'opid-000-2' })
  await drainStream()
  expect(await aggregate()).toMatchObject({ n: 2, medianSeconds: 30, avgRating: 4, bestShotId: 'shot-0002' })

  await call('sam', 'PUT', '/api/shots/shot-0002', { data: shot({ brewedAt: '2026-12-09T07:45:00.000Z', seconds: 40, rating: 1 }), opId: 'opid-000-3' })
  await drainStream()
  expect(await aggregate()).toMatchObject({ n: 2, medianSeconds: 34, avgRating: 2, bestShotId: 'shot-0001' })

  await call('sam', 'DELETE', '/api/shots/shot-0002')
  await drainStream()
  expect(await aggregate()).toMatchObject({ n: 1, medianSeconds: 28, bestShotId: 'shot-0001' })

  await call('sam', 'DELETE', '/api/shots/shot-0001')
  await drainStream()
  expect(await aggregate()).toBeUndefined()
})

test('a second account cannot read, change or export the first account’s data', async () => {
  await seed()
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot(), opId: 'opid-000-1' })
  const exp = await call('sam', 'POST', '/api/exports')
  await runExport(table, blobs, queued[0] as never)
  await runExport(table, blobs, queued[0] as never)

  const mine = await call('sam', 'GET', `/api/exports/${exp.body.id}/download`)
  expect(mine.status).toBe(200)
  expect(mine.body.shots).toHaveLength(1)

  expect((await call('eve', 'GET', '/api/shots')).body.shots).toEqual([])
  expect((await call('eve', 'GET', '/api/state')).body).toMatchObject({ beans: [], exports: [] })
  expect((await call('eve', 'GET', `/api/exports/${exp.body.id}/download`)).status).toBe(404)
  // Eve writing to the same id gets a separate copy.
  expect((await call('eve', 'PUT', '/api/shots/shot-0001', { data: shot(), opId: 'opid-000-eve' })).status).toBe(400)
  await call('eve', 'DELETE', '/api/shots/shot-0001')
  expect((await call('sam', 'GET', '/api/shots')).body.shots).toHaveLength(1)
  expect(await blobs.list('exports/eve/')).toEqual([])
})

test('an export leaves the list when its file does, after seven days', async () => {
  const { id } = (await call('sam', 'POST', '/api/exports')).body
  const listed = async () => (await call('sam', 'GET', '/api/state')).body.exports.map((e: { id: string }) => e.id)
  deps.now = () => new Date('2026-12-16T07:59:00Z')
  expect(await listed()).toEqual([id])
  deps.now = () => new Date('2026-12-16T08:01:00Z')
  expect(await listed()).toEqual([])
})

test('history comes back newest first', async () => {
  await seed()
  await call('sam', 'PUT', '/api/beans/bean-0002', { data: { ...bean, name: 'Sweetshop' }, opId: 'opid-000-bean-2' })
  await call('sam', 'PUT', '/api/shots/shot-0001', { data: shot({ brewedAt: '2026-11-01T08:00:00.000Z' }), opId: 'opid-000-1' })
  await call('sam', 'PUT', '/api/shots/shot-0002', { data: shot({ beanId: 'bean-0002' }), opId: 'opid-000-2' })
  expect((await call('sam', 'GET', '/api/shots')).body.shots.map((s: { id: string }) => s.id)).toEqual(['shot-0002', 'shot-0001'])
})

const q = { beanId: 'bean-0001', setupId: 'setup-0001', grind: '12', doseG: 18, yieldG: 36 }
async function threeShots() {
  await seed()
  for (const [i, seconds] of [26, 28, 33].entries())
    await call('sam', 'PUT', `/api/shots/shot-000${i}`, { data: shot({ brewedAt: `2026-12-0${i + 1}T08:00:00.000Z`, seconds }), opId: `opid-000-${i}` })
}

test('prediction says insufficient history, then uses the median baseline', async () => {
  await seed()
  expect((await call('sam', 'POST', '/api/predict', q)).body).toEqual({ source: 'insufficient_history', n: 0, needed: 3 })
  await threeShots()
  expect((await call('sam', 'POST', '/api/predict', q)).body).toEqual({ source: 'baseline', seconds: 28, n: 3 })
})

const model = (metrics: object) =>
  JSON.stringify({
    version: 1,
    runId: 'run-1',
    trainedAt: '',
    intercept: 30,
    metrics,
    numeric: { dose: { mean: 18, scale: 1 }, yield: { mean: 36, scale: 1 }, grindBySetup: { 'setup-0001': { mean: -12, scale: 1 } } },
    coef: { dose: 0, yield: 0, grind: 2, bean: {}, setup: { 'setup-0001': 0 }, label: {} },
  })

test('too little data or a candidate that loses keeps the baseline active', async () => {
  await threeShots()
  const run = 'models/sam/runs/run-1'
  await blobs.put(`${run}/model.json`, model({ n_train: 40, n_holdout: 10, baseline_mae: 2, candidate_mae: 2.4 }))

  await blobs.put(`${run}/metrics.json`, JSON.stringify({ status: 'insufficient_data', n_train: 6, n_holdout: 0 }))
  expect(await acceptModel(blobs, { user: 'sam', runId: 'run-1' })).toMatchObject({ accepted: false, reason: 'insufficient history to train' })

  await blobs.put(`${run}/metrics.json`, JSON.stringify({ status: 'ok', n_train: 40, n_holdout: 10, baseline_mae: 2, candidate_mae: 2.4 }))
  const lost = await acceptModel(blobs, { user: 'sam', runId: 'run-1' })
  expect(lost.accepted).toBe(false)
  expect(lost.reason).toContain('did not beat baseline')

  await blobs.put(`${run}/metrics.json`, JSON.stringify({ status: 'ok', n_train: 40, n_holdout: 3, baseline_mae: 3, candidate_mae: 1 }))
  expect((await acceptModel(blobs, { user: 'sam', runId: 'run-1' })).accepted).toBe(false)

  expect(await blobs.get('models/sam/current.json')).toBeUndefined()
  expect((await call('sam', 'POST', '/api/predict', q)).body.source).toBe('baseline')
})

test('an accepted model serves predictions, for its owner only', async () => {
  await threeShots()
  const metrics = { status: 'ok', n_train: 40, n_holdout: 10, baseline_mae: 3, candidate_mae: 1.5 }
  await blobs.put('models/sam/runs/run-1/metrics.json', JSON.stringify(metrics))
  await blobs.put('models/sam/runs/run-1/model.json', model(metrics))
  expect((await acceptModel(blobs, { user: 'sam', runId: 'run-1' })).accepted).toBe(true)
  api = makeApi(deps)
  expect((await call('sam', 'POST', '/api/predict', { ...q, grind: '11' })).body).toEqual({ source: 'model', seconds: 32, n: 40, maeS: 1.5 })
  expect((await call('eve', 'POST', '/api/predict', q)).body.source).toBe('insufficient_history')
})

async function thenAFastOne() {
  await threeShots()
  await call('sam', 'PUT', '/api/shots/shot-0009', { data: shot({ brewedAt: '2026-12-08T08:00:00.000Z', seconds: 21 }), opId: 'opid-000-9' })
}
const ask = () => call('sam', 'POST', '/api/assistant', { question: 'This tasted sour. What should I try next?', beanId: 'bean-0001' })
const ask2 = (question: string) => call('sam', 'POST', '/api/assistant', { question, beanId: 'bean-0001' })
const withAssistant = (provider: Provider | undefined, over = {}) => {
  deps.assistant = { enabled: true, provider, userMonthlyLimit: 2, globalMonthlyLimit: 100, ...over }
  api = makeApi(deps)
}
const answer = (o: object) => JSON.stringify({ adjustment: 'Grind finer: 11', keepFixed: 'Dose 18 g, 36 g out', why: 'Your 26 s shot was sour', shotIds: [], ...o })

test('assistant with empty history gives general advice and cites nothing', async () => {
  withAssistant(async () => answer({ shotIds: ['shot-made-up'] }))
  const { body } = await ask()
  expect(body.aiStatus).toBe('ok')
  expect(body.suggestion).toMatchObject({ source: 'ai', shotIds: [] })
})

test('assistant citations are validated against the caller’s own shots', async () => {
  await thenAFastOne()
  await call('eve', 'PUT', '/api/beans/bean-0001', { data: bean, opId: 'opid-000-b' })
  await call('eve', 'PUT', '/api/setups/setup-0001', { data: setup, opId: 'opid-000-s' })
  await call('eve', 'PUT', '/api/shots/shot-eve-1', { data: shot(), opId: 'opid-000-e' })
  let seen = ''
  withAssistant(async (req) => {
    seen = req.user
    return `Sure! ${answer({ shotIds: ['shot-0000', 'shot-eve-1', 'shot-nope'] })}`
  })
  const { body } = await ask()
  expect(body.suggestion).toMatchObject({ source: 'ai', shotIds: ['shot-0000'] })
  expect(seen).not.toContain('shot-eve-1')
})

test('assistant accepts what to keep the same as a list, which the real model sometimes sends', async () => {
  withAssistant(async () => answer({ keepFixed: ['Dose', 'yield'] }))
  expect((await ask()).body).toMatchObject({ aiStatus: 'ok', suggestion: { source: 'ai', keepFixed: 'Dose, yield' } })
})

test('assistant can simply answer, and still only cites the caller’s own shots', async () => {
  await threeShots()
  withAssistant(async () => JSON.stringify({ reply: 'Hi! How did your last coffee taste?', shotIds: ['shot-0001', 'shot-made-up'] }))
  const { body } = await ask()
  expect(body).toEqual({ aiStatus: 'ok', reply: 'Hi! How did your last coffee taste?', shotIds: ['shot-0001'] })
  withAssistant(async () => JSON.stringify({ reply: 'Try grinding finer.' }), { userMonthlyLimit: 9 }) // backwards: the newest ran 33 s
  expect((await ask2('How did it go?')).body).toMatchObject({ aiStatus: 'unavailable', suggestion: { source: 'rules' } })
  expect((await ask2('What does finer mean?')).body.aiStatus).toBe('ok')
})

test('assistant is told what was said before, and a follow-up keeps the taste it was about', async () => {
  await thenAFastOne()
  let seen = ''
  withAssistant(async (req) => {
    seen = req.user
    return answer({ adjustment: 'Grind a little finer' })
  })
  const history = [
    { from: 'you', text: 'It tasted sour' },
    { from: 'ai', text: 'Grind a little finer.' },
  ]
  const send = (h: unknown) => call('sam', 'POST', '/api/assistant', { question: 'How much?', beanId: 'bean-0001', history: h })
  expect((await send(history)).body).toMatchObject({ aiStatus: 'ok', suggestion: { source: 'ai' } })
  expect(JSON.parse(seen)).toMatchObject({ conversationSoFar: history, standardAdvice: { adjustment: expect.stringContaining('finer') } })
  expect((await send(Array(9).fill(history[0]))).status).toBe(400)
})

test('assistant advice that turns the grinder the wrong way is thrown out', async () => {
  await threeShots()
  const bitter = () => call('sam', 'POST', '/api/assistant', { question: 'It tasted bitter', beanId: 'bean-0001' })
  withAssistant(async () => answer({ adjustment: 'Grind finer', why: 'A finer grind will speed it up' }))
  expect((await bitter()).body).toMatchObject({ aiStatus: 'unavailable', suggestion: { source: 'rules', adjustment: expect.stringContaining('coarser') } })
  withAssistant(async () => answer({ adjustment: 'Grind a little coarser', why: 'It ran slowly' }))
  expect((await bitter()).body).toMatchObject({ aiStatus: 'ok', suggestion: { source: 'ai' } })
})

test('a slow shot that tasted sour is not blamed on the grind', async () => {
  await threeShots()
  withAssistant(async () => answer({ adjustment: 'Grind finer', why: 'It ran too quickly' }))
  expect((await ask()).body).toMatchObject({ aiStatus: 'unavailable', suggestion: { source: 'rules', adjustment: expect.stringContaining('Spread the coffee evenly') } })
  withAssistant(async () => answer({ adjustment: 'Spread and tamp evenly', why: 'Sour is unusual at 33 s' }))
  expect((await ask()).body).toMatchObject({ aiStatus: 'ok', suggestion: { source: 'ai' } })
})

test('assistant advice with a grind number has to go the right way', async () => {
  await thenAFastOne()
  withAssistant(async () => answer({ adjustment: 'Set the grind to 13', why: 'A finer grind slows it down' }))
  expect((await ask()).body.aiStatus).toBe('unavailable')
  withAssistant(async () => answer({ adjustment: 'Set the grind to 11', why: 'A finer grind slows it down' }))
  expect((await ask()).body.aiStatus).toBe('ok')
})

test('assistant enforces the quota before calling the provider', async () => {
  await thenAFastOne()
  let calls = 0
  withAssistant(async () => {
    calls++
    return answer({})
  })
  await ask()
  await ask()
  const { status, body } = await ask()
  expect(calls).toBe(2)
  expect(status).toBe(200)
  expect(body.aiStatus).toBe('quota')
  expect(body.suggestion.source).toBe('rules')
  expect(body.suggestion.adjustment).toContain('finer')
})

test('assistant falls back to rules on provider failure, bad output, or when disabled', async () => {
  await threeShots()
  withAssistant(async () => Promise.reject(new Error('ThrottlingException')))
  expect((await ask()).body).toMatchObject({ aiStatus: 'unavailable', suggestion: { source: 'rules', shotIds: ['shot-0002'] } })
  withAssistant(async () => 'I cannot answer in JSON')
  expect((await ask()).body.aiStatus).toBe('unavailable')
  withAssistant(async () => answer({}), { enabled: false })
  expect((await ask()).body.aiStatus).toBe('disabled')
  expect((await call('sam', 'POST', '/api/assistant', { question: 'x'.repeat(501) })).status).toBe(400)
})

test('the dataset snapshot follows edits and deletes and keeps people apart', async () => {
  await threeShots()
  expect(await exportDataset(table, blobs)).toEqual({ users: 1, count: 3 })
  const rows = (await blobs.get('datasets/shots/user=sam/shots.jsonl'))?.split('\n').map((l) => JSON.parse(l))
  expect(rows?.[0]).toMatchObject({ grinder: 'Niche Zero', finer: 'lower', dose_g: 18, target_yield_g: 36, seconds: 26 })
  for (const i of [0, 1, 2]) await call('sam', 'DELETE', `/api/shots/shot-000${i}`)
  await exportDataset(table, blobs)
  expect(await blobs.list('datasets/')).toEqual([])
})
