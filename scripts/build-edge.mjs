import { build } from 'vite'

// Bundle independently of dist so the static ZIP and the editor never embed the publisher.
await build({
  configFile: false,
  build: {
    target: 'es2022',
    rolldownOptions: { external: ['cloudflare:workers'] },
    outDir: '.edge',
    lib: { entry: 'cloudflare/entry.mjs', formats: ['es'], fileName: () => 'worker.js' },
    minify: true,
  },
})
