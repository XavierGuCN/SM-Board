import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Download,
  FileDown,
  GitCompareArrows,
  History,
  List,
  PanelsTopLeft,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import {
  exportHistory,
  listVersions,
  loadCanvas,
  loadVersions,
  saveVersions,
  updateVersion,
} from './versionStore'
import { exportProject } from './files'
import { diffProjects } from './versionDiff'
import VersionGraph from './VersionGraph'
import './version-history.css'

const day = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
const clock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const stamp = (time) => day.format(time) + ' ' + clock.format(time)
const current = { id: 0, name: '当前编辑' }
const changes = { added: '新增', removed: '删除', changed: '修改' }

function IconButton({ icon: Icon, label, title, active, ...props }) {
  return (
    <button type="button" className="small-icon" aria-label={label} title={title || label} {...props}>
      <Icon size={16} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}

function useDialog() {
  const ref = useRef()
  useLayoutEffect(() => {
    const element = ref.current
    element.showModal()
    return () => element.close()
  }, [])
  return ref
}

export function VersionAction({ action, cancel, submit, busy, error }) {
  const ref = useDialog()
  const [name, setName] = useState(action.entry.name)
  const renaming = action.type === 'rename'
  const deleting = action.type === 'delete'
  const title = renaming ? '重命名版本' : deleting ? '删除版本' : '恢复版本'
  useLayoutEffect(() => {
    if (renaming) ref.current.querySelector('input').select()
  }, [])
  return (
    <dialog
      className="sf-dialog"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!busy) cancel()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2>{title}</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) submit(name.trim())
          }}
        >
          {renaming ? (
            <label className="stack">
              新的版本名称
              <input
                className="field"
                type="text"
                maxLength={128}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          ) : (
            <p className="helper">
              {deleting ? '删除' : '恢复'}「{name}」（{stamp(action.entry.time)}）？
              {deleting
                ? action.active
                  ? '删除后无法找回，画布会切换到相邻版本或工作草稿。'
                  : '删除后无法找回，当前画布不受影响。'
                : '将先把当前编辑内容保存为一个版本，再用所选版本替换画布。此操作可以撤销。'}
            </p>
          )}
          {error && (
            <p className="vh-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="outline-btn" onClick={cancel} disabled={busy}>
              取消
            </button>
            <button
              className={deleting ? 'outline-btn vh-delete-confirm' : 'primary'}
              disabled={busy || !name.trim()}
            >
              {renaming ? '确认重命名' : deleting ? '确认删除' : '确认恢复'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}

function Timeline({ entries, base, pick, edit, busy, starred, setStarred }) {
  const [ascending, setAscending] = useState(false)
  const list = useRef()
  const filtered = starred ? entries.filter((v) => v.starred) : entries
  const visible = ascending ? [...filtered].reverse() : filtered
  useLayoutEffect(() => {
    const item = list.current?.querySelector('.selected')
    if (item) item.scrollIntoView({ block: 'nearest' })
  }, [base, ascending])
  return (
    <>
      <div className="vh-filters">
        <span>
          {starred ? '星标' : '全部版本'} <b>{visible.length}</b>
        </span>
        <button aria-pressed={starred} aria-label="只看星标" onClick={() => setStarred(!starred)}>
          <Star size={14} fill={starred ? 'currentColor' : 'none'} />
          只看星标
        </button>
        <IconButton
          icon={ascending ? ArrowUpWideNarrow : ArrowDownWideNarrow}
          label={ascending ? '最新在前' : '最早在前'}
          onClick={() => setAscending(!ascending)}
        />
      </div>
      <div className="version-list" role="list" aria-label="保存的版本" ref={list}>
        {!visible.length && (
          <div className="vh-empty-list">{starred ? '还没有星标版本' : '暂无已保存的版本'}</div>
        )}
        {visible.map((v, index) => {
          const selected = base === v.id
          const date = day.format(v.time)
          const newDay = !index || date !== day.format(visible[index - 1].time)
          return (
            <React.Fragment key={v.id}>
              {newDay && <h3>{date}</h3>}
              <li className={selected ? 'selected' : ''}>
                <button
                  className="vh-view"
                  title={v.name}
                  aria-label={'查看版本 ' + v.name}
                  aria-pressed={selected}
                  onClick={() => pick(v.id)}
                >
                  <strong>{v.name}</strong>
                  <time dateTime={new Date(v.time).toISOString()}>{clock.format(v.time)}</time>
                </button>
                <IconButton
                  label={'重命名 ' + v.name}
                  title="重命名"
                  icon={Pencil}
                  onClick={() => edit('rename', v)}
                  disabled={busy}
                />
                <IconButton
                  label={(v.starred ? '取消星标 ' : '星标 ') + v.name}
                  title={v.starred ? '取消星标' : '星标'}
                  active={v.starred}
                  icon={Star}
                  onClick={() => edit('star', v)}
                  disabled={busy}
                />
              </li>
            </React.Fragment>
          )
        })}
      </div>
    </>
  )
}

function VersionSelect({ label, value, options, change }) {
  return (
    <label className="vh-select">
      <span>{label}</span>
      <select
        aria-label={label}
        className="field"
        value={value.id}
        onChange={(e) => change(Number(e.target.value))}
        title={value.name + (value.id ? ' · ' + stamp(value.time) : '')}
      >
        {options.map((v) => (
          <option key={v.id} value={v.id}>
            {(v.starred ? '★ ' : '') + v.name + (v.id ? ' · ' + stamp(v.time) : '')}
          </option>
        ))}
      </select>
    </label>
  )
}

function Value({ value, other }) {
  if (value == null) return <span className="vh-none">—</span>
  if (value === '') return <span className="vh-none">空字符串</span>
  // A one-bit change in a long condition should be easy to locate. Keep
  // the original text selectable and never split a Unicode code point.
  if (other && (value[0] === other[0] || value.at(-1) === other.at(-1))) {
    const a = Array.from(value)
    const b = Array.from(other)
    const length = Math.min(a.length, b.length)
    let start = 0,
      tail = 0
    while (start < length && a[start] === b[start]) start++
    while (tail < length - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++
    const end = a.length - tail
    if (end > start && end - start < a.length) {
      return (
        <span className="vh-value">
          {a.slice(0, start).join('')}
          <mark>{a.slice(start, end).join('')}</mark>
          {a.slice(end).join('')}
        </span>
      )
    }
  }
  return <span className="vh-value">{value}</span>
}

function Diff({ items }) {
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(80)
  const sections = [...new Set(items.map((item) => item.section))]
  const visible = filter ? items.filter((item) => item.section === filter) : items
  return (
    <div className="version-diff">
      <div className="vh-summary">
        {Object.entries(changes).map(([kind, text]) => (
          <span key={kind}>
            {text} <b>{items.filter((i) => i.kind === kind).length}</b>
          </span>
        ))}
        <select
          className="field"
          aria-label="筛选变更类型"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setLimit(80)
          }}
        >
          <option value="">全部类别</option>
          {sections.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="vh-diff-scroll" key={filter}>
        {visible.slice(0, limit).map((item, i) => (
          <details key={i} open>
            <summary>
              <ChevronRight size={15} />
              <span className={'vh-kind ' + item.kind}>{changes[item.kind]}</span>
              <span>{item.section}</span>
              <strong>{item.title}</strong>
            </summary>
            <table aria-label={item.title}>
              <thead>
                <tr>
                  <th>字段</th>
                  <th>基准版本</th>
                  <th>对比版本</th>
                </tr>
              </thead>
              <tbody>
                {item.fields.map((field, j) => (
                  <tr key={j}>
                    <th scope="row">{field.label}</th>
                    <td>
                      <Value value={field.before} other={field.after} />
                    </td>
                    <td>
                      <Value value={field.after} other={field.before} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
        {visible.length > limit && (
          <button className="outline-btn" onClick={() => setLimit(limit + 80)}>
            继续显示剩余 {visible.length - limit} 项
          </button>
        )}
      </div>
    </div>
  )
}

function Comparison({ pair, base, target, entry, doc, edit, busy, graph, setGraph }) {
  const [before, after] = pair
  const diff = useMemo(() => diffProjects(before, after), [before, after])
  const snapshot = base.id ? before : after
  const identical = !diff.length
  return (
    <>
      {base !== target && (
        <div className="vh-tabs">
          <button aria-pressed={!graph} onClick={() => setGraph(false)}>
            <List size={16} />
            变更明细<span>{diff.length}</span>
          </button>
          <button aria-pressed={graph} onClick={() => setGraph(true)}>
            <PanelsTopLeft size={16} />
            图形对比
          </button>
        </div>
      )}
      {base === target ? (
        <div className="vh-graph">
          <VersionGraph before={before} beforeName={entry.name} />
        </div>
      ) : graph ? (
        <div className="vh-graph">
          <VersionGraph before={before} after={after} beforeName={base.name} afterName={target.name} />
        </div>
      ) : identical ? (
        <div className="vh-identical">
          <p>
            <Check size={16} />
            内容一致。可在上方选择其他版本进行对比。
          </p>
          <div className="vh-graph">
            <VersionGraph before={snapshot} beforeName={entry.name} />
          </div>
        </div>
      ) : (
        <Diff items={diff} />
      )}
      <div className="vh-actions">
        <div className="vh-action-name">
          <small>所选版本</small>
          <strong title={entry.name} className="truncate">
            {entry.name}
          </strong>
        </div>
        <IconButton
          label="下载此版本"
          title="下载此版本的项目 JSON"
          icon={FileDown}
          onClick={() => exportProject(snapshot)}
        />
        <IconButton
          label="删除版本"
          title="删除此版本"
          icon={Trash2}
          onClick={() => edit('delete', entry)}
          disabled={busy}
        />
        <button
          className="outline-btn"
          onClick={() => edit('restore', entry)}
          disabled={busy || snapshot === doc || (identical && (before === doc || after === doc))}
        >
          <RotateCcw size={15} />
          恢复此版本
        </button>
      </div>
    </>
  )
}

function Workspace({ doc, entries, isCurrent, busy, run, create, edit, back, activeId, compareId }) {
  const [graph, setGraph] = useState(false)
  const [name, setName] = useState('')
  const [left, setLeft] = useState(compareId ?? entries.find((v) => v.id !== activeId)?.id ?? entries[0]?.id)
  const [right, setRight] = useState(isCurrent ? activeId : entries[1]?.id)
  const [loaded, setLoaded] = useState(null)
  const [starred, setStarred] = useState(false)
  const draft = activeId ? { id: 0, name: '工作草稿' } : current
  const options = isCurrent ? [draft, ...entries] : entries
  const base = options.find((v) => v.id === left) || entries[0] || current
  const target =
    options.find((v) => v.id === right && v.id !== base.id) || options.find((v) => v.id !== base.id) || base
  const entry = base.id ? base : target
  const key = base.id + '-' + target.id
  const displayed = loaded?.key === key ? loaded : null
  useEffect(() => {
    if (!entry.id) return
    let ignore = false
    // The selected tab may have just changed. Compare against the live
    // document so the newest keystroke is included without a storage race.
    const select = async (id) => {
      if (isCurrent && id === activeId) return doc
      const snapshot = await loadCanvas(entry.projectId, id)
      if (!snapshot) throw Error('工作草稿不存在')
      return snapshot
    }
    Promise.all([select(base.id), select(target.id)])
      .then((pair) => {
        if (!ignore) setLoaded({ key, pair })
      })
      .catch((e) => {
        if (!ignore) setLoaded({ key, error: e.message })
      })
    return () => {
      ignore = true
    }
  }, [key, doc, activeId])
  function select(id, fromBase) {
    if (fromBase) {
      setLeft(id)
      if (id === target.id) setRight(base.id)
    } else {
      setRight(id)
      if (id === base.id) setLeft(target.id)
    }
  }
  function submit(e) {
    e.preventDefault()
    if (busy) return
    run(async () => {
      const saved = await create(name.trim())
      setStarred(false)
      setName('')
      setLeft(saved.id)
      setRight(activeId)
    })
  }
  return (
    <div className="vh-body">
      <aside className="vh-timeline">
        {isCurrent ? (
          <form className="vh-create" onSubmit={submit}>
            <input
              className="field"
              aria-label="版本名称"
              value={name}
              placeholder="版本名称（可选）"
              maxLength={128}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
            <button disabled={busy} className="primary">
              <Plus size={16} />
              保存版本
            </button>
          </form>
        ) : (
          <div className="vh-create">
            <button className="outline-btn" onClick={back}>
              返回当前项目
            </button>
          </div>
        )}
        <Timeline
          entries={entries}
          base={entry.id}
          pick={(id) => {
            setLeft(id)
            setRight(isCurrent ? (id === activeId ? 0 : activeId) : entries.find((v) => v.id !== id)?.id)
          }}
          edit={edit}
          busy={busy}
          starred={starred}
          setStarred={setStarred}
        />
      </aside>
      <section className="vh-compare">
        {entry.id ? (
          <>
            {base !== target && (
              <div className="vh-sides">
                <VersionSelect
                  label="基准版本"
                  value={base}
                  options={options}
                  change={(id) => select(id, true)}
                />
                <IconButton
                  label="交换对比方向"
                  icon={ArrowRightLeft}
                  onClick={() => {
                    setRight(base.id)
                    setLeft(target.id)
                  }}
                  disabled={base === target}
                />
                <VersionSelect
                  label="对比版本"
                  value={target}
                  options={options}
                  change={(id) => select(id, false)}
                />
              </div>
            )}
            {!displayed ? (
              <p className="vh-message">正在读取版本…</p>
            ) : displayed.error ? (
              <p role="alert" className="vh-message">
                {displayed.error}
              </p>
            ) : (
              <Comparison
                key={key}
                pair={displayed.pair}
                base={base}
                target={target}
                entry={entry}
                graph={graph}
                setGraph={setGraph}
                doc={doc}
                edit={edit}
                busy={busy}
              />
            )}
          </>
        ) : (
          <div className="vh-first">
            <h2>当前编辑</h2>
            <p>
              {doc.states.length} 个状态　{doc.transitions.length} 条转移　{doc.signals.length} 个输出信号
            </p>
            <div className="vh-graph">
              <VersionGraph before={doc} beforeName={doc.name} />
            </div>
            <p>保存第一个版本后，可以对比后续改动，或恢复到这个版本。</p>
          </div>
        )}
      </section>
    </div>
  )
}

export default function VersionHistory({ doc, close, restore, onDelete, activeId, compareId }) {
  const ref = useDialog()
  const [all, setAll] = useState(null)
  const [projectId, setProject] = useState(doc.projectId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [action, setAction] = useState(null)
  useEffect(() => {
    let ignore = false
    listVersions()
      .then((rows) => {
        if (!ignore) setAll(rows)
      })
      .catch((e) => {
        if (!ignore) setError(e.message)
      })
    return () => {
      ignore = true
    }
  }, [])
  const entries = all?.filter((v) => v.projectId === projectId) || []
  const projects = new Map([[doc.projectId, doc.name]])
  for (const v of all || []) {
    if (!projects.has(v.projectId)) projects.set(v.projectId, v.projectName + ' · ' + stamp(v.time))
  }
  const isCurrent = projectId === doc.projectId
  function cancel() {
    setError('')
    setAction(null)
  }
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function create(name) {
    const [v] = await saveVersions([{ doc, name }])
    setAll((list) => [v, ...list].sort((a, b) => b.time - a.time || b.id - a.id))
    return v
  }
  async function patch(entry, data) {
    const saved = await updateVersion(entry.id, data)
    setAll((list) => list.map((v) => (v.id === entry.id ? saved : v)))
  }
  function edit(type, entry) {
    if (type === 'star') return run(() => patch(entry, { starred: !entry.starred }))
    setError('')
    setAction({ type, entry, active: entry.id === activeId })
  }
  function submit(name) {
    run(async () => {
      const { type, entry } = action
      if (type === 'rename') await patch(entry, { name })
      if (type === 'delete') {
        await onDelete(entry, entries)
        setAll((list) => list.filter((v) => v.id !== entry.id))
        if (entries.length === 1) setProject(doc.projectId)
      }
      if (type === 'restore') {
        const [snapshot] = await loadVersions([entry.id])
        await saveVersions([{ doc, name: '恢复前 · ' + clock.format(new Date()) }])
        restore(snapshot)
      }
      cancel()
    })
  }
  return (
    <dialog
      ref={ref}
      className="vh-dialog"
      aria-label="版本历史"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
    >
      <div className="vh-shell">
        <header className="vh-header">
          <History size={20} />
          <h2>版本历史</h2>
          <i className="split" />
          {projects.size > 1 ? (
            <select
              className="vh-project"
              aria-label="本机项目"
              disabled={busy}
              value={projectId}
              onChange={(e) => {
                setProject(e.target.value)
                setError('')
              }}
            >
              {Array.from(projects, ([id, title]) => (
                <option key={id} value={id}>
                  {title}
                  {id === doc.projectId ? '（当前项目）' : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="truncate">{doc.name}</span>
          )}
          <div className="push" />
          {entries.length > 0 && (
            <button
              className="vh-backup"
              aria-label="备份历史"
              disabled={busy}
              title="下载包含项目和所有版本的 JSON，使用项目菜单中的「导入项目」打开"
              onClick={() =>
                run(() => exportHistory(isCurrent ? doc : null, entries, isCurrent ? activeId : 0))
              }
            >
              <Download size={16} />
              <span>备份历史</span>
            </button>
          )}
          <IconButton label="关闭" icon={X} onClick={close} disabled={busy} />
        </header>
        {error && !action && (
          <p role="alert" className="vh-error">
            {error}
          </p>
        )}
        {all ? (
          <Workspace
            key={projectId + '-' + activeId}
            activeId={isCurrent ? activeId : 0}
            compareId={isCurrent ? compareId : undefined}
            doc={doc}
            entries={entries}
            isCurrent={isCurrent}
            busy={busy}
            run={run}
            create={create}
            edit={edit}
            back={() => setProject(doc.projectId)}
          />
        ) : (
          !error && <p className="vh-message">正在读取本机版本…</p>
        )}
        <footer className="vh-footer">
          <GitCompareArrows size={15} />
          <span>版本保存在当前浏览器。使用「备份历史」可迁移全部版本。</span>
        </footer>
      </div>
      {action && <VersionAction action={action} busy={busy} cancel={cancel} submit={submit} error={error} />}
    </dialog>
  )
}
