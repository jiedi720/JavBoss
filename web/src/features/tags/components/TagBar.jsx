import { zh } from '@/utils/i18n'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'

// Soft pastel palette for custom tags without an explicit user-set colour in the
// tag filter popover. Deterministic per tag id so colours stay stable on reopen.
const USER_TAG_AUTO_PALETTE = [
  { bg: '#ffe4e6', bd: '#fecdd3', fg: '#9f1239', dbg: 'rgba(159,18,57,0.34)', dbd: 'rgba(244,63,94,0.4)', dfg: '#fda4af' },
  { bg: '#fae8ff', bd: '#f5d0fe', fg: '#86198f', dbg: 'rgba(162,28,175,0.3)', dbd: 'rgba(217,70,239,0.35)', dfg: '#f0abfc' },
  { bg: '#ede9fe', bd: '#ddd6fe', fg: '#5b21b6', dbg: 'rgba(109,40,217,0.32)', dbd: 'rgba(139,92,246,0.38)', dfg: '#c4b5fd' },
  { bg: '#e0e7ff', bd: '#c7d2fe', fg: '#3730a3', dbg: 'rgba(67,56,202,0.34)', dbd: 'rgba(99,102,241,0.4)', dfg: '#a5b4fc' },
  { bg: '#e0f2fe', bd: '#bae6fd', fg: '#075985', dbg: 'rgba(3,105,161,0.32)', dbd: 'rgba(14,165,233,0.38)', dfg: '#7dd3fc' },
  { bg: '#cffafe', bd: '#a5f3fc', fg: '#155e75', dbg: 'rgba(14,116,144,0.3)', dbd: 'rgba(6,182,212,0.35)', dfg: '#67e8f9' },
  { bg: '#ccfbf1', bd: '#99f6e4', fg: '#115e59', dbg: 'rgba(15,118,110,0.3)', dbd: 'rgba(20,184,166,0.35)', dfg: '#5eead4' },
  { bg: '#fef3c7', bd: '#fde68a', fg: '#92400e', dbg: 'rgba(180,83,9,0.3)', dbd: 'rgba(245,158,11,0.38)', dfg: '#fcd34d' },
  { bg: '#ffedd5', bd: '#fed7aa', fg: '#9a3412', dbg: 'rgba(194,65,12,0.3)', dbd: 'rgba(249,115,22,0.38)', dfg: '#fdba74' },
  { bg: '#f7fee7', bd: '#d9f99d', fg: '#3f6212', dbg: 'rgba(101,163,13,0.26)', dbd: 'rgba(132,204,22,0.35)', dfg: '#bef264' },
]

export default function TagBar({
  tags,
  onToggle,
  multiSelect,
  selectedIds,
  onSelect,
  variant = 'default',
  tagClassName,
  onToggleFavorite,
  autoColorUserTags = false,
}) {
  const neumorphic = variant === 'neumorphic'
  return (
    <div className={`flex flex-wrap gap-2 ${neumorphic ? 'tag-bar-neumorphic' : ''}`}>
      {tags.map((t) => {
        const checked = selectedIds?.includes(t.id)
        const count = Number.isFinite(t.count) ? t.count : null
        const extraClassName = tagClassName?.(t) || ''
        // 自定义颜色：自定义标签可以在标签管理里指定颜色，这里用 CSS 变量渲染。
        const tagColor = String(t?.color || '').trim()
        const autoColor =
          autoColorUserTags && neumorphic && !tagColor && extraClassName.includes('skeuo-tag--user')
            ? USER_TAG_AUTO_PALETTE[Math.abs(Number(t.id) || 0) % USER_TAG_AUTO_PALETTE.length]
            : null
        const colorClassName = tagColor
          ? 'skeuo-tag--custom-color'
          : autoColor
            ? 'skeuo-tag--auto-color'
            : ''
        const colorStyle = tagColor
          ? { '--tag-color': tagColor }
          : autoColor
            ? {
                '--tag-auto-bg': autoColor.bg,
                '--tag-auto-bd': autoColor.bd,
                '--tag-auto-fg': autoColor.fg,
                '--tag-auto-dbg': autoColor.dbg,
                '--tag-auto-dbd': autoColor.dbd,
                '--tag-auto-dfg': autoColor.dfg,
              }
            : undefined
        if (multiSelect) {
          const favorite = Boolean(t.is_favorite)
          return (
            <label
              key={`${t.id}-${t.provider || 0}`}
              className={
                neumorphic
                  ? `skeuo-tag skeuo-tag--toggle group/tag ${extraClassName} ${colorClassName} ${checked ? 'skeuo-tag--selected' : ''} ${favorite ? 'skeuo-tag--fav' : ''}`
                  : 'inline-flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-700 transition hover:bg-slate-100 dark:text-ui-secondary dark:hover:bg-ui-hover'
              }
              style={neumorphic ? colorStyle : undefined}
            >
              <input
                type="checkbox"
                checked={!!checked}
                onChange={() => onSelect?.(t.id)}
                className={
                  neumorphic
                    ? 'skeuo-tag-check h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-400 dark:border-ui-border dark:text-ui-text dark:focus:ring-ui-border'
                    : 'h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-400 dark:border-ui-border dark:text-ui-text dark:focus:ring-ui-border'
                }
              />
              {onToggleFavorite ? (
                <span className="inline-flex items-center">
                  <span className={`select-none ${neumorphic ? 'skeuo-tag-label' : ''}`}>{t.name}</span>
                  <button
                    type="button"
                    title={favorite ? zh('取消收藏标签', 'Unfavorite tag') : zh('收藏标签', 'Favorite tag')}
                    aria-label={
                      favorite
                        ? zh(`取消收藏标签 ${t.name}`, `Unfavorite tag ${t.name}`)
                        : zh(`收藏标签 ${t.name}`, `Favorite tag ${t.name}`)
                    }
                    aria-pressed={favorite}
                    onMouseDown={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                    }}
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      onToggleFavorite(t)
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    className={`inline-flex h-4 shrink-0 items-center justify-center overflow-hidden rounded p-0 transition-all duration-200 ease-out hover:text-amber-500 dark:hover:text-amber-300 ${
                      favorite
                        ? 'pointer-events-auto ml-0.5 w-4 text-amber-500 opacity-100 dark:text-amber-400'
                        : 'pointer-events-none ml-0 w-0 text-zinc-400 opacity-0 group-hover/tag:pointer-events-auto group-hover/tag:ml-0.5 group-hover/tag:w-4 group-hover/tag:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-0.5 focus-visible:w-4 focus-visible:opacity-100 dark:text-ui-faint'
                    }`}
                  >
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                      {favorite ? (
                        <StarRoundedIcon sx={{ fontSize: 13 }} />
                      ) : (
                        <StarBorderRoundedIcon sx={{ fontSize: 13 }} />
                      )}
                    </span>
                  </button>
                </span>
              ) : (
                <span className={`select-none ${neumorphic ? 'skeuo-tag-label' : ''}`}>{t.name}</span>
              )}
              {count !== null && (
                <span
                  className={
                    neumorphic
                      ? 'skeuo-tag-count'
                      : 'rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-500 dark:bg-ui-muted dark:text-ui-faint'
                  }
                >
                  {count}
                </span>
              )}
            </label>
          )
        }
        return (
          <button
            key={`${t.id}-${t.provider || 0}`}
            type="button"
            className={
              neumorphic
                ? `skeuo-tag skeuo-tag--button ${extraClassName} ${colorClassName}`
                : 'rounded px-2 py-1 text-sm text-slate-700 transition hover:bg-slate-100 dark:text-ui-secondary dark:hover:bg-ui-hover'
            }
            style={neumorphic ? colorStyle : undefined}
            onClick={() => onToggle(t.name)}
            title={t.name}
            aria-label={zh(`筛选标签 ${t.name}`, `Filter tag ${t.name}`)}
          >
            <span
              className={`inline-flex items-center gap-1 ${neumorphic ? 'skeuo-tag-label' : ''}`}
            >
              {t.name}
              {count !== null && (
                <span
                  className={
                    neumorphic
                      ? 'skeuo-tag-count'
                      : 'rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-500 dark:bg-ui-muted dark:text-ui-faint'
                  }
                >
                  {count}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
