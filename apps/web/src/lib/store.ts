// Saves go to IndexedDB first, then to the API in order. Each person has their own database.
import type { Bean, BeanAggregate, Kind, Recipe, Setup, Shot } from '@dialed/core'
import Dexie, { type Table } from 'dexie'
import { accessToken, getConfig } from './auth'

export type Op = { seq?: number; opId: string; kind: Kind; id: string; type: 'put' | 'delete'; data?: unknown; baseVersion?: number; error?: string }
export type ExportJob = { id: string; status: 'queued' | 'ready'; requestedAt: string; shotCount?: number }
export type Entities = { beans: Bean; setups: Setup; recipes: Recipe; shots: Shot }

export class DialedDb extends Dexie {
  beans!: Table<Bean, string>
  setups!: Table<Setup, string>
  recipes!: Table<Recipe, string>
  shots!: Table<Shot, string>
  aggregates!: Table<BeanAggregate, string>
  exports!: Table<ExportJob, string>
  outbox!: Table<Op, number>
  kv!: Table<{ key: string; value: unknown }, string>
  constructor(sub: string) {
    super(`dialed-${sub}`)
    this.version(1).stores({ beans: 'id', setups: 'id', recipes: 'id', shots: 'id, brewedAt, beanId', aggregates: 'beanId', exports: 'id', outbox: '++seq, id', kv: 'key' })
  }
}

// randomUUID() only works on https and localhost, so it fails on a phone at http://<ip>.
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; issues?: { path: string; message: string }[]; current?: unknown },
  ) {
    super(body.issues?.map((i) => `${i.path}: ${i.message}`).join('; ') || body.error || `Request failed (${status})`)
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await accessToken()
  if (!token) throw new ApiError(401, { error: 'Sign in again to sync' })
  const base = import.meta.env.DEV ? '' : (await getConfig()).apiUrl
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})))
  return res.status === 204 ? (undefined as T) : res.headers.get('content-disposition') ? ((await res.blob()) as T) : res.json()
}

export async function write<K extends Kind>(db: DialedDb, kind: K, id: string, data: Entities[K] | null) {
  await db.transaction('rw', db[kind] as Table, db.outbox, async () => {
    const current = await (db[kind] as Table<Entities[K], string>).get(id)
    // A newer edit replaces one the server refused.
    await db.outbox
      .where('id')
      .equals(id)
      .and((o) => !!o.error)
      .delete()
    if (data) await (db[kind] as Table).put(data)
    else await (db[kind] as Table).delete(id)
    const { id: _id, version: _v, createdAt: _c, updatedAt: _u, bean: _b, setup: _s, ...input } = (data ?? {}) as Record<string, unknown>
    await db.outbox.add({ opId: newId(), kind, id, type: data ? 'put' : 'delete', data: data ? input : undefined, baseVersion: current?.version || undefined })
  })
}

export type SyncResult = 'synced' | 'offline' | 'signed-out' | 'failed'
let running: Promise<SyncResult> | undefined
let again = false

// Sends the queue, then refreshes. Calling it mid-run makes it go round again.
export function sync(db: DialedDb): Promise<SyncResult> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    let result: SyncResult
    do {
      again = false
      result = await run(db)
    } while (again)
    running = undefined
    return result
  })()
  return running
}

async function run(db: DialedDb): Promise<SyncResult> {
  try {
    const blocked = new Set<string>() // waiting for the person to decide
    for (const seq of await db.outbox.orderBy('seq').primaryKeys()) {
      const op = await db.outbox.get(seq) // read it now, an earlier edit may have changed its version
      if (!op) continue
      if (op.error || blocked.has(op.id)) {
        blocked.add(op.id)
        continue
      }
      try {
        // Safe to resend: the server applies each opId once.
        const saved =
          op.type === 'put'
            ? await api<{ id: string; version: number }>('PUT', `/${op.kind}/${op.id}`, { data: op.data, opId: op.opId, baseVersion: op.baseVersion })
            : await api<undefined>('DELETE', `/${op.kind}/${op.id}`)
        await db.transaction('rw', db[op.kind] as Table, db.outbox, async () => {
          await db.outbox.delete(seq)
          const later = await db.outbox.where('id').equals(op.id).count()
          if (saved && !later) await (db[op.kind] as Table).put(saved)
          // Later edits build on the version this one became.
          else if (saved) await db.outbox.where('id').equals(op.id).modify({ baseVersion: saved.version })
        })
      } catch (e) {
        if (!(e instanceof ApiError) || e.status >= 500 || e.status === 401 || e.status === 429) throw e
        await db.outbox.update(seq, { error: e.status === 409 ? 'This was changed on another device since you edited it.' : e.message })
        blocked.add(op.id)
      }
    }
    const [state, { shots }] = await Promise.all([
      api<{ beans: Bean[]; setups: Setup[]; recipes: Recipe[]; aggregates: BeanAggregate[]; exports: ExportJob[] }>('GET', '/state'),
      api<{ shots: Shot[] }>('GET', '/shots'),
    ])
    await db.transaction('rw', [db.beans, db.setups, db.recipes, db.shots, db.aggregates, db.exports, db.outbox], async () => {
      const pending = new Set((await db.outbox.toArray()).map((o) => o.id))
      for (const [table, rows] of [
        [db.beans, state.beans],
        [db.setups, state.setups],
        [db.recipes, state.recipes],
        [db.shots, shots],
      ] as [Table<{ id: string }, string>, { id: string }[]][]) {
        // Take the server's copy unless there are unsent changes here.
        const keep = new Set(rows.map((r) => r.id))
        await table.bulkPut(rows.filter((r) => !pending.has(r.id)))
        await table.bulkDelete((await table.toCollection().primaryKeys()).filter((id) => !keep.has(id) && !pending.has(id)))
      }
      await db.aggregates.clear()
      await db.aggregates.bulkPut(state.aggregates)
      await db.exports.clear()
      await db.exports.bulkPut(state.exports)
    })
    return 'synced'
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return 'signed-out'
    if (e instanceof TypeError) return 'offline' // keep the queue and try later
    console.error('sync failed', e)
    return 'failed'
  }
}
