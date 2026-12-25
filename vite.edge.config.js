import { defineConfig } from 'vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Keep the ASSETS fallback usable on deep links and with the viewer CSP.
export default defineConfig({
  plugins: [react(), cloudflare(), viteSingleFile()],
  base: './',
  build: { target: 'es2020' },
})
