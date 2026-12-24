import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiFetch } from '@/api/client'
import { zh } from '@/utils/i18n'

// Heatmap geometry & formula matching Peach's Play times card:
// size=14, step=17, left=30, top=18, rx=3, share=count/maxCount.
const WEEKS_ZH = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const WEEKS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function JavWatchTimePanel() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [hovered, setHovered] = useState(null)
  const mountedRef = useRef(true)

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/jav/stats/watch-time-activity')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (mountedRef.current) setStats(data)
    } catch (err) {
      if (mountedRef.current) setStats({ ok: false, error: err?.message || String(err) })
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void load()
    const timer = setInterval(() => {
      void load()
    }, 30000)
    return () => {
      mountedRef.current = false
      clearInterval(timer)
    }
  }, [load])

  const grid = useMemo(() => {
    const matrix = Array.from({ length: 7 }, () => Array(24).fill(0))
    for (const item of stats?.activity_hours || []) {
      const w = Number(item?.weekday)
      const h = Number(item?.hour)
      const c = Number(item?.count)
      if (
        Number.isInteger(w) && w >= 0 && w <= 6 &&
        Number.isInteger(h) && h >= 0 && h <= 23 &&
        Number.isFinite(c) && c >= 0
      ) {
        matrix[w][h] += c
      }
    }
    const flat = matrix.flat()
    const maxCount = Math.max(1, ...flat)
    const total = Number.isFinite(Number(stats?.total)) ? Number(stats.total) : flat.reduce((s, v) => s + v, 0)
    return { matrix, maxCount, total }
  }, [stats?.activity_hours, stats?.total])

  const weekLabels = zh(WEEKS_ZH, WEEKS_EN)
  const activeCell = hovered ? grid.matrix[hovered.w]?.[hovered.h] ?? 0 : null
  const figureText = String(activeCell !== null ? activeCell : grid.total)
  const noteText = hovered
    ? `${weekLabels[hovered.w]} ${hovered.h}:00`
    : zh('个作品', 'works')

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden" data-testid="jav-watch-time-panel">
      {loading && !stats ? (
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-400 dark:text-ui-faint">
          {zh('正在读取…', 'Loading...')}
        </div>
      ) : !stats || !stats.ok ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <p className="max-w-[260px] text-xs text-zinc-500 dark:text-ui-secondary">
            {zh('读取观看统计失败：', 'Failed to load watch stats: ')}
            {stats?.error || ''}
          </p>
        </div>
      ) : (
        <section
          className="flex min-h-0 flex-1 flex-col rounded-xl bg-[#f7f7f7] p-3 dark:bg-ui-muted/30"
          data-testid="jav-watch-time-card"
          onPointerLeave={() => setHovered(null)}
        >
          <header className="flex shrink-0 items-end justify-between gap-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <h3 className="text-xs font-semibold leading-4 text-zinc-900 dark:text-ui-text">
                {zh('播放时间', 'Play times')}
              </h3>
              <b className="text-2xl font-medium leading-7 tabular-nums text-zinc-900 dark:text-ui-text">
                {figureText}
              </b>
            </span>
            <small className="pb-0.5 text-[11px] text-zinc-500 dark:text-ui-faint">{noteText}</small>
          </header>

          <div className="mt-1 flex min-h-0 flex-1 items-center justify-center">
            <svg
              role="img"
              aria-label={zh('播放时间', 'Play times')}
              viewBox="0 0 438 137"
              className="h-full max-h-[146px] w-auto max-w-full"
            >
              {weekLabels.map((label, row) => (
                <text
                  key={`wk-${row}`}
                  x="0"
                  y={25 + row * 17}
                  dominantBaseline="middle"
                  className="fill-zinc-500 dark:fill-zinc-400"
                  style={{ fontSize: 10 }}
                >
                  {label}
                </text>
              ))}
              {Array.from({ length: 24 }, (_, hour) =>
                hour % 2 === 1 ? null : (
                  <text
                    key={`hr-${hour}`}
                    x={30 + hour * 17}
                    y="8"
                    dominantBaseline="middle"
                    className="fill-zinc-500 dark:fill-zinc-400"
                    style={{ fontSize: 9 }}
                  >
                    {hour}
                  </text>
                )
              )}
              {grid.matrix.map((rowArr, w) =>
                rowArr.map((count, hour) => {
                  const share = count / grid.maxCount
                  const idx = w * 24 + hour
                  return (
                    <rect
                      key={`c-${idx}`}
                      x={30 + hour * 17}
                      y={18 + w * 17}
                      width={14}
                      height={14}
                      rx={3}
                      fillOpacity={share > 0 ? share : 1}
                      className={
                        share > 0
                          ? 'fill-[#b45ce0] dark:fill-[#c57af0]'
                          : 'fill-zinc-200 dark:fill-zinc-700/50'
                      }
                      onPointerEnter={() => setHovered({ w, h: hour })}
                      onFocus={() => setHovered({ w, h: hour })}
                      onBlur={() => setHovered(null)}
                    >
                      <title>{`${weekLabels[w]} ${hour}:00 · ${zh(`${count} 个作品`, `${count} works`)}`}</title>
                    </rect>
                  )
                })
              )}
            </svg>
          </div>

          <footer className="mt-1 flex shrink-0 items-center justify-between text-[10px] leading-4 text-zinc-500 dark:text-ui-faint">
            <span>{zh('星期 × 小时', 'Day × hour')}</span>
            <span>{stats.activity_timezone || 'UTC+08:00'}</span>
          </footer>
        </section>
      )}
    </div>
  )
}
