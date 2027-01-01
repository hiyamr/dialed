// Development only. Runs the real handlers with a fake sign-in that trusts any name.
import { createServer } from 'node:http'
import { makeApi, type Provider } from '../app'
import { recomputeAggregates, runExport } from '../jobs'
import { SK } from '../table'
import { FileBlobs, LOCAL_DIR, openLocalTable } from './store'

if (process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NODE_ENV === 'production') throw new Error('The local dev server must not run in production')

const table = openLocalTable()
const blobs = new FileBlobs()
// Deliver every change twice, because real streams sometimes do.
table.onChange = (c) => {
  if ((c.old ?? c.new)?.sk.startsWith(SK.shots)) queueMicrotask(() => recomputeAggregates(table, [c]).then(() => recomputeAggregates(table, [c])))
}

// DIALED_AI can be off (default), fake or fail.
const mode = process.env.DIALED_AI ?? 'off'
const fake: Provider = async ({ user }) => {
  if (mode === 'fail') throw new Error('simulated provider outage')
  const first = JSON.parse(user).shots[0]
  return JSON.stringify({
    adjustment: '[fake model] Grind one small step finer.',
    keepFixed: 'Dose and beverage weight.',
    why: 'Canned local answer: no model was called.',
    shotIds: first ? [first.id] : [],
  })
}
const api = makeApi({
  table,
  blobs,
  enqueueExport: async (m) => void setTimeout(() => runExport(table, blobs, m), 500),
  assistant: { enabled: mode !== 'off', provider: fake, userMonthlyLimit: Number(process.env.DIALED_AI_LIMIT ?? 30), globalMonthlyLimit: 1000 },
})

const port = Number(process.env.PORT ?? 8787)
// Node drops idle connections after 5 s, which can cut off a client just as it reuses one.
createServer({ keepAliveTimeout: 60_000 }, async (req, res) => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c)
  const url = new URL(req.url ?? '/', 'http://local')
  const name = /^Bearer dev\.([a-z0-9-]{1,32})$/.exec(req.headers.authorization ?? '')?.[1]
  const out = await api({
    rawPath: url.pathname,
    body: Buffer.concat(chunks).toString() || undefined,
    isBase64Encoded: false,
    requestContext: { http: { method: req.method }, authorizer: name ? { jwt: { claims: { sub: `dev-${name}` } } } : undefined },
  } as never)
  res.writeHead(out.statusCode ?? 200, out.headers as Record<string, string>).end(out.body)
}).listen(port, '127.0.0.1', () => console.log(`Dialed dev API (development sign-in, no AWS) on http://127.0.0.1:${port}  data: ${LOCAL_DIR}`))
