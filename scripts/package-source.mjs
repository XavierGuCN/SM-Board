import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'

// Only application files belong in the source ZIP. Project exports stay outside this directory.
const folders = ['src', 'tests', 'scripts']
const names = [
  'index.html',
  'package.json',
  'package-lock.json',
  'playwright.config.js',
  'vite.config.js',
  'README.md',
  ...folders.flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => /\.(jsx?|mjs|css)$/.test(name))
      .map((name) => dir + '/' + name),
  ),
]
const files = Object.fromEntries(names.map((path) => ['SM Board/' + path, readFileSync(path)]))
writeFileSync('dist/SM-Board-source.zip', zipSync(files, { level: 7 }))
