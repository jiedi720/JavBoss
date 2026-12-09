import { useState } from 'react'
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
  const [overKey, setOverKey] = useState('')

  const cols = Math.max(1, Math.min(12, Number(layout?.cols) || DEFAULT_LINK_LAYOUT.cols))
  const rows = Math.max(0, Math.min(10, Number(layout?.rows) || 0))

  const catalog = new Map((sites || []).map((site) => [site.id, site]))
  const entries = (references || [])
    .map((id) => catalog.get(id))
    .filter(Boolean)
    .map((site) => externalSiteDetails(site))

  const visible = rows > 0 ? entries.slice(0, cols * rows) : entries
  const hidden = entries.length - visible.length
  const chunks = []
  for (let i = 0; i < visible.length; i += cols) chunks.push(visible.slice(i, i + cols))

  const move = (sourceKey, targetKey) => {
    if (!sourceKey || !targetKey || sourceKey === targetKey) return
    const ids = [...(references || [])]
    const from = ids.indexOf(sourceKey)
    const to = ids.indexOf(targetKey)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ids.splice(from, 1)[0])
    onChange(ids)
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="relative w-[232px] shrink-0 overflow-hidden rounded-xl border border-slate-200 shadow-sm dark:border-ui-border">
        <div className="flex aspect-[2/3] w-full flex-col justify-end bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 p-2">
          <div className="mb-auto text-[10px] font-medium tracking-wide text-white/45">ABC-123</div>
          <div className="space-y-1.5">
            {chunks.length > 0 ? (
              chunks.map((row, rowIndex) => (
                <div key={`preview-row-${rowIndex}`} className="flex items-center gap-1.5">
                  {row.map((site) => (
                    <button
                      key={site.id}
                      type="button"
                      draggable
                      onDragStart={() => setDragKey(site.id)}
                      onDragEnd={() => {
                        setDragKey('')
                        setOverKey('')
                      }}
                      onDragOver={(event) => {
                        event.preventDefault()
                        if (overKey !== site.id) setOverKey(site.id)
                      }}
                      onDragLeave={() => setOverKey((current) => (current === site.id ? '' : current))}
                      onDrop={(event) => {
                        event.preventDefault()
                        move(dragKey, site.id)
                        setDragKey('')
                        setOverKey('')
                      }}
                      title={zh(`拖动调整 ${site.name} 的位置`, `Drag to reorder ${site.name}`)}
                      className={`flex h-7 w-7 cursor-grab items-center justify-center rounded-full bg-black/70 shadow-lg shadow-black/50 transition active:cursor-grabbing ${
                        overKey === site.id ? 'ring-2 ring-emerald-400' : ''
                      } ${dragKey === site.id ? 'opacity-50' : ''}`}
                    >
                      <img src={site.icon} alt={site.name} className="h-4 w-4" loading="lazy" />
                    </button>
                  ))}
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
            '直接拖动上面的图标换位置，就等同于调整下面「跳转配置」里的顺序；换行由「每行图标数」决定。',
            'Drag the icons above to reorder them; wrapping follows "icons per row".'
          )}
        </p>
      </div>
    </div>
  )
}
