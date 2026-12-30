import Tooltip from '@/shared/ui/Tooltip'
import ActressLookupModal from '@/features/jav/components/ActressLookupModal'
import { useStore } from '@/store'
import { preferChineseSeries, getSeriesDisplayName, parseTranslationConfig } from '@/features/jav/titleTranslation'
import { restoreDetailScroll } from '@/utils/restoreDetailScroll'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import FavoriteBorderRoundedIcon from '@mui/icons-material/FavoriteBorderRounded'
import FavoriteRoundedIcon from '@mui/icons-material/FavoriteRounded'
import { MovieEdit } from '@mui/icons-material'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import { CircularProgress, IconButton, Menu, MenuItem, Popper, Rating } from '@mui/material'

import { deleteVideoScreenshot, fetchVideoScreenshotsByIds } from '@/features/video/api'
import {
  resolveJavSampleImages,
  translateJavDescription,
  applyJavField,
  getJavFieldLocks,
  setJavFieldLock,
} from '@/features/jav/api'
import AppModal from '@/shared/ui/AppModal'
import { IdolCard, getIdolCardLayoutProps } from '@/features/jav/components/JavIdolGrid'
import { SeriesCard } from '@/features/jav/components/JavSeriesView'
import { StudioCard } from '@/features/jav/components/JavStudioView'
import VideoGrid from '@/features/video/components/VideoGrid'
import {
  ScreenshotEmptyHint,
  ScreenshotPreviewModal,
} from '@/features/video/components/VideoScreenshotsModal'
import { isBlacklistedActress, useActressBlacklist } from '@/features/jav/actressBlacklist'
import { isUserJavTag } from '@/constants/jav'
import { getVideoDisplayName } from '@/utils/display'
import { getIdolDisplayName } from '@/utils/javIdol'
import { zh } from '@/utils/i18n'
import { configFlag } from '@/utils/config'
import { getErrorMessage } from '@/utils/errors'
import { actorGenderOf, isMaleActor } from '@/utils/actorTabs'

function formatScreenshotTime(name) {
  const stem = String(name || '')
    .replace(/\.[^.]+$/, '')
    .replace(/^mpv_/, '')
  const match = stem.match(/^(\d{2})-(\d{2})-(\d{2})(\.\d+)?$/)
  if (!match) return stem || name
  return `${match[1]}:${match[2]}:${match[3]}`
}

function screenshotStartTime(name) {
  const stem = String(name || '')
    .replace(/\.[^.]+$/, '')
    .replace(/^mpv_/, '')
  const match = stem.match(/^(\d{2})-(\d{2})-(\d{2})(\.\d+)?$/)
  if (!match) return null
  return (
    Number.parseInt(match[1], 10) * 3600 +
    Number.parseInt(match[2], 10) * 60 +
    Number.parseInt(match[3], 10) +
    Number.parseFloat(match[4] || '0')
  )
}

function screenshotActionKey(video, screenshot) {
  return `${video?.id || 'video'}:${screenshot?.name || ''}`
}

function screenshotItemsMatch(current, next) {
  if (current.length !== next.length) return false
  return current.every((item, index) => {
    const candidate = next[index]
    return (
      Number(item?.video?.id) === Number(candidate?.video?.id) &&
      item?.name === candidate?.name &&
      item?.url === candidate?.url &&
      Boolean(item?.is_cover) === Boolean(candidate?.is_cover)
    )
  })
}

function normalizeSampleImages(images) {
  if (!Array.isArray(images)) return []
  const seen = new Set()
  return images.flatMap((image) => {
    const thumbnailURL = String(image?.thumbnail_url || image?.detail_url || '').trim()
    const detailURL = String(image?.detail_url || image?.thumbnail_url || '').trim()
    if (thumbnailURL === ':not_found' || detailURL === ':not_found') return []
    if (!thumbnailURL || !detailURL) return []
    const key = `${thumbnailURL}\u0000${detailURL}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ thumbnail_url: thumbnailURL, detail_url: detailURL }]
  })
}

function JavFavoriteRatingEditor({ value, saving, error, onChange }) {
  const rating = Number(value) || 0
  const [editing, setEditing] = useState(false)
  const [preview, setPreview] = useState(null)
  const tooltipValue = preview ?? rating
  const hasTooltipValue = preview !== null || rating > 0
  const displayCount = Math.ceil(rating)
  const ratingWidth = !editing ? Math.max(displayCount, 1) * 21 : 5 * 21
  const tooltipTitle = error
    ? error
    : preview === 0
      ? zh('清空喜爱度', 'Clear favorite rating')
      : hasTooltipValue
        ? zh(`喜爱度：${tooltipValue.toFixed(1)} 分`, `Favorite rating: ${tooltipValue.toFixed(1)}`)
        : zh('设置喜爱度评分', 'Set favorite rating')

  return (
    <Tooltip title={tooltipTitle} placement="top" arrow>
      <span
        role="group"
        aria-label={zh('喜爱度评分', 'Favorite rating')}
        className={`inline-flex items-center rounded-full bg-gray-100 px-1.5 py-0.5 transition-opacity dark:bg-ui-muted ${
          saving ? 'opacity-60' : 'opacity-100'
        }`}
        onMouseLeave={() => {
          setEditing(false)
          setPreview(null)
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return
          setEditing(false)
          setPreview(null)
        }}
      >
        <span
          className="flex overflow-hidden transition-[width] duration-150"
          style={{ width: ratingWidth }}
        >
          <Rating
            name="jav-detail-favorite-rating"
            value={rating}
            precision={0.5}
            size="small"
            icon={<FavoriteRoundedIcon fontSize="inherit" />}
            emptyIcon={<FavoriteBorderRoundedIcon fontSize="inherit" />}
            disabled={saving}
            onChange={onChange}
            onMouseEnter={() => setEditing(true)}
            onFocus={() => setEditing(true)}
            onChangeActive={(_, nextValue) => setPreview(nextValue >= 0.5 ? nextValue : null)}
            sx={{
              flexShrink: 0,
              color: '#fbbf24',
              fontSize: 21,
              '& .MuiRating-iconEmpty': { color: '#9ca3af' },
            }}
          />
        </span>
        {editing && rating > 0 ? (
          <button
            type="button"
            className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-200 hover:text-gray-800 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
            disabled={saving}
            aria-label={zh('清空喜爱度', 'Clear favorite rating')}
            onMouseEnter={() => setPreview(0)}
            onMouseLeave={() => setPreview(null)}
            onClick={(event) => onChange?.(event, 0)}
          >
            <RemoveCircleOutlineRoundedIcon sx={{ fontSize: 16 }} />
          </button>
        ) : null}
        {rating > 0 && !editing ? (
          <span className="ml-1 shrink-0 text-xs font-semibold tabular-nums leading-none text-gray-700 dark:text-ui-secondary">
            {rating.toFixed(1)}
          </span>
        ) : null}
      </span>
    </Tooltip>
  )
}

// 「最近一次」统一按 Asia/Shanghai 显示，跟 JavHistoryView / 简介译文时间同一套写法。
const formatOrgasmAt = (unixSeconds) =>
  new Date(unixSeconds * 1000).toLocaleString(zh('zh-CN', 'en-GB'), {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

// datetime-local 输入框按 Asia/Shanghai 显示和解析，避免浏览器时区不同把时间改偏。
const formatOrgasmInput = (unixSeconds) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(unixSeconds * 1000))
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`
}

function JavOrgasmEditor({ count, lastAt, saving, error, onBump, onSetAt }) {
  const total = Math.max(0, Math.floor(Number(count) || 0))
  const recent = Number(lastAt) > 0 ? formatOrgasmAt(Number(lastAt)) : ''
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')

  const startEdit = () => {
    const base = Number(lastAt) > 0 ? Number(lastAt) : Math.floor(Date.now() / 1000)
    setValue(formatOrgasmInput(base))
    setEditing(true)
  }

  const saveEdit = async () => {
    if (!value) return
    const timestamp = Math.floor(new Date(`${value}:00+08:00`).getTime() / 1000)
    if (!Number.isFinite(timestamp) || timestamp <= 0) return
    const ok = await onSetAt?.(timestamp)
    if (ok) setEditing(false)
  }

  return (
    <span
      role="group"
      aria-label={zh('高潮次数', 'Orgasm count')}
      className="inline-flex flex-wrap items-center gap-1.5"
    >
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:border-gray-400 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:border-ui-faint dark:hover:bg-ui-hover"
        onClick={() => onBump?.(1)}
        disabled={saving}
        title={zh('记一次高潮', 'Record one orgasm')}
      >
        {saving ? (
          <CircularProgress sx={{ fontSize: 14 }} size={14} />
        ) : (
          <FavoriteRoundedIcon sx={{ fontSize: 16 }} className="text-rose-500" />
        )}
        {zh('记一次', 'Record')}
        <span className="shrink-0 text-xs font-semibold tabular-nums leading-none">×{total}</span>
      </button>
      <button
        type="button"
        className="rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-faint dark:hover:border-ui-faint dark:hover:bg-ui-hover"
        onClick={() => onBump?.(-1)}
        disabled={saving || total <= 0}
        title={zh('撤销一次', 'Undo one')}
      >
        {zh('撤销', 'Undo')}
      </button>
      {editing ? (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <input
            type="datetime-local"
            step="60"
            aria-label={zh('最近一次高潮时间', 'Last orgasm time')}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={saving}
            className="rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] text-gray-700 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary"
          />
          <button
            type="button"
            className="rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 transition hover:border-gray-400 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:bg-ui-hover"
            onClick={saveEdit}
            disabled={saving || !value}
          >
            {zh('保存', 'Save')}
          </button>
          <button
            type="button"
            className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] text-gray-500 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-faint dark:hover:bg-ui-hover"
            onClick={() => setEditing(false)}
            disabled={saving}
          >
            {zh('取消', 'Cancel')}
          </button>
        </span>
      ) : total > 0 ? (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {recent ? (
            <span className="text-[11px] text-gray-400 dark:text-ui-faint">
              {zh(`最近：${recent}`, `Last: ${recent}`)}
            </span>
          ) : null}
          <button
            type="button"
            className="rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-faint dark:hover:border-ui-faint dark:hover:bg-ui-hover"
            onClick={startEdit}
            disabled={saving}
            title={zh('手动修改最近一次高潮时间', 'Edit the last orgasm time')}
          >
            {zh('修改时间', 'Edit time')}
          </button>
        </span>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-xs text-red-600 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </span>
  )
}

/* eslint-disable jsx-a11y/no-noninteractive-element-to-interactive-role */
function JavSampleImageGrid({ images, itemId }) {
  const [previewItem, setPreviewItem] = useState(null)
  // Sample images are addressed by index, so replacing the list keeps the same
  // URL; a content hash in the query string defeats the browser cache.
  const version = useMemo(() => {
    const source = images
      .map((entry) => entry?.detail_url || entry?.thumbnail_url || '')
      .join('|')
    let hash = 0
    for (let i = 0; i < source.length; i += 1) {
      hash = (hash * 31 + source.charCodeAt(i)) | 0
    }
    return Math.abs(hash).toString(36)
  }, [images])
  const displayImages = useMemo(
    () =>
      images.map((_, index) => ({
        thumbnail_url: `/jav/items/${encodeURIComponent(itemId)}/sample-images/${index}/thumbnail?v=${version}`,
        detail_url: `/jav/items/${encodeURIComponent(itemId)}/sample-images/${index}/detail?v=${version}`,
      })),
    [images, itemId, version]
  )
  const previewItems = useMemo(
    () =>
      displayImages.map((image, index) => ({
        name: zh(`剧照 ${index + 1}`, `Still ${index + 1}`),
        url: image.detail_url,
      })),
    [displayImages]
  )

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {displayImages.map((image, index) => (
          <img
            data-jb-cover=""
            key={`${image.detail_url}-${index}`}
            src={image.detail_url || image.thumbnail_url}
            alt={zh(`剧照 ${index + 1}`, `Still ${index + 1}`)}
            onClick={() => setPreviewItem(previewItems[index])}
            aria-label={zh(`放大查看第 ${index + 1} 张剧照`, `Enlarge still ${index + 1}`)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                setPreviewItem(previewItems[index])
              }
            }}
            className="h-32 w-auto cursor-pointer object-contain"
            loading="lazy"
            referrerPolicy="no-referrer"
            role="button"
            tabIndex={0}
          />
        ))}
      </div>
      {previewItem ? (
        <ScreenshotPreviewModal
          item={previewItem}
          items={previewItems}
          onClose={() => setPreviewItem(null)}
          onSelect={setPreviewItem}
        />
      ) : null}
    </>
  )
}
/* eslint-enable jsx-a11y/no-noninteractive-element-to-interactive-role */

function JavScreenshotGrid({ videos, onPlayAtTime, onCoverChanged, onStatus }) {
  const playerHotkeys = useStore((state) => state.config?.player_hotkeys)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [failedCount, setFailedCount] = useState(0)
  const [error, setError] = useState('')
  const [deletingKey, setDeletingKey] = useState('')
  const [previewItem, setPreviewItem] = useState(null)
  const videoIdentity = (videos || [])
    .map((video) => `${video?.id || ''}:${video?.updated_at || ''}`)
    .join('|')

  useEffect(() => {
    let cancelled = false
    let refreshInFlight = false
    let initialLoad = true
    const videoById = new Map()
    for (const video of videos || []) {
      const videoId = Number(video?.id)
      if (videoId > 0 && !videoById.has(videoId)) videoById.set(videoId, video)
    }
    setItems([])
    setFailedCount(0)
    setError('')
    setDeletingKey('')
    if (videoById.size === 0) {
      setLoading(false)
      return undefined
    }

    setLoading(true)
    const refreshScreenshots = async () => {
      if (refreshInFlight) return
      refreshInFlight = true
      try {
        const screenshots = await fetchVideoScreenshotsByIds(Array.from(videoById.keys()))
        if (cancelled) return
        setItems((current) => {
          const nextItems = screenshots.flatMap((screenshot) => {
            const video = videoById.get(Number(screenshot?.video_id))
            return video ? [{ ...screenshot, video }] : []
          })
          return screenshotItemsMatch(current, nextItems) ? current : nextItems
        })
        setFailedCount(0)
      } catch {
        if (!cancelled) setFailedCount(1)
      } finally {
        refreshInFlight = false
        if (!cancelled && initialLoad) {
          initialLoad = false
          setLoading(false)
        }
      }
    }

    void refreshScreenshots()
    const refreshTimer = window.setInterval(() => {
      void refreshScreenshots()
    }, 1000)

    return () => {
      cancelled = true
      window.clearInterval(refreshTimer)
    }
  }, [videoIdentity, videos])

  useEffect(() => {
    onStatus?.({ loading, count: items.length })
  }, [loading, items.length, onStatus])

  const handleDeleteScreenshot = async (video, screenshot) => {
    if (!video?.id || !screenshot?.name || deletingKey) return
    const actionKey = screenshotActionKey(video, screenshot)
    setDeletingKey(actionKey)
    setError('')
    try {
      await deleteVideoScreenshot(video.id, screenshot.name)
      setItems((current) =>
        current.filter(
          (candidate) =>
            !(
              Number(candidate?.video?.id) === Number(video.id) &&
              candidate?.name === screenshot.name
            )
        )
      )
      if (screenshot.is_cover) {
        onCoverChanged?.({
          id: video.id,
          cover_screenshot_name: '',
          updated_at: new Date().toISOString(),
        })
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setDeletingKey('')
    }
  }

  if (loading || items.length === 0) {
    return (
      <div className="flex min-h-14 items-center justify-center rounded-lg border border-dashed border-gray-200 px-4 py-3 text-center text-xs leading-5 text-gray-500 dark:border-ui-border dark:text-ui-faint">
        {loading ? (
          zh('正在加载视频截图…', 'Loading video screenshots...')
        ) : failedCount > 0 ? (
          getErrorMessage()
        ) : (
          <ScreenshotEmptyHint playerHotkeys={playerHotkeys} />
        )}
      </div>
    )
  }

  return (
    <>
      {failedCount > 0 ? (
        <div className="mb-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {zh(
            '截图实时刷新失败，正在保留现有结果并继续重试。',
            'Live screenshot refresh failed. Existing results are preserved while retrying.'
          )}
        </div>
      ) : null}
      {error ? (
        <div className="mb-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {items.map((screenshot) => {
          const video = screenshot.video
          const videoName = getVideoDisplayName(video)
          const startTime = screenshotStartTime(screenshot.name)
          const actionKey = screenshotActionKey(video, screenshot)
          return (
            <div
              key={`${video?.id || 'video'}-${screenshot?.name || screenshot?.url}`}
              className="group overflow-hidden rounded-md border border-gray-200 bg-white text-left dark:border-ui-border dark:bg-ui-surface"
            >
              <div
                className="relative aspect-video cursor-pointer overflow-hidden bg-gray-100 dark:bg-ui-muted"
                role="button"
                tabIndex={0}
                onClick={() => setPreviewItem(screenshot)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setPreviewItem(screenshot)
                  }
                }}
                aria-label={zh(
                  `放大查看 ${videoName} 的截图`,
                  `Enlarge screenshot for ${videoName}`
                )}
              >
                <img
                  src={screenshot.url}
                  alt={screenshot.name}
                  className="h-full w-full object-contain"
                  loading="lazy"
                />
                {screenshot.is_cover ? (
                  <span className="absolute left-1.5 top-1.5 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {zh('当前封面', 'Current cover')}
                  </span>
                ) : null}
                <Tooltip title={zh('删除截图', 'Delete screenshot')}>
                  <IconButton
                    size="small"
                    onClick={(event) => {
                      event.stopPropagation()
                      void handleDeleteScreenshot(video, screenshot)
                    }}
                    disabled={Boolean(deletingKey)}
                    aria-label={zh('删除截图', 'Delete screenshot')}
                    className="!absolute !right-1.5 !top-1.5 !z-10 !bg-white/90 !text-red-600 !opacity-0 hover:!bg-white disabled:!opacity-50 group-hover:!opacity-100 dark:bg-ui-surface dark:bg-ui-surface/90 dark:text-red-300"
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <div className="absolute inset-0 flex items-center justify-center bg-transparent opacity-0 transition-opacity group-hover:opacity-100">
                  <Tooltip title={zh('从此处播放', 'Play from here')}>
                    <span>
                      <IconButton
                        onClick={(event) => {
                          event.stopPropagation()
                          onPlayAtTime?.(video, startTime)
                        }}
                        disabled={startTime == null}
                        aria-label={zh('从此处播放', 'Play from here')}
                        className="!h-10 !w-10 !bg-white/90 !text-gray-900 hover:!bg-white disabled:!opacity-50 dark:bg-ui-surface dark:bg-ui-surface/90 dark:text-ui-text"
                      >
                        <PlayArrowIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </div>
              </div>
              <div className="px-2 py-1.5">
                <div
                  className="truncate text-[11px] font-medium text-gray-800 dark:text-ui-text"
                  title={videoName}
                >
                  {videoName}
                </div>
                <div className="text-[10px] text-gray-500 dark:text-ui-faint">
                  {formatScreenshotTime(screenshot.name)}
                </div>
              </div>
              {deletingKey === actionKey ? (
                <div className="h-0.5 animate-pulse bg-blue-500" />
              ) : null}
            </div>
          )
        })}
      </div>
      {previewItem ? (
        <ScreenshotPreviewModal
          item={previewItem}
          items={items}
          onClose={() => setPreviewItem(null)}
          onSelect={setPreviewItem}
        />
      ) : null}
    </>
  )
}

export default function JavDetailModal({
  item,
  cover,
  title,
  releaseText,
  durationText,
  studio,
  series,
  tags,
  externalLinks,
  preferChineseName,
  canPlay,
  onClose,
  onPlay,
  onOpenFavorites,
  onEdit,
  favoriteRating,
  favoriteRatingSaving,
  favoriteRatingError,
  onFavoriteRatingChange,
  orgasmCount,
  orgasmAt,
  orgasmSaving,
  orgasmError,
  onOrgasmBump,
  onOrgasmAtChange,
  onSelectStudio,
  onSelectSeries,
  onSelectIdol,
  onSelectPrefix,
  onSelectTag,
  initialScrollTop = 0,
  onScrollChange,
  loadIdolPreview,
  loadStudioPreview,
  loadSeriesPreview,
  onSeriesPreviewUpdated,
  buildIdolUrl,
  buildStudioUrl,
  buildSeriesUrl,
  buildTagUrl,
  onOpenIdolFavorites,
  onOpenStudioFavorites,
  onOpenSeriesFavorites,
  onOpenIdolCoverEditor,
  onOpenIdolEditor,
  onVideoPlay,
  onVideoPlayAtTime,
  onVideoCoverChanged,
  onVideoOpenFile,
  onVideoRevealFile,
  openFileLabel,
  onVideoOpenTagPicker,
  onVideoOpenScreenshots,
  onVideoOpenScrapeSettings,
  onVideoRename,
  onVideoDelete,
  onVideoTagClick,
}) {
  const initialScrollRef = useRef(initialScrollTop)
  const restoringScrollRef = useRef(false)
  const scrollCleanupRef = useRef(null)
  const restoreScroll = useCallback((node) => {
    scrollCleanupRef.current?.()
    if (!node) return
    restoringScrollRef.current = true
    scrollCleanupRef.current = restoreDetailScroll(node, initialScrollRef.current, () => {
      restoringScrollRef.current = false
    })
  }, [])
  const handleFilterClick = (event, action, value) => {
    if (
      !action ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    action(value)
  }
  const [actressLookupOpen, setActressLookupOpen] = useState(false)
  const titleId = `jav-detail-title-${item?.id || 'item'}`
  // 刮削字段锁定：锁定后重新刮削不会覆盖用户人工改过的值。
  const [lockedFields, setLockedFields] = useState([])
  useEffect(() => {
    let cancelled = false
    if (!item?.id) {
      setLockedFields([])
      return () => {}
    }
    getJavFieldLocks(item.id)
      .then((fields) => {
        if (!cancelled) setLockedFields(fields)
      })
      .catch((error) => console.warn('load field locks failed', error))
    return () => {
      cancelled = true
    }
  }, [item?.id])

  const lockedSet = useMemo(() => new Set(lockedFields), [lockedFields])
  const toggleFieldLock = useCallback(
    (field) => {
      if (!item?.id) return
      const next = !lockedSet.has(field)
      setJavFieldLock(item.id, field, next)
        .then((fields) => setLockedFields(fields))
        .catch((error) => console.warn('toggle field lock failed', error))
    },
    [item?.id, lockedSet],
  )
  const renderLock = (field, label) => {
    const locked = lockedSet.has(field)
    return (
      <Tooltip
        title={
          locked
            ? zh(`已锁定「${label}」：重新刮削不会覆盖，点击解锁`, `"${label}" is locked; scraping will not overwrite it`)
            : zh(`锁定「${label}」，防止以后刮削覆盖`, `Lock "${label}" so scraping cannot overwrite it`)
        }
      >
        <button
          type="button"
          onClick={() => toggleFieldLock(field)}
          aria-label={locked ? zh(`解锁${label}`, `Unlock ${label}`) : zh(`锁定${label}`, `Lock ${label}`)}
          aria-pressed={locked}
          className={`shrink-0 rounded p-0.5 transition ${
            locked
              ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950'
              : 'text-gray-300 hover:bg-gray-100 hover:text-gray-500 dark:text-ui-faint dark:hover:bg-ui-surface'
          }`}
        >
          {locked ? <LockOutlinedIcon sx={{ fontSize: 14 }} /> : <LockOpenOutlinedIcon sx={{ fontSize: 14 }} />}
        </button>
      </Tooltip>
    )
  }

  const itemId = item?.id
  const itemSampleImages = item?.sample_images
  const code = String(item?.code || '').trim()
  const displayCode = String(item?.full_code || item?.code || '').trim()
  const idols = useMemo(() => (Array.isArray(item?.idols) ? item.idols : []), [item?.idols])
  const femaleIdols = useMemo(() => idols.filter((idol) => !isMaleActor(idol?.gender)), [idols])
  const maleIdols = useMemo(
    () =>
      idols
        .filter((idol) => isMaleActor(idol?.gender))
        .sort((a, b) => (b?.work_count || 0) - (a?.work_count || 0)),
    [idols]
  )
  const videos = useMemo(() => (Array.isArray(item?.videos) ? item.videos : []), [item?.videos])
  const studioName = String(studio?.name || '').trim()
  const preferChinese = useStore((state) => preferChineseSeries(state.config))
  // AI synopsis translation: original text stays visible, the translation is
  // cached by the server and only fetched when the feature is enabled.
  const descriptionTranslationEnabled = useStore((state) =>
    configFlag(state.config?.jav_description_translation_enabled)
  )
  const descriptionTranslationAuto = useStore((state) =>
    configFlag(state.config?.jav_description_translation_auto_enabled)
  )
  const descriptionMinRating = useStore((state) => {
    const raw = Number(state.config?.jav_description_translation_min_rating)
    return Number.isFinite(raw) && raw >= 0 && raw <= 5 ? raw : 2
  })
  const translationConfig = useStore((state) => state.config)
  const [descriptionModelAnchor, setDescriptionModelAnchor] = useState(null)
  const descriptionModelChoices = useMemo(() => {
    const catalog = parseTranslationConfig(translationConfig?.jav_title_translation_catalog, [])
    const chain = parseTranslationConfig(translationConfig?.jav_description_translation_providers, [])
    const list = Array.isArray(catalog) ? catalog : []
    const byId = new Map(list.map((entry) => [entry.id, entry]))
    const stored = parseTranslationConfig(translationConfig?.jav_title_translation_profiles, {})
    const profiles = stored && typeof stored === 'object' ? stored : {}
    const order = Array.isArray(chain) && chain.length > 0 ? chain : list.map((entry) => entry.id)
    const choices = []
    order
      .filter((id) => byId.has(id))
      .forEach((id) => {
        const entry = byId.get(id)
        const name = entry.name || id
        const profileModels = Array.isArray(profiles?.[id]?.models) ? profiles[id].models.filter(Boolean) : []
        const models = [...new Set([String(profiles?.[id]?.model || '').trim(), ...profileModels].filter(Boolean))]
        if (models.length > 1) {
          models.forEach((model) => choices.push({ id, model, name, label: `${name} · ${model}` }))
        } else {
          choices.push({ id, model: models[0] || '', name, label: name })
        }
      })
    return choices
  }, [translationConfig])
  const [descriptionTranslation, setDescriptionTranslation] = useState(() => ({
    text: String(item?.zh_description || ''),
    model: String(item?.description_translation_model || ''),
    loading: false,
    error: '',
  }))
  // Manual synopsis editing: the scraped text is often missing, so the user can
  // type it (or paste it) and save it straight onto the record.
  const [descriptionEditing, setDescriptionEditing] = useState(false)
  const [descriptionDraft, setDescriptionDraft] = useState('')
  const [descriptionSaving, setDescriptionSaving] = useState(false)
  const [descriptionSaveError, setDescriptionSaveError] = useState('')
  const [descriptionOverride, setDescriptionOverride] = useState(null)
  const descriptionAbortRef = useRef(null)
  const seriesName = getSeriesDisplayName(series, preferChinese)
  const favoriteCount = Number(item?.favorite_count) || 0
  const displayDescription = descriptionOverride ?? String(item?.description || '')

  const startDescriptionEdit = () => {
    setDescriptionDraft(displayDescription)
    setDescriptionSaveError('')
    setDescriptionEditing(true)
  }

  const saveDescription = async () => {
    if (!itemId || descriptionSaving) return
    setDescriptionSaving(true)
    setDescriptionSaveError('')
    try {
      const result = await applyJavField(itemId, 'description', descriptionDraft)
      const saved = String(result?.item?.description ?? descriptionDraft)
      setDescriptionOverride(saved)
      setDescriptionTranslation({ text: '', model: '', loading: false, error: '' })
      if (result?.item) useStore.getState().patchJavItem?.(result.item)
      setDescriptionEditing(false)
    } catch (err) {
      setDescriptionSaveError(getErrorMessage(err))
    } finally {
      setDescriptionSaving(false)
    }
  }

  const runDescriptionTranslation = useCallback(
    async (force = false, provider = '', model = '') => {
      if (!itemId) return
      if (!String(item?.description || '').trim()) return
      setDescriptionTranslation((current) => ({ ...current, loading: true, error: '' }))
      // A stuck provider must not leave the block spinning forever.
      const controller = new AbortController()
      descriptionAbortRef.current = controller
      const watchdog = window.setTimeout(() => {
        controller.abort()
        setDescriptionTranslation((current) =>
          current.loading
            ? { ...current, loading: false, error: zh('翻译超时，已取消，可重新翻译', 'Translation timed out and was cancelled; try again') }
            : current
        )
      }, 120000)
      try {
        const result = await translateJavDescription(itemId, { force, provider, model, signal: controller.signal })
        setDescriptionTranslation({
          text: String(result?.zh_description || ''),
          model: String(result?.description_translation_model || ''),
          at: Number(result?.description_translation_at || 0),
          ms: Number(result?.description_translation_ms || 0),
          loading: false,
          error: '',
        })
      } catch (err) {
        setDescriptionTranslation((current) => ({
          ...current,
          loading: false,
          error: controller.signal.aborted ? '' : getErrorMessage(err),
        }))
      } finally {
        window.clearTimeout(watchdog)
        if (descriptionAbortRef.current === controller) descriptionAbortRef.current = null
      }
    },
    [itemId, item?.description]
  )

  const cancelDescriptionTranslation = () => {
    descriptionAbortRef.current?.abort()
  }

  useEffect(() => {
    setDescriptionTranslation({
      text: String(item?.zh_description || ''),
      model: String(item?.description_translation_model || ''),
      at: Number(item?.description_translation_at || 0),
      ms: Number(item?.description_translation_ms || 0),
      loading: false,
      error: '',
    })
    setDescriptionOverride(null)
    setDescriptionEditing(false)
    setDescriptionSaveError('')
  }, [itemId, item?.zh_description, item?.description_translation_model])

  useEffect(() => {
    if (!descriptionTranslationEnabled || !descriptionTranslationAuto) return
    if (!itemId || !String(item?.description || '').trim()) return
    if (String(item?.zh_description || '').trim()) return
    // Only titles at or above the configured star rating are translated
    // automatically; lower-rated entries stay untouched until asked.
    if (Number(item?.favorite_rating || 0) < descriptionMinRating) return
    void runDescriptionTranslation(false)
  }, [
    descriptionTranslationEnabled,
    descriptionTranslationAuto,
    itemId,
    item?.description,
    item?.zh_description,
    item?.favorite_rating,
    descriptionMinRating,
    runDescriptionTranslation,
  ])
  const emptyVideoSelection = useMemo(() => new Set(), [])
  const { coverAspectPercent } = useMemo(() => getIdolCardLayoutProps(), [])
  const blockedActresses = useActressBlacklist()
  const [hoverPreview, setHoverPreview] = useState(null)
  const [sampleImages, setSampleImages] = useState(() => normalizeSampleImages(itemSampleImages))
  const [sampleImagesLoading, setSampleImagesLoading] = useState(false)
  const [screenshotStatus, setScreenshotStatus] = useState({ loading: true, count: 0 })
  const [sampleImagesError, setSampleImagesError] = useState('')
  const hoverCloseTimerRef = useRef(null)
  const activeHoverKeyRef = useRef('')

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const initialImages = normalizeSampleImages(itemSampleImages)
    setSampleImages(initialImages)
    setSampleImagesError('')
    if (!itemId) {
      setSampleImagesLoading(false)
      return undefined
    }
    // 列表自带的剧照先显示，同时向服务端复查一次：剧照来源会变，不能只信列表快照
    setSampleImagesLoading(initialImages.length === 0)
    void resolveJavSampleImages(itemId)
      .then((images) => {
        if (cancelled) return
        const next = normalizeSampleImages(images)
        // 服务端暂时没有结果时保留列表里的旧图，别把剧照区清空
        if (next.length > 0 || initialImages.length === 0) setSampleImages(next)
      })
      .catch((error) => {
        if (!cancelled) setSampleImagesError(getErrorMessage(error))
      })
      .finally(() => {
        if (!cancelled) setSampleImagesLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [itemId, itemSampleImages])

  // 重新获取：换另一来源的剧照；找不到时后端 404，这里保留原图只显示提示
  const handleRefreshSampleImages = () => {
    if (!itemId || sampleImagesLoading) return
    setSampleImagesLoading(true)
    setSampleImagesError('')
    void resolveJavSampleImages(itemId, { refresh: true })
      .then((images) => {
        const next = normalizeSampleImages(images)
        if (next.length > 0) {
          setSampleImages(next)
        } else if (sampleImages.length > 0) {
          // 刷新拿到空列表时不能把原图清掉，否则弹窗里剧照整块消失
          setSampleImagesError(zh('新剧照不可用，已保留原图', 'New stills unavailable; kept the originals'))
        } else {
          setSampleImages([])
          setSampleImagesError(zh('未找到可用的剧照', 'No stills found'))
        }
      })
      .catch((error) => setSampleImagesError(getErrorMessage(error)))
      .finally(() => setSampleImagesLoading(false))
  }

  const clearHoverCloseTimer = () => {
    if (!hoverCloseTimerRef.current) return
    window.clearTimeout(hoverCloseTimerRef.current)
    hoverCloseTimerRef.current = null
  }

  const closeHoverPreview = () => {
    activeHoverKeyRef.current = ''
    setHoverPreview(null)
  }

  const scheduleHoverClose = () => {
    clearHoverCloseTimer()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      closeHoverPreview()
      hoverCloseTimerRef.current = null
    }, 120)
  }

  const handleHoverStart = (type, previewItem, event) => {
    clearHoverCloseTimer()
    const identity = previewItem?.id || previewItem?.name || ''
    const previewKey = `${type}:${identity}`
    activeHoverKeyRef.current = previewKey
    setHoverPreview({ type, item: previewItem, anchorEl: event.currentTarget })

    const loader =
      type === 'idol' ? loadIdolPreview : type === 'studio' ? loadStudioPreview : loadSeriesPreview
    if (!loader) return
    void loader(previewItem)
      .then((loadedItem) => {
        if (!loadedItem || activeHoverKeyRef.current !== previewKey) return
        setHoverPreview((current) =>
          current?.type === type
            ? { ...current, item: { ...current.item, ...loadedItem } }
            : current
        )
      })
      .catch((error) => {
        console.warn(`load ${type} preview failed`, error)
      })
  }

  const detailRows = [
    {
      label: zh('识别码', 'Code'),
      field: 'code',
      content: (
        <div className="flex flex-wrap items-center gap-2">
          <span>{displayCode || zh('未知', 'Unknown')}</span>
          {typeof item?.is_uncensored === 'boolean' ? (
            <span
              className={`rounded px-2 py-0.5 text-xs font-medium ${
                item.is_uncensored
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300'
                  : 'bg-sky-100 text-sky-700 dark:bg-sky-900 dark:text-sky-300'
              }`}
            >
              {item.is_uncensored ? zh('无码', 'Uncensored') : zh('有码', 'Censored')}
            </span>
          ) : null}
        </div>
      ),
    },
    { label: zh('发行日期', 'Release date'), content: releaseText, field: 'release_unix' },
    {
      label: zh('时长', 'Runtime'),
      content: durationText || zh('未知', 'Unknown'),
      field: 'duration_min',
    },
    {
      label: zh('片商', 'Studio'),
      field: 'studio',
      content: studioName ? (
        <a
          href={buildStudioUrl?.(studio) || '#'}
          onClick={(event) => handleFilterClick(event, onSelectStudio, studio)}
          className="text-left font-medium text-ui-primary-hover hover:underline dark:text-blue-300"
          onMouseEnter={(event) => handleHoverStart('studio', studio, event)}
          onMouseLeave={scheduleHoverClose}
        >
          {studioName}
        </a>
      ) : (
        zh('未知', 'Unknown')
      ),
    },
    {
      label: zh('系列', 'Series'),
      field: 'series',
      content: seriesName ? (
        <a
          href={buildSeriesUrl?.(series) || '#'}
          onClick={(event) => handleFilterClick(event, onSelectSeries, series)}
          className="text-left font-medium text-ui-primary-hover hover:underline dark:text-blue-300"
          onMouseEnter={(event) => handleHoverStart('series', series, event)}
          onMouseLeave={scheduleHoverClose}
        >
          {seriesName}
        </a>
      ) : (
        zh('未知', 'Unknown')
      ),
    },
  ]

  return (
    <>
      <AppModal
        ariaLabelledby={titleId}
        backdropBlur="2px"
        backdropColor="rgba(2, 6, 23, 0.7)"
        className="p-3 sm:p-6"
        contentClassName="flex max-h-[92vh] w-full max-w-[90rem] flex-col overflow-hidden rounded-xl bg-white dark:bg-ui-surface shadow-2xl"
        contentProps={{ onClick: (event) => event.stopPropagation() }}
        onClose={onClose}
        zIndex={1300}
      >
        <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-1.5 dark:border-ui-border sm:px-5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2
              id={titleId}
              className="truncate text-sm font-semibold text-gray-900 dark:text-ui-text sm:text-base"
            >
              {title}
            </h2>
            {renderLock('title', zh('标题', 'Title'))}
          </div>
          <button
            type="button"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
            onClick={onClose}
            aria-label={zh('关闭', 'Close')}
          >
            <CloseOutlinedIcon sx={{ fontSize: 16 }} />
          </button>
        </div>

        <div
          ref={restoreScroll}
          onScroll={(event) => {
            if (!restoringScrollRef.current) onScrollChange?.(event.currentTarget.scrollTop)
          }}
          className="min-h-0 flex-1 overflow-y-auto p-4 [overflow-anchor:none] sm:p-6"
        >
          <div className="grid items-stretch gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(19rem,2fr)]">
            <div className="group relative aspect-[800/538] w-full overflow-hidden rounded-lg border border-gray-200 bg-gray-50 shadow-sm dark:border-ui-border dark:bg-ui-canvas">
              {cover ? (
                <img
                  data-jb-cover=""
                  src={cover}
                  alt={displayCode || zh('JAV 封面', 'JAV cover')}
                  className="h-full w-full object-contain object-top"
                />
              ) : (
                <span className="flex h-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-lg font-semibold text-gray-500 dark:from-ui-muted dark:to-ui-hover dark:text-ui-faint">
                  {code || zh('暂无封面', 'No cover')}
                </span>
              )}
              {canPlay ? (
                <button
                  type="button"
                  className="absolute left-1/2 top-1/2 z-[1] flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-lg transition hover:bg-black/80 focus-visible:opacity-100 group-hover:opacity-100"
                  onClick={onPlay}
                  aria-label={zh('播放', 'Play')}
                >
                  <PlayArrowIcon sx={{ fontSize: 54 }} />
                </button>
              ) : null}
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              <dl className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-ui-border dark:bg-ui-surface">
                {detailRows.map((row, index) => (
                  <div
                    key={row.label}
                    className={`grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-sm ${
                      index > 0 ? 'border-t border-gray-100 dark:border-ui-border' : ''
                    }`}
                  >
                    <dt className="flex items-center gap-1 font-medium text-gray-500 dark:text-ui-faint">
                      <span className="truncate">{row.label}</span>
                      {row.field ? renderLock(row.field, row.label) : null}
                    </dt>
                    <dd className="min-w-0 break-words text-gray-800 dark:text-ui-text">
                      {row.content}
                    </dd>
                  </div>
                ))}
              </dl>

              {femaleIdols.length > 0 || code ? (
                <section aria-label={zh('女优', 'Actresses')}>
                  <div className="mb-2 flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-gray-800 dark:text-ui-text">
                      {zh('女优', 'Actresses')}
                    </h3>
                    {renderLock('actors', zh('女优', 'Actresses'))}
                    {code ? (
                      <Tooltip
                        title={zh('按番号查询女优并回填资料', 'Look up actresses by code and fill')}
                      >
                        <button
                          type="button"
                          className="rounded border border-purple-300 bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700 transition hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300 dark:hover:bg-purple-900"
                          onClick={() => setActressLookupOpen(true)}
                          aria-label={zh('番号查女优', 'Look up actresses by code')}
                        >
                          {zh('番号查女优', 'Look up by code')}
                        </button>
                      </Tooltip>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {femaleIdols.length === 0 ? (
                      <span className="text-xs text-gray-500 dark:text-ui-faint">
                        {zh(
                          '暂无女优，可用「番号查女优」补齐',
                          'No actresses yet; use the lookup above'
                        )}
                      </span>
                    ) : null}
                    {femaleIdols.map((idol) => {
                      const blocked =
                        isBlacklistedActress(blockedActresses, idol?.name) ||
                        isBlacklistedActress(blockedActresses, idol?.chinese_name) ||
                        isBlacklistedActress(blockedActresses, idol?.roman_name)
                      return (
                        <a
                          key={idol?.id || idol?.name}
                          href={buildIdolUrl?.(idol) || '#'}
                          onClick={(event) => handleFilterClick(event, onSelectIdol, idol)}
                          title={blocked ? zh('已拉黑', 'Blacklisted') : undefined}
                          className={`rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-700 transition hover:border-purple-300 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300 dark:hover:border-purple-400 dark:hover:bg-purple-900 ${
                            blocked ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                          }`}
                          onMouseEnter={(event) => handleHoverStart('idol', idol, event)}
                          onMouseLeave={scheduleHoverClose}
                        >
                          {getIdolDisplayName(idol, preferChineseName)}
                        </a>
                      )
                    })}
                  </div>
                </section>
              ) : null}

              {maleIdols.length > 0 ? (
                <section aria-label={zh('男优', 'Actors')}>
                  <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-ui-text">
                    {zh('男优', 'Actors')}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {maleIdols.map((actor) => {
                      const blocked =
                        isBlacklistedActress(blockedActresses, actor?.name) ||
                        isBlacklistedActress(blockedActresses, actor?.chinese_name) ||
                        isBlacklistedActress(blockedActresses, actor?.roman_name)
                      return (
                        <a
                          key={actor?.id || actor?.name}
                          href={buildIdolUrl?.(actor) || '#'}
                          onClick={(event) => handleFilterClick(event, onSelectIdol, actor)}
                          title={blocked ? zh('已拉黑', 'Blacklisted') : undefined}
                          className={`rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300 dark:hover:border-sky-400 dark:hover:bg-sky-900 ${
                            blocked ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
                          }`}
                          onMouseEnter={(event) => handleHoverStart('idol', actor, event)}
                          onMouseLeave={scheduleHoverClose}
                        >
                          {getIdolDisplayName(actor, preferChineseName)}
                        </a>
                      )
                    })}
                  </div>
                </section>
              ) : null}

              {tags.length > 0 ? (
                <section aria-label={zh('标签', 'Tags')}>
                  <h3 className="mb-2 flex items-center gap-1 text-sm font-semibold text-gray-800 dark:text-ui-text">
                    {zh('标签', 'Tags')}
                    {renderLock('tags', zh('标签', 'Tags'))}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {tags.map((tag) => {
                      const isUser = isUserJavTag(tag)
                      return (
                        <a
                          key={`${tag?.id || tag?.name}-${tag?.provider || 0}`}
                          href={buildTagUrl?.(tag) || '#'}
                          onClick={(event) => handleFilterClick(event, onSelectTag, tag)}
                          className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                            isUser
                              ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-900'
                              : 'bg-orange-100 text-orange-700 hover:bg-orange-200 dark:bg-orange-900 dark:text-orange-300 dark:hover:bg-orange-900'
                          }`}
                          style={
                            String(tag?.color || '').trim()
                              ? {
                                  backgroundColor: String(tag.color).trim(),
                                  color: '#fff',
                                  borderColor: String(tag.color).trim(),
                                }
                              : undefined
                          }
                        >
                          {tag?.name}
                        </a>
                      )
                    })}
                  </div>
                </section>
              ) : null}

              {externalLinks.length > 0 ? (
                <section aria-label={zh('外部链接', 'External links')}>
                  <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-ui-text">
                    {zh('外部链接', 'External links')}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {externalLinks.map((site) => (
                      <a
                        key={site.key}
                        href={site.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-gray-300 hover:bg-gray-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:border-ui-faint dark:hover:bg-ui-hover"
                        onClick={site.onClick}
                      >
                        <img
                          src={site.icon}
                          alt=""
                          className={`h-4 w-4 ${site.loading ? 'animate-pulse' : ''}`}
                          loading="lazy"
                        />
                        <span>{site.name}</span>
                      </a>
                    ))}
                  </div>
                </section>
              ) : null}

              <section className="mt-auto pt-1" aria-label={zh('操作', 'Actions')}>
                <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-ui-text">
                  {zh('操作栏', 'Actions')}
                </h3>
                <div className="group flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:border-gray-400 hover:bg-gray-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:border-ui-faint dark:hover:bg-ui-hover"
                    onClick={onOpenFavorites}
                  >
                    {favoriteCount > 0 ? (
                      <StarRoundedIcon className="text-amber-500" sx={{ fontSize: 16 }} />
                    ) : (
                      <StarBorderRoundedIcon sx={{ fontSize: 16 }} />
                    )}
                    {zh('收藏', 'Favorite')}
                  </button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:border-gray-400 hover:bg-gray-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:border-ui-faint dark:hover:bg-ui-hover"
                    onClick={onEdit}
                  >
                    <MovieEdit sx={{ fontSize: 16 }} />
                    {zh('编辑', 'Edit')}
                  </button>
                  <JavFavoriteRatingEditor
                    value={favoriteRating}
                    saving={favoriteRatingSaving}
                    error={favoriteRatingError}
                    onChange={onFavoriteRatingChange}
                  />
                  <JavOrgasmEditor
                    count={orgasmCount}
                    lastAt={orgasmAt}
                    saving={orgasmSaving}
                    error={orgasmError}
                    onBump={onOrgasmBump}
                    onSetAt={onOrgasmAtChange}
                  />
                </div>
              </section>
            </div>
          </div>

          <div className="mt-7 space-y-7">
            <section
              className="border-t border-gray-200 pt-5 dark:border-ui-border"
              aria-labelledby={`${titleId}-description`}
            >
              <div className="flex items-center justify-between gap-3">
                <h3
                  id={`${titleId}-description`}
                  className="text-base font-semibold text-gray-900 dark:text-ui-text"
                >
                  {zh('简介', 'Synopsis')}
                </h3>
                {itemId && !descriptionEditing ? (
                  <button
                    type="button"
                    onClick={startDescriptionEdit}
                    className="shrink-0 rounded border border-gray-200 bg-white px-2.5 py-1 text-[11px] text-gray-600 transition hover:bg-gray-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:bg-ui-hover"
                  >
                    {displayDescription ? zh('手动修改', 'Edit manually') : zh('手动填写', 'Write manually')}
                  </button>
                ) : null}
              </div>
              {descriptionEditing ? (
                <div className="mt-3 space-y-2">
                  <textarea
                    value={descriptionDraft}
                    onChange={(event) => setDescriptionDraft(event.target.value)}
                    rows={7}
                    placeholder={zh('在这里填写简介，支持换行', 'Write the synopsis here; line breaks are kept')}
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-6 text-gray-800 outline-none focus:border-blue-500 dark:border-ui-border dark:bg-ui-canvas dark:text-ui-text"
                  />
                  {descriptionSaveError ? (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                      {descriptionSaveError}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void saveDescription()}
                      disabled={descriptionSaving}
                      className="rounded bg-ui-primary px-3 py-1.5 text-xs font-medium text-white transition hover:bg-ui-primary-hover disabled:opacity-50"
                    >
                      {descriptionSaving ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDescriptionEditing(false)}
                      disabled={descriptionSaving}
                      className="rounded border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 disabled:opacity-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary"
                    >
                      {zh('取消', 'Cancel')}
                    </button>
                    <span className="text-[11px] text-gray-400 dark:text-ui-faint">
                      {zh('保存后旧的 AI 译文会清空', 'Saving clears the cached AI translation')}
                    </span>
                  </div>
                </div>
              ) : displayDescription ? (
                <>
                  <p className="mt-3 whitespace-pre-line text-sm leading-6 text-gray-700 dark:text-ui-secondary">
                    {displayDescription}
                  </p>
                  {descriptionTranslationEnabled ? (
                    <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50/60 px-3 py-2.5 dark:border-ui-border dark:bg-ui-canvas">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-sky-800 dark:text-ui-secondary">
                          {zh('AI 中文译文', 'AI translation')}
                        </span>
                        {descriptionTranslation.loading ? (
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                              <CircularProgress size={12} thickness={5} sx={{ color: 'inherit' }} />
                              {zh('翻译中', 'Translating')}
                            </span>
                            <button
                              type="button"
                              onClick={cancelDescriptionTranslation}
                              className="rounded border border-rose-200 bg-white px-2 py-1 text-[11px] text-rose-600 transition hover:bg-rose-50 dark:border-ui-border dark:bg-ui-surface dark:text-rose-300"
                            >
                              {zh('取消', 'Cancel')}
                            </button>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(event) => {
                                const force = Boolean(descriptionTranslation.text)
                                if (!descriptionModelChoices.length) {
                                  void runDescriptionTranslation(force)
                                  return
                                }
                                setDescriptionModelAnchor(event.currentTarget)
                              }}
                              className="shrink-0 rounded border border-sky-200 bg-white px-2 py-1 text-[11px] text-sky-700 transition hover:bg-sky-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary"
                            >
                              {descriptionTranslation.text
                                ? zh('重新翻译', 'Translate again')
                                : zh('翻译简介', 'Translate')}
                            </button>
                            <Menu
                              anchorEl={descriptionModelAnchor}
                              open={Boolean(descriptionModelAnchor)}
                              onClose={() => setDescriptionModelAnchor(null)}
                              disableScrollLock
                            >
                              <MenuItem
                                onClick={() => {
                                  setDescriptionModelAnchor(null)
                                  void runDescriptionTranslation(Boolean(descriptionTranslation.text))
                                }}
                              >
                                {zh('默认（按服务商顺序）', 'Default (provider order)')}
                              </MenuItem>
                              {descriptionModelChoices.map((choice) => (
                                <MenuItem
                                  key={`${choice.id}-${choice.model}`}
                                  onClick={() => {
                                    setDescriptionModelAnchor(null)
                                    void runDescriptionTranslation(
                                      Boolean(descriptionTranslation.text),
                                      choice.id,
                                      choice.model
                                    )
                                  }}
                                >
                                  {choice.name}
                                  {choice.model ? (
                                    <span className="ml-2 text-[11px] text-zinc-500 dark:text-ui-faint">
                                      {choice.model}
                                    </span>
                                  ) : null}
                                </MenuItem>
                              ))}
                            </Menu>
                          </>
                        )}
                      </div>
                      {descriptionTranslation.error ? (
                        <p className="mt-1.5 text-xs text-red-600 dark:text-red-300">
                          {descriptionTranslation.error}
                        </p>
                      ) : null}
                      {descriptionTranslation.text ? (
                        <>
                          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-gray-800 dark:text-ui-text">
                            {descriptionTranslation.text}
                          </p>
                          {descriptionTranslation.model ? (
                            <p className="mt-1.5 text-[11px] text-gray-400 dark:text-ui-faint">
                              {zh('由 ', 'Translated by ')}
                              <span className="font-semibold text-gray-600 dark:text-ui-secondary">
                                {descriptionTranslation.model}
                              </span>
                              {zh(' 翻译', '')}
                              {descriptionTranslation.at
                                ? zh(
                                    ` · ${new Date(descriptionTranslation.at * 1000).toLocaleString('zh-CN', {
                                      timeZone: 'Asia/Shanghai',
                                      year: 'numeric',
                                      month: '2-digit',
                                      day: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`,
                                    ` · ${new Date(descriptionTranslation.at * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Shanghai' })}`
                                  )
                                : ''}
                              {descriptionTranslation.ms > 0
                                ? zh(
                                    ` · 耗时 ${(descriptionTranslation.ms / 1000).toFixed(1)} 秒`,
                                    ` · ${(descriptionTranslation.ms / 1000).toFixed(1)}s`
                                  )
                                : ''}
                            </p>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 text-sm text-gray-400 dark:text-ui-faint">
                  {zh('还没有简介，可点右上角「手动填写」补上。', 'No synopsis yet; use “Write manually” above.')}
                </p>
              )}
            </section>
            {itemId ? (
              <section
                className="border-t border-gray-200 pt-5 dark:border-ui-border"
                aria-labelledby={`${titleId}-sample-images`}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3
                    id={`${titleId}-sample-images`}
                    className="text-base font-semibold text-gray-900 dark:text-ui-text"
                  >
                    {zh('剧照', 'Stills')}
                  </h3>
                  <button
                    type="button"
                    disabled={sampleImagesLoading}
                    onClick={handleRefreshSampleImages}
                    title={zh('查找另一组剧照，找不到时保留原图', 'Find another set of stills; keep current ones if none found')}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-ui-secondary dark:hover:bg-white/10"
                  >
                    <RefreshRoundedIcon className={sampleImagesLoading ? 'animate-spin' : ''} sx={{ fontSize: 16 }} />
                    {zh('重新获取', 'Refresh')}
                  </button>
                </div>
                {sampleImagesError && !sampleImagesLoading ? (
                  <div
                    role="alert"
                    className="mb-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300"
                  >
                    {sampleImagesError}
                  </div>
                ) : null}
                {sampleImagesLoading ? (
                  <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-500 dark:border-ui-border dark:text-ui-faint">
                    {zh('正在加载剧照…', 'Loading stills...')}
                  </div>
                ) : sampleImages.length > 0 ? (
                  <JavSampleImageGrid images={sampleImages} itemId={itemId} />
                ) : (
                  <div className="text-xs text-gray-500 dark:text-ui-faint">
                    {zh('暂无剧照', 'No stills')}
                  </div>
                )}
              </section>
            ) : null}

            {screenshotStatus.loading || screenshotStatus.count > 0 || videos.length > 0 ? (
              <section
                className="border-t border-gray-200 pt-5 dark:border-ui-border"
                aria-labelledby={`${titleId}-screenshots`}
              >
                <h3
                  id={`${titleId}-screenshots`}
                  className="mb-3 text-base font-semibold text-gray-900 dark:text-ui-text"
                >
                  {zh('视频截图', 'Video screenshots')}
                </h3>
                <JavScreenshotGrid
                  videos={videos}
                  onPlayAtTime={onVideoPlayAtTime}
                  onCoverChanged={onVideoCoverChanged}
                  onStatus={setScreenshotStatus}
                />
              </section>
            ) : null}
            <section
              className="border-t border-gray-200 pt-5 dark:border-ui-border"
              aria-labelledby={`${titleId}-videos`}
            >
              <div className="mb-3">
                <h3
                  id={`${titleId}-videos`}
                  className="text-base font-semibold text-gray-900 dark:text-ui-text"
                >
                  {zh('关联视频', 'Related videos')}
                </h3>
              </div>
              {videos.length > 0 ? (
                <VideoGrid
                  videos={videos}
                  selectedIds={emptyVideoSelection}
                  onToggleSelect={() => {}}
                  showSelection={false}
                  onPlay={onVideoPlay}
                  onOpenFile={onVideoOpenFile}
                  onRevealFile={onVideoRevealFile}
                  openFileLabel={openFileLabel}
                  onOpenTagPicker={onVideoOpenTagPicker}
                  showTagEditor
                  onOpenScreenshots={onVideoOpenScreenshots}
                  onOpenScrapeSettings={onVideoOpenScrapeSettings}
                  onRenameVideo={onVideoRename}
                  onDeleteVideo={onVideoDelete}
                  onTagClick={onVideoTagClick}
                />
              ) : (
                <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed border-gray-200 text-xs text-gray-500 dark:border-ui-border dark:text-ui-faint">
                  {zh('暂无关联视频', 'No related videos')}
                </div>
              )}
            </section>
          </div>
        </div>

        <Popper
          open={Boolean(hoverPreview?.item && hoverPreview?.anchorEl)}
          anchorEl={hoverPreview?.anchorEl || null}
          placement="right-start"
          className="z-[1550]"
          modifiers={[{ name: 'offset', options: { offset: [10, 0] } }]}
        >
          <div
            className={
              hoverPreview?.type === 'studio'
                ? 'w-[320px]'
                : hoverPreview?.type === 'series'
                  ? 'w-[260px]'
                  : 'w-[220px]'
            }
            onMouseEnter={clearHoverCloseTimer}
            onMouseLeave={scheduleHoverClose}
          >
            {hoverPreview?.type === 'studio' ? (
              <StudioCard
                item={hoverPreview.item}
                href={buildStudioUrl?.(hoverPreview.item)}
                onSelectStudio={onSelectStudio}
                onSelectSeries={onSelectSeries}
                onSelectPrefix={onSelectPrefix}
                onOpenFavorites={onOpenStudioFavorites}
                buildSeriesUrl={buildSeriesUrl}
                onOpenSeriesFavorites={onOpenSeriesFavorites}
                previewZIndex={1599}
              />
            ) : null}
            {hoverPreview?.type === 'series' ? (
              <SeriesCard
                item={hoverPreview.item}
                onUpdated={onSeriesPreviewUpdated}
                href={buildSeriesUrl?.(hoverPreview.item)}
                onSelectSeries={onSelectSeries}
                onSelectStudio={onSelectStudio}
                onOpenFavorites={onOpenSeriesFavorites}
              />
            ) : null}
            {hoverPreview?.type === 'idol' ? (
              <IdolCard
                gender={actorGenderOf(undefined, hoverPreview.item)}
                item={hoverPreview.item}
                onSelectIdol={onSelectIdol}
                onOpenFavorites={onOpenIdolFavorites}
                onOpenCoverEditor={onOpenIdolCoverEditor}
                onOpenEditor={onOpenIdolEditor}
                href={buildIdolUrl?.(hoverPreview.item)}
                coverAspectPercent={coverAspectPercent}
                showWorkCount={
                  typeof hoverPreview.item?.work_count === 'number' &&
                  hoverPreview.item.work_count > 0
                }
                preferChineseName={preferChineseName}
              />
            ) : null}
          </div>
        </Popper>
      </AppModal>
      <ActressLookupModal
        open={actressLookupOpen}
        code={code}
        javId={itemId}
        currentIdolNames={femaleIdols.map((idol) => getIdolDisplayName(idol, preferChineseName))}
        onClose={() => setActressLookupOpen(false)}
        onFilled={(updated) => {
          if (updated) useStore.getState().patchJavItem(updated)
        }}
      />
    </>
  )
}
