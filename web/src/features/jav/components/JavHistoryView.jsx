import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/store'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import { Popper } from '@mui/material'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import { apiFetch, apiError } from '@/api/client'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import { IdolCard, getIdolCardLayoutProps } from '@/features/jav/components/JavIdolGrid'
import useJavPreviews from '@/features/jav/hooks/useJavPreviews'
import { isBlacklistedActress, loadActressBlacklist } from '@/features/jav/actressBlacklist'

const TZ = 'Asia/Shanghai'

const dateKeyOf = (unixSeconds) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(unixSeconds * 1000)
  )

const timeOf = (unixSeconds) =>
  new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(unixSeconds * 1000)
  )

const weekdayOf = (unixSeconds) =>
  new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, weekday: 'short' }).format(new Date(unixSeconds * 1000))

const todayKey = () => dateKeyOf(Math.floor(Date.now() / 1000))
const yesterdayKey = () => dateKeyOf(Math.floor(Date.now() / 1000) - 86400)

const formatDuration = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  if (total < 60) return `${total}s`
  const hours = Math.floor(total / 3600)
  const minutes = Math.round((total % 3600) / 60)
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  return `${minutes}m`
}

const monthLabel = (key) => {
  const { year, month } = splitDateKey(`${key}-01`)
  const currentYear = splitDateKey(todayKey()).year
  return year && year !== currentYear ? `${year}年${month}月` : `${month}月`
}

const splitDateKey = (key) => {
  const [y, m, d] = String(key || '').split('-')
  return { year: Number(y) || 0, month: Number(m) || 0, day: Number(d) || 0 }
}

// 长标题：「2026年12月3日 周四」
const longDateLabel = (key, unixSeconds) => {
  if (key === todayKey()) return zh('今天', 'Today')
  if (key === yesterdayKey()) return zh('昨天', 'Yesterday')
  const { year, month, day } = splitDateKey(key)
  const weekday = unixSeconds ? weekdayOf(unixSeconds) : ''
  return `${year}年${month}月${day}日 ${weekday}`.trim()
}

// 左侧目录用的短标题：「12月3日 周四」，跨年时补上年份
const shortDateLabel = (key, unixSeconds) => {
  if (key === todayKey()) return zh('今天', 'Today')
  if (key === yesterdayKey()) return zh('昨天', 'Yesterday')
  const { year, month, day } = splitDateKey(key)
  const weekday = unixSeconds ? weekdayOf(unixSeconds) : ''
  const currentYear = splitDateKey(todayKey()).year
  const prefix = year && year !== currentYear ? `${year}/` : ''
  return `${prefix}${month}月${day}日 ${weekday}`.trim()
}

// 播放历史：按「最后播放日期」分组（新的在上），左侧一列日期目录可快跳。
export default function JavHistoryView({
  query = '',
  onOpenItem,
  onPlayItem,
  cardActions,
  onOpenIdol,
  onOpenStudio,
  onOpenSeries,
  onOpenTag,
}) {
  const [entries, setEntries] = useState([])
  // 当天的真实观看时长（观看日历同口径），由 /jav/history 的 days 带回
  const [dayTotals, setDayTotals] = useState(() => new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // 女优悬浮卡：复用列表/统计页那套 IdolCard + loadIdolPreview
  const { loadIdolPreview } = useJavPreviews()
  const { coverAspectPercent } = getIdolCardLayoutProps()
  const [previewIdol, setPreviewIdol] = useState(null)
  // 吸顶导航：滚过 80px 后收缩到 80% 高、半透明 + 12px 毛玻璃 + 细阴影。
  const [navCompact, setNavCompact] = useState(false)
  const [idolHoverAnchorEl, setIdolHoverAnchorEl] = useState(null)
  const hoverIdolIdRef = useRef(null)
  const hoverCloseTimerRef = useRef(null)

  useEffect(() => {
    const onScroll = () => setNavCompact(window.scrollY > 80)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current != null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }, [])

  const clearIdolHover = useCallback(() => {
    hoverIdolIdRef.current = null
    setPreviewIdol(null)
    setIdolHoverAnchorEl(null)
  }, [])

  const scheduleHoverClose = useCallback(() => {
    clearHoverCloseTimer()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      clearIdolHover()
      hoverCloseTimerRef.current = null
    }, 120)
  }, [clearHoverCloseTimer, clearIdolHover])

  const handleIdolHoverStart = useCallback(
    (idol, event) => {
      clearHoverCloseTimer()
      const idolId = Number(idol?.id)
      hoverIdolIdRef.current = Number.isFinite(idolId) ? idolId : null
      const seed = { id: idolId, name: idol?.name, gender: idol?.gender || 'female' }
      setPreviewIdol(seed)
      setIdolHoverAnchorEl(event.currentTarget)
      void loadIdolPreview(seed)
        .then((loaded) => {
          if (!loaded || hoverIdolIdRef.current !== Number(loaded.id)) return
          setPreviewIdol((current) => (current && current.id === Number(loaded.id) ? { ...current, ...loaded } : current))
        })
        .catch(() => {
          // 取不到就保留 seed 卡片，和列表卡片行为一致
        })
    },
    [clearHoverCloseTimer, loadIdolPreview]
  )

  useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer])
  const [activeKey, setActiveKey] = useState('')
  const [blockedActresses, setBlockedActresses] = useState(() => new Set())
  // 删除视频后（javContentVersion 变化）要重拉，否则列表里还显示可播放
  const javContentVersion = useStore((state) => state.javContentVersion || 0)
  const sectionRefs = useRef(new Map())
  const tocRefs = useRef(new Map())

  useEffect(() => {
    let cancelled = false
    void loadActressBlacklist().then((keys) => {
      if (!cancelled) setBlockedActresses(keys)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiFetch('/jav/history?limit=300')
      .then(async (res) => {
        if (!res.ok) throw await apiError(res)
        return res.json()
      })
      .then((payload) => {
        if (cancelled) return
        setEntries(Array.isArray(payload?.items) ? payload.items : [])
        const days = new Map()
        for (const day of Array.isArray(payload?.days) ? payload.days : []) {
          const key = String(day?.date || '')
          if (key) days.set(key, Math.max(0, Number(day?.seconds) || 0))
        }
        setDayTotals(days)
        setError('')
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
  }, [javContentVersion])

  // 顶部搜索只过滤播放历史本身（番号 / 标题 / 女优名）
  const visibleEntries = useMemo(() => {
    const term = String(query || '').trim().toLowerCase()
    if (!term) return entries
    return entries.filter((entry) => {
      const names = (Array.isArray(entry.idols) ? entry.idols : []).map((idol) => idol?.name || '')
      return [entry.code, entry.full_code, entry.title, entry.zh_title, ...names]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(term)
    })
  }, [entries, query])

  const groups = useMemo(() => {
    // 旧算法把每部片的全部累计挂在它最后一次播放那天，历史页因此比观看日历虚高
    // （2026-12-09：日历 20 分，历史 46 分）。现在日合计只算当天真正看的时间：
    // 没搜索时用接口带回的整日总量（与日历完全一致），搜索时按可见条目的当天时长相加。
    const filtering = Boolean(String(query || '').trim())
    const byDate = new Map()
    for (const entry of visibleEntries) {
      const unix = Number(entry.last_watched_at) || 0
      const key = dateKeyOf(unix)
      if (!byDate.has(key))
        byDate.set(key, { key, unix, items: [], daySeconds: 0, totalSeconds: 0, total: 0 })
      const bucket = byDate.get(key)
      bucket.items.push(entry)
      bucket.daySeconds += Math.max(0, Number(entry.day_seconds) || 0)
      bucket.totalSeconds += Math.max(0, Number(entry.total_seconds) || 0)
    }
    const out = Array.from(byDate.values())
    for (const bucket of out) {
      const wholeDay = dayTotals.get(bucket.key)
      bucket.total = filtering || wholeDay === undefined ? bucket.daySeconds : wholeDay
    }
    return out
  }, [visibleEntries, dayTotals, query])

  // 左侧目录按月分组（月份作为上级目录），月内再列每一天
  const months = useMemo(() => {
    const out = []
    let bucket = null
    for (const group of groups) {
      const key = group.key.slice(0, 7)
      if (!bucket || bucket.key !== key) {
        bucket = { key, count: 0, totalSeconds: 0, days: [] }
        out.push(bucket)
      }
      bucket.count += group.items.length
      bucket.totalSeconds += group.total
      bucket.days.push(group)
    }
    return out
  }, [groups])

  // 滚动时高亮左侧目录里当前所在的那一天
  useEffect(() => {
    if (groups.length === 0) return
    const onScroll = () => {
      let current = groups[0].key
      for (const group of groups) {
        const node = sectionRefs.current.get(group.key)
        if (!node) continue
        if (node.getBoundingClientRect().top - 96 <= 0) current = group.key
      }
      setActiveKey(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [groups])

  const jumpTo = (key) => {
    const node = sectionRefs.current.get(key)
    if (!node) return
    setActiveKey(key)
    node.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="mx-auto flex w-full max-w-[1280px] items-start gap-6 px-4 pb-5 pt-0">
      <aside className="sticky top-[var(--topbar-height)] hidden w-[200px] shrink-0 self-start bg-ui-canvas md:block">
        <div className="flex items-baseline gap-2 py-2">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-ui-text">{zh('播放历史', 'Watch history')}</h1>
          <span className="text-xs text-slate-500 dark:text-ui-faint">
            {loading
              ? zh('加载中…', 'Loading…')
              : query.trim()
                ? zh(`${visibleEntries.length} / ${entries.length} 部`, `${visibleEntries.length} / ${entries.length} titles`)
                : zh(`${entries.length} 部`, `${entries.length} titles`)}
          </span>
        </div>
        {months.length > 0 ? (
          <div className="flex max-h-[calc(100vh-var(--topbar-height)-3rem)] flex-col gap-1 overflow-y-auto pr-1">
            <div className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-ui-faint">
              {zh('日期', 'Dates')}
            </div>
            {months.map((month) => {
              const monthActive = Boolean(activeKey) && activeKey.slice(0, 7) === month.key
              return (
                <div key={month.key} className="flex flex-col">
                  <div
                    className={`flex items-center justify-between gap-2 px-2 pb-0.5 pt-1.5 text-[11px] font-semibold ${
                      monthActive ? 'text-slate-800 dark:text-ui-text' : 'text-slate-500 dark:text-ui-faint'
                    }`}
                  >
                    <span className="truncate">{monthLabel(month.key)}</span>
                    <span
                      className="shrink-0 whitespace-nowrap tabular-nums text-[10px] font-normal text-slate-400 dark:text-ui-faint"
                      title={zh(`${month.count} 部`, `${month.count} titles`)}
                    >
                      {formatDuration(month.totalSeconds)}
                    </span>
                  </div>
                  {month.days.map((group) => {
                    const active = group.key === activeKey
                    return (
                      <button
                        key={group.key}
                        type="button"
                        ref={(node) => {
                          if (node) tocRefs.current.set(group.key, node)
                          else tocRefs.current.delete(group.key)
                        }}
                        onClick={() => jumpTo(group.key)}
                        className={`ml-2 flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                          active
                            ? 'bg-amber-50 font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-ui-faint dark:hover:bg-ui-hover'
                        }`}
                      >
                        <span className="truncate">{shortDateLabel(group.key, group.unix)}</span>
                        <span
                          className="shrink-0 whitespace-nowrap tabular-nums text-[11px] text-slate-400 dark:text-ui-faint"
                          title={zh(
                            `当天实际观看时长 · ${group.items.length} 部`,
                            `Watched on this day · ${group.items.length} titles`
                          )}
                        >
                          {formatDuration(group.total)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <div className="sticky top-[var(--topbar-height)] z-20 flex items-baseline gap-2 bg-ui-canvas py-2 md:hidden">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-ui-text">{zh('播放历史', 'Watch history')}</h1>
          <span className="text-xs text-slate-500 dark:text-ui-faint">
            {loading
              ? zh('加载中…', 'Loading…')
              : query.trim()
                ? zh(`${visibleEntries.length} / ${entries.length} 部`, `${visibleEntries.length} / ${entries.length} titles`)
                : zh(`${entries.length} 部`, `${entries.length} titles`)}
          </span>
        </div>

        {error ? (
          <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">
            {error}
          </div>
        ) : null}

        {!loading && entries.length === 0 && !error ? (
          <div className="rounded border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500 dark:border-ui-border dark:text-ui-faint">
            {zh('还没有播放记录', 'Nothing played yet')}
          </div>
        ) : null}

        {groups.map((group) => (
          <section
            key={group.key}
            ref={(node) => {
              if (node) sectionRefs.current.set(group.key, node)
              else sectionRefs.current.delete(group.key)
            }}
            className="scroll-mt-2 flex flex-col gap-2"
          >
            <div
              className={`sticky top-[calc(var(--topbar-height)+44px)] z-[5] flex h-7 items-center gap-2 bg-ui-canvas py-1 transition-[background-color,box-shadow,backdrop-filter] duration-200 ease-out md:top-[var(--topbar-height)] ${
                navCompact
                  ? 'bg-ui-canvas/75 shadow-[0_1px_2px_rgba(15,23,42,0.08)] backdrop-blur-[12px]'
                  : ''
              }`}
            >
              <h2 className="text-sm font-semibold text-slate-800 dark:text-ui-text">
                {longDateLabel(group.key, group.unix)}
              </h2>
              <span className="text-xs text-slate-400 dark:text-ui-faint">
                {zh(`${group.items.length} 部`, `${group.items.length}`)}
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-ui-border" />
            </div>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-ui-border dark:border-ui-border dark:bg-ui-surface">
              {group.items.map((entry) => {
                const code = entry.code || entry.full_code || ''
                const playable = Array.isArray(entry.videos) && entry.videos.length > 0
                const actresses = (Array.isArray(entry.idols) ? entry.idols : []).filter(
                  (idol) => String(idol?.gender || '').toLowerCase() !== 'male'
                )
                // 1★ 清理进 Trash 的作品，或含黑名单女优的拉黑作品，都保留灰封面+红叉+红线；
                // 其余只是视频文件缺失的，仅用黄色边框提示。
                const hasBlockedActress = actresses.some((idol) =>
                  isBlacklistedActress(blockedActresses, idol?.name)
                )
                const blacklistedWork = Number(entry?.favorite_rating) === 1 || hasBlockedActress
                const deletedBlacklistedWork = !playable && blacklistedWork
                const missingOnly = !playable && !blacklistedWork
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenItem?.(entry)}
                    className="flex w-full items-center gap-4 px-3 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-ui-hover"
                  >
                    <span
                      className={`group relative h-20 w-32 shrink-0 overflow-hidden rounded bg-slate-100 dark:bg-ui-muted ${
                        playable ? 'cursor-pointer' : ''
                      } ${missingOnly ? 'jav-history-missing-cover' : ''}`}
                      role={playable ? 'button' : undefined}
                      tabIndex={playable ? 0 : undefined}
                      title={
                        playable
                          ? zh('点击播放', 'Click to play')
                          : missingOnly
                            ? zh('视频文件缺失', 'Video file missing')
                            : undefined
                      }
                      aria-label={playable ? zh(`播放 ${code}`, `Play ${code}`) : undefined}
                      onClick={(event) => {
                        if (!playable) return
                        event.stopPropagation()
                        onPlayItem?.(entry)
                      }}
                      onKeyDown={(event) => {
                        if (!playable) return
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          event.stopPropagation()
                          onPlayItem?.(entry)
                        }
                      }}
                    >
                      <img
                        src={`/jav/${encodeURIComponent(code)}/cover`}
                        alt=""
                        loading="lazy"
                        className={`h-full w-full object-cover ${deletedBlacklistedWork ? 'grayscale' : ''}`}
                        onError={(event) => {
                          event.currentTarget.style.visibility = 'hidden'
                        }}
                      />
                      {playable ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                          <PlayArrowRoundedIcon fontSize="medium" />
                        </span>
                      ) : deletedBlacklistedWork ? (
                        <>
                          <span className="absolute inset-0 bg-black/15" aria-hidden="true" />
                          <svg
                            className="pointer-events-none absolute inset-0 h-full w-full"
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                          >
                            <line
                              x1="0"
                              y1="0"
                              x2="100"
                              y2="100"
                              stroke="rgb(239, 68, 68)"
                              strokeWidth="2.5"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1="100"
                              y1="0"
                              x2="0"
                              y2="100"
                              stroke="rgb(239, 68, 68)"
                              strokeWidth="2.5"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        </>
                      ) : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <JavHoverCard
                          javId={entry.id}
                          code={code}
                          onOpenItem={onOpenItem}
                          onOpenIdol={onOpenIdol}
                          onOpenStudio={onOpenStudio}
                          onOpenSeries={onOpenSeries}
                          onOpenTag={onOpenTag}
                          cardActions={cardActions}
                          className={`shrink-0 text-sm font-semibold ${
                            missingOnly ? 'text-amber-600 dark:text-amber-300' : 'text-slate-800 dark:text-ui-text'
                          } ${
                            deletedBlacklistedWork ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                          }`}
                        >
                          {code}
                        </JavHoverCard>
                        {entry.zh_title || entry.title ? (
                          <span
                            className={`truncate text-[13px] ${
                              missingOnly ? 'text-amber-600 dark:text-amber-300' : 'text-slate-500 dark:text-ui-faint'
                            } ${
                              deletedBlacklistedWork ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                            }`}
                            title={missingOnly ? zh('视频文件缺失', 'Video file missing') : undefined}
                          >
                            {entry.zh_title || entry.title}
                          </span>
                        ) : null}
                      </div>
                      {actresses.length ? (
                        <div className="mt-1 flex flex-wrap items-center gap-x-1 text-xs font-medium text-slate-700 dark:text-ui-text">
                          {actresses.map((idol, index) => (
                            <span
                              key={`${idol.id || 'n'}-${idol.name || index}`}
                              onMouseEnter={(event) => handleIdolHoverStart(idol, event)}
                              onMouseLeave={scheduleHoverClose}
                              onClick={(event) => {
                                if (!idol.id) return
                                event.stopPropagation()
                                onOpenIdol?.(idol)
                              }}
                              title={isBlacklistedActress(blockedActresses, idol.name) ? zh('已拉黑', 'Blacklisted') : undefined}
                              className={`${idol.id ? 'cursor-pointer hover:text-ui-primary' : ''} ${
                                isBlacklistedActress(blockedActresses, idol.name)
                                  ? 'line-through decoration-red-500/80 decoration-[1.5px]'
                                  : ''
                              }`}
                            >
                              {idol.name}
                              {index < actresses.length - 1 ? ' /' : ''}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400 dark:text-ui-faint">
                        <span>{timeOf(Number(entry.last_watched_at) || 0)}</span>
                        {entry.total_seconds > 0 ? (
                          <span
                            title={zh(
                              `这部片累计观看时长；当天看了 ${formatDuration(entry.day_seconds || 0)}`,
                              `Lifetime watch time; ${formatDuration(entry.day_seconds || 0)} on this day`
                            )}
                          >
                            {zh(
                              `累计 ${formatDuration(entry.total_seconds)}`,
                              `${formatDuration(entry.total_seconds)} watched`
                            )}
                          </span>
                        ) : null}
                        {entry.studio?.name ? <span className="truncate">{entry.studio.name}</span> : null}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      <Popper
        open={Boolean(previewIdol && idolHoverAnchorEl)}
        anchorEl={idolHoverAnchorEl}
        placement="right-start"
        className="z-[1400]"
        modifiers={[
          { name: 'offset', options: { offset: [10, 0] } },
          { name: 'flip', enabled: true },
          { name: 'preventOverflow', enabled: true },
        ]}
      >
        <div className="w-[220px]" onMouseEnter={clearHoverCloseTimer} onMouseLeave={scheduleHoverClose}>
          {previewIdol ? (
            <IdolCard
              item={previewIdol}
              onSelectIdol={(idol) => {
                clearIdolHover()
                onOpenIdol?.(idol)
              }}
              coverAspectPercent={coverAspectPercent}
              showWorkCount
            />
          ) : null}
        </div>
      </Popper>
    </div>
  )
}