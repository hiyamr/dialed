// Cognito sign-in with PKCE. `vite dev` uses a fake one.

export type Session = { sub: string; label: string; mode: 'dev' | 'cognito' }
type Config = { apiUrl: string; cognitoDomain: string; clientId: string }
type Tokens = { sub: string; label: string; accessToken: string; refreshToken?: string; expiresAt: number }

const KEY = 'dialed.session.v1'
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
const read = (): Tokens | undefined => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}

// Keep a copy so the app can find its API when it starts offline.
let config: Promise<Config> | undefined
export const getConfig = () =>
  (config ??= fetch('/config.json')
    .then((r) => r.json())
    .then((c: Config) => {
      localStorage.setItem('dialed.config', JSON.stringify(c))
      return c
    })
    .catch((e) => {
      config = undefined // try again next time
      const kept = localStorage.getItem('dialed.config')
      if (kept) return JSON.parse(kept) as Config
      throw e
    }))
const redirectUri = () => `${location.origin}/`

async function tokenRequest(params: Record<string, string>) {
  const { cognitoDomain, clientId } = await getConfig()
  const res = await fetch(`https://${cognitoDomain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  })
  if (!res.ok) throw new Error(`Sign-in failed (${res.status})`, { cause: res.status })
  const t = await res.json()
  const claims = JSON.parse(atob(t.id_token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')))
  const tokens: Tokens = {
    sub: claims.sub,
    label: claims.email ?? claims['cognito:username'] ?? 'Signed in',
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? read()?.refreshToken,
    expiresAt: Date.now() + t.expires_in * 1000,
  }
  // shortcut: tokens are in localStorage so the app stays signed in offline, move them to a cookie if third-party scripts are added
  localStorage.setItem(KEY, JSON.stringify(tokens))
  return tokens
}

export async function restoreSession(): Promise<Session | undefined> {
  if (import.meta.env.DEV) {
    const t = read()
    return t && { sub: t.sub, label: t.label, mode: 'dev' }
  }
  const url = new URL(location.href)
  const code = url.searchParams.get('code')
  if (code) {
    const verifier = sessionStorage.getItem('dialed.pkce')
    const stateOk = url.searchParams.get('state') === sessionStorage.getItem('dialed.state')
    sessionStorage.removeItem('dialed.pkce')
    sessionStorage.removeItem('dialed.state')
    history.replaceState(null, '', '/')
    if (!verifier || !stateOk) throw new Error('Sign-in could not be verified. Try again.')
    await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri() })
  }
  const t = read()
  return t && { sub: t.sub, label: t.label, mode: 'cognito' }
}

export async function signIn() {
  const { cognitoDomain, clientId } = await getConfig()
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)))
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)))
  sessionStorage.setItem('dialed.pkce', verifier)
  sessionStorage.setItem('dialed.state', state)
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  location.assign(
    `https://${cognitoDomain}/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri(), scope: 'openid email', state, code_challenge: challenge, code_challenge_method: 'S256' })}`,
  )
}

// Development only. Left out of production builds.
export function devSignIn(name: string) {
  if (!import.meta.env.DEV) throw new Error('Development sign-in is not available in this build')
  const tokens: Tokens = { sub: `dev-${name}`, label: `${name} (development)`, accessToken: `dev.${name}`, expiresAt: Number.MAX_SAFE_INTEGER }
  localStorage.setItem(KEY, JSON.stringify(tokens))
}

export async function signOut() {
  localStorage.removeItem(KEY)
  if (import.meta.env.DEV) return location.assign('/')
  const { cognitoDomain, clientId } = await getConfig()
  location.assign(`https://${cognitoDomain}/logout?${new URLSearchParams({ client_id: clientId, logout_uri: redirectUri() })}`)
}

let refreshing: Promise<Tokens | undefined> | undefined
// Undefined means sign in again. Throws when offline.
export async function accessToken(): Promise<string | undefined> {
  const t = read()
  if (!t) return undefined
  if (t.expiresAt - Date.now() > 60_000) return t.accessToken
  if (!t.refreshToken) return undefined
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refreshToken })
    .catch((e: Error) => {
      if (e.cause === 400) return undefined // expired after 30 days, or revoked
      throw e
    })
    .finally(() => {
      refreshing = undefined
    })
  return (await refreshing)?.accessToken
}
