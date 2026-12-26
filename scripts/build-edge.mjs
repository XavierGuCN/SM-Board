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

// Build the admin service separately. Never embed the console in the editor.
await build({
  configFile: false,
  build: {
    target: 'es2022',
    outDir: '.edge/admin',
    lib: { entry: 'cloudflare/admin.mjs', formats: ['es'], fileName: () => 'worker.js' },
    minify: true,
  },
})
