import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiFetch } from '@/api/client'
import { zh } from '@/utils/i18n'

// Geometry & hover behavior from Peach's Play times heat card (_t + lt + yt + gt):
// size=14, step=17, left=30, top=18, rx=3, share=count/maxCount.
// Hover: crosshair opacity (self 1, same row/col 0.75, others 0.4), active axis
// labels emphasized (odd hour label also revealed), floating bubble above cell.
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
  const activeCount = hovered ? grid.matrix[hovered.w]?.[hovered.h] ?? 0 : null
  const figureText = String(activeCount !== null ? activeCount : grid.total)
  const noteText = hovered
    ? `${weekLabels[hovered.w]} ${hovered.h}:00`
    : zh('个作品', 'works')

  let bubble = null
  if (hovered) {
    const cellX = 30 + hovered.h * 17
    const cellY = 18 + hovered.w * 17
    const centerX = cellX + 7
    const relX = centerX / 438
    const anchor = relX < 0.1 ? 'start' : relX > 0.9 ? 'end' : 'center'
    const posX = anchor === 'start' ? cellX : anchor === 'center' ? centerX : cellX + 14
    const translateX = anchor === 'start' ? '0%' : anchor === 'center' ? '-50%' : '-100%'
    bubble = {
      leftPct: (posX / 438) * 100,
      topPct: (cellY / 137) * 100,
      translateX,
      label: `${weekLabels[hovered.w]} ${hovered.h}:00`,
      count: activeCount ?? 0,
    }
  }

  return (
    <div
      className="relative flex h-full min-h-0 w-full flex-col overflow-hidden"
      data-testid="jav-watch-time-panel"
      onPointerLeave={() => setHovered(null)}
    >
      {loading && !stats ? (
        <div className="flex flex-1 items-center justify-center text-xs text-zinc-400 dark:text-ui-faint">
          {zh('正在读取…', 'Loading...')}
        </div>
      ) : !stats || !stats.ok ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-zinc-500 dark:text-ui-secondary">
          {zh('读取观看统计失败：', 'Failed to load watch stats: ')}
          {stats?.error || ''}
        </div>
      ) : (
        <>
          <div className="flex shrink-0 items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-1.5">
              <b className="text-2xl font-semibold leading-7 tabular-nums text-zinc-900 dark:text-ui-text">
                {figureText}
              </b>
              <span className="text-xs text-zinc-600 dark:text-ui-secondary">{noteText}</span>
            </div>
            <span className="text-[11px] text-zinc-400 dark:text-ui-faint">
              {zh('按每部作品最近观看时间', 'By last watch time per title')}
            </span>
          </div>

          <div className="mt-1 flex min-h-0 flex-1 items-center justify-center">
            <div className="relative w-full">
              <svg
                role="img"
                aria-label={zh('播放时间', 'Play times')}
                viewBox="0 0 438 137"
                onPointerLeave={() => setHovered(null)}
                className="block h-auto w-full"
              >
                {weekLabels.map((label, row) => {
                  const active = hovered?.w === row
                  return (
                    <text
                      key={`wk-${row}`}
                      x="0"
                      y={25 + row * 17}
                      dominantBaseline="middle"
                      className={
                        active
                          ? 'fill-zinc-900 font-semibold dark:fill-zinc-100'
                          : 'fill-zinc-500 font-normal dark:fill-zinc-400'
                      }
                      style={{ fontSize: 10 }}
                    >
                      {label}
                    </text>
                  )
                })}
                {Array.from({ length: 24 }, (_, hour) => {
                  if (hour % 2 !== 0 && hovered?.h !== hour) return null
                  const active = hovered?.h === hour
                  return (
                    <text
                      key={`hr-${hour}`}
                      x={30 + hour * 17}
                      y="8"
                      dominantBaseline="middle"
                      className={
                        active
                          ? 'fill-zinc-900 font-semibold dark:fill-zinc-100'
                          : 'fill-zinc-500 font-normal dark:fill-zinc-400'
                      }
                      style={{ fontSize: 9 }}
                    >
                      {hour}
                    </text>
                  )
                })}
                {grid.matrix.map((rowArr, w) =>
                  rowArr.map((count, hour) => {
                    const share = count / grid.maxCount
                    const cellOpacity = !hovered
                      ? 1
                      : w === hovered.w && hour === hovered.h
                        ? 1
                        : w === hovered.w || hour === hovered.h
                          ? 0.75
                          : 0.4
                    return (
                      <rect
                        key={`c-${w}-${hour}`}
                        data-w={w}
                        data-h={hour}
                        x={30 + hour * 17}
                        y={18 + w * 17}
                        width={14}
                        height={14}
                        rx={3}
                        fillOpacity={share > 0 ? share : 1}
                        opacity={cellOpacity}
                        className={`cursor-pointer transition-opacity duration-200 ${
                          share > 0
                            ? 'fill-[#b45ce0] dark:fill-[#c57af0]'
                            : 'fill-zinc-200 dark:fill-zinc-700/50'
                        }`}
                        onPointerEnter={() => setHovered({ w, h: hour })}
                        onFocus={() => setHovered({ w, h: hour })}
                        onBlur={() => setHovered(null)}
                      />
                    )
                  })
                )}
              </svg>

              {bubble ? (
                <div
                  aria-hidden="true"
                  data-testid="watch-time-hover-bubble"
                  style={{
                    left: `${bubble.leftPct}%`,
                    top: `${bubble.topPct}%`,
                    transform: `translate(${bubble.translateX}, -100%)`,
                  }}
                  className="pointer-events-none absolute z-20 -mt-2 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] leading-4 shadow-md dark:border-ui-border dark:bg-ui-surface"
                >
                  <div className="font-medium text-zinc-900 dark:text-ui-text">{bubble.label}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-zinc-600 dark:text-ui-secondary">
                    <span className="inline-block h-2 w-2 rounded-sm bg-[#b45ce0]" />
                    <span>
                      {bubble.count} {zh('个作品', 'works')}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-1 flex shrink-0 items-center justify-between text-[11px] text-zinc-500 dark:text-ui-faint">
            <span>{zh('星期 × 小时', 'Day × hour')}</span>
            <span>{stats.activity_timezone || 'UTC+08:00'}</span>
          </div>
        </>
      )}
    </div>
  )
}
