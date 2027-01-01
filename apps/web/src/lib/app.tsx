import type { Kind } from '@dialed/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session } from './auth'
import { DialedDb, type Entities, type SyncResult, sync, write } from './store'

type SyncState = SyncResult | 'syncing' | 'idle'
type App = {
  db: DialedDb
  session: Session
  syncState: SyncState
  syncNow: () => Promise<void>
  save: <K extends Kind>(kind: K, id: string, data: Entities[K] | null) => Promise<void>
}
const Ctx = createContext<App | null>(null)
export const useApp = () => useContext(Ctx) as App

export function AppProvider({ session, children }: { session: Session; children: ReactNode }) {
  const db = useMemo(() => new DialedDb(session.sub), [session.sub])
  const qc = useQueryClient()
  const [syncState, setSyncState] = useState<SyncState>('idle')

  const syncNow = useCallback(async () => {
    setSyncState('syncing')
    const hadWrites = (await db.outbox.count()) > 0
    const result = await sync(db)
    setSyncState(result)
    await qc.invalidateQueries()
    // Totals are rebuilt a moment after a save, so fetch them a bit later.
    if (hadWrites && result === 'synced') setTimeout(() => sync(db).then(() => qc.invalidateQueries()), 2500)
  }, [db, qc])

  const save = useCallback<App['save']>(
    async (kind, id, data) => {
      await write(db, kind, id, data)
      // Only wait for local reads. A fetch can hang with no signal.
      await Promise.all([kind, 'outbox'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
      void syncNow()
    },
    [db, qc, syncNow],
  )

  useEffect(() => {
    void syncNow()
    const onVisible = () => document.visibilityState === 'visible' && void syncNow()
    const onOnline = () => void syncNow()
    const onOffline = () => setSyncState('offline')
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [syncNow])

  const value = useMemo(() => ({ db, session, syncState, syncNow, save }), [db, session, syncState, syncNow, save])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// These read from the device, so they work offline.
const useLocal = <T,>(key: string, read: (db: DialedDb) => Promise<T>) => {
  const { db } = useApp()
  return useQuery({ queryKey: [key], queryFn: () => read(db), networkMode: 'always', staleTime: Number.POSITIVE_INFINITY }).data
}
export const useBeans = () => useLocal('beans', (db) => db.beans.toArray())
export const useSetups = () => useLocal('setups', (db) => db.setups.toArray())
export const useRecipes = () => useLocal('recipes', (db) => db.recipes.toArray())
export const useShots = () => useLocal('shots', (db) => db.shots.orderBy('brewedAt').reverse().toArray())
export const useAggregates = () => useLocal('aggregates', (db) => db.aggregates.toArray())
export const useOutbox = () => useLocal('outbox', (db) => db.outbox.orderBy('seq').toArray())
export const useExports = () => useLocal('exports', (db) => db.exports.toArray())
