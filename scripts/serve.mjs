import { projectPackage } from './project-packages.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../dist/index.html', import.meta.url))
const source = readFileSync(new URL('../dist/SM-Board-source.zip', import.meta.url))
const port = Number(process.env.PORT || 3000)
createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (path === '/api/project-package' || path.startsWith('/packages/')) {
    return projectPackage(req, res, path, page)
  }
  const zip = path === '/SM-Board-source.zip' || path === '/StateFlow-source.zip'
  if (!zip && path !== '/' && path !== '/index.html') {
    res.writeHead(404)
    return res.end()
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405)
    return res.end()
  }
  const data = zip ? source : page
  if (zip) res.setHeader('Content-Disposition', 'attachment; filename="SM-Board-source.zip"')
  res.writeHead(200, {
    'Content-Type': zip ? 'application/zip' : 'text/html; charset=utf-8',
    'Content-Length': data.byteLength,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  res.end(req.method === 'GET' ? data : undefined)
}).listen(port, '0.0.0.0', () => console.log('SM Board listening on port ' + port))
