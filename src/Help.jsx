import React, { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CodeXml,
  FileDown,
  GitBranch,
  GitCompareArrows,
  Grid3X3,
  Info,
  Keyboard,
  List,
  ListChecks,
  MousePointer2,
  PanelsTopLeft,
  Search,
  Share2,
  SquareDashed,
  Table2,
  X,
} from 'lucide-react'
import { sections } from './helpTopics'
import './help.css'

const icons = {
  start: PanelsTopLeft,
  canvas: MousePointer2,
  transitions: GitBranch,
  layout: SquareDashed,
  tables: Grid3X3,
  outputs: Table2,
  review: ListChecks,
  rtl: CodeXml,
  versions: GitCompareArrows,
  files: FileDown,
  share: Share2,
  keys: Keyboard,
}
const languageKey = 'smboard.help.language'

function preferredLanguage() {
  try {
    return localStorage.getItem(languageKey) === 'zh' ? 1 : 0
  } catch {
    return 0
  }
}

function Inline({ text }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    return part
  })
}

function Topic({ topic, lang }) {
  return (
    <section data-topic={topic.id} aria-labelledby={'guide-' + topic.id}>
      <h3 id={'guide-' + topic.id}>{topic.title[lang]}</h3>
      {topic.steps && (
        <ol>
          {topic.steps.map((step, i) => (
            <li key={i}>
              <Inline text={step[lang]} />
            </li>
          ))}
        </ol>
      )}
      {topic.keys && (
        <dl>
          {topic.keys.map((row) => (
            <div key={row[0]}>
              <dt>{row[lang]}</dt>
              <dd>
                <kbd>{row[lang + 2] ?? row[2]}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {topic.tip && (
        <div className="guide-tip">
          <Info size={16} />
          <p>
            <Inline text={topic.tip[lang]} />
          </p>
        </div>
      )}
    </section>
  )
}

// Search both languages so terms from the English interface work in Chinese Help.
const clean = (value) => value.replace(/\*\*|`/g, '')
const index = sections.flatMap((group) =>
  group.topics.map((topic) => {
    const lines = [...(topic.steps || topic.keys), ...(topic.tip ? [topic.tip] : [])]
    const title = topic.title.join(' ').toLowerCase()
    const body = clean(lines.flat().join(' ')).toLowerCase()
    return { group, topic, lines, title, body }
  }),
)

function matches(query) {
  const terms = query.toLowerCase().split(/\s+/)
  return index
    .flatMap((item) => {
      const groupTitle = item.group.title.join(' ').toLowerCase()
      let score = 0
      for (const term of terms) {
        if (item.title.includes(term)) score += 4
        else if (item.body.includes(term)) score += 2
        else if (groupTitle.includes(term)) score++
        else return []
      }
      const line = item.lines.find((row) =>
        terms.some((term) => clean(row.join(' ')).toLowerCase().includes(term)),
      )
      return [{ ...item, score, line: line || item.lines[0] }]
    })
    .sort((a, b) => b.score - a.score)
}

export default function Help({ close }) {
  const dialog = useRef(null)
  const input = useRef(null)
  const sidebar = useRef(null)
  const body = useRef(null)
  const scrollTarget = useRef(null)
  const [lang, setLang] = useState(preferredLanguage)
  const [query, setQuery] = useState('')
  const [menu, showMenu] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [destination, go] = useState({ group: sections[0], topic: sections[0].topics[0] })
  const [active, setActive] = useState(destination.topic.id)
  const { group } = destination
  const next = sections[sections.indexOf(group) + 1]
  const searching = Boolean(query.trim())
  const results = searching ? matches(query.trim()) : []
  const t = (en, zh) => (lang ? zh : en)

  useLayoutEffect(() => {
    const el = dialog.current
    // Avoid opening the on-screen keyboard until the reader chooses search.
    el.querySelector('#guide-title').setAttribute('autofocus', '')
    el.showModal()
    const narrow = window.matchMedia('(max-width: 720px)')
    const resetMenu = () => showMenu(false)
    narrow.addEventListener('change', resetMenu)
    return () => {
      narrow.removeEventListener('change', resetMenu)
      el.close()
    }
  }, [])

  function openTopic(section, topic = section.topics[0]) {
    setQuery('')
    showMenu(false)
    go({ group: section, topic })
    setActive(topic.id)
  }

  function language(value) {
    setLang(value)
    go({ group, topic: group.topics.find((topic) => topic.id === active) })
    try {
      localStorage.setItem(languageKey, value ? 'zh' : 'en')
    } catch {
      /* Help also works with storage disabled. */
    }
  }

  useLayoutEffect(() => {
    const el = body.current
    if (searching) {
      el.scrollTop = 0
      return
    }
    const item = el.querySelector('[data-topic="' + destination.topic.id + '"]')
    el.scrollTop = destination.topic === group.topics[0] ? 0 : item.offsetTop
    // A short final section may share the same maximum scroll offset as its neighbor.
    scrollTarget.current = el.scrollTop
    setActive(destination.topic.id)
  }, [destination, searching, query])

  useLayoutEffect(() => {
    const nav = sidebar.current
    const current = nav.querySelector('[aria-current]') || nav.querySelector('[aria-expanded=true]')
    if (!current || !nav.clientHeight) return
    const top = current.offsetTop
    if (top < nav.scrollTop + 38) nav.scrollTop = top - 50
    if (top + current.offsetHeight > nav.scrollTop + nav.clientHeight)
      nav.scrollTop = top + current.offsetHeight - nav.clientHeight + 12
  }, [active, menu, expanded, lang, searching])

  function trackTopic() {
    if (searching || menu) return
    const el = body.current
    if (el.scrollTop === scrollTarget.current) return
    scrollTarget.current = null
    const topics = Array.from(el.querySelectorAll('[data-topic]'))
    const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1
    const current = atEnd ? topics.at(-1) : topics.findLast((item) => item.offsetTop <= el.scrollTop + 32)
    setActive((current ?? topics[0]).dataset.topic)
  }

  function cancel(e) {
    e.preventDefault()
    if (query) setQuery('')
    else if (menu) showMenu(false)
    else close()
  }

  return (
    <dialog
      className="guide"
      ref={dialog}
      lang={t('en', 'zh-CN')}
      aria-labelledby="guide-title"
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
      onCancel={cancel}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === '/' && e.target !== input.current && !e.metaKey && !e.ctrlKey) {
          e.preventDefault()
          input.current.focus()
        }
      }}
    >
      <div className="guide-shell">
        <header>
          <h2 id="guide-title" tabIndex={-1}>
            <BookOpen size={20} />
            {t('SM Board Help', 'SM Board 帮助')}
          </h2>
          <div className="guide-search">
            <Search size={16} />
            <input
              ref={input}
              value={query}
              autoComplete="off"
              aria-label={t('Search help', '搜索帮助')}
              placeholder={t('Search help', '搜索帮助')}
              onFocus={() => showMenu(false)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && results.length) {
                  e.preventDefault()
                  openTopic(results[0].group, results[0].topic)
                  input.current.blur()
                }
              }}
            />
            {query ? (
              <button
                aria-label={t('Clear search', '清空搜索')}
                onClick={() => {
                  setQuery('')
                  input.current.focus()
                }}
              >
                <X size={14} />
              </button>
            ) : (
              <kbd aria-hidden="true">/</kbd>
            )}
          </div>
          <div className="guide-language" role="group" aria-label={t('Help language', '帮助语言')}>
            {['English', '简体中文'].map((label, i) => (
              <button
                key={label}
                lang={i ? 'zh-CN' : 'en'}
                aria-pressed={lang === i}
                onClick={() => language(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="small-icon" aria-label={t('Close', '关闭')} onClick={close}>
            <X size={19} />
          </button>
        </header>
        <button
          className="guide-menu"
          aria-expanded={menu}
          aria-controls="guide-contents"
          onClick={() => {
            setExpanded(group)
            showMenu(!menu)
          }}
        >
          <List size={17} />
          {t('Contents', '目录')} <span>{group.title[lang]}</span>
          <ChevronDown size={15} />
        </button>
        <div className="guide-panes" data-menu={menu}>
          <nav id="guide-contents" ref={sidebar} aria-label={t('Contents', '目录')}>
            {sections.map((s) => {
              const showing = menu ? expanded === s : s === group && !searching
              const Icon = icons[s.icon]
              return (
                <div className="guide-group" key={s.id}>
                  <button
                    className="guide-category"
                    aria-expanded={showing}
                    onClick={() => (menu ? setExpanded(showing ? null : s) : openTopic(s))}
                  >
                    <Icon size={16} />
                    {s.title[lang]}
                    {showing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {showing && (
                    <div className="guide-links">
                      {s.topics.map((topic) => (
                        <button
                          key={topic.id}
                          aria-current={active === topic.id ? 'location' : undefined}
                          onClick={() => openTopic(s, topic)}
                        >
                          {topic.title[lang]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
          <article
            ref={body}
            tabIndex={0}
            onScroll={trackTopic}
            aria-label={searching ? t('Search results', '搜索结果') : group.title[lang]}
          >
            {searching ? (
              <>
                <h2 aria-live="polite">
                  {t('Search results', '搜索结果')} <span>{results.length}</span>
                </h2>
                {results.length === 0 && (
                  <p>
                    {t(
                      'No topics found. Try a shorter phrase or the name of a button.',
                      '未找到相关内容。试试更短的关键词或按钮名称。',
                    )}
                  </p>
                )}
                {results.map(({ group: s, topic, line }) => (
                  <button key={topic.id} className="guide-result" onClick={() => openTopic(s, topic)}>
                    <span>{s.title[lang]}</span>
                    <strong>
                      {topic.title[lang]}
                      <ChevronRight size={16} />
                    </strong>
                    <span>{clean(line[lang])}</span>
                  </button>
                ))}
              </>
            ) : (
              <>
                <h2>{group.title[lang]}</h2>
                {group.topics.map((topic) => (
                  <Topic key={topic.id} topic={topic} lang={lang} />
                ))}
                {next && (
                  <button className="guide-next" onClick={() => openTopic(next)}>
                    {t('Next', '下一节')}
                    <strong>{next.title[lang]}</strong>
                    <ArrowRight size={16} />
                  </button>
                )}
              </>
            )}
          </article>
        </div>
      </div>
    </dialog>
  )
}
