import { beforeEach, expect, test, vi } from 'vitest'
import { accessToken } from '../src/lib/auth'

const reply = (status: number, body: object) => async (url: string) =>
  url === '/config.json' ? Response.json({ apiUrl: 'https://api', cognitoDomain: 'auth', clientId: 'c' }) : Response.json(body, { status })

beforeEach(() => {
  const kept = new Map([['dialed.session.v1', JSON.stringify({ sub: 's', label: 'l', accessToken: 'old', refreshToken: 'r', expiresAt: 0 })]])
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
})

test('a sign-in that has run out means "sign in again", not an error', async () => {
  vi.stubGlobal('fetch', reply(400, { error: 'invalid_grant' }))
  expect(await accessToken()).toBeUndefined()
})

test('a sign-in service that is down keeps the person signed in', async () => {
  vi.stubGlobal('fetch', reply(503, {}))
  await expect(accessToken()).rejects.toThrow('503')
})

test('an expired token is refreshed', async () => {
  vi.stubGlobal('fetch', reply(200, { access_token: 'new', id_token: `x.${btoa('{"sub":"s"}')}.x`, expires_in: 3600 }))
  expect(await accessToken()).toBe('new')
})
