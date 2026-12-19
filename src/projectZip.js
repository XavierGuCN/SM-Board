import { strToU8, zipSync } from 'fflate'
import { uid } from './model.js'

export function projectStem(name) {
  // Keep both files at the root, including when a project name contains slashes.
  const safe = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+|[. ]+$/g, '')
  const stem = Array.from(safe).slice(0, 60).join('') || 'SM Board'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(stem) ? '_' + stem : stem
}

export function makeProjectZip(doc, html) {
  if (!html.includes('<head>') || !html.includes('<title>SM Board'))
    throw Error('Could not load the offline app.')
  const stem = projectStem(doc.name)
  const json = JSON.stringify(doc)
  const content = encodeURIComponent(json)
  const meta = '<meta name="stateflow-data" data-key="' + uid() + '" content="' + content + '">'
  // Keep the charset declaration near the start of the file, ahead of the project data.
  const snapshot = html.replace('<title>SM Board', () => meta + '<title>SM Board')
  const readable = strToU8(JSON.stringify(doc, null, 2))
  return zipSync(
    {
      [stem + '.json']: readable.length > 16 * 1024 * 1024 ? strToU8(json) : readable,
      [stem + '-SM Board.html']: strToU8(snapshot),
    },
    { level: 6 },
  )
}
