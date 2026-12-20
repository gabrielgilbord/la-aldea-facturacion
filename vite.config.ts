import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// IndexedDB separa los datos por origen, puerto incluido. Por eso el puerto es
// fijo y el mismo en desarrollo y en uso normal: si cambiara, las facturas
// parecerían haber desaparecido.
const server = { port: 5180, strictPort: true, host: 'localhost' }

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server,
  preview: server,
  build: { chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
})
