import {
  preferChineseTitle,
  preferChineseSeries,
  getSeriesDisplayName,
} from '@/features/jav/titleTranslation'
import { useMemo, useState, useContext, useEffect, useRef } from 'react'
import { getIdolCardLayoutProps } from '@/features/jav/components/JavIdolGrid'
import { JavDetailNavigationContext } from '@/navigation/javDetailNavigation'
import { zh } from '@/utils/i18n'
import { getJavDisplayTitle } from '@/utils/jav'
import { normalizeJavTitleMaxRows } from '@/features/jav/presentation'
import { openJavDBWithAssist } from '@/utils/javdb'
import { buildExternalLinks } from '@/features/jav/externalLinks'
import { bumpJavOrgasm, setJavOrgasmAt } from '@/features/jav/api'
import { useStore } from '@/store'
import { getErrorMessage } from '@/utils/errors'
import { isUserJavTag } from '@/constants/jav'
import { useJavCardTagOrder } from '@/features/tags/javTagOrder'

export default function useJavItemActions({
  item,
  detailView,
  alwaysExpandFavoriteRating = false,
  checked = false,
  onToggleSelect,
  selectionDisabled = false,
  onPlay,
  buildJavUrl,
  onIdolClick,
  onOpenFavorites,
  onOpenJavFavorites,
  onOpenStudioFavorites,
  onOpenSeriesFavorites,
  onPrefixClick,
  onStudioClick,
  onSeriesClick,
  onTagClick,
  onOpenFile,
  openFileLabel,
  onOpenScreenshots,
  onOpenVideoManager,
  onManageVideoPlay,
  onManageVideoPlayAtTime,
  onManageVideoCoverChanged,
  onManageVideoOpenFile,
  onManageVideoRevealFile,
  onManageVideoOpenTagPicker,
  onManageVideoOpenScreenshots,
  onManageVideoOpenScrapeSettings,
  onManageVideoRename,
  onManageVideoDelete,
  onManageVideoTagClick,
  loadIdolPreview,
  loadStudioPreview,
  loadSeriesPreview,
  onIdolPreviewUpdated,
  onSeriesPreviewUpdated,
  onOpenCoverPreview,
  preferChineseName = false,
  titleMaxRows,
  idolTagMaxRows,
  tagMaxRows,
  hideStudio = false,
  hideSeries = false,
  hideIdols = false,
  hideTags = false,
  showFullFavoriteRating = false,
}) {
  const primaryVideo = useMemo(() => (item?.videos || [])[0], [item])
  const { coverAspectPercent } = useMemo(() => getIdolCardLayoutProps(), [])
  const code = item?.code?.trim()
  const [coverVersion, setCoverVersion] = useState(0)
  const [editorOpen, setEditorOpen] = useState(false)
  const [customTagEditorOpen, setCustomTagEditorOpen] = useState(false)
  const openJavDetail = useContext(JavDetailNavigationContext)
  const coverBase = code ? `/jav/${encodeURIComponent(code)}/cover` : null
  const cover = coverBase ? `${coverBase}${coverVersion ? `?v=${coverVersion}` : ''}` : null

  const release =
    item?.release_unix && Number.isFinite(item.release_unix)
      ? new Date(item.release_unix * 1000)
      : null
  const releaseText = release ? release.toISOString().slice(0, 10) : zh('未知', 'Unknown')
  const durationText = item?.duration_min ? `${item.duration_min} min` : ''
  const studioText = String(item?.studio?.name || '').trim()
  const canFilterStudio = studioText && typeof onStudioClick === 'function'
  const preferredSeries = item?.series
  const codeText = code
  const externalLinkConfig = useStore((state) => state.config?.jav_external_links)
  const translateTitle = useStore((state) => preferChineseTitle(state.config))
  const translateSeries = useStore((state) => preferChineseSeries(state.config))
  const seriesText = getSeriesDisplayName(preferredSeries, translateSeries)
  const canFilterSeries = seriesText && typeof onSeriesClick === 'function'
  const mainTitle = getJavDisplayTitle(item, translateTitle)
  const titleText = [codeText, mainTitle].filter(Boolean).join(' ')
  const normalizedTitleMaxRows = normalizeJavTitleMaxRows(titleMaxRows)
  const titleClampStyle =
    normalizedTitleMaxRows > 0
      ? {
          display: '-webkit-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: normalizedTitleMaxRows,
          overflow: 'hidden',
        }
      : undefined
  const videos = item?.videos || []
  const openableVideos = videos.filter((video) =>
    Boolean(video?.path && (video?.directory?.path || video?.directory_path))
  )
  const canOpen = openableVideos.length > 0
  const encodedCode = code ? encodeURIComponent(code) : ''
  const njavtvURL = code
    ? `https://njavtv.com/ja/${encodeURIComponent(String(code).trim().toLowerCase())}`
    : ''
  const javdbSearchURL = encodedCode ? `https://javdb.com/search?q=${encodedCode}&f=all` : ''
  // DMM's DVD cid is lowercase label plus the number, but some makers register a
  // leading digit (STARS-061 -> 1stars061). The backend resolves the right cid
  // once and caches it, so the button goes through a redirect instead of guessing.
  const dmmURL = encodedCode ? `/jav/dmm-redirect?code=${encodedCode}` : ''
  // MGS動画 addresses a product by the printed code (ABP-466), while its amateur
  // labels glue the maker number in front (259LUXU-1903). The backend probes the
  // product page once and caches it, then falls back to site search for works the
  // shop does not sell.
  const mgstageURL = encodedCode ? `/jav/mgstage-redirect?code=${encodedCode}` : ''
  const favoriteCount = Number(item?.favorite_count) || 0
  const itemFavoriteRating = Number(item?.favorite_rating) || 0
  const [favoriteRating, setFavoriteRating] = useState(itemFavoriteRating)
  const [favoriteRatingSaving, setFavoriteRatingSaving] = useState(false)
  const [favoriteRatingError, setFavoriteRatingError] = useState('')
  const [favoriteRatingEditing, setFavoriteRatingEditing] = useState(false)
  const [favoriteRatingPreview, setFavoriteRatingPreview] = useState(null)
  const favoriteRatingTooltipValue = favoriteRatingPreview ?? favoriteRating
  const hasFavoriteRatingTooltipValue = favoriteRatingPreview !== null || favoriteRating > 0
  const favoriteRatingDisplayCount = showFullFavoriteRating
    ? Math.ceil(favoriteRating)
    : favoriteRating > 0
      ? 1
      : 0
  const favoriteRatingWidth = alwaysExpandFavoriteRating
    ? 5 * 21
    : !favoriteRatingEditing
      ? Math.max(favoriteRatingDisplayCount, 1) * 21
      : 5 * 21

  useEffect(() => {
    setFavoriteRating(itemFavoriteRating)
  }, [item?.id, itemFavoriteRating])

  const handleExternalLinkClick = (event, site) => {
    if (site.onClick) {
      site.onClick(event)
      return
    }
    event.stopPropagation()
  }

  const handleOpenJavDB = (event) => {
    event.preventDefault()
    event.stopPropagation()
    openJavDBWithAssist(javdbSearchURL, { target: 'movie', code })
  }

  // 外链按「设置 → 显示 → JAV → 外链跳转」里的配置生成：
  // 站点顺序、隐藏、自定义站点、镜像地址都由那份配置决定。
  const builtLinks = buildExternalLinks(externalLinkConfig, item)
  const externalLinks = builtLinks.map((site) => {
    if (site.hole) return site
    return {
    ...site,
    key: site.builtin || site.id,
    onClick:
      site.builtin === 'javdb'
        ? (event) => {
            if (
              event.button !== 0 ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return
            event.preventDefault()
            event.stopPropagation()
            openJavDBWithAssist(site.href, { target: 'movie', code })
          }
        : undefined,
  }
  })
  externalLinks.layout = builtLinks.layout

  const handleOpenFile = (event) => {
    event.stopPropagation()
    if (!canOpen) return
    onOpenFile?.(openableVideos[0] || primaryVideo, item)
  }

  const handleOpenScreenshots = (event) => {
    event.stopPropagation()
    if (!canOpen) return
    onOpenScreenshots?.(openableVideos[0] || primaryVideo, item)
  }

  const handleOpenVideoManager = (event) => {
    event.stopPropagation()
    onOpenVideoManager?.(item)
  }

  const handleOpenCoverPreview = (event) => {
    event.stopPropagation()
    if (!cover) return
    onOpenCoverPreview?.({ src: cover, alt: titleText })
  }

  const handleOpenDetail = () => {
    clearHoverPreview()
    openJavDetail?.(item)
  }

  const handleOpenEditor = (event) => {
    event.stopPropagation()
    setEditorOpen(true)
  }

  const handleOpenJavFavorites = (event) => {
    event.preventDefault()
    event.stopPropagation()
    onOpenJavFavorites?.(item)
  }

  const handleOpenCustomTags = (event) => {
    event.preventDefault()
    event.stopPropagation()
    setCustomTagEditorOpen(true)
  }

  const handleFavoriteRatingChange = async (event, value) => {
    event?.stopPropagation()
    const javID = Number(item?.id)
    const numericValue = value == null ? 0 : Number(value)
    const nextRating = Math.round(numericValue * 2) / 2
    if (
      favoriteRatingSaving ||
      !Number.isFinite(javID) ||
      javID <= 0 ||
      !Number.isFinite(nextRating) ||
      nextRating < 0 ||
      nextRating > 5
    ) {
      return
    }

    const previousRating = favoriteRating
    setFavoriteRating(nextRating)
    setFavoriteRatingSaving(true)
    setFavoriteRatingError('')
    try {
      // 用 saveJavItem 保存：列表缓存要按当前筛选重新对齐，直接 PUT 会留下过期的卡
      const updated = await useStore.getState().saveJavItem(javID, { favorite_rating: nextRating })
      detailView?.onItemUpdated?.(updated)
      const savedRating = Number(updated?.favorite_rating) || nextRating
      setFavoriteRating(savedRating)
      useStore.getState().patchJavItem(updated)
    } catch (error) {
      const message = getErrorMessage(error)
      setFavoriteRating(previousRating)
      setFavoriteRatingError(message)
      useStore.getState().setJavError(message)
    } finally {
      setFavoriteRatingSaving(false)
    }
  }

  // 高潮次数：后端 PATCH 只回 {count,last_at}，所以本地先加、成功后把权威值
  // 合回 item，并用 patchJavItem 写回列表缓存，否则刷新/翻页会退回旧数字。
  const itemOrgasmCount = Math.max(0, Math.floor(Number(item?.orgasm_count) || 0))
  const itemOrgasmAt = Math.max(0, Math.floor(Number(item?.orgasm_at) || 0))
  const [orgasmCount, setOrgasmCount] = useState(itemOrgasmCount)
  const [orgasmAt, setOrgasmAt] = useState(itemOrgasmAt)
  const [orgasmSaving, setOrgasmSaving] = useState(false)
  const [orgasmError, setOrgasmError] = useState('')

  useEffect(() => {
    setOrgasmCount(itemOrgasmCount)
    setOrgasmAt(itemOrgasmAt)
  }, [item?.id, itemOrgasmCount, itemOrgasmAt])

  const handleOrgasmBump = async (delta) => {
    const javID = Number(item?.id)
    const step = Number(delta)
    if (orgasmSaving || !Number.isFinite(javID) || javID <= 0 || !Number.isFinite(step) || step === 0) {
      return
    }
    // 次数不能低于 0：撤销到 0 之后按钮就禁用了，这里只是兜底。
    const optimistic = Math.max(0, orgasmCount + step)
    if (optimistic === orgasmCount) return
    const previousCount = orgasmCount
    const previousAt = orgasmAt
    setOrgasmCount(optimistic)
    setOrgasmSaving(true)
    setOrgasmError('')
    try {
      const result = await bumpJavOrgasm(javID, step)
      const nextCount = Math.max(0, Math.floor(Number(result?.count) || 0))
      const nextAt = Math.max(0, Math.floor(Number(result?.last_at) || 0))
      setOrgasmCount(nextCount)
      setOrgasmAt(nextAt)
      const merged = { orgasm_count: nextCount, orgasm_at: nextAt }
      detailView?.onItemUpdated?.({ ...item, ...merged })
      useStore.getState().patchJavItem({ id: javID, ...merged })
    } catch (error) {
      const message = getErrorMessage(error)
      setOrgasmCount(previousCount)
      setOrgasmAt(previousAt)
      setOrgasmError(message)
      useStore.getState().setJavError(message)
    } finally {
      setOrgasmSaving(false)
    }
  }

  const handleOrgasmAtChange = async (at) => {
    const javID = Number(item?.id)
    const timestamp = Math.floor(Number(at))
    if (orgasmSaving || !Number.isFinite(javID) || javID <= 0 || !Number.isFinite(timestamp) || timestamp <= 0) {
      return false
    }
    const previousAt = orgasmAt
    setOrgasmSaving(true)
    setOrgasmError('')
    try {
      const result = await setJavOrgasmAt(javID, timestamp)
      const nextCount = Math.max(0, Math.floor(Number(result?.count) || 0))
      const nextAt = Math.max(0, Math.floor(Number(result?.last_at) || 0))
      setOrgasmCount(nextCount)
      setOrgasmAt(nextAt)
      const merged = { orgasm_count: nextCount, orgasm_at: nextAt }
      detailView?.onItemUpdated?.({ ...item, ...merged })
      useStore.getState().patchJavItem({ id: javID, ...merged })
      return true
    } catch (error) {
      const message = getErrorMessage(error)
      setOrgasmAt(previousAt)
      setOrgasmError(message)
      useStore.getState().setJavError(message)
      return false
    } finally {
      setOrgasmSaving(false)
    }
  }

  const handleEditorSaved = (updated, coverUpdated) => {
    detailView?.onItemUpdated?.(updated)
    if (updated?.id) {
      useStore.getState().patchJavItem(updated)
    }
    if (coverUpdated) {
      setCoverVersion(Date.now())
    }
    setEditorOpen(false)
  }

  const handleEditorDeleted = (id, videoIds) => {
    setEditorOpen(false)
    detailView?.onClose?.()
    useStore.getState().removeJavVideos(id, videoIds)
  }

  const handleCustomTagsSaved = (updated) => {
    detailView?.onItemUpdated?.(updated)
    if (updated?.id) {
      useStore.getState().patchJavItem(updated)
    }
    setCustomTagEditorOpen(false)
  }

  const canPlay = Boolean(primaryVideo && primaryVideo.id)
  const handlePlay = (event) => {
    event?.stopPropagation()
    if (!canPlay) return
    onPlay?.(primaryVideo, item)
  }
  const tagOrderIndex = useJavCardTagOrder()
  const tags = useMemo(() => {
    const rawTags = Array.isArray(item?.tags) ? item.tags : []
    const userTags = rawTags.filter((tag) => isUserJavTag(tag))
    const scrapedTags = rawTags.filter((tag) => !isUserJavTag(tag))
    if (!tagOrderIndex) return [...userTags, ...scrapedTags]
    const rankOf = (tag) => {
      const id = Number(tag?.id)
      return tagOrderIndex.has(id) ? tagOrderIndex.get(id) : Number.MAX_SAFE_INTEGER
    }
    const sortByManagementOrder = (group) =>
      group.slice().sort((a, b) => {
        const diff = rankOf(a) - rankOf(b)
        if (diff) return diff
        return String(a?.name || '').localeCompare(String(b?.name || ''), 'zh-Hans-CN')
      })
    return [...sortByManagementOrder(userTags), ...sortByManagementOrder(scrapedTags)]
  }, [item?.tags, tagOrderIndex])
  const [previewIdol, setPreviewIdol] = useState(null)
  const [idolHoverAnchorEl, setIdolHoverAnchorEl] = useState(null)
  const [previewStudio, setPreviewStudio] = useState(null)
  const [studioHoverAnchorEl, setStudioHoverAnchorEl] = useState(null)
  const [previewSeries, setPreviewSeries] = useState(null)
  const [seriesHoverAnchorEl, setSeriesHoverAnchorEl] = useState(null)
  const [idolCoverEditorItem, setIdolCoverEditorItem] = useState(null)
  const [idolEditorItem, setIdolEditorItem] = useState(null)
  const [seriesEditorItem, setSeriesEditorItem] = useState(null)
  const closeTimerRef = useRef(null)
  const activeIdolHoverIdRef = useRef(null)
  const activeStudioHoverIdRef = useRef(null)
  const activeSeriesHoverIdRef = useRef(null)

  const isModifiedClick = (event) =>
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0

  const handleFilterLinkClick = (event, action) => {
    event.stopPropagation()
    if (isModifiedClick(event)) return
    event.preventDefault()
    action?.()
  }

  const buildIdolFilterHref = (idol) => {
    const id = Number(idol?.id)
    if (!Number.isFinite(id) || id <= 0) return '#'
    return (
      buildJavUrl?.({
        tab: 'list',
        page: 1,
        search: '',
        idolIds: [id],
        tagIds: [],
        studioId: null,
        studioName: '',
        seriesId: null,
        seriesName: '',
        prefix: '',
        soloOnly: false,
        actorCounts: [],
        movieType: '',
        favoriteRatingEnabled: false,
        random: false,
        tempSort: '',
      }) || '#'
    )
  }

  const buildStudioFilterHref = (studio) => {
    const id = Number(studio?.id)
    if (!Number.isFinite(id) || id <= 0) return '#'
    return (
      buildJavUrl?.({
        tab: 'list',
        page: 1,
        search: '',
        idolIds: [],
        tagIds: [],
        studioId: id,
        studioName: studio?.name || '',
        seriesId: null,
        seriesName: '',
        prefix: '',
        soloOnly: false,
        actorCounts: [],
        movieType: '',
        favoriteRatingEnabled: false,
        random: false,
        tempSort: '',
      }) || '#'
    )
  }

  const buildSeriesFilterHref = (series) => {
    const id = Number(series?.id)
    if (!Number.isFinite(id) || id <= 0) return '#'
    return (
      buildJavUrl?.({
        tab: 'list',
        page: 1,
        search: '',
        idolIds: [],
        tagIds: [],
        studioId: null,
        studioName: '',
        seriesId: id,
        seriesName: getSeriesDisplayName(series, translateSeries),
        prefix: '',
        soloOnly: false,
        actorCounts: [],
        movieType: '',
        favoriteRatingEnabled: false,
        random: false,
        tempSort: '',
      }) || '#'
    )
  }

  const buildTagFilterHref = (tag) => {
    const id = Number(tag?.id)
    if (!Number.isFinite(id) || id <= 0) return '#'
    return (
      buildJavUrl?.({
        tab: 'list',
        page: 1,
        search: '',
        idolIds: [],
        tagIds: [id],
        studioId: null,
        studioName: '',
        seriesId: null,
        seriesName: '',
        prefix: '',
        soloOnly: false,
        actorCounts: [],
        movieType: '',
        favoriteRatingEnabled: false,
        random: false,
        tempSort: '',
      }) || '#'
    )
  }

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const clearHoverCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const clearHoverPreview = () => {
    activeIdolHoverIdRef.current = null
    activeStudioHoverIdRef.current = null
    activeSeriesHoverIdRef.current = null
    setPreviewIdol(null)
    setIdolHoverAnchorEl(null)
    setPreviewStudio(null)
    setStudioHoverAnchorEl(null)
    setPreviewSeries(null)
    setSeriesHoverAnchorEl(null)
  }

  const scheduleHoverClose = () => {
    clearHoverCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      // Keep the idol hover card alive while its external-link menu is open.
      if (document.querySelector('[data-idol-links-open="true"]')) return
      clearHoverPreview()
      closeTimerRef.current = null
    }, 120)
  }

  const handleIdolHoverStart = (idol, event) => {
    clearHoverCloseTimer()
    const idolId = Number(idol?.id)
    activeIdolHoverIdRef.current = Number.isFinite(idolId) ? idolId : null
    activeStudioHoverIdRef.current = null
    activeSeriesHoverIdRef.current = null
    setPreviewIdol(idol || null)
    setIdolHoverAnchorEl(event.currentTarget)
    setPreviewStudio(null)
    setStudioHoverAnchorEl(null)
    setPreviewSeries(null)
    setSeriesHoverAnchorEl(null)

    void loadIdolPreview?.(idol)
      .then((loadedIdol) => {
        if (!loadedIdol) return
        if (activeIdolHoverIdRef.current !== Number(loadedIdol.id)) return
        setPreviewIdol((current) =>
          current && current.id === loadedIdol.id ? { ...current, ...loadedIdol } : current
        )
      })
      .catch((error) => {
        console.warn('load idol preview failed', error)
      })
  }

  const handleOpenIdolCoverEditor = (idol) => {
    clearHoverCloseTimer()
    setIdolCoverEditorItem(idol)
  }

  const updateStoredIdol = (updated) => {
    const updatedId = Number(updated?.id)
    if (!Number.isFinite(updatedId) || updatedId <= 0) return
    useStore.getState().patchJavIdol(updated)
  }

  const handleOpenIdolEditor = (idol) => {
    clearHoverCloseTimer()
    setIdolEditorItem(idol)
  }

  const handleOpenSeriesEditor = (series) => {
    clearHoverCloseTimer()
    clearHoverPreview()
    setSeriesEditorItem(series)
  }

  const handleSeriesSaved = (updated) => {
    onSeriesPreviewUpdated?.(updated)
    setSeriesEditorItem(null)
  }

  const handleIdolSaved = (updated) => {
    const updatedId = Number(updated?.id)
    if (!Number.isFinite(updatedId) || updatedId <= 0) return
    updateStoredIdol(updated)
    onIdolPreviewUpdated?.(updated)
    setPreviewIdol((current) =>
      current && Number(current.id) === updatedId ? { ...current, ...updated } : current
    )
    setIdolEditorItem(null)
  }

  const handleIdolCoverSaved = (updated) => {
    const updatedId = Number(updated?.id)
    if (!Number.isFinite(updatedId) || updatedId <= 0) return
    // Force the idol card to refetch the cover after a new image was saved.
    const refreshed = { ...updated, _coverVersion: Date.now() }
    updateStoredIdol(refreshed)
    onIdolPreviewUpdated?.(refreshed)
    setPreviewIdol((current) =>
      current && Number(current.id) === updatedId ? { ...current, ...refreshed } : current
    )
  }

  const handleStudioHoverStart = (studio, event) => {
    clearHoverCloseTimer()
    const studioId = Number(studio?.id)
    activeStudioHoverIdRef.current = Number.isFinite(studioId) ? studioId : null
    activeIdolHoverIdRef.current = null
    activeSeriesHoverIdRef.current = null
    setPreviewStudio(studio || null)
    setStudioHoverAnchorEl(event.currentTarget)
    setPreviewIdol(null)
    setIdolHoverAnchorEl(null)
    setPreviewSeries(null)
    setSeriesHoverAnchorEl(null)

    void loadStudioPreview?.(studio)
      .then((loadedStudio) => {
        if (!loadedStudio) return
        if (activeStudioHoverIdRef.current !== Number(loadedStudio.id)) return
        setPreviewStudio((current) =>
          current && current.id === loadedStudio.id ? { ...current, ...loadedStudio } : current
        )
      })
      .catch((error) => {
        console.warn('load studio preview failed', error)
      })
  }

  const handleSeriesHoverStart = (series, event) => {
    clearHoverCloseTimer()
    const seriesId = Number(series?.id)
    activeSeriesHoverIdRef.current = Number.isFinite(seriesId) ? seriesId : null
    activeIdolHoverIdRef.current = null
    activeStudioHoverIdRef.current = null
    setPreviewSeries(series || null)
    setSeriesHoverAnchorEl(event.currentTarget)
    setPreviewIdol(null)
    setIdolHoverAnchorEl(null)
    setPreviewStudio(null)
    setStudioHoverAnchorEl(null)

    void loadSeriesPreview?.(series)
      .then((loadedSeries) => {
        if (!loadedSeries) return
        if (activeSeriesHoverIdRef.current !== Number(loadedSeries.id)) return
        setPreviewSeries((current) =>
          current && current.id === loadedSeries.id ? { ...current, ...loadedSeries } : current
        )
      })
      .catch((error) => {
        console.warn('load series preview failed', error)
      })
  }

  const showIdolWorkCount =
    typeof previewIdol?.work_count === 'number' && previewIdol.work_count > 0

  return {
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
    orgasmCount,
    orgasmAt,
    orgasmSaving,
    orgasmError,
    handleOrgasmBump,
    handleOrgasmAtChange,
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
    openFileLabel,
    handleOpenFile,
    handleOpenEditor,
    handleOpenVideoManager,
    detailView,
    onOpenJavFavorites,
    setEditorOpen,
    loadIdolPreview,
    loadStudioPreview,
    loadSeriesPreview,
    onManageVideoPlay,
    onManageVideoPlayAtTime,
    onManageVideoCoverChanged,
    onManageVideoOpenFile,
    onManageVideoRevealFile,
    onManageVideoOpenTagPicker,
    onManageVideoOpenScreenshots,
    onManageVideoOpenScrapeSettings,
    onManageVideoRename,
    onManageVideoDelete,
    onManageVideoTagClick,
    idolCoverEditorItem,
    setIdolCoverEditorItem,
    handleIdolCoverSaved,
    idolEditorItem,
    seriesEditorItem,
    setSeriesEditorItem,
    handleSeriesSaved,
    setIdolEditorItem,
    handleIdolSaved,
    setPreviewIdol,
    editorOpen,
    handleEditorSaved,
    handleEditorDeleted,
    customTagEditorOpen,
    setCustomTagEditorOpen,
    handleCustomTagsSaved,
  }
}
