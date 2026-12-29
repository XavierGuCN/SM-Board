import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'

// Only application files belong in the source ZIP. Project exports stay outside this directory.
const folders = ['src', 'tests', 'scripts', 'cloudflare']
const names = [
  '.github/workflows/pages.yml',
  'index.html',
  'package.json',
  'package-lock.json',
  'playwright.config.js',
  'vite.config.js',
  'AGENTS.md',
  'README.md',
  'README.en.md',
  'docs/development.md',
  'docs/requirements.md',
  'docs/private-projects.md',
  'docs/sharing.md',
  'docs/sharing-ops.md',
  'docs/sharing-limits.md',
  'docs/sharing-tests.md',
  'cloudflare.config.ts',
  'vite.edge.config.js',
  '.gitignore',
  ...[
    'diagram',
    'transition-table',
    'transition-coverage',
    'output-signals',
    'fsm-lint',
    'generate-fsm',
    'behavior-diff',
  ].map((name) => `docs/images/${name}.png`),
  ...folders.flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => /\.(jsx?|mjs|css)$/.test(name))
      .map((name) => dir + '/' + name),
  ),
]
const files = Object.fromEntries(names.map((path) => ['SM Board/' + path, readFileSync(path)]))
writeFileSync('dist/SM-Board-source.zip', zipSync(files, { level: 7 }))

// Only publish the revision, never other CI environment variables.
if (process.argv.includes('--cloudflare')) {
  const commit = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA
  const version = { commit: /^[a-f\d]{40}$/i.test(commit || '') ? commit : null }
  writeFileSync('dist/version.json', JSON.stringify(version) + '\n')
  writeFileSync(
    'dist/_headers',
    [
      '/*',
      '  Cache-Control: no-cache',
      '  Referrer-Policy: no-referrer',
      '  X-Content-Type-Options: nosniff',
      '/SM-Board-source.zip',
      '  Content-Disposition: attachment; filename="SM-Board-source.zip"',
      '',
    ].join('\n'),
  )
}
