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

  // 插入：把图标放到竖线所在的位置，后面的依次后移。
  const insertAt = (sourceKey, targetKey, side = 'before') => {
    if (!sourceKey || !targetKey || sourceKey === targetKey) return
    const ids = [...(references || [])].filter((id) => id !== '')
    const from = ids.indexOf(sourceKey)
    if (from === -1) return
    ids.splice(from, 1)
    const anchor = ids.indexOf(targetKey)
    if (anchor === -1) return
    ids.splice(side === 'after' ? anchor + 1 : anchor, 0, sourceKey)
    onChange(ids)
  }

  // 以整个图标区域为单位做命中判断：跨行拖动也能落到目标行的具体位置。
  const hitTest = (clientX, clientY) => {
    const area = areaRef.current
    if (!area) return null
    const icons = [...area.querySelectorAll('[data-link-id]')]
    if (icons.length === 0) return null
    const rects = icons.map((el) => ({ id: el.dataset.linkId, rect: el.getBoundingClientRect() }))
    // 先找最近的一行（按纵向中心距离）。
    const rowCenters = new Map()
    for (const item of rects) {
      const key = Math.round(item.rect.top)
      if (!rowCenters.has(key)) rowCenters.set(key, item.rect.top + item.rect.height / 2)
    }
    let bestRow = null
    let bestRowDist = Infinity
    for (const center of rowCenters.values()) {
      const dist = Math.abs(center - clientY)
      if (dist < bestRowDist) {
        bestRowDist = dist
        bestRow = center
      }
    }
    const rowItems = rects.filter(
      (item) => Math.abs(item.rect.top + item.rect.height / 2 - bestRow) < item.rect.height
    )
    if (rowItems.length === 0) return null
    rowItems.sort((a, b) => a.rect.left - b.rect.left)
    for (const item of rowItems) {
      if (clientX < item.rect.left + item.rect.width / 2) {
        return { key: item.id, side: 'before' }
      }
    }
    return { key: rowItems[rowItems.length - 1].id, side: 'after' }
  }

  const handleDragOver = (event) => {
    if (!dragKey) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const next = hitTest(event.clientX, event.clientY)
    if (
      (next?.key || '') !== (dropTarget?.key || '') ||
      (next?.side || '') !== (dropTarget?.side || '')
    ) {
      setDropTarget(next)
    }
  }

  const handleDrop = (event) => {
    event.preventDefault()
    const target = dropTarget || hitTest(event.clientX, event.clientY)
    if (target) insertAt(dragKey, target.key, target.side)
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
                  {row.map((site) => {
                    if (site.hole) {
                      return (
                        <span
                          key={site.id}
                          aria-hidden="true"
                          className="h-7 w-7 shrink-0 rounded-full border border-dashed border-white/25"
                        />
                      )
                    }
                    const active = dropTarget?.key === site.id
                    return (
                      <div key={site.id} className="relative">
                        {active && dropTarget?.side === 'before' && (
                          <span className="pointer-events-none absolute -left-[5px] top-0 h-7 w-[2px] rounded-full bg-emerald-400" />
                        )}
                        {active && dropTarget?.side === 'after' && (
                          <span className="pointer-events-none absolute -right-[5px] top-0 h-7 w-[2px] rounded-full bg-emerald-400" />
                        )}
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
            '竖线就是插入位置，松手后后面的图标依次后移；半透明的行超过了「最多显示几行」，卡片上不会出现，但仍可拖。',
            'The line marks where the icon lands; the rest shift back. Faded rows are beyond the row limit and hidden on cards.'
          )}
        </p>
      </div>
    </div>
  )
}
