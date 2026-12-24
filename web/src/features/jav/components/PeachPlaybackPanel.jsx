import { useCallback, useEffect, useRef, useState } from 'react'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import { apiFetch } from '@/api/client'
import { zh } from '@/utils/i18n'

function formatPeachSeconds(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  if (total < 60) return zh(`${total} 秒`, `${total}s`)
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m < 60) return s > 0 ? zh(`${m} 分 ${s} 秒`, `${m}m ${s}s`) : zh(`${m} 分`, `${m}m`)
  const h = Math.floor(m / 60)
  const rm = m % 60
  return rm > 0 ? zh(`${h} 小时 ${rm} 分`, `${h}h ${rm}m`) : zh(`${h} 小时`, `${h}h`)
}

function formatMDHM(iso) {
  const s = String(iso || '')
  if (s.length < 16) return '—'
  return s.slice(5, 16).replace('T', ' ')
}

function formatHM(iso) {
  const s = String(iso || '')
  if (s.length < 19) return '—'
  return s.slice(11, 19)
}

export default function PeachPlaybackPanel() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const mountedRef = useRef(true)

  const load = useCallback(async (fresh = false) => {
    if (fresh) setRefreshing(true)
    try {
      const res = await apiFetch(`/jav/stats/peach-playback${fresh ? '?fresh=1' : ''}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (mountedRef.current) setStats(data)
    } catch (err) {
      if (mountedRef.current) setStats({ ok: false, error: err?.message || String(err) })
    } finally {
      if (mountedRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void load(false)
    const timer = setInterval(() => {
      void load(false)
    }, 30000)
    return () => {
      mountedRef.current = false
      clearInterval(timer)
    }
  }, [load])

  if (loading && !stats) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-zinc-400 dark:text-ui-faint">
        {zh('正在读取 Peach 播放时间…', 'Loading Peach playback time...')}
      </div>
    )
  }

  if (!stats || !stats.ok) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
        <p className="max-w-[260px] break-all text-xs text-zinc-500 dark:text-ui-secondary">
          {zh('暂时读不到 Peach 账本数据：', 'Could not read Peach ledger: ')}
          {stats?.error || zh('未知错误', 'unknown error')}
        </p>
        <button
          type="button"
          onClick={() => void load(true)}
          className="rounded border border-zinc-200 px-3 py-1 text-xs text-zinc-700 hover:bg-zinc-50 dark:border-ui-border dark:text-ui-text dark:hover:bg-ui-hover"
        >
          {zh('重试', 'Retry')}
        </button>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-testid="peach-playback-panel">
      {/* Status + refresh line */}
      <div className="flex shrink-0 items-center justify-between gap-2 text-[11px] leading-5 text-zinc-500 dark:text-ui-faint">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${stats.peach_healthy ? 'bg-emerald-500' : 'bg-amber-500'}`}
            aria-hidden="true"
          />
          <span className={stats.peach_healthy ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
            {stats.peach_healthy ? zh('peach 运行中', 'peach running') : zh('peach HTTP 未响应', 'peach HTTP offline')}
          </span>
          <span className="text-zinc-300 dark:text-ui-faint">·</span>
          <span title={zh('账本最近写入时间', 'Last ledger write time')}>{formatHM(stats.ledger_updated_at)}</span>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          aria-label={zh('刷新 Peach 播放时间', 'Refresh Peach play time')}
          className="inline-flex items-center gap-0.5 rounded px-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
        >
          <RefreshRoundedIcon sx={{ fontSize: 12 }} className={refreshing ? 'animate-spin' : ''} />
          {zh('刷新', 'Refresh')}
        </button>
      </div>

      {/* Compact total hero */}
      <div className="mt-1 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-orange-200/70 bg-orange-50/80 px-2.5 py-1.5 dark:border-orange-400/20 dark:bg-orange-500/10">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-orange-700 dark:text-orange-300">
            {zh('peach 累计播放时间', 'Peach total playback time')}
          </div>
          {stats.last_played_at ? (
            <div className="text-[10px] tabular-nums text-zinc-500 dark:text-ui-faint">
              {zh(`最近播放 ${formatMDHM(stats.last_played_at)}`, `Last played ${formatMDHM(stats.last_played_at)}`)}
            </div>
          ) : null}
        </div>
        <div className="shrink-0 text-lg font-bold tabular-nums text-orange-700 dark:text-orange-300">
          {formatPeachSeconds(stats.play_seconds)}
        </div>
      </div>

      {/* 4 compact inline stats */}
      <div className="mt-1.5 grid shrink-0 grid-cols-2 gap-1.5">
        <div className="flex items-baseline justify-between rounded border border-zinc-100 bg-zinc-50/80 px-2 py-1 text-[10px] dark:border-ui-border dark:bg-ui-muted/40">
          <span className="text-zinc-400 dark:text-ui-faint">{zh('本地播放', 'Local play')}</span>
          <span className="font-semibold tabular-nums text-zinc-800 dark:text-ui-text">{formatPeachSeconds(stats.library_play_seconds)}</span>
        </div>
        <div className="flex items-baseline justify-between rounded border border-zinc-100 bg-zinc-50/80 px-2 py-1 text-[10px] dark:border-ui-border dark:bg-ui-muted/40">
          <span className="text-zinc-400 dark:text-ui-faint">{zh('在线播放', 'Online play')}</span>
          <span className="font-semibold tabular-nums text-zinc-800 dark:text-ui-text">{formatPeachSeconds(stats.online_play_seconds)}</span>
        </div>
        <div className="flex items-baseline justify-between rounded border border-zinc-100 bg-zinc-50/80 px-2 py-1 text-[10px] dark:border-ui-border dark:bg-ui-muted/40">
          <span className="text-zinc-400 dark:text-ui-faint">{zh('播过作品', 'Played items')}</span>
          <span className="font-semibold tabular-nums text-zinc-800 dark:text-ui-text">{stats.library_played_items || 0}{zh(' 部', '')}</span>
        </div>
        <div className="flex items-baseline justify-between rounded border border-zinc-100 bg-zinc-50/80 px-2 py-1 text-[10px] dark:border-ui-border dark:bg-ui-muted/40">
          <span className="text-zinc-400 dark:text-ui-faint">{zh('播放次数', 'Play count')}</span>
          <span className="font-semibold tabular-nums text-zinc-800 dark:text-ui-text">{stats.play_count_total || 0}{zh(' 次', '')}</span>
        </div>
      </div>

      {/* Bounded, scrollable recent list */}
      <div className="mt-1.5 flex min-h-0 flex-1 flex-col">
        <div className="mb-0.5 shrink-0 text-[10px] font-medium text-zinc-500 dark:text-ui-faint">
          {zh('最近播放作品', 'Recent playback')}
        </div>
        {!stats.items || stats.items.length === 0 ? (
          <p className="py-2 text-center text-xs text-zinc-400 dark:text-ui-faint">{zh('还没有播放记录', 'No playback yet')}</p>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto pr-1 dark:divide-ui-border" data-testid="peach-recent-list">
            {stats.items.map((item) => {
              const ratio = item.max_reached > 0 && item.max_reached <= 1
                ? item.max_reached
                : item.duration > 0 ? Math.min(1, (item.play_seconds || 0) / item.duration) : 0
              return (
                <li key={`${item.code || item.name}-${item.id}`} className="py-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] leading-4">
                    <span className="truncate font-medium text-zinc-800 dark:text-ui-text" title={item.name || item.code}>
                      {item.code || item.name || '—'}
                    </span>
                    <span className="shrink-0 tabular-nums text-orange-700 dark:text-orange-300">
                      {formatPeachSeconds(item.play_seconds)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] leading-3 text-zinc-400 dark:text-ui-faint">
                    <div className="h-1 w-10 shrink-0 overflow-hidden rounded-full bg-zinc-100 dark:bg-ui-muted">
                      <div className="h-full rounded-full bg-orange-400/80" style={{ width: `${Math.round(ratio * 100)}%` }} />
                    </div>
                    <span className="tabular-nums">{zh(`上次播放 ${formatMDHM(item.last_played_at)}`, `Last played ${formatMDHM(item.last_played_at)}`)}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
