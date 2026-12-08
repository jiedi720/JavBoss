import Tooltip from '@/shared/ui/Tooltip'
import { Fade, Menu, MenuItem } from '@mui/material'
import PlayCircleFilledIcon from '@mui/icons-material/PlayCircleFilled'
import { zh } from '@/utils/i18n'
import { useState } from 'react'
import { useStore } from '@/store'
import { apiFetch, jsonHeaders } from '@/api/client'
import { normalizeWatchTimeIconMinutes } from '@/features/playback/watchTime'

export default function WatchTimeIcons({ watchedMs, entityType, entityId, compact = false }) {
  const iconSize = compact ? 12 : 16
  const [menuAnchor, setMenuAnchor] = useState(null)
  const [cleared, setCleared] = useState(false)
  const clearWatchedTime = useStore((state) => state.clearWatchedTime)
  const latest = useStore((state) => state.watchedTimes?.[entityType]?.[entityId] || 0)
  const minutesPerIcon = useStore((state) =>
    normalizeWatchTimeIconMinutes(
      state.config?.[
        entityType === 'javs' ? 'jav_watch_time_icon_minutes' : 'video_watch_time_icon_minutes'
      ]
    )
  )
  const value = Number(watchedMs)
  const totalMs = cleared ? 0 : Math.max(latest, Number.isFinite(value) && value > 0 ? value : 0)
  if (totalMs === 0) return null
  const totalSeconds = Math.floor(totalMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds / 60) % 60
  const seconds = totalSeconds % 60
  const timeText =
    [
      hours > 0 ? zh(`${hours} 小时`, `${hours} h`) : '',
      minutes > 0 ? zh(`${minutes} 分钟`, `${minutes} min`) : '',
      seconds > 0 ? zh(`${seconds} 秒`, `${seconds} s`) : '',
    ]
      .filter(Boolean)
      .join(' ') || zh('不足 1 秒', 'Less than 1 second')
  const label = zh(`已观看：${timeText}`, `Watched: ${timeText}`)

  const reset = async () => {
    setMenuAnchor(null)
    try {
      const res = await apiFetch('/watch-time/reset', {
        method: 'POST',
        headers: { ...jsonHeaders },
        body: JSON.stringify({ entity_type: entityType, entity_id: Number(entityId) }),
      })
      if (!res.ok) throw new Error('reset failed')
      clearWatchedTime?.(entityType, Number(entityId))
      setCleared(true)
      // Stats pages sum jav_watch_log, so they have to refetch after a reset.
      window.dispatchEvent(new CustomEvent('javboss:watch-time-reset', {
        detail: { entityType, entityId: Number(entityId) },
      }))
    } catch {
      // Keep the icon as is; the next refresh still shows the stored total.
    }
  }

  return (
    <>
    <Tooltip title={zh(`${label}（点击可重置）`, `${label} (click to reset)`)} placement="top" arrow slots={{ transition: Fade }}>
      <button
        type="button"
        aria-label={label}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setMenuAnchor(event.currentTarget)
        }}
        className={`watch-time-icons inline-flex shrink-0 items-center border-0 bg-transparent p-0 text-teal-600 dark:text-teal-300 ${compact ? 'gap-px' : 'gap-0.5'}`}
      >
        {[0, 1, 2].map((index) => {
          const progress = Math.min(1, Math.max(0, totalMs / (minutesPerIcon * 60000) - index))
          return (
            <span
              key={index}
              aria-hidden="true"
              className={`relative inline-flex ${compact ? 'h-3 w-3' : 'h-4 w-4'}`}
              // Rasterize partial fills separately so fractional card positions
              // don't round away their subpixel clip widths.
              style={{ willChange: progress > 0 && progress < 1 ? 'transform' : undefined }}
            >
              <PlayCircleFilledIcon
                viewBox="2 2 20 20"
                className="text-teal-100 dark:text-teal-900"
                sx={{ fontSize: iconSize }}
              />
              <PlayCircleFilledIcon
                viewBox="2 2 20 20"
                className="absolute inset-0 text-teal-600 dark:text-teal-300"
                sx={{ fontSize: iconSize }}
                style={{ clipPath: `inset(0 ${100 - progress * 100}% 0 0)` }}
              />
            </span>
          )
        })}
      </button>
    </Tooltip>
    <Menu
      anchorEl={menuAnchor}
      open={Boolean(menuAnchor)}
      onClose={() => setMenuAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      transformOrigin={{ vertical: 'top', horizontal: 'center' }}
    >
      <MenuItem disabled sx={{ fontSize: '0.8rem', opacity: '1 !important', color: 'inherit' }}>
        {zh(`重置观看时长？（当前 ${timeText}）`, `Reset watch time? (now ${timeText})`)}
      </MenuItem>
      <MenuItem sx={{ fontSize: '0.82rem' }} onClick={() => setMenuAnchor(null)}>
        {zh('取消', 'Cancel')}
      </MenuItem>
      <MenuItem sx={{ fontSize: '0.82rem', color: '#d51c44' }} onClick={reset}>
        {zh('确认重置', 'Reset')}
      </MenuItem>
    </Menu>
    </>
  )
}
