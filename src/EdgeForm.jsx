import React from 'react'
import { ArrowDownUp, Trash2 } from 'lucide-react'
import { transitionPriorities, movePriority } from './priorities'
import { changedEdge, reversePatch } from './editing'

const styles = [
  ['auto', '自动', 'M3 13H13V3H24'],
  ['straight', '直线', 'M3 13L24 3'],
  ['polyline', '折线', 'M3 13H13V3H24'],
  ['curve', '曲线', 'M3 13C16 13 10 3 24 3'],
]
const ports = { auto: '自动', top: '上侧', right: '右侧', bottom: '下侧', left: '左侧' }
const routes = {
  auto: '自动',
  horizontal: '左右连接',
  vertical: '上下连接',
  above: '上方绕行',
  below: '下方绕行',
  left: '左侧绕行',
  right: '右侧绕行',
}

function LineStyle({ item, patch }) {
  const style = item.style || 'auto'
  const fixedPort = [item.fromPort, item.toPort].some((side) => side && side !== 'auto')
  return (
    <section className="form-group line-style">
      <div className="label">连线风格</div>
      <div className="line-choices" role="group" aria-label="连线风格">
        {styles.map(([id, name, d]) => (
          <button
            key={id}
            aria-pressed={style === id}
            onClick={() => {
              if (style === id) return
              patch({ style: id === 'auto' ? undefined : id })
            }}
          >
            <svg
              width="27"
              height="16"
              aria-hidden="true"
              viewBox="0 0 27 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={d} strokeDasharray={id === 'auto' ? '3 3' : undefined} />
            </svg>
            {name}
          </button>
        ))}
      </div>
      {style === 'auto' && !fixedPort && (
        <label className="auto-route">
          连线路径
          <select
            className="field"
            aria-label="连线路径"
            value={item.route || 'auto'}
            onChange={(e) => patch({ route: e.target.value })}
          >
            {Object.entries(routes)
              .filter(([id]) => item.from !== item.to || ['auto', 'above', 'below'].includes(id))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      )}
      {style === 'auto' && item.from !== item.to && (
        <p className="edge-help">
          默认走直角折线，连接点水平或垂直对齐且中间无遮挡时自动拉直。拖动线段可手动调整路径。
        </p>
      )}
      {style === 'curve' && (
        <>
          <div className="label-row">
            <label htmlFor="curvature">曲率</label>
            <output className="code">{item.controls ? '手动' : (item.curvature ?? 50)}</output>
            <button className="text-btn" onClick={() => patch({ controls: undefined, curvature: undefined })}>
              重置曲线
            </button>
          </div>
          <input
            id="curvature"
            aria-label="曲率"
            type="range"
            min="-300"
            max="300"
            value={item.curvature ?? 50}
            onChange={(e) => patch({ curvature: Number(e.target.value), controls: undefined }, 'curve')}
          />
          <p className="edge-help">滑动调整弯曲程度，或在画布上拖动两个控制点。</p>
        </>
      )}
      {style === 'polyline' && (
        <>
          <div className="label-row">
            <span>拖动线段调整路径</span>
            <button
              className="text-btn"
              disabled={!item.tracks && !item.bends}
              onClick={() => patch({ tracks: undefined, bends: undefined })}
            >
              重置路径
            </button>
          </div>
          <p className="edge-help">水平段可上下拖动，竖直段可左右拖动。起点和终点保持固定。</p>
        </>
      )}
      {style === 'straight' && (
        <p className="edge-help">
          {item.from === item.to
            ? '自循环会沿状态框外侧绕行。'
            : '直线直接连接两端。若穿过状态框，可调整端点或改用折线绕行。'}
        </p>
      )}
    </section>
  )
}

export default function EdgeForm({ doc, item, commit, remove }) {
  const texts = (doc.texts ?? []).filter((t) => t.role !== 'note')
  const fromText = texts.some((t) => t.id === item.from)
  const priorities = transitionPriorities(doc)
  const priority = priorities.get(item.id)
  const { siblings, rank } = priority
  const patch = (data, group) =>
    commit(changedEdge(doc, item.id, data), group ? item.id + '-' + group : undefined)
  return (
    <>
      <LineStyle {...{ item, patch }} />
      <section className="form-group edge-ends">
        {['from', 'to'].map((key) => {
          const start = key === 'from'
          const port = key + 'Port',
            ratio = key + 'Ratio'
          const name = start ? '起点' : '终点'
          const position = item[port] || 'auto'
          const percent = Math.round((item[ratio] ?? 0.5) * 100)
          return (
            <div key={key} className="edge-end">
              <div className="end-pair">
                <label className="stack">
                  {start ? (fromText ? '起始全局条件' : '起始状态') : '目标状态'}
                  <select
                    aria-label={start ? '起始状态' : '目标状态'}
                    className="field code"
                    value={item[key]}
                    onChange={(e) => patch({ [key]: e.target.value, route: 'auto' })}
                  >
                    {doc.states.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                    {start && texts.length > 0 && (
                      <optgroup label="全局跳转条件">
                        {texts.map((t, i) => (
                          <option key={t.id} value={t.id}>
                            全局条件 {i + 1} · {t.text.trim().replace(/\s+/g, ' ') || '未填写条件'}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <label className="stack">
                  {name}位置
                  <select
                    aria-label={name + '位置'}
                    className="field"
                    value={position}
                    onChange={(e) => patch({ [port]: e.target.value, [ratio]: undefined, route: 'auto' })}
                  >
                    {Object.entries(ports).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {position !== 'auto' && (
                <label className="port-range">
                  <span>{['top', 'bottom'].includes(position) ? '从左' : '从上'}</span>
                  <input
                    aria-label={name + '偏移'}
                    type="range"
                    min="0"
                    max="100"
                    value={percent}
                    onChange={(e) => patch({ [ratio]: Number(e.target.value) / 100 }, ratio)}
                  />
                  <span className="code">{percent}%</span>
                </label>
              )}
            </div>
          )
        })}
        <p className="edge-help">拖动画布上的空心起点或实心终点，可更换连接位置和状态。</p>
        {!fromText && item.from !== item.to && (
          <button className="outline-btn" onClick={() => patch(reversePatch(item))}>
            <ArrowDownUp size={14} />
            反转方向
          </button>
        )}
      </section>
      <section className="form-group edge-details">
        <label className="stack">
          转移条件
          <textarea
            rows={3}
            id="edge-label"
            aria-label="转移条件"
            className="field code"
            value={item.label}
            placeholder="例如 start == 1，按 Enter 换行"
            maxLength={4096}
            spellCheck={false}
            onChange={(e) => patch({ label: e.target.value }, 'label')}
          />
        </label>
        <label className="stack">
          转移优先级
          <select
            className="field code"
            aria-label="转移优先级"
            value={rank}
            onChange={(e) => commit(movePriority(doc, priority, Number(e.target.value)))}
          >
            {siblings.map((edge, i) => (
              <option key={edge.id} value={i + 1}>
                {priorities.get(edge.id).label}
                {i === 0 ? '（最高）' : ''}
              </option>
            ))}
          </select>
        </label>
        {fromText && <p className="edge-help">所有全局条件共用一套优先级，G1 最高。</p>}
      </section>
      <button className="remove-btn" onClick={remove}>
        <Trash2 size={15} />
        删除转移
      </button>
    </>
  )
}
