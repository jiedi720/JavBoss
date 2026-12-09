import { useRef, useState } from 'react'
import { zh } from '@/utils/i18n'
import { DEFAULT_LINK_LAYOUT, externalSiteDetails } from '@/features/jav/externalLinks'

// A fake cover used only to preview how the link icons will sit on a real card.
export default function ExternalLinkLayoutPreview({
  sites,
  references,
  layout,
  group,
  groupLabel,
  onChange,
}) {
  const [dragKey, setDragKey] = useState('')
  // 拖动时显示插入位置（左侧/右侧竖线），而不是给整块图标描边。
  const [dropTarget, setDropTarget] = useState(null)
  const areaRef = useRef(null)

  const cols = Math.max(1, Math.min(12, Number(layout?.cols) || DEFAULT_LINK_LAYOUT.cols))
  const rows = Math.max(0, Math.min(10, Number(layout?.rows) || 0))

  const catalog = new Map((sites || []).map((site) => [site.id, site]))
  const entries = (references || [])
    .map((id, index) => {
      if (id === '') return { hole: true, id: `hole-${index}` }
      const site = catalog.get(id)
      return site ? { ...externalSiteDetails(site), hole: false } : null
    })
    .filter(Boolean)

  // 预览里把全部图标都画出来（超出行数上限的淡显），否则那些行根本拖不到。
  const limit = rows > 0 ? cols * rows : entries.length
  const hidden = Math.max(0, entries.length - limit)
  const chunks = []
  for (let i = 0; i < entries.length; i += cols) chunks.push(entries.slice(i, i + cols))

  // 空位只占位置、不带图标：整行没有图标的空位，和结尾的空位，都直接去掉，
  // 免得出现一整行空白。
  const tidy = (ids) => {
    const next = [...ids]
    const keep = (index) => {
      if (next[index] !== '') return true
      const start = Math.floor(index / cols) * cols
      for (let i = start; i < Math.min(start + cols, next.length); i += 1) {
        if (i !== index && next[i] !== '') return true
      }
      return false
    }
    const out = next.filter((id, index) => id !== '' || keep(index))
    while (out.length > 0 && out[out.length - 1] === '') out.pop()
    return out
  }

  // 拖动有两种落点：
  //   落在图标中间 → 换成这个位置（两个图标互换，绿色圆圈标记）
  //   落在两个图标之间（左右边缘）→ 插到那个缝隙里（绿色竖线标记）
  const moveToCell = (sourceKey, target) => {
    if (!sourceKey || !target) return
    const ids = [...(references || [])]
    const from = ids.indexOf(sourceKey)
    if (from === -1) return
    if (target.mode === 'insert') {
      const slot = target.index
      if (slot === from || slot === from + 1) return
      ids.splice(from, 1)
      ids.splice(slot > from ? slot - 1 : slot, 0, sourceKey)
    } else {
      if (target.index === from) return
      const targetID = ids[target.index]
      ids[target.index] = sourceKey
      ids[from] = targetID
    }
    onChange(tidy(ids))
  }

  // 以整个图标区域为单位做命中判断：跨行拖动也能落到目标行的具体格子。
  const cellAt = (clientX, clientY) => {
    const area = areaRef.current
    if (!area) return null
    const cells = [...area.querySelectorAll('[data-cell]')]
    if (cells.length === 0) return null
    const rects = cells.map((el) => ({
      index: Number(el.dataset.cell),
      rect: el.getBoundingClientRect(),
    }))
    const rowsSeen = new Map()
    for (const item of rects) {
      const key = Math.round(item.rect.top)
      if (!rowsSeen.has(key)) rowsSeen.set(key, item.rect.top + item.rect.height / 2)
    }
    let bestRow = null
    let bestRowDist = Infinity
    for (const center of rowsSeen.values()) {
      const dist = Math.abs(center - clientY)
      if (dist < bestRowDist) {
        bestRowDist = dist
        bestRow = center
      }
    }
    const rowCells = rects
      .filter((item) => Math.abs(item.rect.top + item.rect.height / 2 - bestRow) < item.rect.height)
      .sort((a, b) => a.rect.left - b.rect.left)
    if (rowCells.length === 0) return null
    for (let i = 0; i < rowCells.length; i += 1) {
      const item = rowCells[i]
      const edge = Math.max(4, item.rect.width * 0.3)
      if (clientX < item.rect.left + edge) return { index: item.index, mode: 'insert' }
      if (clientX < item.rect.left + item.rect.width - edge) {
        return { index: item.index, mode: 'replace' }
      }
      if (i === rowCells.length - 1) return { index: item.index + 1, mode: 'insert' }
    }
    return null
  }

  const handleDragOver = (event) => {
    if (!dragKey) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const next = cellAt(event.clientX, event.clientY)
    const same =
      (next?.index ?? null) === (dropTarget?.index ?? null) &&
      (next?.mode ?? '') === (dropTarget?.mode ?? '')
    if (!same) setDropTarget(next)
  }

  const handleDrop = (event) => {
    event.preventDefault()
    const cell = dropTarget === null ? cellAt(event.clientX, event.clientY) : dropTarget
    if (cell) moveToCell(dragKey, cell)
    setDragKey('')
    setDropTarget(null)
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="relative w-[232px] shrink-0 overflow-hidden rounded-xl border border-slate-200 shadow-sm dark:border-ui-border">
        <div
          className="flex min-h-[348px] w-full flex-col justify-end bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 p-2"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDropTarget(null)
          }}
        >
          <div className="mb-auto text-[10px] font-medium tracking-wide text-white/45">ABC-123</div>
          <div ref={areaRef} className="space-y-1.5">
            {chunks.length > 0 ? (
              chunks.map((row, rowIndex) => (
                <div
                  key={`preview-row-${rowIndex}`}
                  className={`flex min-h-7 items-center gap-1.5 ${
                    rowIndex * cols >= limit ? 'opacity-40' : ''
                  }`}
                >
                  {row.map((site, cellIndexInRow) => {
                    const index = rowIndex * cols + cellIndexInRow
                    const replace = dropTarget?.mode === 'replace' && dropTarget.index === index
                    const insertLeft = dropTarget?.mode === 'insert' && dropTarget.index === index
                    const insertLine = insertLeft ? (
                      <span className="pointer-events-none absolute -left-[5px] top-0 h-7 w-[2px] rounded-full bg-emerald-400" />
                    ) : null
                    if (site.hole) {
                      return (
                        <button
                          key={site.id}
                          type="button"
                          data-cell={index}
                          title={zh('空位：可以把图标拖进来补上；点一下移除这个空位', 'Empty slot: drop an icon here, or click to remove it')}
                          onClick={() => {
                            const ids = [...(references || [])]
                            ids.splice(index, 1)
                            onChange(tidy(ids))
                          }}
                          className={`relative h-7 w-7 shrink-0 rounded-full border border-dashed ${
                            replace
                              ? 'border-emerald-400 bg-emerald-400/20'
                              : 'border-white/25 hover:border-white/60'
                          }`}
                        >
                          {insertLine}
                        </button>
                      )
                    }
                    return (
                      <div
                        key={site.id}
                        data-cell={index}
                        className={`relative rounded-full ${
                          replace ? 'ring-2 ring-emerald-400' : ''
                        }`}
                      >
                        {insertLine}
                        <button
                          type="button"
                          draggable
                          data-link-id={site.id}
                          onDragStart={() => setDragKey(site.id)}
                          onDragEnd={() => {
                            setDragKey('')
                            setDropTarget(null)
                          }}
                          title={zh(`拖动调整 ${site.name} 的位置`, `Drag to reorder ${site.name}`)}
                          className={`flex h-7 w-7 cursor-grab items-center justify-center rounded-full bg-black/70 shadow-lg shadow-black/50 transition active:cursor-grabbing ${
                            dragKey === site.id ? 'opacity-50' : ''
                          }`}
                        >
                          <img src={site.icon} alt={site.name} className="h-4 w-4" loading="lazy" />
                        </button>
                      </div>
                    )
                  })}
                  {dropTarget?.mode === 'insert' &&
                    (dropTarget.index === (rowIndex + 1) * cols ||
                      (rowIndex === chunks.length - 1 && dropTarget.index === entries.length)) && (
                      <span className="pointer-events-none relative -ml-1 h-7 w-[2px] rounded-full bg-emerald-400" />
                    )}
                </div>
              ))
            ) : (
              <p className="text-[10px] text-white/50">
                {zh('还没有启用任何外链', 'No links enabled yet')}
              </p>
            )}
          </div>
        </div>
        {hidden > 0 && (
          <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-white">
            {zh(`还有 ${hidden} 个未显示`, `${hidden} more hidden`)}
          </span>
        )}
      </div>
      <div className="min-w-[180px] flex-1 space-y-1 text-xs leading-5 text-slate-500 dark:text-ui-faint">
        <p className="font-medium text-slate-700 dark:text-ui-secondary">
          {zh('示意图（可拖动调整顺序）', 'Preview (drag to reorder)')} · {groupLabel?.(group) || group}
        </p>
        <p>
          {zh(
            '拖动图标到某一格：落到虚线空位就把它补上，落到别的图标上就插到它前面。空位只是让这一行少一个，不会留下空白行。',
            'Drop an icon on a cell: a dashed slot gets filled, an icon shifts to make room. Empty slots only shorten a row; they never leave a blank row.'
          )}
        </p>
      </div>
    </div>
  )
}
