import React, { useState } from 'react'
import { Download, Package } from 'lucide-react'
import { download } from './files'
import { makeProjectZip, projectStem } from './projectZip'

const localZip = import.meta.env.MODE === 'cloudflare'

export default function PackageAction({ doc }) {
  const [busy, setBusy] = useState(false)
  const [archive, setArchive] = useState(null)
  const [error, setError] = useState('')
  async function prepare() {
    setBusy(true)
    setError('')
    try {
      if (localZip) {
        // Only fetch the clean editor shell. Keep the project and the ZIP in the browser.
        const res = await fetch('./', { mode: 'same-origin', referrerPolicy: 'no-referrer' })
        if (!res.ok) throw Error()
        const bytes = makeProjectZip(doc, await res.text())
        const blob = new Blob([bytes], { type: 'application/zip' })
        setArchive({ blob, size: blob.size })
        return
      }
      const res = await fetch('./api/project-package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SM-Board': 'package' },
        body: JSON.stringify(doc),
        redirect: 'error',
      })
      if (!res.ok) throw Error()
      const data = await res.json()
      if (!/^\/packages\/[a-f0-9-]{36}\/[\w-]+\.zip$/.test(data.url)) throw Error()
      setArchive(data)
    } catch {
      setError(
        localZip
          ? '浏览器未能生成压缩包。请检查网络连接后重试，或展开下方内容，复制并保存项目 JSON。'
          : '打包请求未成功。可以重试，或展开下方项目 JSON，复制后发到本次对话。',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
        {archive ? (
          <>
            <p role="status">
              压缩包已生成，含可编辑的项目 JSON 和离线版 SM Board。文件大小为 {Math.ceil(archive.size / 1024)}{' '}
              KB。
            </p>
            <div className="actions">
              {localZip ? (
                <button
                  className="primary"
                  onClick={() => download(archive.blob, projectStem(doc.name) + '.zip')}
                >
                  <Download size={16} />
                  下载 ZIP
                </button>
              ) : (
                <a
                  className="primary"
                  style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
                  href={archive.url}
                >
                  <Download size={16} />
                  下载 ZIP
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            <p>
              {localZip
                ? '浏览器将在本机生成 ZIP，包含项目 JSON 和离线编辑器。项目内容不会上传，压缩包不含历史版本。'
                : '点击后将这份项目发送到本次对话的云端工作区，生成包含项目 JSON 和离线编辑器的 ZIP。其他项目和历史版本不会上传。'}
            </p>
            {error && (
              <p role="alert" style={{ marginTop: 12 }}>
                {error}
              </p>
            )}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={prepare}>
                <Package size={16} />
                {busy ? '正在打包…' : '生成项目压缩包'}
              </button>
            </div>
          </>
        )}
      </div>
      <details style={{ marginTop: 18 }}>
        <summary style={{ cursor: 'pointer' }}>手动复制项目 JSON</summary>
        <textarea
          aria-label="项目 JSON"
          className="field code"
          style={{ marginTop: 8 }}
          readOnly
          rows={5}
          value={JSON.stringify(doc)}
          onFocus={(e) => e.target.select()}
        />
      </details>
    </>
  )
}
