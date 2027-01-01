import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// Everything a person owns is under pk = U#<their id>, so no query can reach someone else's data.
// sk is BEAN#, SETUP#, RECIPE#, SHOT# or EXPORT# plus an id, AGG#BEAN#<bean id>, or QUOTA#<yyyy-mm>.
// Shots are also indexed by time (t) and by bag (b).
export type Item = { pk: string; sk: string; [k: string]: unknown }
export type Query = { pk: string; index?: keyof typeof INDEX_ATTR; prefix?: string; desc?: boolean }
export type Change = { old?: Item; new?: Item }
export class ConditionFailed extends Error {}

export const INDEX_ATTR = { byTime: 't', byBean: 'b' } as const
export const SK = { beans: 'BEAN#', setups: 'SETUP#', recipes: 'RECIPE#', shots: 'SHOT#', agg: 'AGG#BEAN#', exports: 'EXPORT#', quota: 'QUOTA#' } as const
export const userPk = (sub: string) => `U#${sub}`

export interface Table {
  get(pk: string, sk: string): Promise<Item | undefined>
  // absent: only create. version: only replace that version.
  put(item: Item, cond?: { absent?: boolean; version?: number }): Promise<void>
  delete(pk: string, sk: string): Promise<void>
  query(q: Query): Promise<Item[]>
  // Adds 1 to n, or throws ConditionFailed at max.
  increment(pk: string, sk: string, max: number): Promise<number>
  scan(skPrefix: string): Promise<Item[]>
}

export interface Blobs {
  get(key: string): Promise<string | undefined>
  put(key: string, body: string, contentType?: string): Promise<void>
  delete(key: string): Promise<void>
  list(prefix: string): Promise<string[]>
}

export class MemoryTable implements Table {
  private items = new Map<string, Item>()
  onChange?: (c: Change) => void

  constructor(private file?: string) {
    if (!file) return
    try {
      for (const i of JSON.parse(readFileSync(file, 'utf8')) as Item[]) this.items.set(`${i.pk}|${i.sk}`, i)
    } catch {} // no file yet
  }
  private commit(old: Item | undefined, next: Item | undefined, key: string) {
    if (next) this.items.set(key, next)
    else this.items.delete(key)
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify([...this.items.values()]))
    }
    this.onChange?.({ old, new: next })
  }
  async get(pk: string, sk: string) {
    const i = this.items.get(`${pk}|${sk}`)
    return i && structuredClone(i)
  }
  async put(item: Item, cond?: { absent?: boolean; version?: number }) {
    const key = `${item.pk}|${item.sk}`
    const old = this.items.get(key)
    if (cond?.absent && old) throw new ConditionFailed()
    if (cond?.version !== undefined && old?.version !== cond.version) throw new ConditionFailed()
    this.commit(old, JSON.parse(JSON.stringify(item)), key)
  }
  async delete(pk: string, sk: string) {
    const key = `${pk}|${sk}`
    const old = this.items.get(key)
    if (old) this.commit(old, undefined, key)
  }
  async query({ pk, index, prefix, desc }: Query) {
    const attr = index ? INDEX_ATTR[index] : 'sk'
    const out = [...this.items.values()]
      .filter((i) => {
        const v = i[attr]
        if (i.pk !== pk || typeof v !== 'string') return false
        return !prefix || v.startsWith(prefix)
      })
      .sort((x, y) => ((x[attr] as string) < (y[attr] as string) ? -1 : 1))
    return structuredClone(desc ? out.reverse() : out)
  }
  async increment(pk: string, sk: string, max: number) {
    const old = this.items.get(`${pk}|${sk}`)
    const n = ((old?.n as number) ?? 0) + 1
    if (n > max) throw new ConditionFailed()
    this.commit(old, { pk, sk, n }, `${pk}|${sk}`)
    return n
  }
  async scan(skPrefix: string) {
    return structuredClone([...this.items.values()].filter((i) => i.sk.startsWith(skPrefix)))
  }
}

export class MemoryBlobs implements Blobs {
  files = new Map<string, string>()
  async get(key: string) {
    return this.files.get(key)
  }
  async put(key: string, body: string) {
    this.files.set(key, body)
  }
  async delete(key: string) {
    this.files.delete(key)
  }
  async list(prefix: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(prefix))
  }
}
