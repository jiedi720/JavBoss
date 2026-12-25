import UncensoredBadge from '@/features/jav/components/UncensoredBadge'
import { useEffect, useRef, useState } from 'react'
import Tooltip from '@/shared/ui/Tooltip'
import CropRoundedIcon from '@mui/icons-material/CropRounded'
import JavCoverCropModal from '@/features/jav/components/JavCoverCropModal'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import JavRescrapeModal from '@/features/jav/components/JavRescrapeModal'
import useJavItemActions from '@/features/jav/hooks/useJavItemActions'
import { JavCoverImage, IdolTagList, JavTagList } from '@/features/jav/components/JavCardTags'
import { useStore } from '@/store'
import { zh } from '@/utils/i18n'
import { handleGlassPointerLeave, handleGlassPointerMove } from '@/utils/glassPointer'
import { formatBytes } from '@/utils/display'
import { saveUrlLocally } from '@/features/jav/localDownload'
import { Rating, Popper, IconButton, Menu, MenuItem } from '@mui/material'
import FavoriteRoundedIcon from '@mui/icons-material/FavoriteRounded'
import FavoriteBorderRoundedIcon from '@mui/icons-material/FavoriteBorderRounded'
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded'
import CheckBoxRoundedIcon from '@mui/icons-material/CheckBoxRounded'
import CheckBoxOutlineBlankRoundedIcon from '@mui/icons-material/CheckBoxOutlineBlankRounded'
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined'
import LinkRoundedIcon from '@mui/icons-material/LinkRounded'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import SearchIcon from '@mui/icons-material/Search'
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined'
import { ReleaseIcon, DurationIcon } from '@/features/jav/components/JavMetadataIcons'
import VideocamOutlinedIcon from '@mui/icons-material/VideocamOutlined'
import VideoLibraryOutlinedIcon from '@mui/icons-material/VideoLibraryOutlined'
import SmartDisplayOutlinedIcon from '@mui/icons-material/SmartDisplayOutlined'
import CollectionsBookmarkOutlinedIcon from '@mui/icons-material/CollectionsBookmarkOutlined'
import { StudioCard } from '@/features/jav/components/JavStudioView'
import { SeriesCard } from '@/features/jav/components/JavSeriesView'
import { IdolCard } from '@/features/jav/components/JavIdolGrid'
import { MovieEdit } from '@mui/icons-material'
import { JavItemEditors } from '@/features/jav/components/JavItemEditors'
import WatchTimeIcons from '@/features/playback/components/WatchTimeIcons'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'

async function copyCodeToClipboard(value) {
  if (!value) return false
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // HTTP 局域网访问时 clipboard API 可能被拒，走 textarea 降级。
    }
  }
  const input = document.createElement('textarea')
  input.value = value
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.opacity = '0'
  document.body.appendChild(input)
  input.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }
  input.remove()
  return copied
}

export default function JavCard(props) {
  const { portrait = false, highSaturationTags = true } = props
  const [coverCropEditorOpen, setCoverCropEditorOpen] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)
  const codeCopyTimer = useRef(null)
  useEffect(
    () => () => {
      if (codeCopyTimer.current) window.clearTimeout(codeCopyTimer.current)
    },
    []
  )
  const [rescrapeOpen, setRescrapeOpen] = useState(false)
  const [externalLinksOpen, setExternalLinksOpen] = useState(false)
  const externalLinksCloseTimer = useRef(null)
  const openExternalLinks = () => {
    if (externalLinksCloseTimer.current) {
      window.clearTimeout(externalLinksCloseTimer.current)
      externalLinksCloseTimer.current = null
    }
    setExternalLinksOpen(true)
  }
  // 收得慢一点：鼠标在两颗站点按钮之间挪动时不至于整排闪没
  const closeExternalLinks = () => {
    if (externalLinksCloseTimer.current) window.clearTimeout(externalLinksCloseTimer.current)
    externalLinksCloseTimer.current = window.setTimeout(() => {
      setExternalLinksOpen(false)
      externalLinksCloseTimer.current = null
    }, 260)
  }
  useEffect(
    () => () => {
      if (externalLinksCloseTimer.current) window.clearTimeout(externalLinksCloseTimer.current)
    },
    []
  )
  const coverButtonSizeClassName = portrait ? 'h-7 w-7' : 'h-8 w-8'
  const coverSmallButtonSizeClassName = portrait ? 'h-6 w-6' : 'h-7 w-7'
  const favoriteRatingIconSize = portrait ? 18 : 21
  const model = useJavItemActions({
    ...props,
    showFullFavoriteRating: portrait ? false : props.showFullFavoriteRating,
  })
  // v2.1.7 合并时解构里丢了这个动作，卡片「管理」菜单要用。
  const handleOpenVideoManager = model.handleOpenVideoManager || props.handleOpenVideoManager
  // 封面来源角标：网盘模式目录（cloud_scan_mode）橙色虚线，/G/Cutted 紫色实线。
  const frameKind = (() => {
    const dirs = (Array.isArray(model.item?.videos) ? model.item.videos : [])
      .map((video) => video?.directory || video?.locations?.[0]?.directory)
      .filter((directory) => directory && directory.path)
    const isCutted = dirs.some((directory) =>
      /(?:^|\/)G\/Cutted(?:\/|$)/.test(String(directory.path).replace(/\\/g, '/'))
    )
    if (isCutted) return 'cutted'
    // 115 挂载目录同样带 cloud_scan_mode，必须先于光鸭判定，优先显示蓝色虚线。
    const isOpen115 = dirs.some((directory) =>
      /@remote\/open115(?:\/|:|$)/i.test(String(directory.path).replace(/\\/g, '/'))
    )
    if (isOpen115) return 'open115'
    return dirs.some((directory) => directory.cloud_scan_mode === true) ? 'cloud' : ''
  })()

  const {
    checked,
    cover,
    item,
    handleOpenDetail,
    code,
    handlePlay,
    canPlay,
    setFavoriteRatingEditing,
    setFavoriteRatingPreview,
    favoriteRatingError,
    favoriteRatingPreview,
    hasFavoriteRatingTooltipValue,
    favoriteRatingTooltipValue,
    favoriteRatingSaving,
    favoriteRating,
    favoriteRatingWidth,
    handleFavoriteRatingChange,
    favoriteRatingEditing,
    onToggleSelect,

    selectionDisabled,
    externalLinks,
    handleExternalLinkClick,
    handleOpenCustomTags,
    favoriteCount,
    handleOpenJavFavorites,
    canOpen,
    handleOpenCoverPreview,
    handleOpenScreenshots,
    titleText,
    titleClampStyle,
    codeText,
    mainTitle,
    releaseText,
    durationText,
    studioText,
    buildStudioFilterHref,
    canFilterStudio,
    handleFilterLinkClick,
    onStudioClick,
    handleStudioHoverStart,
    scheduleHoverClose,
    hideStudio,
    hideSeries,
    seriesText,
    buildSeriesFilterHref,
    preferredSeries,
    canFilterSeries,
    onSeriesClick,
    handleSeriesHoverStart,

    previewStudio,
    studioHoverAnchorEl,
    clearHoverCloseTimer,
    onPrefixClick,
    onOpenStudioFavorites,
    onOpenSeriesFavorites,
    previewSeries,
    seriesHoverAnchorEl,
    hideIdols,

    idolTagMaxRows,
    preferChineseName,
    buildIdolFilterHref,
    onIdolClick,
    handleIdolHoverStart,
    previewIdol,
    idolHoverAnchorEl,
    onOpenFavorites,
    handleOpenIdolCoverEditor,
    handleOpenIdolEditor,
    handleOpenSeriesEditor,
    coverAspectPercent,
    showIdolWorkCount,
    hideTags,
    tags,
    tagMaxRows,
    buildTagFilterHref,
    onTagClick,
    handleOpenEditor,
  } = model

  const [downloadPct, setDownloadPct] = useState(null)
  const [downloadMenuEl, setDownloadMenuEl] = useState(null)
  const downloadVideos = Array.isArray(item?.videos) ? item.videos : []

  const startDownload = async (video) => {
    if (!video?.id) return
    const code = item?.code || item?.full_code || `jav-${video.id}`
    const extMatch = /\.(mp4|mkv|avi|wmv|ts|mov|m4v|flv|rmvb|iso)$/i.exec(
      video?.filename || video?.path || ''
    )
    const filename = video?.filename || `${code}${extMatch ? extMatch[0] : '.mp4'}`
    const url = `/videos/${video.id}/stream?download=1&filename=${encodeURIComponent(filename)}`
    setDownloadPct(0)
    try {
      const where = await saveUrlLocally(url, filename, (pct) => {
        if (pct !== null) setDownloadPct(Math.round(pct * 100))
      })
      // 没有本地目录时浏览器会存进默认下载位置，这里只记一笔，不弹窗打断
      if (where === 'browser') {
        console.info('[javboss] download handed to browser default folder')
      }
    } catch (err) {
      window.alert(zh('下载失败：', 'Download failed: ') + (err?.message || String(err)))
    } finally {
      setDownloadPct(null)
    }
  }

  // 一部作品有多个文件时先让人选，避免不知道下的是哪一个
  const handleDownloadClick = (event) => {
    event?.stopPropagation()
    if (downloadVideos.length === 0) return
    if (downloadVideos.length === 1) {
      startDownload(downloadVideos[0])
      return
    }
    setDownloadMenuEl(event.currentTarget)
  }

  const formatDuration = (seconds) => {
    const total = Number(seconds) || 0
    if (total <= 0) return ''
    const h = Math.floor(total / 3600)
    const m = Math.round((total % 3600) / 60)
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`
  }

  // 「4K」胶囊只看文件真实分辨率（后端按 ffprobe 结果给的 is_4k）；
  // 以前是看有没有挂名为 4K 的标签，刮削源标错就会跟着错。
  const is4kWork = item?.is_4k === true
  const videoCount = Array.isArray(item?.videos) ? item.videos.length : 0
  // 体积：多部视频加起来（同一 video 只有一条记录，无需去重）
  const totalVideoBytes = Array.isArray(item?.videos)
    ? item.videos.reduce((sum, video) => sum + (Number(video?.size) || 0), 0)
    : 0
  const metadataTextClassName = portrait ? 'text-[11px] leading-4 tracking-tight' : 'text-xs'
  // 卡片上的时长一律用视频文件的真实时长；详情页仍用刮削出来的 duration_min。
  // 多文件取最长的那个（同一部作品通常是正片 + 花絮）。
  const realDurationSeconds = Array.isArray(item?.videos)
    ? item.videos.reduce((max, video) => Math.max(max, Number(video?.duration_sec) || 0), 0)
    : 0
  const realDurationText = formatDuration(realDurationSeconds)
  const fullDurationText =
    realDurationText || durationText || zh('时长未知', 'Unknown duration')
  const compactDurationText = realDurationText || (item?.duration_min ? `${item.duration_min} min` : '—')
  const showStudio = !hideStudio && Boolean(studioText)
  const showSeries = !hideSeries && Boolean(seriesText)
  const studioMetadata = showStudio ? (
    <span
      className={`flex min-w-0 items-center overflow-hidden ${portrait && showSeries ? 'max-w-[50%] flex-none' : 'flex-1'} ${portrait ? 'gap-0.5' : 'gap-1'}`}
    >
      <Tooltip title={zh('片商', 'Studio')} arrow>
        <span className="inline-flex shrink-0">
          <VideocamOutlinedIcon
            sx={{ fontSize: portrait ? 12 : 16 }}
            className="shrink-0 text-sky-600 dark:text-sky-300"
          />
        </span>
      </Tooltip>
      <a
        href={buildStudioFilterHref(item.studio)}
        title={studioText}
        className={`block min-w-0 truncate text-left ${
          canFilterStudio
            ? 'cursor-pointer hover:text-ui-primary-hover hover:underline dark:hover:text-blue-300'
            : ''
        }`}
        onClick={(event) =>
          handleFilterLinkClick(event, () => {
            if (canFilterStudio) onStudioClick(item.studio)
          })
        }
        onMouseEnter={(event) => handleStudioHoverStart(item.studio, event)}
        onMouseLeave={scheduleHoverClose}
      >
        {studioText}
      </a>
    </span>
  ) : null
  return (
    <>
      <div
        className={`jav-card card-glow relative flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm transition hover:shadow-lg dark:bg-ui-surface ${frameKind === 'cloud' ? 'jav-card-frame-cloud' : ''} ${frameKind === 'open115' ? 'jav-card-frame-open115' : ''} ${frameKind === 'cutted' ? 'jav-card-cutted-glass' : ''} ${checked ? 'border-sky-400 ring-2 ring-sky-200 dark:border-sky-400 dark:ring-sky-800' : ''}`}
        style={portrait ? { containerType: 'inline-size' } : undefined}
      >
        <div
          className={`card-hover-scope group relative shrink-0 overflow-hidden bg-white dark:bg-ui-surface ${favoriteRatingEditing ? 'jav-card-rating-editing' : ''}`}
          style={{ aspectRatio: portrait ? `100 / ${coverAspectPercent}` : '800 / 538' }}
        >
          {cover ? (
            <JavCoverImage
              src={cover}
              alt={item?.full_code || item?.code || zh('JAV 封面', 'JAV cover')}
              portrait={portrait}
              cropPosition={item?.cover_crop_position}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-lg font-semibold text-gray-600 dark:from-ui-muted dark:to-ui-hover dark:text-ui-secondary">
              {item?.full_code || item?.code || zh('未知番号', 'Unknown code')}
            </div>
          )}
          {is4kWork ? (
            <span
              className={`pointer-events-none absolute bottom-2 left-2 z-[3] rounded-md bg-purple-600/80 px-3 py-1 font-bold leading-none tracking-wider text-white shadow-lg shadow-black/40 ${
                portrait ? 'text-[13px]' : 'text-[15px]'
              }`}
              title={zh('4K 作品', '4K title')}
            >
              4K
            </span>
          ) : null}
          <button
            type="button"
            className="jav-card-cover-action card-modal-trigger absolute inset-0 z-[1] cursor-pointer"
            onClick={handleOpenDetail}
            aria-label={zh(`查看 ${code || 'JAV'} 详情`, `View ${code || 'JAV'} details`)}
          />
          <div className="jav-card-cover-action card-hover-focus-visible pointer-events-none absolute inset-0 z-[2] flex items-center justify-center bg-black/0 text-white opacity-0 transition-opacity group-hover:opacity-100">
            <button
              onClick={handlePlay}
              disabled={!canPlay}
              className={`card-modal-trigger pointer-events-auto rounded-full ${portrait ? 'p-2.5' : 'p-3'} ${
                canPlay ? 'bg-black/60 hover:bg-black/80' : 'cursor-not-allowed bg-black/30'
              }`}
              aria-label={zh('播放', 'Play')}
              title={zh('播放', 'Play')}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                className={portrait ? 'h-9 w-9' : 'h-10 w-10'}
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          </div>
          <div
            className="absolute left-2 top-2 z-10 flex items-center gap-1"
            onMouseLeave={() => {
              setFavoriteRatingEditing(false)
              setFavoriteRatingPreview(null)
            }}
            onBlur={(event) => {
              if (event.currentTarget.contains(event.relatedTarget)) return
              setFavoriteRatingEditing(false)
              setFavoriteRatingPreview(null)
            }}
          >
            <Tooltip
              title={
                favoriteRatingError ||
                (favoriteRatingPreview === 0
                  ? zh('清空喜爱度', 'Clear favorite rating')
                  : hasFavoriteRatingTooltipValue
                    ? zh(
                        `喜爱度：${favoriteRatingTooltipValue.toFixed(1)} 分`,
                        `Favorite rating: ${favoriteRatingTooltipValue.toFixed(1)}`
                      )
                    : zh('设置喜爱度评分', 'Set favorite rating'))
              }
              placement="top"
              arrow
            >
              <span
                role="group"
                aria-label={zh('喜爱度评分', 'Favorite rating')}
                className={`flex items-center rounded-full bg-black/70 py-0.5 shadow-lg shadow-black/50 transition-opacity ${portrait ? 'px-1' : 'px-1.5'} ${
                  favoriteRatingSaving
                    ? 'opacity-60'
                    : favoriteRating > 0 || props.alwaysExpandFavoriteRating
                      ? 'opacity-100'
                      : 'card-hover-focus-visible opacity-0 group-hover:opacity-100'
                }`}
              >
                <span
                  className="flex overflow-hidden transition-[width] duration-150"
                  style={{ width: favoriteRatingWidth * (favoriteRatingIconSize / 21) }}
                >
                  <Rating
                    name={`jav-favorite-rating-${item?.id || code || 'unknown'}`}
                    value={favoriteRating}
                    precision={0.5}
                    size="small"
                    icon={<FavoriteRoundedIcon fontSize="inherit" />}
                    emptyIcon={<FavoriteBorderRoundedIcon fontSize="inherit" />}
                    disabled={favoriteRatingSaving || !item?.id}
                    onChange={handleFavoriteRatingChange}
                    onClick={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    onMouseEnter={() => setFavoriteRatingEditing(true)}
                    onFocus={() => setFavoriteRatingEditing(true)}
                    onChangeActive={(_, value) =>
                      setFavoriteRatingPreview(value >= 0.5 ? value : null)
                    }
                    sx={{
                      flexShrink: 0,
                      color: '#fbbf24',
                      fontSize: favoriteRatingIconSize,
                      '& .MuiRating-iconEmpty': {
                        color: 'rgba(255,255,255,0.85)',
                      },
                    }}
                  />
                </span>
                {favoriteRatingEditing && favoriteRating > 0 ? (
                  <button
                    type="button"
                    className={`ml-1 flex shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/20 ${portrait ? 'h-4 w-4' : 'h-5 w-5'}`}
                    disabled={favoriteRatingSaving || !item?.id}
                    aria-label={zh('清除喜爱度评分', 'Clear favorite rating')}
                    onMouseEnter={() => setFavoriteRatingPreview(0)}
                    onMouseLeave={() => setFavoriteRatingPreview(null)}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => handleFavoriteRatingChange(event, 0)}
                  >
                    <RemoveCircleOutlineRoundedIcon sx={{ fontSize: portrait ? 12 : 15 }} />
                  </button>
                ) : null}
                {favoriteRating > 0 && !favoriteRatingEditing ? (
                  <span
                    className={`ml-1 shrink-0 font-semibold tabular-nums leading-none text-white ${portrait ? 'text-[11px]' : 'text-xs'}`}
                  >
                    {favoriteRating.toFixed(1)}
                  </span>
                ) : null}
              </span>
            </Tooltip>
            {onToggleSelect && Number(item?.id) > 0 ? (
              <Tooltip
                title={checked ? zh('取消选择', 'Deselect') : zh('选择', 'Select')}
                placement="top"
                arrow
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={zh(`选择 ${code || item.title}`, `Select ${code || item.title}`)}
                  disabled={selectionDisabled}
                  onKeyDown={(event) => {
                    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation()
                  }}
                  onClick={(event) => {
                    event.stopPropagation()
                    onToggleSelect(item)
                  }}
                  className={`jav-card-cover-action card-hover-focus-visible flex ${coverSmallButtonSizeClassName} shrink-0 items-center justify-center rounded-full bg-black/65 shadow-lg shadow-black/40 transition hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-60 [@media(hover:none)]:opacity-100 ${
                    checked
                      ? 'text-sky-300 opacity-100'
                      : 'text-white opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {checked ? (
                    <CheckBoxRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
                  ) : (
                    <CheckBoxOutlineBlankRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
                  )}
                </button>
              </Tooltip>
            ) : null}
          </div>
          {externalLinks.length > 0 ? (
            <div
              className={`jav-card-cover-action card-hover-focus-visible group/external-links absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-1rem)] items-center transition-opacity ${
                externalLinksOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
              onMouseEnter={openExternalLinks}
              onMouseLeave={closeExternalLinks}
            >
              {portrait ? (
                <button
                  type="button"
                  aria-label={zh('外部链接', 'External links')}
                  className={`flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/70 text-white shadow-lg shadow-black/60 transition hover:bg-black/85`}
                >
                  <LinkRoundedIcon sx={{ fontSize: 16 }} />
                </button>
              ) : null}
              <div
                onMouseEnter={portrait ? openExternalLinks : undefined}
                onMouseLeave={portrait ? closeExternalLinks : undefined}
                className={
                  portrait
                    ? `absolute bottom-full left-0 mb-1 flex max-w-full flex-col items-start gap-1 rounded bg-transparent p-1 pb-2 transition-opacity ${
                        externalLinksOpen ? 'visible opacity-100' : 'pointer-events-none invisible opacity-0'
                      }`
                    : 'flex min-w-0 max-w-full flex-col items-start gap-1.5'
                }
              >
                {(() => {
                  // 行数/每行个数/顺序都由设置里的「外链显示布局」决定。
                  const layout = externalLinks.layout || {}
                  const cols = Math.max(1, Math.min(12, Number(layout.cols) || 6))
                  const maxRows = Math.max(0, Number(layout.rows) || 0)
                  const visible =
                    maxRows > 0 ? externalLinks.slice(0, cols * maxRows) : externalLinks
                  const out = []
                  for (let i = 0; i < visible.length; i += cols) {
                    out.push(visible.slice(i, i + cols))
                  }
                  return out
                })()
                  .map((row, rowIndex) => (
                    <div
                      key={`link-row-${rowIndex}`}
                      className="flex max-w-full items-center gap-1.5"
                    >
                      {row.map((site) => {
                        if (site.hole) {
                          return (
                            <span
                              key={site.key}
                              aria-hidden="true"
                              className={`${coverSmallButtonSizeClassName} shrink-0`}
                            />
                          )
                        }
                        return (
                        <Tooltip
                          key={site.key}
                          title={zh(`在 ${site.name} 中打开`, `Open in ${site.name}`)}
                          placement="top"
                          arrow
                        >
                          <a
                            href={site.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex ${coverSmallButtonSizeClassName} shrink-0 items-center justify-center rounded-full bg-black/70 shadow-lg shadow-black/60 transition hover:bg-black/85`}
                            aria-label={zh(`在 ${site.name} 中打开`, `Open in ${site.name}`)}
                            onClick={(event) => handleExternalLinkClick(event, site)}
                          >
                            <img
                              src={site.icon}
                              alt={site.name}
                              className={`${portrait ? (site.key === 'javmenu' ? 'h-4 w-4' : 'h-3.5 w-3.5') : site.key === 'javmenu' ? 'h-5 w-5' : 'h-4 w-4'} ${site.loading ? 'animate-pulse' : ''}`}
                              loading="lazy"
                            />
                          </a>
                        </Tooltip>
                        )
                      })}
                    </div>
                  ))}
              </div>
            </div>
          ) : null}
          <Tooltip title={zh('编辑 JAV', 'Edit JAV')}>
            <button
              type="button"
              className={`jav-card-cover-action card-modal-trigger card-hover-focus-visible absolute top-2 z-10 flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-lg shadow-black/40 transition hover:bg-black/80 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${portrait ? 'jav-card-portrait-cover-action jav-card-cover-edit right-[4.5rem]' : 'right-[5.5rem]'}`}
              aria-label={zh('编辑 JAV', 'Edit JAV')}
              onClick={handleOpenEditor}
            >
              <MovieEdit sx={{ fontSize: portrait ? 16 : 18 }} />
            </button>
          </Tooltip>
          <Menu
            anchorEl={downloadMenuEl}
            open={Boolean(downloadMenuEl)}
            onClose={() => setDownloadMenuEl(null)}
            disableScrollLock
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            {downloadVideos.map((video, index) => (
              <MenuItem
                key={video.id || index}
                onClick={() => {
                  setDownloadMenuEl(null)
                  startDownload(video)
                }}
                sx={{ fontSize: '0.8rem', display: 'block' }}
              >
                <div className="max-w-[320px] truncate">
                  {video.filename || item?.code || `file-${index + 1}`}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-ui-faint">
                  {[formatBytes(video.size), formatDuration(video.duration_sec)]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </MenuItem>
            ))}
          </Menu>
          <button
            type="button"
            className={`jav-card-cover-action card-modal-trigger card-hover-focus-visible absolute top-2 z-10 flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/65 text-white opacity-0 shadow-lg shadow-black/40 transition hover:bg-black/80 group-hover:opacity-100 ${portrait ? 'jav-card-portrait-cover-action jav-card-cover-tags right-10' : 'right-12'}`}
            title={zh('编辑自定义标签', 'Edit custom tags')}
            aria-label={zh('编辑自定义标签', 'Edit custom tags')}
            onClick={handleOpenCustomTags}
          >
            <LocalOfferOutlinedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
          </button>
          <button
            type="button"
            className={`jav-card-cover-action card-modal-trigger card-hover-focus-visible absolute right-2 top-2 z-10 flex ${portrait ? 'jav-card-portrait-cover-action' : ''} ${coverButtonSizeClassName} items-center justify-center rounded-full shadow-lg shadow-black/40 transition ${
              favoriteCount > 0
                ? 'bg-amber-400 text-amber-950 hover:bg-amber-300'
                : 'bg-black/65 text-white opacity-0 hover:bg-black/80 group-hover:opacity-100'
            }`}
            title={zh('加入作品收藏夹', 'Add to JAV favorite groups')}
            aria-label={zh('加入作品收藏夹', 'Add to JAV favorite groups')}
            onClick={handleOpenJavFavorites}
          >
            {favoriteCount > 0 ? (
              <StarRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
            ) : (
              <StarBorderRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
            )}
          </button>
          <div
            className={`jav-card-cover-action card-hover-focus-visible absolute right-2 top-11 z-10 flex flex-col items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${portrait ? 'jav-card-portrait-cover-action' : ''}`}
          >
            <Tooltip title={zh('视频管理', 'Manage videos')} placement="left">
              <button
                type="button"
                disabled={videoCount === 0}
                aria-label={zh('视频管理', 'Manage videos')}
                onClick={(event) => handleOpenVideoManager(event)}
                className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/65 text-white shadow-lg shadow-black/40 transition hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <VideocamOutlinedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
              </button>
            </Tooltip>
            <Tooltip title={zh('重新刮削', 'Rescrape')} placement="left">
              <button
                type="button"
                aria-label={zh('重新刮削', 'Rescrape')}
                onClick={(event) => {
                  event.stopPropagation()
                  setRescrapeOpen(true)
                }}
                className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/65 text-white shadow-lg shadow-black/40 transition hover:bg-black/80`}
              >
                <RefreshRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
              </button>
            </Tooltip>
          </div>
          <div
            className={`jav-card-cover-action card-hover-focus-visible absolute top-11 z-10 flex opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${portrait ? 'jav-card-portrait-cover-action right-10' : 'right-12'}`}
          >
            <Tooltip
              placement="left"
              title={
                downloadPct === null
                  ? zh('下载到本地', 'Save to this computer')
                  : zh(`下载中 ${downloadPct}%`, `Downloading ${downloadPct}%`)
              }
            >
              <button
                type="button"
                disabled={videoCount === 0 || downloadPct !== null}
                aria-label={zh('下载到本地', 'Save to this computer')}
                onClick={(event) => {
                  event.stopPropagation()
                  if (downloadVideos.length <= 1) {
                    startDownload(downloadVideos[0])
                  } else {
                    setDownloadMenuEl(event.currentTarget)
                  }
                }}
                className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/65 text-white shadow-lg shadow-black/40 transition hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <DownloadRoundedIcon sx={{ fontSize: portrait ? 16 : 18 }} />
              </button>
            </Tooltip>
          </div>
          {cover || canOpen ? (
            <div
              className={`jav-card-cover-action card-hover-focus-visible absolute bottom-2 ${portrait ? (externalLinks.length > 0 ? 'right-12' : 'right-2') : totalVideoBytes > 0 ? 'right-16' : 'right-2'} z-10 flex items-center opacity-0 transition-opacity group-hover:opacity-100 ${portrait ? 'gap-1' : 'gap-2'}`}
            >
              {portrait && cover && item?.id ? (
                <button
                  type="button"
                  onClick={() => setCoverCropEditorOpen(true)}
                  title={zh('调整封面', 'Adjust cover')}
                  aria-label={zh('调整封面', 'Adjust cover')}
                  className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/70 text-white shadow-lg shadow-black/60 hover:bg-black/85`}
                >
                  <CropRoundedIcon sx={{ fontSize: 16 }} />
                </button>
              ) : null}
              {cover ? (
                <button
                  type="button"
                  onClick={handleOpenCoverPreview}
                  title={zh('查看封面', 'View cover')}
                  aria-label={zh('查看封面', 'View cover')}
                  className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full bg-black/70 text-white shadow-lg shadow-black/60 hover:bg-black/85`}
                >
                  <SearchIcon
                    className={`text-white ${portrait ? 'h-4 w-4' : 'h-5 w-5'}`}
                    fontSize="inherit"
                  />
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleOpenScreenshots}
                disabled={!canOpen}
                title={zh('查看截图', 'View screenshots')}
                aria-label={zh('查看截图', 'View screenshots')}
                className={`card-modal-trigger flex ${coverButtonSizeClassName} items-center justify-center rounded-full text-white shadow-lg shadow-black/60 ${
                  canOpen ? 'bg-black/70 hover:bg-black/85' : 'cursor-not-allowed bg-black/30'
                }`}
              >
                <PhotoLibraryOutlinedIcon
                  className={`text-white ${portrait ? 'h-4 w-4' : 'h-5 w-5'}`}
                  fontSize="inherit"
                />
              </button>
            </div>
          ) : null}
          {totalVideoBytes > 0 ? (
            <span
              className="absolute bottom-0 right-0 z-10 rounded-tl bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white"
              title={zh('视频总体积', 'Total video size')}
            >
              {formatBytes(totalVideoBytes)}
            </span>
          ) : null}
        </div>
        <div
          className={`flex flex-1 flex-col gap-2 py-3 ${portrait ? 'px-2' : 'px-3'} ${frameKind === 'cutted' ? 'jav-card-info-cutted' : ''}`}
          onMouseMove={frameKind === 'cutted' ? handleGlassPointerMove : undefined}
          onMouseLeave={frameKind === 'cutted' ? handleGlassPointerLeave : undefined}
        >
          {frameKind === 'cutted' ? (
            <>
              <span className="glass-aurora" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="glass-ring" aria-hidden="true" />
              <span className="glass-spec" aria-hidden="true" />
            </>
          ) : null}
          <div
            className={`leading-tight ${portrait ? 'text-[13px]' : 'text-sm'}`}
            title={titleText}
            style={titleClampStyle}
          >
            {codeText || item?.is_uncensored === true || videoCount > 1 ? (
              <>
                <span className="inline-flex items-center gap-1 align-baseline">
                  {codeText ? (
                    <span className="group/code inline-flex items-center">
                      <span className="font-semibold text-gray-800 [text-box:trim-both_cap_alphabetic] dark:text-ui-text">
                        {codeText}
                      </span>
                      <button
                        type="button"
                        title={codeCopied ? zh('已复制', 'Copied') : zh('复制番号', 'Copy code')}
                        aria-label={codeCopied ? zh('已复制番号', 'Code copied') : zh(`复制番号 ${codeText}`, `Copy code ${codeText}`)}
                        onMouseDown={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                        }}
                        onClick={async (event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          const ok = await copyCodeToClipboard(codeText)
                          if (!ok) return
                          setCodeCopied(true)
                          if (codeCopyTimer.current) window.clearTimeout(codeCopyTimer.current)
                          codeCopyTimer.current = window.setTimeout(() => setCodeCopied(false), 1600)
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        className={`inline-flex h-4 shrink-0 items-center justify-center overflow-hidden rounded p-0 transition-all duration-200 ease-out hover:text-blue-600 dark:hover:text-blue-300 ${
                          codeCopied
                            ? 'pointer-events-auto ml-0.5 w-4 text-emerald-600 opacity-100 dark:text-emerald-400'
                            : 'pointer-events-none ml-0 w-0 opacity-0 group-hover/code:pointer-events-auto group-hover/code:ml-0.5 group-hover/code:w-4 group-hover/code:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-0.5 focus-visible:w-4 focus-visible:opacity-100'
                        }`}
                      >
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                          {codeCopied ? (
                            <CheckRoundedIcon sx={{ fontSize: 13 }} />
                          ) : (
                            <ContentCopyRoundedIcon sx={{ fontSize: 12 }} />
                          )}
                        </span>
                      </button>
                    </span>
                  ) : null}
                  {item?.is_uncensored === true ? <UncensoredBadge portrait={portrait} /> : null}
                  {videoCount > 1 ? (
                    <span
                      role="img"
                      aria-label={zh(`${videoCount} 个视频`, `${videoCount} videos`)}
                      title={zh(`${videoCount} 个视频`, `${videoCount} videos`)}
                      className="inline-flex items-center gap-0.5 whitespace-nowrap rounded bg-slate-700 px-1 py-0.5 text-[10px] font-medium leading-none text-white"
                    >
                      <SmartDisplayOutlinedIcon sx={{ fontSize: 12 }} />
                      <span aria-hidden="true" className="[text-box:trim-both_cap_alphabetic]">
                        {videoCount}
                      </span>
                    </span>
                  ) : null}
                </span>{' '}
              </>
            ) : null}
            <span className="font-medium text-gray-800 dark:text-ui-text">{mainTitle}</span>
          </div>
          <div
            className={`flex min-w-0 items-center text-gray-600 dark:text-ui-secondary ${metadataTextClassName} ${portrait ? 'jav-card-portrait-timing -my-0.5' : 'gap-2'}`}
          >
            <div
              className={`flex min-w-0 flex-1 items-center ${portrait ? 'flex-wrap gap-x-1.5' : 'gap-x-3 overflow-hidden'}`}
            >
              <span
                className={`inline-flex shrink-0 items-center ${portrait ? 'gap-px' : 'gap-1'}`}
              >
                <Tooltip title={zh('发行日期', 'Release date')} arrow>
                  <span className="inline-flex">
                    <ReleaseIcon compact={portrait} />
                  </span>
                </Tooltip>
                <span>{releaseText}</span>
              </span>
              <span
                className={`inline-flex shrink-0 items-center ${portrait ? 'gap-px' : 'gap-1'}`}
              >
                <Tooltip title={zh('时长', 'Duration')} arrow>
                  <span className="inline-flex">
                    <DurationIcon compact={portrait} />
                  </span>
                </Tooltip>
                <span title={fullDurationText}>
                  {portrait ? compactDurationText : fullDurationText}
                </span>
              </span>
              {!portrait ? studioMetadata : null}
            </div>
            <WatchTimeIcons
              watchedMs={item?.watched_ms}
              entityType="javs"
              entityId={item?.id}
              compact={portrait}
            />
          </div>
          {(portrait && showStudio) || showSeries ? (
            <div
              className={`flex min-w-0 items-center text-gray-600 dark:text-ui-secondary ${metadataTextClassName} ${portrait ? '-my-0.5 gap-2' : 'gap-3'}`}
            >
              {portrait ? studioMetadata : null}
              {showSeries ? (
                <div
                  className={`flex min-w-0 items-center ${portrait ? 'flex-1 gap-0.5' : 'gap-1'}`}
                >
                  <Tooltip title={zh('系列', 'Series')} arrow>
                    <span className="inline-flex shrink-0">
                      <CollectionsBookmarkOutlinedIcon
                        sx={{ fontSize: portrait ? 12 : 14 }}
                        className="shrink-0 text-emerald-600 dark:text-emerald-300"
                      />
                    </span>
                  </Tooltip>
                  <a
                    href={buildSeriesFilterHref(preferredSeries)}
                    title={seriesText}
                    className={`min-w-0 text-left ${portrait ? 'truncate leading-4' : 'whitespace-normal break-words leading-snug'} ${
                      canFilterSeries
                        ? 'cursor-pointer hover:text-ui-primary-hover hover:underline dark:hover:text-blue-300'
                        : ''
                    }`}
                    onClick={(event) =>
                      handleFilterLinkClick(event, () => {
                        if (canFilterSeries) onSeriesClick(preferredSeries)
                      })
                    }
                    onMouseEnter={(event) => handleSeriesHoverStart(preferredSeries, event)}
                    onMouseLeave={scheduleHoverClose}
                  >
                    {seriesText}
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
          <Popper
            open={Boolean(previewStudio && studioHoverAnchorEl)}
            anchorEl={studioHoverAnchorEl}
            placement="right-start"
            className="z-[1500]"
            modifiers={[
              {
                name: 'offset',
                options: {
                  offset: [10, 0],
                },
              },
            ]}
          >
            <div
              className="w-[320px]"
              onMouseEnter={clearHoverCloseTimer}
              onMouseLeave={scheduleHoverClose}
            >
              {previewStudio ? (
                <StudioCard
                  item={previewStudio}
                  href={buildStudioFilterHref(previewStudio)}
                  onSelectStudio={(studio) => onStudioClick?.(studio)}
                  onSelectSeries={(series) => onSeriesClick?.(series)}
                  onSelectPrefix={(prefix) => onPrefixClick?.(prefix)}
                  onOpenFavorites={onOpenStudioFavorites}
                  buildSeriesUrl={buildSeriesFilterHref}
                  onOpenSeriesFavorites={onOpenSeriesFavorites}
                />
              ) : null}
            </div>
          </Popper>
          <Popper
            open={Boolean(previewSeries && seriesHoverAnchorEl)}
            anchorEl={seriesHoverAnchorEl}
            placement="right-start"
            className="z-[1500]"
            modifiers={[
              {
                name: 'offset',
                options: {
                  offset: [10, 0],
                },
              },
            ]}
          >
            <div
              className="w-[260px]"
              onMouseEnter={clearHoverCloseTimer}
              onMouseLeave={scheduleHoverClose}
            >
              {previewSeries ? (
                <SeriesCard
                  item={previewSeries}
                  onOpenEditor={handleOpenSeriesEditor}
                  href={buildSeriesFilterHref(previewSeries)}
                  onSelectSeries={(series) => onSeriesClick?.(series)}
                  onSelectStudio={(studio) => onStudioClick?.(studio)}
                  onOpenFavorites={onOpenSeriesFavorites}
                />
              ) : null}
            </div>
          </Popper>
          {!hideIdols && Array.isArray(item?.idols) && item.idols.length > 0 && (
            <>
              <IdolTagList
                compact={portrait}
                idols={item.idols}
                maxRows={idolTagMaxRows}
                preferChineseName={preferChineseName}
                buildIdolFilterHref={buildIdolFilterHref}
                onIdolClick={onIdolClick}
                onFilterLinkClick={handleFilterLinkClick}
                onIdolHoverStart={handleIdolHoverStart}
                onIdolHoverEnd={scheduleHoverClose}
              />
              <Popper
                open={Boolean(previewIdol && idolHoverAnchorEl)}
                anchorEl={idolHoverAnchorEl}
                placement="right-start"
                className="z-[1500]"
                modifiers={[
                  {
                    name: 'offset',
                    options: {
                      offset: [10, 0],
                    },
                  },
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
                      onSelectIdol={(idol) => onIdolClick?.(idol)}
                      onOpenFavorites={onOpenFavorites}
                      onOpenCoverEditor={handleOpenIdolCoverEditor}
                      onOpenEditor={handleOpenIdolEditor}
                      href={buildIdolFilterHref(previewIdol)}
                      coverAspectPercent={coverAspectPercent}
                      showWorkCount={showIdolWorkCount}
                      preferChineseName={preferChineseName}
                    />
                  ) : null}
                </div>
              </Popper>
            </>
          )}
          {!hideTags && tags.length > 0 && (
            <JavTagList
              highSaturation={highSaturationTags}
              compact={portrait}
              tags={tags}
              maxRows={tagMaxRows}
              buildTagFilterHref={buildTagFilterHref}
              onTagClick={onTagClick}
              onFilterLinkClick={handleFilterLinkClick}
            />
          )}
        </div>
      </div>
      <JavItemEditors {...model} />
      <JavRescrapeModal
        open={rescrapeOpen}
        item={item}
        onClose={() => setRescrapeOpen(false)}
        onApplied={(updated) => {
          if (updated?.id) useStore.getState().patchJavItem(updated)
        }}
      />
      {coverCropEditorOpen ? (
        <JavCoverCropModal item={item} src={cover} onClose={() => setCoverCropEditorOpen(false)} />
      ) : null}
    </>
  )
}
