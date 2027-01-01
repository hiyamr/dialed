import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, Confirm, Page, Panel, when } from '../components/ui'
import { useApp, useExports, useOutbox } from '../lib/app'
import { signOut } from '../lib/auth'
import { api } from '../lib/store'

const KIND = { beans: 'Beans', setups: 'Kit', recipes: 'Recipe', shots: 'Shot' }
const STATE = {
  idle: 'Not synced yet.',
  syncing: 'Syncing…',
  synced: 'All saved.',
  offline: 'You’re offline. New shots stay on this device and send themselves when you’re back.',
  failed: 'Sync didn’t work just now. Nothing is lost, and it will try again.',
  'signed-out': 'You’ve been signed out. Sign in again to sync. Nothing on this device is lost.',
}

export function Account() {
  const { db, session, syncState, syncNow } = useApp()
  const outbox = useOutbox() ?? []
  const exports = useExports() ?? []
  const qc = useQueryClient()
  const [discarding, setDiscarding] = useState<number>()
  const request = useMutation({ mutationFn: () => api('POST', '/exports'), onSuccess: () => setTimeout(syncNow, 1500) })
  const download = useMutation({
    mutationFn: async (id: string) => {
      const url = URL.createObjectURL(await api<Blob>('GET', `/exports/${id}/download`))
      Object.assign(document.createElement('a'), { href: url, download: `dialed-export-${id}.json` }).click()
      URL.revokeObjectURL(url)
    },
  })
  const resolve = async (seq: number, keep: boolean) => {
    // Keep mine resends without the version check. Discard takes the server's copy.
    if (keep) await db.outbox.update(seq, { error: undefined, baseVersion: undefined })
    else await db.outbox.delete(seq)
    await qc.invalidateQueries()
    await syncNow()
  }

  return (
    <Page title="Account" back="/" lead={`Signed in as ${session.label}`}>
      <Panel aria-labelledby="sync-h" className="space-y-4">
        <h2 id="sync-h" className="text-2xl">
          Sync
        </h2>
        <p aria-live="polite">
          {outbox.length ? `${outbox.length} ${outbox.length === 1 ? 'change is' : 'changes are'} waiting to send. ` : ''}
          {STATE[syncState]}
        </p>
        {outbox.length ? (
          <ul>
            {outbox.map((o) => (
              <li key={o.seq} className="border-b border-line py-3">
                <p className="font-medium">
                  {KIND[o.kind]}: {o.type === 'delete' ? 'delete' : 'save'}
                  {o.error ? '' : ', waiting'}
                </p>
                {o.error ? (
                  <>
                    <p className="text-danger">Not saved: {o.error}</p>
                    <p className="text-muted">Send yours again to keep it, or discard it to take the saved version.</p>
                    <div className="mt-2 flex flex-wrap justify-between gap-x-8 gap-y-3">
                      <Button variant="secondary" onClick={() => resolve(o.seq as number, true)}>
                        Send mine again
                      </Button>
                      <Button variant="danger" onClick={() => setDiscarding(o.seq)}>
                        Discard my change
                      </Button>
                    </div>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <Button variant="secondary" onClick={() => void syncNow()} disabled={syncState === 'syncing'}>
          {syncState === 'syncing' ? 'Syncing…' : 'Sync now'}
        </Button>
        {syncState === 'signed-out' ? <Button onClick={() => void signOut()}>Sign in again</Button> : null}
      </Panel>

      <Panel aria-labelledby="export-h" className="space-y-4">
        <h2 id="export-h" className="text-2xl">
          Take your data with you
        </h2>
        <p className="max-w-prose text-muted">One JSON file with all your beans, kit, recipes and shots. Only you can download it.</p>
        <Button variant="secondary" onClick={() => request.mutate()} disabled={request.isPending}>
          {request.isPending ? 'Asking for it…' : 'Make an export'}
        </Button>
        <p aria-live="polite" className={request.isError || download.isError ? 'font-medium text-danger' : 'text-ok'}>
          {request.isError
            ? 'That didn’t go through. Check your connection and try again.'
            : download.isError
              ? 'The download failed. Try it again.'
              : request.isSuccess
                ? 'On its way. It’ll show up below.'
                : ''}
        </p>
        {exports.length ? (
          <ul>
            {exports
              .toSorted((a, b) => b.requestedAt.localeCompare(a.requestedAt))
              .map((e) => (
                <li key={e.id} className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2">
                  <span>
                    {when.format(new Date(e.requestedAt))}
                    {e.status === 'ready' ? `, ${e.shotCount} shots` : ''}
                  </span>
                  {e.status === 'ready' ? (
                    <Button variant="quiet" onClick={() => download.mutate(e.id)}>
                      Download
                    </Button>
                  ) : (
                    <span className="text-muted">
                      Preparing…{' '}
                      <Button variant="quiet" onClick={() => void syncNow()}>
                        Check
                      </Button>
                    </span>
                  )}
                </li>
              ))}
          </ul>
        ) : null}
      </Panel>

      <Button variant="secondary" onClick={() => void signOut()}>
        Sign out
      </Button>
      <Confirm
        open={discarding !== undefined}
        title="Discard your change?"
        body="Your unsent edit goes and this device takes the saved version. You can’t get it back."
        action="Discard my change"
        onClose={() => setDiscarding(undefined)}
        onConfirm={async () => {
          if (discarding !== undefined) await resolve(discarding, false)
          setDiscarding(undefined)
        }}
      />
    </Page>
  )
}
