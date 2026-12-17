import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeProjectZip } from '../src/projectZip.js'
import { parseProject } from '../src/files.js'

// Keep generated downloads outside both the static web root and the source archive.
const root = fileURLToPath(new URL('../../sm-board-packages/', import.meta.url))
const limit = 16 * 1024 * 1024
const attachment = /^\/packages\/([a-f0-9-]{36})\/([a-zA-Z0-9_-]{1,80}\.zip)$/

export async function projectPackage(req, res, path, page) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const fail = (code, message) => {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(message)
  }
  try {
    if (path === '/api/project-package') {
      if (req.method !== 'POST') return fail(405, '请在打包页面提交项目')
      if (
        req.headers['x-sm-board'] !== 'package' ||
        req.headers['content-type'] !== 'application/json' ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
      )
        return fail(403, '请从 SM Board 页面发起打包')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) return fail(413, '项目超过 16 MB')
        chunks.push(chunk)
      }
      let doc
      try {
        doc = parseProject(Buffer.concat(chunks).toString('utf8'))
      } catch {
        return fail(400, '项目校验失败，未生成文件')
      }
      const zip = makeProjectZip(doc, page.toString('utf8'))
      const token = randomUUID()
      const filename =
        (doc.name
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .slice(0, 80)
          .replace(/^-+|-+$/g, '') || 'SM-Board') + '.zip'
      await mkdir(join(root, token), { recursive: true, mode: 0o700 })
      await writeFile(join(root, token, filename), zip, { mode: 0o600, flag: 'wx' })
      res.writeHead(201, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ url: '/packages/' + token + '/' + filename, size: zip.length }))
    }
    const match = path.match(attachment)
    if (!match || !['GET', 'HEAD'].includes(req.method)) return fail(404, '未找到文件')
    const [, token, filename] = match
    const zip = await readFile(join(root, token, filename))
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': zip.length,
      'Content-Disposition': 'attachment; filename="' + filename + '"',
    })
    res.end(req.method === 'GET' ? zip : undefined)
  } catch (error) {
    if (error.code === 'ENOENT') return fail(404, '未找到文件')
    fail(500, '打包服务暂时不可用，请重试')
  }
}
