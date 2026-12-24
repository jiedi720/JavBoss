import { zh } from '@/utils/i18n'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'

export default function TagBar({
  tags,
  onToggle,
  multiSelect,
  selectedIds,
  onSelect,
  variant = 'default',
  tagClassName,
  onToggleFavorite,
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
        const colorClassName = tagColor ? 'skeuo-tag--custom-color' : ''
        const colorStyle = tagColor ? { '--tag-color': tagColor } : undefined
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
