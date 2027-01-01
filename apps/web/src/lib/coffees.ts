import type { Bean, BeanInput, Shot } from '@dialed/core'
import { useQuery } from '@tanstack/react-query'
import { useApp } from './app'
import { key } from './gear'
import { api, type DialedDb } from './store'

export type Coffee = Omit<BeanInput, 'roastDate'>

type Named = Pick<Coffee, 'name' | 'roaster'>
const slug = (c: Named) => `${key(c.roaster)}-${key(c.name)}`

type Shops = { list: Coffee[]; photos: Record<string, string> }
const NONE: Shops = { list: [], photos: {} }
const WEEK = 7 * 86_400_000

async function download(db: DialedDb) {
  const shops = await api<Shops>('GET', '/coffees')
  // Don't keep an empty list, or one added later would never show.
  if (shops.list.length) await db.kv.put({ key: 'coffees', value: { at: Date.now(), shops } }).catch(() => {})
  return shops
}

// The coffee list is private, so it comes from the API after sign-in.
const useShops = () => {
  const { db } = useApp()
  const { data, isError } = useQuery({
    queryKey: ['coffees'],
    queryFn: async () => {
      const kept = (await db.kv.get('coffees'))?.value as { at: number; shops: Shops } | undefined
      if (!kept) return Promise.race([download(db), new Promise<never>((_, no) => setTimeout(() => no(new Error('Coffee list took too long')), 8000))])
      if (import.meta.env.DEV || Date.now() - kept.at > WEEK) void download(db).catch(() => {})
      return kept.shops
    },
    networkMode: 'always',
    staleTime: 'static',
    retry: false,
  })
  return data ?? (isError ? NONE : undefined)
}
export const useCoffees = () => useShops()?.list
export const useCoffeePhoto = (c: Named) => {
  const shops = useShops()
  return shops && (shops.photos[slug(c)] ?? null)
}

export const pastCoffees = (beans: Bean[], shots: Shot[]): Coffee[] => {
  const newest = [...beans, ...shots.map((s) => s.bean)].sort((a, b) => b.roastDate.localeCompare(a.roastDate))
  const seen = new Map<string, Coffee>()
  for (const { name, roaster, origin, process, roastLevel, tastingNotes } of newest) {
    const k = `${key(roaster)}|${key(name)}`
    if (!seen.has(k)) seen.set(k, { name, roaster, origin, process, roastLevel, tastingNotes })
  }
  return [...seen.values()]
}
