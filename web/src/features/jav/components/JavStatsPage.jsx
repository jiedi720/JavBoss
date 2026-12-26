import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Popper, Tooltip } from '@mui/material'
import { Dialog, IconButton } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import ArrowBackIosNewRoundedIcon from '@mui/icons-material/ArrowBackIosNewRounded'
import ArrowForwardIosRoundedIcon from '@mui/icons-material/ArrowForwardIosRounded'
import { apiFetch, apiError } from '@/api/client'
import { fetchJavItem } from '@/features/jav/api'
import { JavDetailNavigationContext } from '@/navigation/javDetailNavigation'
import { IdolDetailNavigationContext } from '@/navigation/idolDetailNavigation'
import useJavPreviews from '@/features/jav/hooks/useJavPreviews'
import {
  IdolCard,
  JavIdolEditModal,
  getIdolCardLayoutProps,
} from '@/features/jav/components/JavIdolGrid'
import JavIdolCoverEditor from '@/features/jav/components/JavIdolCoverEditor'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import JavWatchTimePanel from '@/features/jav/components/JavWatchTimePanel'
import { isBlacklistedActress, isBlacklistedWork, loadActressBlacklist } from '@/features/jav/actressBlacklist'
import { useStore } from '@/store'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function pad2(value) {
  return String(value).padStart(2, '0')
}

function formatOrgasmRecordTime(unixSeconds) {
  const seconds = Number(unixSeconds)
  if (!Number.isFinite(seconds) || seconds <= 0) return zh('未记录时间', 'Time unknown')
  return new Date(seconds * 1000).toLocaleString(zh('zh-CN', 'en-GB'), {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function dateKey(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0))
  if (total < 60) return `${total}s`
  const minutes = Math.round(total / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`
}

function formatCalendarDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0))
  if (total < 60) return `${total}s`
  const minutes = Math.round(total / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest > 0 ? `${hours}h${rest}m` : `${hours}h`
}

function formatClockHHMM(iso) {
  const text = String(iso || '')
  return text.length >= 16 ? text.slice(11, 16) : text
}

function formatSegmentDurationZh(seconds) {
  const total = Math.max(1, Math.round(Number(seconds) || 0))
  if (total < 60) return zh(`${total} 秒`, `${total}s`)
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m < 60) return s > 0 ? zh(`${m} 分 ${s} 秒`, `${m}m ${s}s`) : zh(`${m} 分钟`, `${m}m`)
  const h = Math.floor(m / 60)
  const rm = m % 60
  return rm > 0 ? zh(`${h} 小时 ${rm} 分`, `${h}h ${rm}m`) : zh(`${h} 小时`, `${h}h`)
}

function formatWatchSegmentLabel(seg) {
  const start = formatClockHHMM(seg?.start_at)
  const end = formatClockHHMM(seg?.end_at)
  const crossDay = String(seg?.start_at || '').slice(0, 10) !== String(seg?.end_at || '').slice(0, 10)
  const endLabel = crossDay ? zh(`次日 ${end}`, `next day ${end}`) : end
  return {
    short: `${start}–${crossDay ? zh('次日', '') : ''}${end} · ${formatSegmentDurationZh(seg?.duration_seconds)}`,
    full: zh(
      `${start} 开始看 → ${endLabel} 结束（共看了 ${formatSegmentDurationZh(seg?.duration_seconds)}）`,
      `Started ${start}, ended ${endLabel} (${formatSegmentDurationZh(seg?.duration_seconds)})`
    ),
  }
}

function WatchSegmentChips({ segments }) {
  if (!Array.isArray(segments) || segments.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1 px-1 pb-1.5 pt-0.5" data-testid="watch-segment-chips">
      {segments.map((seg, idx) => {
        const info = formatWatchSegmentLabel(seg)
        return (
          <span
            key={`${seg?.start_at || idx}-${idx}`}
            title={info.full}
            className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] leading-4 tabular-nums text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20"
          >
            {info.short}
          </span>
        )
      })}
    </div>
  )
}

function levelFor(seconds, maxSeconds) {
  if (!seconds) return 0
  if (!maxSeconds) return 1
  const ratio = seconds / maxSeconds
  if (ratio > 0.8) return 5
  if (ratio > 0.6) return 4
  if (ratio > 0.4) return 3
  if (ratio > 0.2) return 2
  return 1
}

const HEAT_CLASS = [
  'bg-zinc-100 text-zinc-400 dark:bg-ui-muted dark:text-ui-faint',
  'bg-[#b45ce0]/15 text-purple-950 dark:bg-[#b45ce0]/40 dark:text-white',
  'bg-[#b45ce0]/30 text-purple-950 dark:bg-[#b45ce0]/60 dark:text-white',
  'bg-[#b45ce0]/50 text-purple-950 dark:bg-[#b45ce0]/75 dark:text-white',
  'bg-[#b45ce0]/75 text-white dark:bg-[#b45ce0]/90 dark:text-white',
  'bg-[#b45ce0] text-white dark:bg-[#b45ce0] dark:text-white',
]

function TrendChart({ days, range = 30, onHoverDay, onLeaveDay }) {
  const [hoveredIndex, setHoveredIndex] = useState(null)
  // The API only returns days that have watch time; the chart needs the whole
  // window so quiet days show as empty bars instead of collapsing the line.
  const series = useMemo(() => {
    const map = new Map(days.map((day) => [String(day.date).slice(0, 10), day.seconds]))
    const end = new Date()
    const start = new Date(end)
    if (range === 0) {
      if (!days.length) return []
      const first = days.reduce((min, day) => {
        const value = String(day.date).slice(0, 10)
        return min === '' || value < min ? value : min
      }, '')
      const [y, m, d] = first.split('-').map(Number)
      start.setFullYear(y, m - 1, d)
    } else {
      start.setDate(end.getDate() - (range - 1))
    }
    const out = []
    const cursor = new Date(start)
    while (cursor <= end) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
      out.push({ date: key, seconds: map.get(key) || 0 })
      cursor.setDate(cursor.getDate() + 1)
    }
    return out
  }, [days, range])
  useEffect(() => {
    setHoveredIndex(null)
  }, [range])
  const max = Math.max(1, ...series.map((day) => day.seconds))
  const label = (date) => String(date).slice(5, 10)
  const ticks = series.length > 2 ? [0, Math.floor((series.length - 1) / 2), series.length - 1] : []
  const activeHover =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < series.length ? hoveredIndex : null
  // Reveal the hovered day's date on the x-axis even when it is not a regular
  // tick (same as Play times revealing odd hour labels). Hide nearby regular
  // ticks while hovering so labels never collide.
  const overlapGap = series.length > 30 ? 3 : series.length > 10 ? 2 : 1
  const visibleTicks = ticks.filter(
    (index) => activeHover === null || index === activeHover || Math.abs(index - activeHover) > overlapGap
  )
  const showAxisIndices = new Set(
    activeHover !== null ? [...visibleTicks, activeHover] : visibleTicks
  )
  const sortedAxisIndices = Array.from(showAxisIndices).sort((a, b) => a - b)
  return (
    <div className="flex h-36 flex-col" data-trend-chart="true">
      <div
        className="flex min-h-0 flex-1 items-end gap-[2px]"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        {series.map((day, index) => {
          const ratio = day.seconds > 0 ? Math.max(0.04, day.seconds / max) : 0.015
          return (
            <div
              key={day.date}
              className="group relative flex h-full min-w-0 flex-1 items-end"
              data-trend-day={day.date}
              onMouseEnter={(event) => {
                setHoveredIndex(index)
                onHoverDay?.(day.date, event.clientX, event.clientY)
              }}
              onMouseLeave={() => onLeaveDay?.()}
            >
              <div
                className={`w-full rounded-t transition ${
                  day.seconds > 0
                    ? 'bg-[#b45ce0] group-hover:bg-[#c57af0]'
                    : 'bg-zinc-200 dark:bg-ui-border'
                }`}
                style={{ height: `${Math.round(ratio * 100)}%` }}
              />
            </div>
          )
        })}
      </div>
      <div
        className="relative mt-1 h-4 shrink-0 text-[10px] leading-4 text-zinc-400 dark:text-ui-faint"
        data-trend-axis="true"
      >
        {sortedAxisIndices.map((index) => {
          const isActive = activeHover === index
          const positionPct = ((index + 0.5) / series.length) * 100
          // Pin first & last labels flush to the ends like the original axis so edge dates don't clip.
          const transform =
            index === 0
              ? 'translateX(-8%)'
              : index === series.length - 1
                ? 'translateX(-92%)'
                : 'translateX(-50%)'
          return (
            <span
              key={index}
              data-trend-axis-label={series[index].date}
              className={`absolute top-0 whitespace-nowrap ${
                isActive ? 'font-semibold text-zinc-900 dark:text-zinc-100' : ''
              }`}
              style={{ left: `${positionPct}%`, transform }}
            >
              {label(series[index].date)}
            </span>
          )
        })}
      </div>
    </div>
  )
}

// The API sends the busiest day as an RFC3339 timestamp; the card only needs
// the calendar date.
function formatWatchDate(value) {
  const text = String(value || '').trim()
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : text
}

function StatCard({ label, value, hint }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-ui-border dark:bg-ui-surface">
      <div className="text-[11px] text-zinc-500 dark:text-ui-faint">{label}</div>
      <div className="mt-1 text-lg font-semibold text-zinc-900 dark:text-ui-text">{value}</div>
      {hint ? (
        <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-ui-faint">{hint}</div>
      ) : null}
    </div>
  )
}

export default function JavStatsPage({ query = '', onOpenStudio, onOpenSeries, onOpenTag, cardActions }) {
  const today = useMemo(() => new Date(), [])
  const [trendDays, setTrendDays] = useState([])
  const [trendRange, setTrendRange] = useState(30)
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState(today.getMonth() + 1)
  const [calendarDays, setCalendarDays] = useState([])
  const [pinnedDayKey, setPinnedDayKey] = useState('')
  const pinnedDayRef = useRef(null)
  const [selectedDate, setSelectedDate] = useState('')
  const [dayItems, setDayItems] = useState(null)
  const [calCardTab, setCalCardTab] = useState('calendar')
  const [hoveredCalIndex, setHoveredCalIndex] = useState(-1)
  const [calTip, setCalTip] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [ranking, setRanking] = useState([])
  const [orgasmRanking, setOrgasmRanking] = useState([])
  const [idolRanking, setIdolRanking] = useState([])
  const [favIdolGroupsById, setFavIdolGroupsById] = useState({})
  const [pickerOpen, setPickerOpen] = useState(false)
  const [yearHeatOpen, setYearHeatOpen] = useState(false)
  const [yearHeatYear, setYearHeatYear] = useState(today.getFullYear())
  const [yearHeatDays, setYearHeatDays] = useState([])
  const [yearHeatLoading, setYearHeatLoading] = useState(false)
  const [pickerYear, setPickerYear] = useState(today.getFullYear())
  const openJavDetail = useContext(JavDetailNavigationContext)
  const openIdolDetail = useContext(IdolDetailNavigationContext)

  // The stats rows only carry {id, code}. JavDetailRoute skips its own fetch
  // whenever an initialItem is present, so passing that partial object would
  // show empty release/duration/studio/series. Load the full item first.
  const openStatsJavDetail = useCallback(
    (javId) => {
      const id = Number(javId)
      if (!Number.isSafeInteger(id) || id <= 0 || !openJavDetail) return
      fetchJavItem(id)
        .then((full) => openJavDetail(full))
        .catch(() => openJavDetail({ id }))
    },
    [openJavDetail]
  )

  // Idol hover preview: reuse the exact same pipeline as the actress tags on a
  // JAV card (useJavPreviews.loadIdolPreview + full IdolCard), so the card is
  // identical — cover, profile, work count — instead of a blank placeholder.
  const { loadIdolPreview } = useJavPreviews()
  const { coverAspectPercent } = getIdolCardLayoutProps()
  const [previewIdol, setPreviewIdol] = useState(null)
  const [blockedActresses, setBlockedActresses] = useState(() => new Set())
  // Same edit dialogs the JAV card hover uses, so the ranking can open them too.
  const [idolCoverEditorItem, setIdolCoverEditorItem] = useState(null)
  // Cover versions edited from this page; the loader caches previews, so the
  // override is merged back on every hover.
  const [idolCoverOverrides, setIdolCoverOverrides] = useState(() => new Map())
  const [idolEditorItem, setIdolEditorItem] = useState(null)
  const [idolHoverAnchorEl, setIdolHoverAnchorEl] = useState(null)
  const hoverIdolIdRef = useRef(null)
  const hoverCloseTimerRef = useRef(null)

  // Calendar day hover tooltip (separate from the idol hover state above).
  const [dayHoverAnchorEl, setDayHoverAnchorEl] = useState(null)
  useEffect(() => {
    if (calCardTab !== 'calendar') {
      setPinnedDayKey('')
      setDayHoverAnchorEl(null)
      setHoveredCalIndex(-1)
      setCalTip(null)
    }
  }, [calCardTab])
  // Pointer position for the trend bars: the day card is remounted on every
  // move so Popper recomputes from the new anchor instead of staying put.
  const [dayHoverPos, setDayHoverPos] = useState(null)
  const hoverDayRef = useRef(null)
  const dayHoverTimerRef = useRef(null)

  // Full-title tooltip for the truncated title column in the title ranking.
  const [titleHoverAnchorEl, setTitleHoverAnchorEl] = useState(null)
  const [titleHoverText, setTitleHoverText] = useState('')
  const titleHoverTimerRef = useRef(null)

  const clearTitleHoverTimer = useCallback(() => {
    if (titleHoverTimerRef.current != null) {
      window.clearTimeout(titleHoverTimerRef.current)
      titleHoverTimerRef.current = null
    }
  }, [])

  const handleTitleHoverStart = useCallback(
    (text, event) => {
      clearTitleHoverTimer()
      if (!text) return
      setTitleHoverText(text)
      setTitleHoverAnchorEl(event.currentTarget)
    },
    [clearTitleHoverTimer]
  )

  const scheduleTitleHoverClose = useCallback(() => {
    clearTitleHoverTimer()
    titleHoverTimerRef.current = window.setTimeout(() => {
      setTitleHoverAnchorEl(null)
      titleHoverTimerRef.current = null
    }, 120)
  }, [clearTitleHoverTimer])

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
    (item, event) => {
      clearHoverCloseTimer()
      const idolId = Number(item?.idol_id)
      hoverIdolIdRef.current = Number.isFinite(idolId) ? idolId : null
      // Seed with the same shape a JAV card tag passes, then merge the full
      // preview (cover/profile/aliases) once the shared loader resolves.
      const seed = { id: idolId, name: item?.name, gender: 'female' }
      const override = idolCoverOverrides.get(idolId)
      setPreviewIdol(override ? { ...seed, ...override } : seed)
      setIdolHoverAnchorEl(event.currentTarget)

      void loadIdolPreview(seed)
        .then((loaded) => {
          if (!loaded || hoverIdolIdRef.current !== Number(loaded.id)) return
          setPreviewIdol((current) => {
            if (!current || current.id !== Number(loaded.id)) return current
            const merged = { ...current, ...loaded }
            const override = idolCoverOverrides.get(Number(loaded.id))
            return override ? { ...merged, ...override } : merged
          })
        })
        .catch(() => {
          // Keep the seeded card on failure, same as the JAV card path.
        })
    },
    [clearHoverCloseTimer, loadIdolPreview, idolCoverOverrides]
  )

  useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer])

  useEffect(() => {
    let cancelled = false
    void loadActressBlacklist().then((keys) => {
      if (!cancelled) setBlockedActresses(keys)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // 统计页顶部的搜索只过滤本页的排行列表
  const queryTerm = String(query || '').trim().toLowerCase()
  const matchesQuery = (...parts) => !queryTerm || parts.filter(Boolean).join(' ').toLowerCase().includes(queryTerm)
  const visibleRanking = useMemo(() => {
    if (!queryTerm) return ranking
    return ranking.filter((item) =>
      matchesQuery(item.code, item.title, item.zh_title, ...(item.actors || []), ...((item.actor_refs || []).map((actor) => actor?.name)))
    )
  }, [ranking, queryTerm])
  const visibleIdolRanking = useMemo(() => {
    if (!queryTerm) return idolRanking
    return idolRanking.filter((item) => matchesQuery(item.name))
  }, [idolRanking, queryTerm])
  // 顶栏搜索同样过滤高潮次数榜，口径与作品排行一致（番号+标题）。
  const visibleOrgasmRanking = useMemo(() => {
    if (!queryTerm) return orgasmRanking
    return orgasmRanking.filter((item) => matchesQuery(item.code, item.title, item.zh_title))
  }, [orgasmRanking, queryTerm])

  // Load favorite idol folders (same source as the sidebar favorites highlight).
  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      try {
        const res = await apiFetch('/jav/idol-favorite-groups', { signal: controller.signal })
        if (!res.ok) return
        const data = await res.json()
        const groupList = Array.isArray(data) ? data : data.items || []
        const entries = await Promise.all(
          groupList.map(async (group) => {
            try {
              const itemRes = await apiFetch(
                `/jav/idol-favorite-groups/${encodeURIComponent(group.id)}/items`,
                { signal: controller.signal }
              )
              if (!itemRes.ok) return { name: group.name, ids: [] }
              const itemData = await itemRes.json()
              const list = Array.isArray(itemData) ? itemData : itemData.items || []
              return {
                name: group.name,
                ids: list.map((entry) => Number(entry.id ?? entry.item_id)).filter(Number.isFinite),
              }
            } catch {
              return { name: group.name, ids: [] }
            }
          })
        )
        if (controller.signal.aborted) return
        const next = {}
        for (const entry of entries) {
          if (!entry.name) continue
          for (const id of entry.ids) {
            if (!next[id]) next[id] = []
            if (!next[id].includes(entry.name)) next[id].push(entry.name)
          }
        }
        setFavIdolGroupsById(next)
      } catch {
        // Ignore abort or transient fetch failures; keep last known list.
      }
    })()
    return () => controller.abort()
  }, [])

  // The page scrolls inside its columns, so the document scrollbar stays hidden.
  useEffect(() => {
    document.documentElement.classList.add('app-stats-open')
    return () => document.documentElement.classList.remove('app-stats-open')
  }, [])

  const loadTrend = useCallback(async (range = 30) => {
    const res = await apiFetch(`/jav/stats/watch-trend?days=${encodeURIComponent(range)}`)
    if (!res.ok) throw await apiError(res)
    const payload = await res.json()
    setTrendDays(Array.isArray(payload?.days) ? payload.days : [])
  }, [])

  const loadCalendar = useCallback(async (targetYear, targetMonth) => {
    const res = await apiFetch(`/jav/stats/watch-calendar?year=${targetYear}&month=${targetMonth}`)
    if (!res.ok) throw await apiError(res)
    const payload = await res.json()
    setCalendarDays(Array.isArray(payload?.days) ? payload.days : [])
  }, [])

  // month=0 asks the API for the whole year at once.
  const loadYearHeat = useCallback(async (targetYear) => {
    setYearHeatLoading(true)
    try {
      const res = await apiFetch(`/jav/stats/watch-calendar?year=${targetYear}&month=0`)
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      setYearHeatDays(Array.isArray(payload?.days) ? payload.days : [])
    } catch (err) {
      setYearHeatDays([])
      setError(getErrorMessage(err))
    } finally {
      setYearHeatLoading(false)
    }
  }, [])

  const loadRanking = useCallback(async () => {
    const res = await apiFetch('/jav/stats/watch-ranking?limit=100')
    if (!res.ok) throw await apiError(res)
    const payload = await res.json()
    setRanking(Array.isArray(payload?.items) ? payload.items : [])
    // 高潮次数榜跟观看排行同一个接口，省一次请求，也保证两栏同时刷新。
    setOrgasmRanking(Array.isArray(payload?.orgasm_ranking) ? payload.orgasm_ranking : [])
  }, [])

  const loadIdolRanking = useCallback(async () => {
    const res = await apiFetch('/jav/stats/idol-watch-ranking?limit=100')
    if (!res.ok) throw await apiError(res)
    const payload = await res.json()
    setIdolRanking(Array.isArray(payload?.items) ? payload.items : [])
  }, [])

  const loadDay = useCallback(async (date) => {
    setSelectedDate(date)
    setDayItems(null)
    try {
      const res = await apiFetch(`/jav/stats/watch-day?date=${date}`)
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      setDayItems(Array.isArray(payload?.items) ? payload.items : [])
    } catch (err) {
      setError(getErrorMessage(err))
      setDayItems([])
    }
  }, [])

  // A pointer anchor: MUI Popper accepts any element-like object, so the day
  // card can open right at the cursor and keep following it.
  const anchorAtPointer = useCallback(
    (x, y) => ({
      getBoundingClientRect: () => ({
        x,
        y,
        top: y,
        left: x,
        bottom: y,
        right: x,
        width: 0,
        height: 0,
      }),
    }),
    []
  )

  // The trend bars pass pointer coordinates; the calendar passes the cell.
  const handleTrendHover = useCallback(
    (date, clientX, clientY) => {
      if (pinnedDayKey && date !== pinnedDayKey) setPinnedDayKey('')
      if (dayHoverTimerRef.current != null) {
        window.clearTimeout(dayHoverTimerRef.current)
        dayHoverTimerRef.current = null
      }
      const changed = hoverDayRef.current !== date
      hoverDayRef.current = date
      setDayHoverPos({ x: clientX, y: clientY })
      setDayHoverAnchorEl(anchorAtPointer(clientX, clientY))
      if (changed) loadDay(date)
    },
    [anchorAtPointer, loadDay, pinnedDayKey]
  )

  const clearDayHover = useCallback(() => {
    hoverDayRef.current = null
    setDayHoverAnchorEl(null)
    setDayHoverPos(null)
    if (!pinnedDayKey) setSelectedDate('')
  }, [pinnedDayKey])

  const scheduleDayHoverClose = useCallback(() => {
    // A pinned (clicked) day never closes on pointer leave.
    if (pinnedDayKey) return
    if (dayHoverTimerRef.current != null) window.clearTimeout(dayHoverTimerRef.current)
    dayHoverTimerRef.current = window.setTimeout(() => {
      clearDayHover()
      dayHoverTimerRef.current = null
    }, 260)
  }, [clearDayHover, pinnedDayKey])

  const handleTrendLeave = useCallback(() => {
    if (!pinnedDayKey) {
      setSelectedDate('')
      setDayItems(null)
    }
    scheduleDayHoverClose()
  }, [pinnedDayKey, scheduleDayHoverClose])
  // A clicked day stays open until dismissed; hovering only previews.
  useEffect(() => {
    if (!pinnedDayKey) return undefined
    const handlePointerDown = (event) => {
      if (pinnedDayRef.current?.contains(event.target)) return
      if (event.target.closest?.('[data-day-cell]')) return
      setPinnedDayKey('')
      if (dayHoverTimerRef.current != null) {
        window.clearTimeout(dayHoverTimerRef.current)
        dayHoverTimerRef.current = null
      }
      setDayHoverAnchorEl(null)
      setSelectedDate('')
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
    }
  }, [pinnedDayKey])


  useEffect(
    () => () => {
      if (dayHoverTimerRef.current != null) window.clearTimeout(dayHoverTimerRef.current)
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([
      loadTrend(trendRange),
      loadCalendar(today.getFullYear(), today.getMonth() + 1),
      loadRanking(),
      loadIdolRanking(),
    ])
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadTrend, loadCalendar, loadRanking, loadIdolRanking, today, trendRange])

  // Coming back from playback should not show yesterday's numbers.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      loadTrend(trendRange).catch(() => {})
      loadCalendar(year, month).catch(() => {})
      loadRanking().catch(() => {})
      loadIdolRanking().catch(() => {})
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('javboss:watch-time-reset', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('javboss:watch-time-reset', refresh)
    }
  }, [loadTrend, loadCalendar, loadRanking, loadIdolRanking, year, month, trendRange])

  const jumpToDate = (dateKeyValue) => {
    const [y, m] = String(dateKeyValue).split('-').map((part) => Number(part))
    if (!y || !m) return
    setYear(y)
    setMonth(m)
    setSelectedDate(dateKeyValue)
    setDayItems(null)
    setYearHeatOpen(false)
    loadCalendar(y, m).catch((err) => setError(getErrorMessage(err)))
  }

  const shiftMonth = (delta) => {
    const next = new Date(year, month - 1 + delta, 1)
    setYear(next.getFullYear())
    setMonth(next.getMonth() + 1)
    setSelectedDate('')
    setDayItems(null)
    loadCalendar(next.getFullYear(), next.getMonth() + 1).catch((err) =>
      setError(getErrorMessage(err))
    )
  }

  const byDate = useMemo(() => {
    const map = new Map()
    for (const day of calendarDays) map.set(String(day.date).slice(0, 10), day)
    return map
  }, [calendarDays])

  const maxDaySeconds = useMemo(
    () => Math.max(0, ...calendarDays.map((day) => day.seconds)),
    [calendarDays]
  )

  const totalSeconds = useMemo(
    () => trendDays.reduce((sum, day) => sum + (day.seconds || 0), 0),
    [trendDays]
  )
  const activeDays = useMemo(
    () => trendDays.filter((day) => (day.seconds || 0) > 0).length,
    [trendDays]
  )
  const bestDay = useMemo(() => {
    let best = null
    for (const day of trendDays) {
      if (!best || (day.seconds || 0) > (best.seconds || 0)) best = day
    }
    return best
  }, [trendDays])

  const cells = useMemo(() => {
    const first = new Date(year, month - 1, 1)
    const offset = (first.getDay() + 6) % 7
    const total = new Date(year, month, 0).getDate()
    const items = []
    for (let i = 0; i < offset; i += 1) items.push(null)
    for (let day = 1; day <= total; day += 1) items.push(day)
    return items
  }, [year, month])
  return (
    <div className="flex w-full flex-col pb-2 pt-4 2xl:h-[calc(100vh-var(--topbar-height)-1.5rem)]">
      <div className="mb-3">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-ui-text">
          {zh('观看统计', 'Watch statistics')}
        </h1>
      </div>

      {error ? <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p> : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:min-h-0 2xl:flex-1 2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.85fr)]">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2 2xl:col-span-1 2xl:min-h-0 2xl:overflow-y-auto 2xl:pr-1">
          <div className="grid shrink-0 grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label={zh('所选区间总时长', 'Selected range')}
              value={formatDuration(totalSeconds)}
            />
            <StatCard label={zh('有观看的天数', 'Active days')} value={`${activeDays}`} />
            <StatCard
              label={zh('日均', 'Daily average')}
              value={formatDuration(activeDays > 0 ? totalSeconds / activeDays : 0)}
              hint={zh('按有观看的天数计算', 'Per active day')}
            />
            <StatCard
              label={zh('最投入的一天', 'Busiest day')}
              value={bestDay && bestDay.seconds ? formatDuration(bestDay.seconds) : '—'}
              hint={bestDay && bestDay.seconds ? formatWatchDate(bestDay.date) : ''}
            />
          </div>

          <section className="min-w-0 shrink-0 rounded-lg border border-zinc-200 bg-white p-4 dark:border-ui-border dark:bg-ui-surface">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-ui-text">
                {zh('观看趋势', 'Watch trend')}
              </h2>
              <div className="flex items-center gap-1">
                {[
                  { value: 7, label: zh('7 天', '7d') },
                  { value: 30, label: zh('30 天', '30d') },
                  { value: 90, label: zh('90 天', '90d') },
                  { value: 180, label: zh('半年', '6m') },
                  { value: 365, label: zh('1 年', '1y') },
                  { value: 0, label: zh('全部', 'All') },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTrendRange(option.value)}
                    className={`rounded px-1.5 py-0.5 text-[11px] transition ${
                      trendRange === option.value
                        ? 'bg-ui-primary text-white'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            {loading && trendDays.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-zinc-400 dark:text-ui-faint">
                {zh('加载中…', 'Loading...')}
              </p>
            ) : trendDays.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-zinc-400 dark:text-ui-faint">
                {zh('还没有观看记录，播放一次就会开始统计', 'No watch history yet')}
              </p>
            ) : (
              <TrendChart
                  days={trendDays}
                  range={trendRange}
                  onHoverDay={handleTrendHover}
                  onLeaveDay={handleTrendLeave}
                />
            )}
          </section>

          <section className="flex min-h-[20rem] min-w-0 flex-col rounded-lg border border-zinc-200 bg-white p-4 dark:border-ui-border dark:bg-ui-surface 2xl:min-h-0 2xl:flex-1">
            <div className="mb-3 flex h-7 shrink-0 items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-ui-text">
                {calCardTab === 'watchtime' ? zh('播放时间', 'Play times') : zh('观看日历', 'Watch calendar')}
              </h2>
              <div className="ml-auto flex items-center gap-2">
                {calCardTab === 'calendar' ? (
              <div className="relative flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
                  aria-label={zh('上个月', 'Previous month')}
                >
                  <ArrowBackIosNewRoundedIcon sx={{ fontSize: 14 }} />
                </button>
                <span className="inline-flex items-center rounded text-[12px] font-medium text-zinc-700 dark:text-ui-text">
                  <button
                    type="button"
                    onClick={() => {
                      setYearHeatYear(year)
                      setYearHeatDays([])
                      setYearHeatOpen(true)
                      loadYearHeat(year)
                    }}
                    className="rounded px-1 py-0.5 transition hover:bg-zinc-100 hover:text-zinc-950 dark:hover:bg-ui-hover dark:hover:text-white"
                    title={zh('查看全年活跃记录', 'Open the year activity map')}
                  >
                    {year}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerYear(year)
                      setPickerOpen((value) => !value)
                    }}
                    className="rounded px-1 py-0.5 transition hover:bg-zinc-100 dark:hover:bg-ui-hover"
                    aria-haspopup="true"
                    aria-expanded={pickerOpen}
                  >
                    / {pad2(month)}
                  </button>
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
                  aria-label={zh('下个月', 'Next month')}
                >
                  <ArrowForwardIosRoundedIcon sx={{ fontSize: 14 }} />
                </button>
                {pickerOpen ? (
                  <div className="absolute right-0 top-full z-30 mt-1 w-52 rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-ui-border dark:bg-ui-surface">
                    <div className="mb-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setPickerYear((value) => value - 1)}
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
                        aria-label={zh('上一年', 'Previous year')}
                      >
                        <ArrowBackIosNewRoundedIcon sx={{ fontSize: 12 }} />
                      </button>
                      <span className="text-[12px] font-semibold text-zinc-800 dark:text-ui-text">
                        {pickerYear}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPickerYear((value) => value + 1)}
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
                        aria-label={zh('下一年', 'Next year')}
                      >
                        <ArrowForwardIosRoundedIcon sx={{ fontSize: 12 }} />
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {Array.from({ length: 12 }, (_, index) => index + 1).map((monthValue) => {
                        const current = monthValue === month && pickerYear === year
                        return (
                          <button
                            key={monthValue}
                            type="button"
                            onClick={() => {
                              setYear(pickerYear)
                              setMonth(monthValue)
                              setSelectedDate('')
                              setDayItems(null)
                              setPickerOpen(false)
                              loadCalendar(pickerYear, monthValue).catch((err) =>
                                setError(getErrorMessage(err))
                              )
                            }}
                            className={`rounded py-1 text-[11px] transition ${
                              current
                                ? 'bg-ui-primary text-white'
                                : 'text-zinc-600 hover:bg-zinc-100 dark:text-ui-secondary dark:hover:bg-ui-hover'
                            }`}
                          >
                            {monthValue} {zh('月', 'M')}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
                ) : null}
                <div
                  className="relative grid w-[144px] grid-cols-2 rounded-full bg-zinc-100 p-0.5 text-[11px] dark:bg-ui-muted"
                  role="group"
                  aria-label="Calendar card switch"
                >
                  <span
                    aria-hidden="true"
                    data-testid="calendar-card-switch-thumb"
                    className="pointer-events-none absolute bottom-0.5 left-0.5 top-0.5 w-[calc(50%-2px)] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out dark:bg-zinc-600"
                    style={{
                      transform: calCardTab === 'watchtime' ? 'translateX(100%)' : 'translateX(0%)',
                    }}
                  />
                  <button
                    type="button"
                    aria-pressed={calCardTab === 'calendar'}
                    data-testid="switch-calendar-card"
                    onClick={() => setCalCardTab('calendar')}
                    className={`relative z-10 h-[22px] min-h-0 rounded-full px-2 leading-4 transition-colors duration-200 ${
                      calCardTab === 'calendar'
                        ? 'font-medium text-zinc-900 dark:text-white'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-ui-faint dark:hover:text-zinc-200'
                    }`}
                  >
                    {zh('日历', 'Calendar')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={calCardTab === 'watchtime'}
                    onClick={() => setCalCardTab('watchtime')}
                    data-testid="switch-watch-time-card"
                    className={`relative z-10 h-[22px] min-h-0 rounded-full px-2 leading-4 transition-colors duration-200 ${
                      calCardTab === 'watchtime'
                        ? 'font-medium text-zinc-900 dark:text-white'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-ui-faint dark:hover:text-zinc-200'
                    }`}
                  >
                    {zh('播放时间', 'Play times')}
                  </button>
                </div>
              </div>
            </div>

          {calCardTab === 'watchtime' ? (
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div className="absolute inset-0">
                <JavWatchTimePanel />
              </div>
            </div>
          ) : (
          <>
            <div className="grid shrink-0 grid-cols-7 gap-1 text-center text-[11px] text-zinc-400 dark:text-ui-faint">
              {WEEKDAYS.map((label, wIdx) => {
                const activeCol = hoveredCalIndex >= 0 && hoveredCalIndex % 7 === wIdx
                return (
                  <div
                    key={label}
                    className={`py-1 transition-colors duration-200 ${
                      activeCol ? 'font-semibold text-zinc-900 dark:text-zinc-100' : ''
                    }`}
                  >
                    {label}
                  </div>
                )
              })}
            </div>
            <div
              className="grid grid-cols-7 gap-1 [grid-auto-rows:minmax(2.4rem,auto)] 2xl:min-h-0 2xl:flex-1 2xl:[grid-auto-rows:minmax(0,1fr)]"
              onMouseLeave={() => {
                setHoveredCalIndex(-1)
                setCalTip(null)
              }}
            >
              {cells.map((day, index) => {
                if (day === null) return <div key={`blank-${index}`} />
                const key = dateKey(year, month, day)
                const entry = byDate.get(key)
                const seconds = entry?.seconds || 0
                const level = levelFor(seconds, maxDaySeconds)
                const active = selectedDate === key
                return (
                  <button
                    key={key}
                    type="button"
                    data-day-cell=""
                    onMouseEnter={(event) => {
                      setHoveredCalIndex(index)
                      const rect = event.currentTarget.getBoundingClientRect()
                      setCalTip({
                        key,
                        titles: Number(entry?.titles || 0),
                        x: rect.left + rect.width / 2,
                        y: rect.top,
                        bottom: rect.bottom,
                        flipBelow: rect.top < 64,
                      })
                    }}
                    onClick={(event) => {
                      setCalTip(null)
                      if (pinnedDayKey === key) {
                        setPinnedDayKey('')
                        setDayHoverAnchorEl(null)
                        setDayHoverPos(null)
                        setSelectedDate('')
                        setDayItems(null)
                        return
                      }
                      setPinnedDayKey(key)
                      setSelectedDate(key)
                      setDayHoverPos(null)
                      hoverDayRef.current = key
                      setDayHoverAnchorEl(event.currentTarget)
                      loadDay(key)
                    }}
                    style={{
                      opacity:
                        hoveredCalIndex < 0
                          ? 1
                          : Math.floor(index / 7) === Math.floor(hoveredCalIndex / 7) &&
                              index % 7 === hoveredCalIndex % 7
                            ? 1
                            : Math.floor(index / 7) === Math.floor(hoveredCalIndex / 7) ||
                                index % 7 === hoveredCalIndex % 7
                              ? 0.75
                              : 0.4,
                    }}
                    className={`flex h-full min-h-[1.9rem] flex-col items-center justify-center rounded border transition-opacity duration-200 ${
                      seconds
                        ? `${HEAT_CLASS[level]} border-transparent`
                        : 'border-dashed border-zinc-200 bg-transparent text-zinc-400 dark:border-ui-border dark:text-ui-faint'
                    } ${active ? 'ring-2 ring-ui-primary' : ''}`}
                  >
                    <span className="text-[12px] font-medium leading-none">{day}</span>
                    {seconds ? (
                      <span className="mt-0.5 text-[9px] leading-none opacity-80">
                        {formatCalendarDuration(seconds)}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {calTip && pinnedDayKey !== calTip.key ? (
              <div
                data-testid="cal-hover-tip"
                className="pointer-events-none fixed z-[1450] whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] leading-4 shadow-lg dark:border-ui-border dark:bg-ui-surface"
                style={{
                  left: `${calTip.x}px`,
                  top: `${(calTip.flipBelow ? calTip.bottom : calTip.y) + (calTip.flipBelow ? 6 : -6)}px`,
                  transform: calTip.flipBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
                }}
              >
                <div className="font-medium text-zinc-900 dark:text-ui-text">{calTip.key}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-zinc-600 dark:text-ui-secondary">
                  <span className="inline-block h-2 w-2 rounded-sm bg-[#b45ce0]" />
                  <span>
                    {calTip.titles} {zh('个作品', 'works')}
                  </span>
                </div>
              </div>
            ) : null}

            {dayHoverPos ? (
              <div
                className="fixed z-[1400]"
                style={{
                  left: dayHoverPos.x,
                  top: dayHoverPos.y - 10,
                  transform: 'translate(-50%, -100%)',
                }}
              >
  <div
    ref={pinnedDayRef}
    className="w-[300px] rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-ui-border dark:bg-ui-surface"
    onMouseEnter={() => {
      if (dayHoverTimerRef.current != null) {
        window.clearTimeout(dayHoverTimerRef.current)
        dayHoverTimerRef.current = null
      }
    }}
    onMouseLeave={() => {
      if (!pinnedDayKey) scheduleDayHoverClose()
    }}
  >
    <div className="mb-1 flex items-center justify-between gap-2">
      <h3 className="text-[12px] font-semibold text-zinc-700 dark:text-ui-text">
        {hoverDayRef.current} {zh('看了', 'watched')}
      </h3>
      {pinnedDayKey ? (
        <button
          type="button"
          onClick={() => {
            setPinnedDayKey('')
            setDayHoverAnchorEl(null)
            setSelectedDate('')
          }}
          className="rounded px-1 text-[11px] text-zinc-400 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
          aria-label={zh('关闭', 'Close')}
        >
          ✕
        </button>
      ) : null}
    </div>
    {dayItems === null ? (
      <p className="py-1 text-[12px] text-zinc-400 dark:text-ui-faint">
        {zh('加载中…', 'Loading...')}
      </p>
    ) : dayItems.length === 0 ? (
      <p className="py-1 text-[12px] text-zinc-400 dark:text-ui-faint">
        {zh('这天没有观看记录', 'Nothing watched that day')}
      </p>
    ) : (
      <ul className="max-h-[300px] divide-y divide-zinc-100 overflow-y-auto dark:divide-ui-border">
        {dayItems.map((item) => (
          <li key={item.jav_id} className="py-0.5">
            <button
              type="button"
              onClick={() => openStatsJavDetail(item.jav_id)}
              className={`flex h-6 w-full items-center justify-between gap-2 rounded px-1 text-left transition hover:bg-zinc-50 dark:hover:bg-ui-hover ${
                isBlacklistedWork(blockedActresses, item) ? 'stats-deleted-row' : ''
              }`}
            >
              <JavHoverCard
                javId={item.jav_id}
                code={item.code}
                onOpenStudio={onOpenStudio}
                onOpenSeries={onOpenSeries}
                onOpenTag={onOpenTag}
                cardActions={cardActions}
                zIndex={2200}
                className="text-[11px] font-medium text-zinc-800 dark:text-ui-text"
              >
                {item.code || '—'}
              </JavHoverCard>
              <span className="shrink-0 text-[11px] text-zinc-500 dark:text-ui-faint">
                {formatDuration(item.seconds)}
              </span>
            </button>
            <WatchSegmentChips segments={item.segments} />
          </li>
        ))}
      </ul>
    )}
  </div>
              </div>
            ) : (
              <Popper
                open={Boolean(dayHoverAnchorEl && (pinnedDayKey || selectedDate))}
                anchorEl={dayHoverAnchorEl}
                placement="top"
                className="z-[1400]"
                modifiers={[{ name: 'offset', options: { offset: [0, 2] } }]}
              >
  <div
    ref={pinnedDayRef}
    className="w-[300px] rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-ui-border dark:bg-ui-surface"
    onMouseEnter={() => {
      if (dayHoverTimerRef.current != null) {
        window.clearTimeout(dayHoverTimerRef.current)
        dayHoverTimerRef.current = null
      }
    }}
    onMouseLeave={() => {
      if (!pinnedDayKey) scheduleDayHoverClose()
    }}
  >
    <div className="mb-1 flex items-center justify-between gap-2">
      <h3 className="text-[12px] font-semibold text-zinc-700 dark:text-ui-text">
        {hoverDayRef.current} {zh('看了', 'watched')}
      </h3>
      {pinnedDayKey ? (
        <button
          type="button"
          onClick={() => {
            setPinnedDayKey('')
            setDayHoverAnchorEl(null)
            setSelectedDate('')
          }}
          className="rounded px-1 text-[11px] text-zinc-400 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
          aria-label={zh('关闭', 'Close')}
        >
          ✕
        </button>
      ) : null}
    </div>
    {dayItems === null ? (
      <p className="py-1 text-[12px] text-zinc-400 dark:text-ui-faint">
        {zh('加载中…', 'Loading...')}
      </p>
    ) : dayItems.length === 0 ? (
      <p className="py-1 text-[12px] text-zinc-400 dark:text-ui-faint">
        {zh('这天没有观看记录', 'Nothing watched that day')}
      </p>
    ) : (
      <ul className="max-h-[300px] divide-y divide-zinc-100 overflow-y-auto dark:divide-ui-border">
        {dayItems.map((item) => (
          <li key={item.jav_id} className="py-0.5">
            <button
              type="button"
              onClick={() => openStatsJavDetail(item.jav_id)}
              className={`flex h-6 w-full items-center justify-between gap-2 rounded px-1 text-left transition hover:bg-zinc-50 dark:hover:bg-ui-hover ${
                isBlacklistedWork(blockedActresses, item) ? 'stats-deleted-row' : ''
              }`}
            >
              <JavHoverCard
                javId={item.jav_id}
                code={item.code}
                onOpenStudio={onOpenStudio}
                onOpenSeries={onOpenSeries}
                onOpenTag={onOpenTag}
                cardActions={cardActions}
                zIndex={2200}
                className="text-[11px] font-medium text-zinc-800 dark:text-ui-text"
              >
                {item.code || '—'}
              </JavHoverCard>
              <span className="shrink-0 text-[11px] text-zinc-500 dark:text-ui-faint">
                {formatDuration(item.seconds)}
              </span>
            </button>
            <WatchSegmentChips segments={item.segments} />
          </li>
        ))}
      </ul>
    )}
  </div>
              </Popper>
            )}
          </>
          )}
          </section>
        </div>

        <section className="flex min-h-[18rem] min-w-0 flex-col rounded-lg border border-zinc-200 bg-white p-4 dark:border-ui-border dark:bg-ui-surface 2xl:min-h-0">
          <div className="mb-2 flex shrink-0 items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-ui-text">
              {zh('累计观看时长排行', 'All-time watch ranking')}
            </h2>
            <span className="text-[11px] text-zinc-400 dark:text-ui-faint">
              {visibleRanking.length >= 100 ? zh(`前 ${visibleRanking.length} 部`, `Top ${visibleRanking.length}`) : zh(`共 ${visibleRanking.length} 部`, `${visibleRanking.length} titles`)}
            </span>
          </div>
          {visibleRanking.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-zinc-400 dark:text-ui-faint">
              {zh('还没有观看时长记录', 'No watch time yet')}
            </p>
          ) : (
            <ol className="max-h-[26rem] min-h-0 flex-1 2xl:max-h-none space-y-1 overflow-y-auto overflow-x-hidden pr-3">
              {visibleRanking.map((item, index) => {
                const top = visibleRanking[0]?.seconds || 1
                const width = Math.max(4, Math.round(((item.seconds || 0) / top) * 100))
                return (
                  <li key={item.jav_id} className="relative overflow-hidden rounded">
                    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 rounded bg-purple-500/15 dark:bg-purple-400/20" style={{ width: `${width}%` }} />
                    <button
                      type="button"
                      onClick={() => openStatsJavDetail(item.jav_id)}
                      className="relative z-10 flex w-full items-center gap-2 rounded px-1 py-1 text-left transition hover:bg-zinc-50/60 dark:hover:bg-ui-hover/60"
                    >
                      <span className="w-5 shrink-0 text-center text-[11px] font-medium text-zinc-400 dark:text-ui-faint">
                        {index + 1}
                      </span>
                      <JavHoverCard
                        javId={item.jav_id}
                        code={item.code}
                        onOpenItem={(jav) => openStatsJavDetail(jav?.id)}
                        onOpenIdol={(idol) => openIdolDetail?.(idol)}
                        onOpenStudio={onOpenStudio}
                        onOpenSeries={onOpenSeries}
                        onOpenTag={onOpenTag}
                cardActions={cardActions}
                        className={`w-[74px] shrink-0 truncate text-[12px] font-medium text-zinc-800 dark:text-ui-text ${
                          isBlacklistedWork(blockedActresses, item) ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                        }`}
                      >
                        {item.code || '—'}
                      </JavHoverCard>
                      <span className="flex w-[80px] shrink-0 flex-wrap gap-x-1 overflow-hidden text-[11px] text-zinc-500 dark:text-ui-faint">
                        {(item.actor_refs && item.actor_refs.length
                          ? item.actor_refs
                          : (item.actors || []).map((name, i) => ({ id: 0, name, key: i }))
                        ).map((actor, i) => (
                          <span
                            key={`${actor.id || 'n'}-${actor.name || i}`}
                            onMouseEnter={(event) =>
                              handleIdolHoverStart(
                                { idol_id: actor.id, name: actor.name },
                                event
                              )
                            }
                            onMouseLeave={scheduleHoverClose}
                            onClick={(event) => {
                              if (!actor.id) return
                              event.stopPropagation()
                              openIdolDetail?.({ id: actor.id })
                            }}
                            className={`${actor.id ? 'cursor-pointer hover:text-ui-primary' : ''} ${
                              isBlacklistedActress(blockedActresses, actor.name)
                                ? 'line-through decoration-red-500/80 decoration-[1.5px]'
                                : ''
                            }`}
                            title={isBlacklistedActress(blockedActresses, actor.name) ? zh('已拉黑', 'Blacklisted') : undefined}
                          >
                            {actor.name}
                            {i < (item.actor_refs?.length || (item.actors?.length || 0)) - 1 ? '、' : ''}
                          </span>
                        ))}
                        {!(item.actors && item.actors.length) ? '—' : null}
                      </span>
                      <div className="relative min-w-0 flex-1 pr-1">
                        <div
                          className="relative truncate py-0.5 pl-1 text-[11px] text-zinc-600 dark:text-ui-secondary"
                          onMouseEnter={(event) =>
                            handleTitleHoverStart(item.zh_title || item.title || '', event)
                          }
                          onMouseLeave={scheduleTitleHoverClose}
                        >
                          {item.zh_title || item.title || '—'}
                        </div>
                      </div>
                      <span className="w-[76px] shrink-0 whitespace-nowrap pl-2 text-right text-[11px] text-zinc-500 dark:text-ui-faint">
                        {formatDuration(item.seconds)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section className="flex min-h-[18rem] min-w-0 flex-col rounded-lg border border-zinc-200 bg-white p-4 dark:border-ui-border dark:bg-ui-surface 2xl:min-h-0">
          <div className="mb-2 flex shrink-0 items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-ui-text">
              {zh('女优观看时长排行', 'Actress watch ranking')}
            </h2>
            <span className="text-[11px] text-zinc-400 dark:text-ui-faint">
              {visibleIdolRanking.length >= 100 ? zh(`前 ${visibleIdolRanking.length} 位`, `Top ${visibleIdolRanking.length}`) : zh(`共 ${visibleIdolRanking.length} 位`, `${visibleIdolRanking.length} actresses`)}
            </span>
          </div>
          {visibleIdolRanking.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-zinc-400 dark:text-ui-faint">
              {zh('还没有观看时长记录', 'No watch time yet')}
            </p>
          ) : (
            <ol className="max-h-[26rem] min-h-0 flex-1 2xl:max-h-none space-y-1 overflow-y-auto overflow-x-hidden pr-8">
              {visibleIdolRanking.map((item, index) => {
                const top = visibleIdolRanking[0]?.seconds || 1
                const width = Math.max(4, Math.round(((item.seconds || 0) / top) * 100))
                const favGroups = favIdolGroupsById[Number(item.idol_id)] || []
                const isFavIdol = favGroups.length > 0
                const blacklisted = isBlacklistedActress(blockedActresses, item.name)
                const rowTitle = [
                  isFavIdol ? zh(`收藏女优 · 收藏夹：${favGroups.join('、')}`, `Favorite actress · ${favGroups.join(', ')}`) : '',
                  blacklisted ? zh('已拉黑', 'Blacklisted') : '',
                ].filter(Boolean).join(' · ') || undefined
                return (
                  <li key={item.idol_id} className="relative overflow-hidden rounded">
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 rounded ${
                        isFavIdol ? 'bg-amber-400/30 dark:bg-amber-400/25' : 'bg-sky-500/20 dark:bg-sky-400/25'
                      }`}
                      style={{ width: `${width}%` }}
                    />
                    <button
                      type="button"
                      onClick={() => openIdolDetail?.({ id: item.idol_id })}
                      onMouseEnter={(event) => handleIdolHoverStart(item, event)}
                      onMouseLeave={scheduleHoverClose}
                      className="relative z-10 flex w-full items-center gap-1.5 rounded px-1 py-1 text-left transition hover:bg-zinc-50/60 dark:hover:bg-ui-hover/60"
                    >
                      <span className="w-5 shrink-0 text-center text-[11px] font-medium text-zinc-400 dark:text-ui-faint">
                        {index + 1}
                      </span>
                      <div className="relative w-[128px] min-w-[56px] shrink pr-1">
                        <div
                          data-fav-idol={isFavIdol ? 'true' : undefined}
                          className={`relative py-0.5 pl-1 text-[12px] ${
                            isFavIdol
                              ? 'font-semibold text-[#b45309] dark:text-[#fcd34d]'
                              : 'font-medium text-zinc-800 dark:text-ui-text'
                          } ${blacklisted ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''}`}
                          title={rowTitle}
                        >
                          <span className="truncate">{item.name || '—'}</span>
                        </div>
                      </div>
                      <span className="w-[52px] shrink-0 whitespace-nowrap text-[11px] text-zinc-400 dark:text-ui-faint">
                        {zh(`${item.titles || 0} 部`, `${item.titles || 0} titles`)}
                      </span>
                      <span className="min-w-0 flex-1" />
                      <span className="shrink-0 whitespace-nowrap pl-2 text-right text-[11px] text-zinc-500 dark:text-ui-faint">
                        {formatDuration(item.seconds)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section className="flex min-h-[18rem] min-w-0 flex-col rounded-lg border border-zinc-200 bg-white p-4 dark:border-ui-border dark:bg-ui-surface 2xl:min-h-0">
          <div className="mb-2 flex shrink-0 items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-ui-text">
              {zh('高潮次数排行', 'Orgasm count ranking')}
            </h2>
            <span className="text-[11px] text-zinc-400 dark:text-ui-faint">
              {visibleOrgasmRanking.length >= 100 ? zh(`前 ${visibleOrgasmRanking.length} 部`, `Top ${visibleOrgasmRanking.length}`) : zh(`共 ${visibleOrgasmRanking.length} 部`, `${visibleOrgasmRanking.length} titles`)}
            </span>
          </div>
          {visibleOrgasmRanking.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-zinc-400 dark:text-ui-faint">
              {zh('还没有高潮次数记录', 'No orgasm count yet')}
            </p>
          ) : (
            <ol className="max-h-[26rem] min-h-0 flex-1 2xl:max-h-none space-y-1 overflow-y-auto overflow-x-hidden pr-3">
              {visibleOrgasmRanking.map((item, index) => {
                const top = visibleOrgasmRanking[0]?.count || 1
                const width = Math.max(4, Math.round(((item.count || 0) / top) * 100))
                return (
                  <li key={item.jav_id} className="relative overflow-hidden rounded">
                    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 rounded bg-pink-500/15 dark:bg-pink-400/20" style={{ width: `${width}%` }} />
                    <button
                      type="button"
                      onClick={() => openStatsJavDetail(item.jav_id)}
                      className="relative z-10 flex w-full items-center gap-2 rounded px-1 py-1 text-left transition hover:bg-zinc-50/60 dark:hover:bg-ui-hover/60"
                    >
                      <span className="w-5 shrink-0 text-center text-[11px] font-medium text-zinc-400 dark:text-ui-faint">
                        {index + 1}
                      </span>
                      <JavHoverCard
                        javId={item.jav_id}
                        code={item.code}
                        onOpenItem={(jav) => openStatsJavDetail(jav?.id)}
                        onOpenIdol={(idol) => openIdolDetail?.(idol)}
                        onOpenStudio={onOpenStudio}
                        onOpenSeries={onOpenSeries}
                        onOpenTag={onOpenTag}
                        cardActions={cardActions}
                        className={`w-[74px] shrink-0 truncate text-[12px] font-medium text-zinc-800 dark:text-ui-text ${
                          isBlacklistedWork(blockedActresses, item) ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                        }`}
                      >
                        {item.code || '—'}
                      </JavHoverCard>
                      <div className="relative min-w-0 flex-1 pr-1">
                        <div
                          className="relative truncate py-0.5 pl-1 text-[11px] text-zinc-600 dark:text-ui-secondary"
                          onMouseEnter={(event) =>
                            handleTitleHoverStart(item.zh_title || item.title || '', event)
                          }
                          onMouseLeave={scheduleTitleHoverClose}
                        >
                          {item.zh_title || item.title || '—'}
                        </div>
                      </div>
                      <span className="w-[76px] shrink-0 whitespace-nowrap pl-2 text-right text-[11px] text-zinc-500 dark:text-ui-faint">
                        <Tooltip
                          placement="left"
                          arrow
                          slotProps={{ tooltip: { sx: { marginRight: '6px !important' } } }}
                          title={
                            Array.isArray(item.times) && item.times.length > 0 ? (
                              <div className="max-h-56 space-y-0.5 overflow-y-auto py-0.5">
                                <div className="mb-1 text-[11px] font-medium">
                                  {zh(`共 ${item.times.length} 次记录`, `${item.times.length} records`)}
                                </div>
                                {item.times.map((time, timeIndex) => (
                                  <div key={`${time}-${timeIndex}`} className="text-[11px] tabular-nums">
                                    {formatOrgasmRecordTime(time)}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              zh('暂无每次记录的时间', 'No timestamp details')
                            )
                          }
                        >
                          <span className="inline-block">
                            {zh(`${item.count || 0} 次`, `${item.count || 0} times`)}
                          </span>
                        </Tooltip>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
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
        <div
          className="w-[220px]"
          onMouseEnter={clearHoverCloseTimer}
          onMouseLeave={scheduleHoverClose}
        >
          {previewIdol ? (
            <IdolCard
              item={previewIdol}
              onSelectIdol={(idol) => openIdolDetail?.(idol)}
              onOpenCoverEditor={(idol) => {
                clearIdolHover()
                setIdolCoverEditorItem(idol)
              }}
              onOpenEditor={(idol) => {
                clearIdolHover()
                setIdolEditorItem(idol)
              }}
              coverAspectPercent={coverAspectPercent}
              showWorkCount
            />
          ) : null}
        </div>
      </Popper>

      <JavIdolCoverEditor
        key={`stats-cover-${idolCoverEditorItem?.id || 'closed'}`}
        open={Boolean(idolCoverEditorItem)}
        item={idolCoverEditorItem}
        onClose={() => setIdolCoverEditorItem(null)}
        onSaved={(updated) => {
          const id = Number(updated?.id)
          if (!Number.isFinite(id) || id <= 0) return
          // Bump the version so the cover URL changes and the hover card shows
          // the new image without a page reload.
          const versioned = { ...updated, _coverVersion: Date.now() }
          useStore.getState().patchJavIdol?.(versioned)
          setIdolCoverOverrides((current) => {
            const next = new Map(current)
            next.set(id, versioned)
            return next
          })
          setPreviewIdol((current) =>
            current && Number(current.id) === id ? { ...current, ...versioned } : current
          )
        }}
      />
      <JavIdolEditModal
        key={`stats-edit-${idolEditorItem?.id || 'closed'}`}
        open={Boolean(idolEditorItem)}
        item={idolEditorItem}
        onClose={() => setIdolEditorItem(null)}
        onSaved={(updated) => {
          const id = Number(updated?.id)
          if (!Number.isFinite(id) || id <= 0) return
          useStore.getState().patchJavIdol?.(updated)
        }}
      />
      <YearHeatmapDialog
        open={yearHeatOpen}
        year={yearHeatYear}
        days={yearHeatDays}
        loading={yearHeatLoading}
        today={today}
        onClose={() => setYearHeatOpen(false)}
        onPickDay={jumpToDate}
        blockedActresses={blockedActresses}
        onOpenStudio={onOpenStudio}
        onOpenSeries={onOpenSeries}
        onOpenTag={onOpenTag}
        cardActions={cardActions}
      />
      <Popper
        open={Boolean(titleHoverAnchorEl && titleHoverText)}
        anchorEl={titleHoverAnchorEl}
        placement="top"
        className="z-[1400]"
        modifiers={[
          { name: 'offset', options: { offset: [0, 8] } },
          { name: 'flip', enabled: true },
          { name: 'preventOverflow', enabled: true },
        ]}
      >
        <div
          className="max-w-[420px] whitespace-normal break-words rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-[12px] leading-5 text-zinc-50 shadow-2xl ring-1 ring-black/20 dark:border-zinc-500 dark:bg-zinc-700 dark:text-white dark:ring-white/10"
          onMouseEnter={clearTitleHoverTimer}
          onMouseLeave={scheduleTitleHoverClose}
        >
          {titleHoverText}
        </div>
      </Popper>
    </div>
  )
}

const HEAT_LEVEL_CLASS = [
  'bg-zinc-200 dark:bg-zinc-700/50',
  'bg-[#b45ce0]/40 dark:bg-[#c57af0]/50',
  'bg-[#b45ce0]/55 dark:bg-[#c57af0]/65',
  'bg-[#b45ce0]/70 dark:bg-[#c57af0]/80',
  'bg-[#b45ce0]/85 dark:bg-[#c57af0]/90',
  'bg-[#b45ce0] dark:bg-[#c57af0]',
]

function heatLevel(seconds) {
  if (!seconds) return 0
  if (seconds < 300) return 1
  if (seconds < 900) return 2
  if (seconds < 1800) return 3
  if (seconds < 3600) return 4
  return 5
}

function formatSpan(seconds) {
  const total = Math.max(0, Math.round(seconds / 60))
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  if (hours <= 0) return `${minutes} 分钟`
  return `${hours} 小时${minutes ? ` ${minutes} 分` : ''}`
}

function weekKeyOf(date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  // Monday-start weeks keep the streak aligned with the calendar header.
  const offset = (day.getDay() + 6) % 7
  day.setDate(day.getDate() - offset)
  return `${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`
}

// YearHeatmapDialog is the year-at-a-glance view: one row per month, one cell
// per day, coloured by how long that day was watched.
function YearHeatmapDialog({
  open,
  year,
  days,
  loading,
  today,
  onClose,
  onPickDay,
  blockedActresses,
  onOpenStudio,
  onOpenSeries,
  onOpenTag,
  cardActions,
}) {
  const [dayAnchor, setDayAnchor] = useState(null)
  const [dayKey, setDayKey] = useState('')
  const [dayList, setDayList] = useState(null)
  const [dayLoading, setDayLoading] = useState(false)
  const [hoveredYearCell, setHoveredYearCell] = useState(null)
  const [yearTip, setYearTip] = useState(null)

  const openDay = useCallback(async (key, element) => {
    if (dayKey === key && dayAnchor === element) {
      setDayAnchor(null)
      setDayList(null)
      setDayLoading(false)
      return
    }
    setDayKey(key)
    setDayAnchor(element)
    setDayList(null)
    setDayLoading(true)
    try {
      const res = await apiFetch(`/jav/stats/watch-day?date=${encodeURIComponent(key)}`)
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      setDayList(Array.isArray(payload?.items) ? payload.items : [])
    } catch {
      setDayList([])
    } finally {
      setDayLoading(false)
    }
  }, [dayKey, dayAnchor])

  const closeDay = useCallback(() => {
    setDayAnchor(null)
    setDayKey('')
    setDayList(null)
    setDayLoading(false)
  }, [])

  useEffect(() => {
    if (!open) {
      closeDay()
      setHoveredYearCell(null)
      setYearTip(null)
    }
  }, [open, closeDay])

  const handleCloseDialog = useCallback(() => {
    closeDay()
    setHoveredYearCell(null)
    setYearTip(null)
    onClose?.()
  }, [closeDay, onClose])
  const stats = useMemo(() => {
    const byDate = new Map()
    for (const row of days || []) {
      if (!row?.date) continue
      // The API returns RFC3339 timestamps; the grid keys are plain dates.
      byDate.set(String(row.date).slice(0, 10), {
        seconds: Number(row.seconds) || 0,
        titles: Number(row.titles) || 0,
      })
    }

    let activeDays = 0
    let totalSeconds = 0
    const months = []
    for (let monthIndex = 1; monthIndex <= 12; monthIndex += 1) {
      const length = new Date(year, monthIndex, 0).getDate()
      const cells = []
      let monthActive = 0
      let monthSeconds = 0
      for (let dayNumber = 1; dayNumber <= length; dayNumber += 1) {
        const key = `${year}-${pad2(monthIndex)}-${pad2(dayNumber)}`
        const entry = byDate.get(key)
        const seconds = entry?.seconds || 0
        if (seconds > 0) {
          activeDays += 1
          totalSeconds += seconds
          monthActive += 1
          monthSeconds += seconds
        }
        cells.push({ key, day: dayNumber, seconds, titles: entry?.titles || 0 })
      }
      // Pad to whole weeks (Monday first) so each month reads like a small
      // calendar card instead of one long strip.
      const lead = (new Date(year, monthIndex - 1, 1).getDay() + 6) % 7
      const slots = new Array(lead).fill(null).concat(cells)
      while (slots.length % 7 !== 0) slots.push(null)
      const weeks = []
      for (let index = 0; index < slots.length; index += 7) {
        weeks.push(slots.slice(index, index + 7))
      }
      months.push({ month: monthIndex, cells, weeks, active: monthActive, seconds: monthSeconds })
    }

    const now = today instanceof Date ? today : new Date()
    const isCurrentYear = now.getFullYear() === year
    const elapsed = isCurrentYear
      ? Math.floor((now - new Date(year, 0, 1)) / 86400000) + 1
      : new Date(year, 11, 31).getDate() && (new Date(year + 1, 0, 1) - new Date(year, 0, 1)) / 86400000
    const rate = elapsed > 0 ? Math.round((activeDays / elapsed) * 100) : 0

    const activeWeeks = new Set()
    for (const row of days || []) {
      if (!row?.date || !(Number(row.seconds) > 0)) continue
      const [y, m, d] = String(row.date).slice(0, 10).split('-').map(Number)
      if (!y || !m || !d) continue
      activeWeeks.add(weekKeyOf(new Date(y, m - 1, d)))
    }
    let streakWeeks = 0
    if (activeWeeks.size > 0) {
      const sorted = [...activeWeeks].sort()
      let cursor = new Date(`${sorted[sorted.length - 1]}T00:00:00`)
      while (activeWeeks.has(weekKeyOf(cursor))) {
        streakWeeks += 1
        cursor = new Date(cursor.getTime() - 7 * 86400000)
      }
    }

    let best = null
    for (const monthRow of months) {
      if (!best || monthRow.active > best.active || (monthRow.active === best.active && monthRow.seconds > best.seconds)) {
        best = monthRow
      }
    }

    return { months, activeDays, totalSeconds, rate, streakWeeks, best }
  }, [days, year, today])

  const monthNames = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月']
  const firstRow = stats.months.slice(0, 6)
  const secondRow = stats.months.slice(6)

  const renderMonth = (monthRow) => (
    <div key={monthRow.month} className="flex flex-col items-center gap-1.5">
      <div
        className={`text-[11px] transition-colors duration-200 ${
          hoveredYearCell?.m === monthRow.month
            ? 'font-semibold text-purple-700 dark:text-purple-300'
            : 'text-zinc-500 dark:text-ui-secondary'
        }`}
      >
        {monthNames[monthRow.month - 1]}
      </div>
      <div className="flex flex-col gap-[4px]">
        {monthRow.weeks.map((week, weekIndex) => (
          <div key={`${monthRow.month}-${weekIndex}`} className="flex gap-[4px]">
            {week.map((cell, cellIndex) =>
              cell ? (
                <button
                  key={cell.key}
                  type="button"
                  onMouseEnter={(event) => {
                    setHoveredYearCell({ m: monthRow.month, r: weekIndex, c: cellIndex })
                    const rect = event.currentTarget.getBoundingClientRect()
                    setYearTip({
                      key: cell.key,
                      titles: Number(cell.titles || 0),
                      x: rect.left + rect.width / 2,
                      y: rect.top,
                      bottom: rect.bottom,
                      flipBelow: rect.top < 64,
                    })
                  }}
                  onClick={(event) => {
                    setYearTip(null)
                    openDay(cell.key, event.currentTarget)
                  }}
                  aria-label={`${cell.key} · ${
                    cell.seconds > 0
                      ? `${formatSpan(cell.seconds)} · ${cell.titles} 部`
                      : zh('未活跃', 'No activity')
                  }`}
                  style={{
                    opacity: !hoveredYearCell
                      ? 1
                      : hoveredYearCell.m !== monthRow.month
                        ? 0.4
                        : hoveredYearCell.r === weekIndex && hoveredYearCell.c === cellIndex
                          ? 1
                          : hoveredYearCell.r === weekIndex || hoveredYearCell.c === cellIndex
                            ? 0.75
                            : 0.4,
                  }}
                  className={`h-[13px] w-[13px] rounded-[3px] border-0 p-0 transition-opacity duration-200 ${
                    HEAT_LEVEL_CLASS[heatLevel(cell.seconds)]
                  }`}
                />
              ) : (
                <span key={`${monthRow.month}-${weekIndex}-${cellIndex}`} className="h-[13px] w-[13px]" />
              )
            )}
          </div>
        ))}
      </div>
    </div>
  )

  const statGroups = [
    { value: stats.activeDays, label: zh('天活跃', 'active days'), accent: false },
    { value: `${stats.rate}%`, label: zh('活跃率', 'active rate'), accent: true },
    { value: stats.streakWeeks, label: zh('周连续', 'week streak'), accent: false },
  ]

  return (
    <Dialog
      open={open}
      onClose={handleCloseDialog}
      maxWidth="md"
      fullWidth
      PaperProps={{
        className: 'rounded-2xl border border-zinc-200 bg-white dark:border-ui-border dark:bg-ui-surface',
        style: { backgroundImage: 'none' },
      }}
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="h-8 w-8" />
        <div className="text-[15px] font-semibold text-zinc-900 dark:text-ui-text">
          {zh('全年活跃记录', 'Year activity map')}
        </div>
        <IconButton
          size="small"
          onClick={handleCloseDialog}
          aria-label={zh('关闭', 'Close')}
          className="!bg-zinc-100 dark:!bg-zinc-800"
        >
          <CloseRoundedIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </div>

      <div className="px-6 pb-5 pt-2">
        {loading ? (
          <div className="py-16 text-center text-[12px] text-zinc-500 dark:text-ui-secondary">
            {zh('读取全年记录…', 'Loading the year…')}
          </div>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-baseline gap-6">
                {statGroups.map((group) => (
                  <span key={group.label} className="flex items-baseline gap-1">
                    <span
                      className={`text-[22px] font-bold leading-none tabular-nums ${
                        group.accent
                          ? 'text-purple-600 dark:text-purple-400'
                          : 'text-zinc-900 dark:text-ui-text'
                      }`}
                    >
                      {group.value}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-ui-secondary">{group.label}</span>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-ui-secondary">
                <span className="mr-1">{zh('未活跃', 'None')}</span>
                {HEAT_LEVEL_CLASS.map((cls, index) => (
                  <span key={index} className={`h-[11px] w-[11px] rounded-[2px] ${cls}`} />
                ))}
                <span className="ml-1">{zh('活跃', 'Active')}</span>
              </div>
            </div>

            <div className="flex flex-col gap-5">
              <div
                className="flex flex-col gap-5"
                onMouseLeave={() => {
                  setHoveredYearCell(null)
                  setYearTip(null)
                }}
              >
                <div className="grid grid-cols-6 gap-x-3 gap-y-4">{firstRow.map(renderMonth)}</div>
                <div className="grid grid-cols-6 gap-x-3 gap-y-4">{secondRow.map(renderMonth)}</div>
              </div>
            </div>

            <div className="mt-5 text-center text-[11px] text-zinc-500 dark:text-ui-secondary">
              {zh('最佳月份', 'Best month')}{' '}
              <span className="font-semibold text-zinc-800 dark:text-ui-text">
                {stats.best && stats.best.active > 0 ? monthNames[stats.best.month - 1] : '—'}
              </span>
              {stats.best && stats.best.active > 0
                ? `（${stats.best.active} 天 · ${formatSpan(stats.best.seconds)}）`
                : ''}
            </div>
          </>
        )}
      </div>

      {yearTip && (!dayKey || dayKey !== yearTip.key) ? (
        <div
          data-testid="year-hover-tip"
          className="pointer-events-none fixed z-[1650] whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] leading-4 shadow-lg dark:border-ui-border dark:bg-ui-surface"
          style={{
            left: `${yearTip.x}px`,
            top: `${(yearTip.flipBelow ? yearTip.bottom : yearTip.y) + (yearTip.flipBelow ? 6 : -6)}px`,
            transform: yearTip.flipBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
          }}
        >
          <div className="font-medium text-zinc-900 dark:text-ui-text">{yearTip.key}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-zinc-600 dark:text-ui-secondary">
            <span className="inline-block h-2 w-2 rounded-sm bg-[#b45ce0] dark:bg-[#c57af0]" />
            <span>
              {yearTip.titles} {zh('个作品', 'works')}
            </span>
          </div>
        </div>
      ) : null}

      <Popper
        open={Boolean(open && dayAnchor && dayAnchor.isConnected)}
        anchorEl={dayAnchor && dayAnchor.isConnected ? dayAnchor : null}
        placement="bottom"
        className="z-[1500]"
        modifiers={[{ name: 'offset', options: { offset: [0, 6] } }, { name: 'flip', enabled: true }]}
      >
        <div className="w-56 rounded-lg border border-zinc-200 bg-white p-2 shadow-xl dark:border-ui-border dark:bg-ui-surface">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-zinc-800 dark:text-ui-text">
              {dayKey} {zh('看了', 'watched')}
            </span>
            <button
              type="button"
              onClick={closeDay}
              className="rounded px-1 text-[11px] text-zinc-400 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
              aria-label={zh('关闭', 'Close')}
            >
              ✕
            </button>
          </div>
          {dayLoading ? (
            <p className="py-1 text-[11px] text-zinc-400 dark:text-ui-faint">{zh('加载中…', 'Loading...')}</p>
          ) : !dayList || dayList.length === 0 ? (
            <p className="py-1 text-[11px] text-zinc-400 dark:text-ui-faint">
              {zh('这天没有观看记录', 'Nothing watched that day')}
            </p>
          ) : (
            <ul className="max-h-[300px] divide-y divide-zinc-100 overflow-y-auto dark:divide-ui-border">
              {dayList.map((row) => (
                <li key={row.jav_id} className="py-0.5">
                  <button
                    type="button"
                    data-deleted-row={isBlacklistedWork(blockedActresses, row) ? 'true' : undefined}
                    onClick={() => {
                      closeDay()
                      onPickDay?.(dayKey)
                    }}
                    className={`flex h-6 w-full items-center justify-between gap-2 rounded px-1 text-left transition hover:bg-zinc-50 dark:hover:bg-ui-hover ${
                      isBlacklistedWork(blockedActresses, row) ? 'stats-deleted-row' : ''
                    }`}
                  >
                    <JavHoverCard
                      javId={row.jav_id}
                      code={row.code}
                      onOpenStudio={onOpenStudio}
                      onOpenSeries={onOpenSeries}
                      onOpenTag={onOpenTag}
                      cardActions={cardActions}
                      zIndex={2200}
                      className="text-[11px] font-medium text-zinc-800 dark:text-ui-text"
                    />
                    <span className="shrink-0 text-[11px] text-zinc-500 dark:text-ui-faint">
                      {formatDuration(row.seconds)}
                    </span>
                  </button>
                  <WatchSegmentChips segments={row.segments} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </Popper>
    </Dialog>
  )
}