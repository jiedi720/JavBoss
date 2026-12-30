import { useEffect, useMemo, useState } from 'react'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import { Tooltip } from '@mui/material'
import { fetchFeaturedMoments } from '@/features/jav/api'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

export default function FeaturedMomentsView({ query = '', onPlayAtTime, onOpenItem }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchFeaturedMoments()
      .then((data) => {
        if (!cancelled) setItems(data)
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const filtered = useMemo(() => {
    const needle = String(query || '').trim().toLowerCase()
    if (!needle) return items
    return items.filter((item) =>
      [item.code, item.title, item.zh_title, item.filename, item.timestamp]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    )
  }, [items, query])

  const play = (item) => {
    if (!item?.video) return
    onPlayAtTime?.(item.video, item.second)
  }

  return (
    <section className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-baseline gap-2">
        <h2 className="text-lg font-semibold text-gray-950 dark:text-ui-text">
          {zh('精选', 'Featured')}
        </h2>
        <span className="text-xs text-gray-500 dark:text-ui-faint">
          {zh(`${filtered.length} 个时刻`, `${filtered.length} moments`)}
        </span>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="py-12 text-center text-sm text-gray-500 dark:text-ui-faint">
          {zh('正在加载精选时刻…', 'Loading featured moments...')}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-gray-500 dark:text-ui-faint">
          {zh('暂无视频截图时刻', 'No screenshot moments yet')}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filtered.map((item) => {
            const key = `${item.video_id}-${item.screenshot_name}`
            const title = item.zh_title || item.title || item.code
            return (
              <div
                key={key}
                className="group overflow-hidden rounded-md border border-gray-200 bg-white dark:border-ui-border dark:bg-ui-surface"
              >
                <div
                  className="relative aspect-video cursor-pointer overflow-hidden bg-gray-100 dark:bg-ui-muted"
                  role="button"
                  tabIndex={0}
                  onClick={() => play(item)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      play(item)
                    }
                  }}
                  aria-label={zh(
                    `从 ${item.code} 的 ${item.timestamp} 播放`,
                    `Play ${item.code} from ${item.timestamp}`
                  )}
                >
                  <img
                    src={item.screenshot_url}
                    alt={zh(`${item.code} ${item.timestamp} 截图`, `${item.code} ${item.timestamp} screenshot`)}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    loading="lazy"
                  />
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white">
                    {item.timestamp}
                  </span>
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover:opacity-100">
                    <Tooltip title={zh('从此处播放', 'Play from here')}>
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow">
                        <PlayArrowRoundedIcon fontSize="small" />
                      </span>
                    </Tooltip>
                  </div>
                </div>
                <div className="px-2 py-1.5">
                  <JavHoverCard
                    javId={item.jav_id}
                    code={item.code}
                    onOpenItem={onOpenItem}
                    followCursor
                    zIndex={2200}
                    className="featured-moment-code relative block truncate text-xs font-semibold text-gray-900 dark:text-ui-text"
                  >
                    {item.code}
                  </JavHoverCard>
                  <div
                    className="truncate text-[11px] text-gray-500 dark:text-ui-faint"
                    title={title}
                  >
                    {title}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
