import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// Own ports and a temporary folder, so tests never touch .local/.
const data = mkdtempSync(join(tmpdir(), 'dialed-e2e-'))

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    { command: 'pnpm --filter @dialed/api exec tsx src/local/server.ts', port: 8788, env: { PORT: '8788', DIALED_LOCAL_DIR: data, DIALED_AI: 'fake' }, reuseExistingServer: false },
    { command: 'pnpm --filter @dialed/web exec vite --bypass-lock', port: 5174, env: { WEB_PORT: '5174', API_PORT: '8788' }, reuseExistingServer: false },
  ],
})
