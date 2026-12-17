import React, { useEffect, useState } from 'react'
import PackageAction from './PackageAction'
import { Download } from 'lucide-react'
import { exportProject, parseProject } from './files'
import { listVersions, loadVersions } from './versionStore'

// Read an existing project without mounting the editor. In particular, never
// initialize a demo, replace the current drawing, or write to autosave here.
async function findProject(storageKey, name) {
  let raw
  try {
    raw = localStorage.getItem(storageKey)
  } catch {
    throw Error('无法读取本机项目。请在原来编辑项目的浏览器中打开此链接，并允许网站使用本地存储。')
  }
  if (raw) {
    const doc = parseProject(raw)
    if (doc.name === name) return { doc, source: '当前画布 · 本机自动保存' }
  }

  // The history is newest first. Keep projects with identical names separate.
  const matches = new Map()
  for (const v of await listVersions()) {
    if (v.projectName === name && !matches.has(v.projectId)) matches.set(v.projectId, v)
  }
  if (!matches.size)
    throw Error(
      '此浏览器里没有找到同名画布或历史版本。请在原来编辑项目的浏览器和用户配置中打开此链接。若使用离线版，请在原文件中按 Ctrl / ⌘ + S 导出。',
    )
  if (matches.size > 1) return { choices: [...matches.values()] }
  return fromVersion(matches.values().next().value, name)
}

const caption = (v) => v.name + ' · ' + new Date(v.time).toLocaleString('zh-CN')

async function fromVersion(v, name) {
  const [snapshot] = await loadVersions([v.id])
  const doc = parseProject(JSON.stringify(snapshot))
  if (doc.projectId !== v.projectId || doc.name !== name) throw Error('版本内容与项目名称不符，已停止导出。')
  return { doc, source: '最近保存的同名版本 · ' + caption(v) }
}

export default function ProjectDownload({ name, storageKey, packaging }) {
  const [result, setResult] = useState({})
  const { doc, source, choices, error } = result
  function deliver(found) {
    setResult(found)
    if (found.doc && !packaging) exportProject(found.doc)
  }
  function fail(e) {
    setResult({ error: e.message })
  }
  useEffect(() => {
    document.title = '导出 ' + name + ' · SM Board'
    findProject(storageKey, name).then(deliver).catch(fail)
  }, [name, storageKey])
  return (
    <main style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 16, overflow: 'auto' }}>
      <section
        style={{
          width: 'min(100%, 460px)',
          minWidth: 0,
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 14,
          padding: 24,
          overflowWrap: 'anywhere',
        }}
      >
        <div className="dialog-title">
          <h2>SM Board · 导出项目</h2>
          <a style={{ color: 'var(--soft)' }} href="./">
            返回编辑器
          </a>
        </div>
        <h3 className="code" style={{ fontSize: 18, marginBottom: 10 }}>
          {name}
          {packaging ? '.zip' : '.json'}
        </h3>
        {doc ? (
          <>
            <p>{source}</p>
            <p className="helper">
              {doc.states.length} 个状态 · {doc.transitions.length} 条转移 · {doc.signals.length} 个输出信号
            </p>
            {!packaging && (
              <>
                <p style={{ marginTop: 18 }}>已请求下载。如果浏览器未开始下载，请点击下方按钮。</p>
                <div className="actions">
                  <button className="primary" onClick={() => exportProject(doc)}>
                    <Download size={16} />
                    下载项目 JSON
                  </button>
                </div>
              </>
            )}
            <PackageAction doc={doc} />
          </>
        ) : choices ? (
          <>
            <p>本机有多个同名项目，请选择要下载的版本。</p>
            {choices.map((v) => (
              <button
                className="outline-btn"
                key={v.id}
                style={{ whiteSpace: 'normal', height: 'auto', padding: 12, marginTop: 10, lineHeight: 1.5 }}
                onClick={() => fromVersion(v, name).then(deliver).catch(fail)}
              >
                <Download size={16} />
                {caption(v)}
              </button>
            ))}
          </>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : (
          <p role="status">正在查找本机项目…</p>
        )}
      </section>
    </main>
  )
}
