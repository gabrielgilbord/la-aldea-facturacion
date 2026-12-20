import { defineConfig } from '@playwright/test'

/** Usa el Edge instalado en Windows: no hace falta descargar otro navegador. */
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5180', channel: process.env.E2E_CHANNEL ?? 'msedge', locale: 'es-ES',
    viewport: { width: 1440, height: 900 }, acceptDownloads: true, actionTimeout: 8_000,
  },
  webServer: { command: 'npm run start', url: 'http://localhost:5180', reuseExistingServer: true, timeout: 120_000 },
})
