import { getErrorMessage } from '@/utils/errors'
import { useShallow } from 'zustand/react/shallow'
import { useStore, videoSelectionKey } from '@/store'
import { pinnedList } from '@/state/pinnedBridge'
import { isActorListTab } from '@/utils/actorTabs'
import { useState, useEffect, useCallback } from 'react'
import useApplicationData from '@/query/useApplicationData'
import useLibraryRoute from '@/navigation/useLibraryRoute'
import useListDisplay from '@/query/useListDisplay'
import useWebHotkeys from '@/navigation/useWebHotkeys'
import useLibraryFilters from '@/navigation/useLibraryFilters'
import useNotifications from '@/features/notifications/hooks/useNotifications'
import useVideoTagEditor from '@/features/tags/hooks/useVideoTagEditor'
import useVideoOperations from '@/features/video/hooks/useVideoOperations'
import usePlayback from '@/features/playback/hooks/usePlayback'
import useVideoSelection from '@/features/video/hooks/useVideoSelection'
import useFavoriteGroups from '@/features/favorites/hooks/useFavoriteGroups'
import {
  triggerJavFavoriteGroupLtxlibSync,
  fetchJavFavoriteGroupLtxlibSyncStatus,
  triggerJavFavoriteIdolsLtxlibSync,
  fetchJavFavoriteIdolsLtxlibSyncStatus,
} from '@/features/favorites/api'
import useContentRestoration from '@/navigation/useContentRestoration'
import useSectionNavigation from '@/navigation/useSectionNavigation'
import useDocumentTitle from '@/shared/hooks/useDocumentTitle'
import { buildLibraryPageTitle, formatPageTitle } from '@/navigation/pageTitle'
import useJavSelection from '@/features/jav/hooks/useJavSelection'
import SideTabs from '@/app/layout/SideTabs'
import TopBar from '@/app/layout/TopBar'
import JavVideoDuplicatesModal from '@/features/jav/components/JavVideoDuplicatesModal'
import OneStarCleanupModal from '@/features/jav/components/OneStarCleanupModal'
import BackToTopButton from '@/shared/ui/BackToTopButton'
import JavTagFilter from '@/features/jav/components/JavTagFilter'
import GlobalSearchModal from '@/app/layout/GlobalSearchModal'
import JavHistoryView from '@/features/jav/components/JavHistoryView'
import FeaturedMomentsView from '@/features/jav/components/FeaturedMomentsView'
import JavStatsPage from '@/features/jav/components/JavStatsPage'
import { IdolDetailNavigationContext } from '@/navigation/idolDetailNavigation'
import {
  readFilterPresets,
  upsertFilterPreset,
  updateFilterPreset,
  removeFilterPreset,
  fetchServerPresets,
  pushServerPresets,
} from '@/features/jav/filterPresets'
import {
  createDefaultIdolProfileFilters,
  normalizeIdolProfileFilters,
  isUserJavTag,
} from '@/constants/jav'
import { StudioDetailNavigationContext } from '@/navigation/studioDetailNavigation'
import { JavDetailNavigationContext } from '@/navigation/javDetailNavigation'
import JavRoute from '@/routes/JavRoute'
import VideoRoute from '@/routes/VideoRoute'
import JavDetailRoute from '@/features/jav/components/JavDetailRoute'
import JavStudioDetailModal from '@/features/jav/components/JavStudioDetailModal'
import DownloadView from '@/features/downloads/components/DownloadView'
import JavQueryEditorModal from '@/features/jav/components/JavQueryEditorModal'
import { configFlag } from '@/utils/config'
import VideoScreenshotsModal from '@/features/video/components/VideoScreenshotsModal'
import PlayerModal from '@/features/playback/components/PlayerModal'
import VideoScrapeModal from '@/features/video/components/VideoScrapeModal'
import DirectoryScanStatus from '@/features/directories/components/DirectoryScanStatus'
import DisplaySettings from '@/features/settings/components/DisplaySettings'
import JavVideoPickerModal from '@/features/jav/components/JavVideoPickerModal'
import { buildVideoFullPath } from '@/utils/display'
import JavFavoriteModal from '@/features/favorites/components/JavFavoriteModal'
import JavFavoriteManageModal from '@/features/favorites/components/JavFavoriteManageModal'
import { zh } from '@/utils/i18n'
import JavSelectionOpsModal from '@/features/jav/components/JavSelectionOpsModal'
import JavSelectionFavoritesModal from '@/features/favorites/components/JavSelectionFavoritesModal'
import JavSelectionTagsModal from '@/features/tags/components/JavSelectionTagsModal'
import SelectionOpsModal from '@/features/video/components/SelectionOpsModal'
import SelectionTagsModal from '@/features/tags/components/SelectionTagsModal'
import SelectionJavTagsModal from '@/features/tags/components/SelectionJavTagsModal'
import { createJavTag } from '@/features/jav/api'
import TagPickerModal from '@/features/tags/components/TagPickerModal'
import VideoTagManager from '@/features/tags/components/VideoTagManager'
import JavTagManager from '@/features/tags/components/JavTagManager'
import GlobalSettings from '@/features/settings/components/GlobalSettings'
import Toast from '@/shared/ui/Toast'

export default function App() {
  const {
    config,
    selectionPageAvailable,
    selectionAllAvailable,
    selectionLoading,
    tags,
    selectedVideoIds,
    loadTags,
    createTag,
    clearSelection,
    viewMode,
    javTab,
    javSearchTerm,
    javIdolIds,
    javTags,
    javStudioId,
    javStudioName,
    javSeriesId,
    javSeriesName,
    javPrefix,
    javSoloOnly,
    javActorCounts,
    javMovieType,
    javFavoriteRatingEnabled,
    javFavoriteRatingMin,
    javFavoriteRatingMax,
    javFavoriteGroupId,
    javWatched,
    javFavoriteOnly,
    javFavoriteExclude,
    javFavoriteActress,
    javFavoriteActressExclude,
    idolFavorite,
    idolFavoriteExclude,
    idolFavoriteGroupId,
    javWorkAgeEnabled,
    javWorkAgeMin,
    javWorkAgeMax,
    javOrgasmMin,
    javItems,
    loadJavTags,
    idolProfileFilters,
    studioMovieType,
    favoriteGroupsByType,
    favoriteGroupsLoadingByType,
    favoriteGroupsErrorByType,
    loadJavFavoriteGroups,
  } = useStore(
    useShallow((s) => ({
      config: s.config,
      selectionPageAvailable:
        s.viewMode === 'jav'
          ? s.javItems.some((item) => Number(item?.id) > 0)
          : s.videos.some((item) => videoSelectionKey(item)),
      selectionAllAvailable:
        Number(
          s.viewMode === 'jav'
            ? s.javRandomMode
              ? s.javItems.length
              : s.javTotal
            : s.randomMode
              ? s.videos.length
              : s.total
        ) > 0,
      selectionLoading: s.viewMode === 'jav' ? s.javLoading : s.loading,
      tags: s.tags,
      selectedVideoIds: s.selectedVideoIds,
      loadTags: s.loadTags,
      createTag: s.createTag,
      clearSelection: s.clearSelection,
      viewMode: s.viewMode,
      javTab: s.javTab,
      javSearchTerm: s.javSearchTerm,
      javIdolIds: s.javIdolIds,
      javTags: s.javTags,
      javStudioId: s.javStudioId,
      javStudioName: s.javStudioName,
      javSeriesId: s.javSeriesId,
      javSeriesName: s.javSeriesName,
      javPrefix: s.javPrefix,
      javSoloOnly: s.javSoloOnly,
      javActorCounts: s.javActorCounts,
      javMovieType: s.javMovieType,
      javFavoriteRatingEnabled: s.javFavoriteRatingEnabled,
      javFavoriteRatingMin: s.javFavoriteRatingMin,
      javFavoriteRatingMax: s.javFavoriteRatingMax,
      javFavoriteGroupId: s.javFavoriteGroupId,
      javWatched: s.javWatched,
      javFavoriteOnly: s.javFavoriteOnly,
      javFavoriteExclude: s.javFavoriteExclude,
      javFavoriteActress: s.javFavoriteActress,
      javFavoriteActressExclude: s.javFavoriteActressExclude,
      idolFavorite: s.idolFavorite,
      idolFavoriteExclude: s.idolFavoriteExclude,
      idolFavoriteGroupId: s.idolFavoriteGroupId,
      javWorkAgeEnabled: s.javWorkAgeEnabled,
      javWorkAgeMin: s.javWorkAgeMin,
      javWorkAgeMax: s.javWorkAgeMax,
      javOrgasmMin: s.javOrgasmMin,
      javItems: s.javItems,
      loadJavTags: s.loadJavTags,
      idolProfileFilters: s.idolProfileFilters,
      studioMovieType: s.studioMovieType,
      favoriteGroupsByType: s.favoriteGroupsByType,
      favoriteGroupsLoadingByType: s.favoriteGroupsLoadingByType,
      favoriteGroupsErrorByType: s.favoriteGroupsErrorByType,
      loadJavFavoriteGroups: s.loadJavFavoriteGroups,
    }))
  )

  const [tagModalOpen, setTagModalOpen] = useState(false)
  const [tagModalApplyMode, setTagModalApplyMode] = useState('replace')

  const [displaySettingsTab, setDisplaySettingsTab] = useState(null)
  const [globalSettingsOpen, setGlobalSettingsOpen] = useState(false)
  const [settingsInitialSection, setSettingsInitialSection] = useState('')
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [javTagModalOpen, setJavTagModalOpen] = useState(false)

  const [javQueryEditorOpen, setJavQueryEditorOpen] = useState(false)

  const [searchInput, setSearchInput] = useState('')
  const [javSearchInput, setJavSearchInput] = useState('')
  const [videoDuplicatesOpen, setVideoDuplicatesOpen] = useState(false)
  const [oneStarCleanupOpen, setOneStarCleanupOpen] = useState(false)
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [featuredQuery, setFeaturedQuery] = useState('')
  const [statsQuery, setStatsQuery] = useState('')
  const [javFilterPresets, setJavFilterPresets] = useState(() => readFilterPresets())
  const pinnedJavItems = useStore(useShallow((state) => pinnedList(state, 'jav')))

  // 预设以后端为准：服务端有就用服务端的；服务端为空则把本地已有的推上去（一次性迁移）。
  useEffect(() => {
    let cancelled = false
    fetchServerPresets().then((list) => {
      if (cancelled || list === null) return
      if (list.length > 0) setJavFilterPresets(list)
      else if (javFilterPresets.length > 0) pushServerPresets(javFilterPresets)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const togglePinnedFilter = useStore((state) => state.togglePinnedFilter)

  const buildJavFilterPresetQuery = useCallback(() => {
    const s = useStore.getState()
    return {
      search: s.javSearchTerm,
      prefix: s.javPrefix,
      idolIds: s.javIdolIds,
      tagIds: s.javTags,
      studio: s.javStudioId == null ? null : { id: s.javStudioId, name: s.javStudioName || '' },
      series: s.javSeriesId ? { id: s.javSeriesId, name: s.javSeriesName || '' } : null,
      soloOnly: s.javSoloOnly,
      watched: s.javWatched,
      favoriteRatingEnabled: s.javFavoriteRatingEnabled,
      favoriteRatingMin: s.javFavoriteRatingMin,
      favoriteRatingMax: s.javFavoriteRatingMax,
      favoriteOnly: Boolean(s.javFavoriteOnly),
      favoriteExclude: !s.javFavoriteOnly && Boolean(s.javFavoriteExclude),
      favoriteActress: Boolean(s.javFavoriteActress),
      favoriteActressExclude:
        !s.javFavoriteActress && Boolean(s.javFavoriteActressExclude),
      workAgeEnabled: Boolean(s.javWorkAgeEnabled),
      workAgeMin: s.javWorkAgeMin,
      workAgeMax: s.javWorkAgeMax,
      orgasmMin: s.javOrgasmMin,
      favoriteGroupId: Number(s.javFavoriteGroupId) > 0 ? Number(s.javFavoriteGroupId) : null,
    }
  }, [])

  const handleSaveJavFilterPreset = useCallback(
    (name, query) => {
      setJavFilterPresets((current) => {
        const next = upsertFilterPreset(current, name, query || buildJavFilterPresetQuery())
        pushServerPresets(next)
        return next
      })
    },
    [buildJavFilterPresetQuery]
  )

  const handleDeleteJavFilterPreset = useCallback((id) => {
    setJavFilterPresets((current) => {
      const next = removeFilterPreset(current, id)
      pushServerPresets(next)
      return next
    })
  }, [])

  const handleUpdateJavFilterPreset = useCallback((id, patch) => {
    setJavFilterPresets((current) => {
      const next = updateFilterPreset(current, id, patch || {})
      pushServerPresets(next)
      return next
    })
  }, [])

  const { configLoaded, directoryStateKey } = useApplicationData()

  // 搜索实时生效：输入停顿 350ms 写入导航（不再必须回车或点按钮）。
  useEffect(() => {
    if (!configLoaded) return undefined
    const term = (javSearchInput || '').trim()
    const timer = setTimeout(() => {
      const st = useStore.getState()
      if (st.viewMode === 'jav' && term !== st.javSearchTerm) {
        st.updateQuery({ javSearchTerm: term, javPage: 1 })
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [javSearchInput, configLoaded])

  useEffect(() => {
    if (!configLoaded) return undefined
    const term = (searchInput || '').trim()
    const timer = setTimeout(() => {
      const st = useStore.getState()
      if (st.viewMode === 'video' && term !== st.searchTerm) {
        st.updateQuery({ searchTerm: term, page: 1 })
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [searchInput, configLoaded])

  const {
    hydrated,
    migration,
    retryMigration,
    javDetailId,
    javDetailItem,
    javDetailState,
    cacheJavDetail,
    openJavDetail,
    closeJavDetail,
    saveJavDetailState,
    navigateFromJavDetail,
    studioDetailId,
    studioDetailKey,
    studioDetailState,
    studioDetailItem,
    cacheStudioDetail,
    openStudioDetail,
    closeStudioDetail,
    saveStudioDetailState,
    navigateFromStudioDetail,
    browserNavigation,
    handleBrowserBack,
    handleBrowserForward,
    pendingScrollRestoreRef,
    saveScrollBeforeUrlStateChange,
    schedulePendingScrollRestore,
    switchLibraryTab,
    buildVideoUrl,
    buildJavUrl,
  } = useLibraryRoute({ configLoaded })
  const { waterfallModes, forceReloadVideos, forceReloadJavByTab, setWaterfallMode } =
    useListDisplay({ configLoaded, hydrated })

  const isJavMode = viewMode === 'jav'
  const statsOpen = isJavMode && javTab === 'stats'
  const historyOpen = isJavMode && javTab === 'history'
  const featuredOpen = isJavMode && javTab === 'featured'
  // 统计页与历史页的顶栏搜索框驱动各自页内的过滤条件，而不是 JAV 列表的搜索
  const standalonePageOpen = statsOpen || historyOpen || featuredOpen
  const topBarSearchInput = statsOpen
    ? statsQuery
    : historyOpen
      ? historyQuery
      : featuredOpen
        ? featuredQuery
        : javSearchInput
  useWebHotkeys({ isJavMode, waterfallModes, setJavQueryEditorOpen })

  useEffect(() => {
    if (javTab !== 'download') return
    setDownloadOpen(true)
    useStore.getState().clearLegacyDownloadTab()
  }, [javTab])

  const {
    handleVideoTagClick,
    applyJavTagFilter,
    handleApplyJavTags,
    displayJavTagOptions,
    javIdolFilterOptions,
    searchHref,
    javSearchHref,
    handleJavRandomClick,
    handleVideoRandomClick,
    handleFavoriteRatingEnabledChange,
    handleFavoriteRatingRangeChange,
    handleJavFavoriteOnlyChange,
    handleJavFavoriteExcludeChange,
    handleJavFavoriteActressChange,
    handleJavFavoriteActressExcludeChange,
    handleIdolFavoriteChange,
    handleIdolFavoriteExcludeChange,
    handleIdolFavoriteGroupChange,
    handleIdolProfileFilterChange,
    activeFilterItems,
    handleClearActiveFilters,
    submitSearch,
    submitJavSearch,
    handleApplyJavQuery,
  } = useLibraryFilters({
    saveScrollBeforeUrlStateChange,
    setSearchInput,
    setJavSearchInput,
    directoryStateKey,
    isJavMode,
    buildVideoUrl,
    searchInput,
    buildJavUrl,
    javSearchInput,
    setJavQueryEditorOpen,
  })

  const {
    toastMessage,
    toastDuration,
    toastId,
    centerToastMessage,
    showToast,
    closeToast,
    showCenterToast,
    closeCenterToast,
  } = useNotifications()
  const {
    tagPickerFor,
    tagPickerSelected,
    openTagEditor,
    tagPickerDirty,
    handleApplyTags,
    handleTagPickerClose,
    handleTagPickerToggle,
  } = useVideoTagEditor({ showCenterToast })

  const {
    scrapeSettingsVideo,
    setScrapeSettingsVideo,
    scrapeSettingsSaving,
    handleRenameVideo,
    handleDeleteVideo,
    handleOpenScrapeSettings,
    handleSaveScrapeSettings,
    handleFetchScrapePossibleCodes,
    handleManualScrape,
    handleLinkExistingJav,
  } = useVideoOperations({ showCenterToast, showToast })

  const {
    javVideoPickerOpen,
    javVideoPickerItem,
    javVideoPickerAction,
    locationPickerOpen,
    locationPickerChoices,
    locationPickerAction,
    playerVideo,
    playerPlaylist,
    playerIndex,
    selectPlayerVideo,
    closePlayer,
    playerStartTime,
    screenshotsVideo,
    setScreenshotsVideo,
    screenshotsAllowSetCover,
    javVideoChoices,
    locationPickerItem,
    containerMode,
    desktopIntegrationEnabled,
    bulkPlaybackEnabled,
    defaultPlayer,
    alternatePlayer,
    alternatePlayerLabel,
    ensurePlaylistAvailable,
    isVideoOpenable,
    closeLocationPicker,
    playVideoFromTime,
    handleOpenPlayer,
    handleOpenAlternatePlayer,
    handleRevealVideoFile,
    closeJavVideoPicker,
    playVideos,
    handleJavPlay,
    handleJavOpenFile,
    handleJavRevealFile,
    openVideoScreenshots,
    openJavScreenshots,
    handleJavOpenScreenshots,
    handleSelectJavVideo,
    handleSelectVideoLocation,
    handleVideoCoverChanged,
    javVideoPickerTitle,
    javVideoPickerEmptyText,
  } = usePlayback({ showCenterToast, showToast })
  const {
    selectionOpsOpen,
    setSelectionOpsOpen,
    selectionTagsOpen,
    setSelectionTagsOpen,
    selectionTagAction,
    setSelectionTagAction,
    selectionTagChoices,
    setSelectionTagChoices,
    selectionJavTagsOpen,
    setSelectionJavTagsOpen,
    selectionJavTagChoices,
    setSelectionJavTagChoices,
    selectionJavTagSaving,
    selectionPlaying,
    selectionDeleting,
    videoBulkActionBusy,
    selectedCount,
    selectedList,
    selectedJavIds,
    handleRemoveSelectedVideo,
    handlePlaySelection,
    handleDeleteSelection,
    handleSelectionTagsClose,
    handleSelectionTagChoiceToggle,
    handleApplySelectionTags,
    handleSelectionJavTagsClose,
    handleSelectionJavTagChoiceToggle,
    handleApplySelectionJavTags,
    handleSelectVideoPage,
    handleDeselectVideoPage,
    handleDeselectAllVideos,
    handleSelectAllVideos,
    handlePlayVideoPage,
    handlePlayAllVideos,
  } = useVideoSelection({
    bulkPlaybackEnabled,
    ensurePlaylistAvailable,
    showCenterToast,
    showToast,
    playVideos,
  })

  useEffect(() => {
    const updateScrolledState = () => {
      document.body.classList.toggle('has-page-scroll', window.scrollY > 0)
    }

    updateScrolledState()
    window.addEventListener('scroll', updateScrolledState, { passive: true })
    return () => {
      window.removeEventListener('scroll', updateScrolledState)
      document.body.classList.remove('has-page-scroll')
    }
  }, [])

  const handleOpenTagModal = useCallback(() => {
    loadTags()
    setTagModalApplyMode('replace')
    setTagModalOpen(true)
  }, [loadTags])

  const {
    idolFavoriteModalOpen,
    idolFavoriteModalItem,
    favoriteModalEntityType,
    idolFavoriteSelectedIds,
    idolFavoriteModalLoading,
    idolFavoriteModalSaving,
    idolFavoriteModalError,
    idolFavoriteManageOpen,
    setIdolFavoriteManageOpen,
    idolFavoriteManageEditGroupId,
    setIdolFavoriteManageEditGroupId,
    favoriteManageEntityType,
    setFavoriteManageEntityType,
    handleOpenFavoriteModal,
    handleOpenIdolFavoriteModal,
    handleCloseIdolFavoriteModal,
    activeFavoriteGroupId,
    handleFavoriteGroupSelect,
    handleCreateFavoriteGroup,
    handleSaveIdolFavoriteGroups,
    handleReorderIdolFavoriteGroups,
    handleRenameIdolFavoriteGroup,
    handleDeleteIdolFavoriteGroup,
    handleLoadIdolFavoriteGroupIdols,
    handleReorderIdolFavoriteGroupIdols,
    handleRemoveIdolFavoriteGroupIdols,
    activeFavoriteEntityType,
    activeFavoriteGroups,
    activeFavoriteGroupsLoading,
    activeFavoriteGroupsError,
    activeSelectedFavoriteGroupId,
  } = useFavoriteGroups({ isJavMode, saveScrollBeforeUrlStateChange, setJavSearchInput })

  useDocumentTitle(
    buildLibraryPageTitle({
      isJavMode,
      javTab,
      filterItems: activeFilterItems,
      javSearchTerm,
      favoriteGroupName: activeFavoriteGroups.find(
        (group) => Number(group.id) === Number(activeSelectedFavoriteGroupId)
      )?.name,
    })
  )
  useDocumentTitle(
    formatPageTitle(globalSettingsOpen ? zh('全局设置', 'Settings') : zh('下载', 'Downloads')),
    { priority: 30, enabled: globalSettingsOpen || downloadOpen }
  )

  const { activeError, showDirectorySetupHint } = useContentRestoration({
    isJavMode,
    hydrated,
    configLoaded,
    pendingScrollRestoreRef,
    schedulePendingScrollRestore,
    waterfallModes,
  })

  const openDisplaySettings = useCallback(
    () => setDisplaySettingsTab(isJavMode ? (javTab === 'list' ? 'jav' : javTab) : 'video'),
    [isJavMode, javTab]
  )

  const {
    handleHomeClick,
    handleSelectSideTab,
    handleSelectIdol,
    handleJavIdolClick,
    handleSelectStudio,
    handleSelectSeries,
    handleSelectJavPrefix,
    handleJavTagClick,
  } = useSectionNavigation({
    setTagModalOpen,
    setDisplaySettingsTab,
    setGlobalSettingsOpen,
    isJavMode,
    setJavSearchInput,
    forceReloadJavByTab,
    setSearchInput,
    forceReloadVideos,
    saveScrollBeforeUrlStateChange,
    applyJavTagFilter,
    switchLibraryTab,
  })

  const handleOpenJavTagModal = useCallback(() => {
    loadJavTags()
    setJavTagModalOpen(true)
  }, [loadJavTags])

  const javSelection = useJavSelection({
    items: javItems,
    bulkPlaybackEnabled,
    ensurePlayAvailable: ensurePlaylistAvailable,
    playVideos: playVideos,
    showToast,
    showError: showCenterToast,
  })

  const handleSyncFavoriteLtxlib = useCallback(
    async (entityType, group) => {
      const isIdolAll = entityType === 'idol' && !group
      const groupId = Number(group?.id)
      const name = isIdolAll
        ? '收藏女优'
        : String(group?.name || '').trim() || `#${groupId}`
      if (
        !isIdolAll &&
        (!['jav', 'idol'].includes(entityType) || !Number.isFinite(groupId) || groupId <= 0)
      ) {
        return
      }
      try {
        let status = isIdolAll
          ? await triggerJavFavoriteIdolsLtxlibSync()
          : await triggerJavFavoriteGroupLtxlibSync(entityType, groupId)
        showToast(`已开始同步 ltxlib：${name}`, 2200)
        const deadline = Date.now() + 240000
        while (Date.now() < deadline) {
          if (status?.state === 'done') {
            const detail = status.message ? `：${status.message}` : ''
            showToast(`ltxlib 同步完成 ${name}${detail}`, 5000)
            return status
          }
          if (status?.state === 'failed') {
            const reason = status.error || status.message || '未知错误'
            showToast(`ltxlib 同步失败 ${name}：${reason}`, 7000)
            return status
          }
          await new Promise((resolve) => setTimeout(resolve, 2000))
          status = isIdolAll
            ? await fetchJavFavoriteIdolsLtxlibSyncStatus()
            : await fetchJavFavoriteGroupLtxlibSyncStatus(entityType, groupId)
        }
        showToast(`ltxlib 同步仍在后台执行：${name}`, 3500)
        return status
      } catch (err) {
        showToast(`ltxlib 同步失败 ${name}：${err?.message || '请求失败'}`, 6000)
        return null
      }
    },
    [showToast]
  )

  // The background view stays mounted while its studio detail is open.
  const resetStudioDetailFilters =
    isJavMode && ['idol', 'studio', 'series'].includes(javTab) && !javDetailId

  const javCardActions = {
    onPlay: handleJavPlay,
    onOpenFile: handleJavOpenFile,
    alternatePlayerLabel,
    onRevealFile: handleJavRevealFile,
    onOpenScreenshots: handleJavOpenScreenshots,
    onManageVideoPlay: handleOpenPlayer,
    onManageVideoPlayAtTime: playVideoFromTime,
    onManageVideoCoverChanged: handleVideoCoverChanged,
    onManageVideoOpenFile: handleOpenAlternatePlayer,
    onManageVideoRevealFile: handleRevealVideoFile,
    onManageVideoOpenTagPicker: openTagEditor,
    onManageVideoOpenScreenshots: openJavScreenshots,
    onManageVideoOpenScrapeSettings: handleOpenScrapeSettings,
    onManageVideoRename: handleRenameVideo,
    onManageVideoDelete: handleDeleteVideo,
    onManageVideoTagClick: handleVideoTagClick,
    onIdolClick: handleJavIdolClick,
    onOpenFavorites: handleOpenIdolFavoriteModal,
    onOpenJavFavorites: (item) => handleOpenFavoriteModal('jav', item),
    onOpenStudioFavorites: (studio) => handleOpenFavoriteModal('studio', studio),
    onOpenSeriesFavorites: (series) => handleOpenFavoriteModal('series', series),
    onStudioClick: handleSelectStudio,
    onSeriesClick: handleSelectSeries,
    onPrefixClick: handleSelectJavPrefix,
    onTagClick: handleJavTagClick,
  }

  if (migration)
    return (
      <main className="page-main p-6" aria-busy={!migration.error}>
        {migration.error ? (
          <div role="alert">
            <p>
              {zh('恢复固定条件失败，请重试。', 'Could not restore pinned filters. Please retry.')}{' '}
              {migration.error}
            </p>
            <button
              type="button"
              className="mt-3 rounded border px-3 py-1"
              onClick={retryMigration}
            >
              {zh('重试', 'Retry')}
            </button>
          </div>
        ) : (
          <p role="status">{zh('正在恢复固定条件…', 'Restoring pinned filters…')}</p>
        )}
      </main>
    )

  return (
    <div className="app-shell min-h-screen">
      <SideTabs
        activeTab={
          historyOpen ? 'history' : featuredOpen ? 'featured' : statsOpen ? 'stats' : isJavMode ? javTab : 'video'
        }
        buildJavPrefixUrl={(item) =>
          buildJavUrl({
            page: 1,
            tab: 'list',
            reset: true,
            search: '',
            idolIds: [],
            tagIds: [],
            studioId: item?.include_studio_filter ? item?.studio_id || 0 : null,
            studioName: item?.include_studio_filter ? item?.studio_name || '' : '',
            seriesId: null,
            prefix: item?.prefix || '',
            soloOnly: false,
            actorCounts: [],
            movieType: '',
            favoriteRatingEnabled: false,
            favoriteGroupId: null,
            random: false,
            tempSort: '',
          })
        }
        canGoBack={browserNavigation.canGoBack}
        canGoForward={browserNavigation.canGoForward}
        javPrefix={javPrefix}
        onBrowserBack={handleBrowserBack}
        onBrowserForward={handleBrowserForward}
        onOpenDownload={() => setDownloadOpen(true)}
        onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
        onOpenHistory={() => handleSelectSideTab('history')}
        onOpenFeatured={() => handleSelectSideTab('featured')}
        onOpenStats={() => handleSelectSideTab('stats')}
        onOpenGlobalSettings={() => setGlobalSettingsOpen(true)}
        onOpenDisplaySettings={openDisplaySettings}
        onOpenJavTagModal={handleOpenJavTagModal}
        onJavPrefixClick={(prefix) => handleSelectJavPrefix(prefix, { reset: true })}
        onSelectTab={(tab) => handleSelectSideTab(tab)}
        showDirectorySetupHint={showDirectorySetupHint}
      />
      <TopBar
        statsOpen={statsOpen}
        historyOpen={historyOpen}
        onOpenVideoTags={handleOpenTagModal}
        onApplyJavTags={handleApplyJavTags}
        buildFavoriteGroupUrl={(groupId) => {
          const parsedGroupId = Number(groupId)
          const targetGroupId =
            Number.isFinite(parsedGroupId) && parsedGroupId > 0 ? parsedGroupId : null
          const parsedCurrentGroupId = Number(activeSelectedFavoriteGroupId)
          const currentGroupId =
            Number.isFinite(parsedCurrentGroupId) && parsedCurrentGroupId > 0
              ? parsedCurrentGroupId
              : null
          if (targetGroupId === currentGroupId) {
            return buildJavUrl({
              page: 1,
              tab: javTab,
              favoriteGroupId: targetGroupId,
            })
          }
          return buildJavUrl({
            page: 1,
            tab: javTab,
            search: '',
            idolIds: [],
            tagIds: [],
            studioId: null,
            studioName: '',
            seriesId: null,
            seriesName: '',
            prefix: '',
            soloOnly: false,
            actorCounts: [],
            movieType: javTab === 'studio' ? studioMovieType : '',
            favoriteRatingEnabled: false,
            idolProfileFilters: createDefaultIdolProfileFilters(),
            favoriteGroupId: targetGroupId,
            random: false,
            tempSort: '',
          })
        }}
        favoriteEntityType={activeFavoriteEntityType}
        favoriteGroups={activeFavoriteGroups}
        favoriteGroupsLoading={activeFavoriteGroupsLoading}
        favoriteGroupsError={activeFavoriteGroupsError}
        favoriteManagerOpen={idolFavoriteManageOpen}
        onSyncFavoriteLtxlib={handleSyncFavoriteLtxlib}
        javFavorite={javFavoriteOnly}
        onJavFavoriteChange={handleJavFavoriteOnlyChange}
        javFavoriteExclude={javFavoriteExclude}
        onJavFavoriteExcludeChange={handleJavFavoriteExcludeChange}
        javFavoriteActress={javFavoriteActress}
        onJavFavoriteActressChange={handleJavFavoriteActressChange}
        javFavoriteActressExclude={javFavoriteActressExclude}
        onJavFavoriteActressExcludeChange={handleJavFavoriteActressExcludeChange}
        idolFavorite={idolFavorite}
        onIdolFavoriteChange={handleIdolFavoriteChange}
        idolFavoriteExclude={idolFavoriteExclude}
        onIdolFavoriteExcludeChange={handleIdolFavoriteExcludeChange}
        idolFavoriteGroupId={idolFavoriteGroupId}
        onIdolFavoriteGroupChange={handleIdolFavoriteGroupChange}
        favoriteRatingEnabled={javFavoriteRatingEnabled}
        favoriteRatingMin={javFavoriteRatingMin}
        favoriteRatingMax={javFavoriteRatingMax}
        idolProfileFilters={idolProfileFilters}
        studioMovieType={studioMovieType}
        onStudioMovieTypeChange={(value) => {
          if (value === studioMovieType) return
          saveScrollBeforeUrlStateChange()
          useStore.getState().updateQuery({ studioMovieType: value, studioPage: 1 })
        }}
        filterItems={activeFilterItems}
        hasActiveControlFilter={
          isJavMode &&
          ((javTab === 'list' && javFavoriteRatingEnabled) ||
            (isActorListTab(javTab) &&
              (Boolean(String(javSearchTerm || '').trim()) ||
                Boolean(idolFavorite || idolFavoriteExclude || idolFavoriteGroupId) ||
                Object.values(normalizeIdolProfileFilters(idolProfileFilters)).some(
                  (value) => value.enabled
                ))))
        }
        isJavMode={isJavMode}
        javSearchHref={standalonePageOpen ? undefined : javSearchHref}
        javSearchInput={topBarSearchInput}
        javTab={javTab}
        onClearFilters={handleClearActiveFilters}
        onFavoriteGroupSelect={(groupId) =>
          handleFavoriteGroupSelect(activeFavoriteEntityType, groupId)
        }
        onFavoriteRatingEnabledChange={handleFavoriteRatingEnabledChange}
        onFavoriteRatingRangeChange={handleFavoriteRatingRangeChange}
        onIdolProfileFilterChange={handleIdolProfileFilterChange}
        onHome={handleHomeClick}
        onOpenFavoriteGroups={() =>
          loadJavFavoriteGroups(activeFavoriteEntityType, { force: true })
        }
        onOpenFavoriteManager={(group) => {
          const groupId = Number(group?.id)
          setFavoriteManageEntityType(activeFavoriteEntityType)
          setIdolFavoriteManageEditGroupId(Number.isFinite(groupId) && groupId > 0 ? groupId : null)
          setIdolFavoriteManageOpen(true)
        }}
        onOpenFilterEditor={
          isJavMode && javTab === 'list'
            ? () => {
                setJavQueryEditorOpen(true)
                loadJavTags()
              }
            : null
        }
        onOpenSelectionOps={isJavMode ? javSelection.openOps : () => setSelectionOpsOpen(true)}
        onClearSelection={isJavMode ? javSelection.clear : clearSelection}
        onSelectPage={isJavMode ? javSelection.selectPage : handleSelectVideoPage}
        onDeselectPage={isJavMode ? javSelection.deselectPage : handleDeselectVideoPage}
        onSelectAll={isJavMode ? javSelection.selectAll : handleSelectAllVideos}
        onDeselectAll={isJavMode ? javSelection.deselectAll : handleDeselectAllVideos}
        selectionPageAvailable={selectionPageAvailable}
        selectionAllAvailable={selectionAllAvailable}
        selectionBusy={
          selectionLoading ||
          (isJavMode
            ? javSelection.busy
            : videoBulkActionBusy || selectionPlaying || selectionDeleting)
        }
        onRandomClick={
          !isJavMode ? handleVideoRandomClick : javTab === 'list' ? handleJavRandomClick : null
        }
        onSearchInputChange={
          statsOpen
            ? setStatsQuery
            : historyOpen
              ? setHistoryQuery
              : featuredOpen
                ? setFeaturedQuery
                : isJavMode
                  ? setJavSearchInput
                  : setSearchInput
        }
        onSubmitSearch={
          standalonePageOpen
            ? (event) => event?.preventDefault?.()
            : isJavMode
              ? submitJavSearch
              : submitSearch
        }
        searchHref={searchHref}
        searchInput={searchInput}
        javSearchInput={topBarSearchInput}
        onOpenVideoDuplicates={() => setVideoDuplicatesOpen(true)}
        onOpenOneStarCleanup={() => setOneStarCleanupOpen(true)}
        pinnedItems={isJavMode && javTab === 'list' ? pinnedJavItems : []}
        javTagFilter={
          isJavMode && javTab === 'list' ? (
            <JavTagFilter onApply={(tagIds) => applyJavTagFilter(tagIds, { reset: true })} />
          ) : null
        }
        onTogglePin={(pin, label) => togglePinnedFilter('jav', { ...pin, label })}
        javFilterPresets={isJavMode ? javFilterPresets : []}
        onApplyJavFilterPreset={
          isJavMode && javTab === 'list'
            ? (preset) => preset?.query && handleApplyJavQuery(preset.query)
            : null
        }
        getCurrentJavFilterQuery={isJavMode && javTab === 'list' ? buildJavFilterPresetQuery : null}
        onSaveJavFilterPreset={handleSaveJavFilterPreset}
        onUpdateJavFilterPreset={handleUpdateJavFilterPreset}
        onDeleteJavFilterPreset={handleDeleteJavFilterPreset}
        selectedCount={isJavMode ? javSelection.count : selectedCount}
        selectedFavoriteGroupId={activeSelectedFavoriteGroupId}
      />

      <JavVideoDuplicatesModal open={videoDuplicatesOpen} onClose={() => setVideoDuplicatesOpen(false)} />
      <OneStarCleanupModal
        open={oneStarCleanupOpen}
        onClose={() => setOneStarCleanupOpen(false)}
        onOpenJav={(item) => openJavDetail(item)}
      />
      <GlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onOpenJav={(item) => openJavDetail(item)}
        onOpenIdol={(idol) => handleSelectIdol(idol)}
        onOpenStudio={(studio) => handleSelectStudio(studio)}
        onOpenSeries={(series) => handleSelectSeries(series)}
        onOpenTag={(tag) => handleJavTagClick(tag)}
        cardActions={javCardActions}
      />
      <BackToTopButton enabled={!javDetailId} />

      <main className="page-main w-full pb-6 pt-0">
        <StudioDetailNavigationContext.Provider value={openStudioDetail}>
          <JavDetailNavigationContext.Provider value={openJavDetail}>
            {activeError && (
              <div
                role="alert"
                className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
              >
                {String(activeError)}
              </div>
            )}

            {featuredOpen ? (
              <FeaturedMomentsView
                query={featuredQuery}
                onPlayAtTime={playVideoFromTime}
                onOpenItem={openJavDetail}
                onOpenIdol={(idol) => handleSelectIdol(idol)}
                onOpenStudio={(studio) => handleSelectStudio(studio)}
                onOpenSeries={(series) => handleSelectSeries(series)}
                onOpenTag={(tag) => {
                  handleJavTagClick(tag)
                }}
                cardActions={javCardActions}
              />
            ) : historyOpen ? (
              <JavHistoryView
                query={historyQuery}
                cardActions={javCardActions}
                onOpenItem={openJavDetail}
                onOpenIdol={(idol) => {
                  handleSelectIdol(idol)
                }}
                onOpenStudio={(studio) => {
                  handleSelectStudio(studio)
                }}
                onOpenSeries={(series) => {
                  handleSelectSeries(series)
                }}
                onOpenTag={(tag) => {
                  handleJavTagClick(tag)
                }}
                onPlayItem={(entry) => {
                  const videos = Array.isArray(entry?.videos) ? entry.videos : []
                  if (videos.length === 0) return
                  playVideos(videos).catch((err) => showCenterToast(getErrorMessage(err)))
                }}
              />
            ) : statsOpen ? (
              <IdolDetailNavigationContext.Provider
                value={(idol) => {
                  handleSelectIdol(idol)
                }}
              >
                <JavStatsPage
                  query={statsQuery}
                  cardActions={javCardActions}
                  onOpenStudio={(studio) => {
                    handleSelectStudio(studio)
                  }}
                  onOpenSeries={(series) => {
                    handleSelectSeries(series)
                  }}
                  onOpenTag={(tag) => {
                    handleJavTagClick(tag)
                  }}
                />
              </IdolDetailNavigationContext.Provider>
            ) : isJavMode ? (
              <JavRoute
                hydrated={hydrated}
                configLoaded={configLoaded}
                buildJavUrl={buildJavUrl}
                handleSelectStudio={handleSelectStudio}
                handleSelectIdol={handleSelectIdol}
                handleOpenIdolFavoriteModal={handleOpenIdolFavoriteModal}
                waterfallModes={waterfallModes}
                setWaterfallMode={setWaterfallMode}
                handleSelectSeries={handleSelectSeries}
                handleSelectJavPrefix={handleSelectJavPrefix}
                handleOpenFavoriteModal={handleOpenFavoriteModal}
                javSelection={javSelection}
                bulkPlaybackEnabled={bulkPlaybackEnabled}
                javCardActions={javCardActions}
              />
            ) : (
              <VideoRoute
                hydrated={hydrated}
                configLoaded={configLoaded}
                buildVideoUrl={buildVideoUrl}
                handlePlayVideoPage={handlePlayVideoPage}
                handlePlayAllVideos={handlePlayAllVideos}
                videoBulkActionBusy={videoBulkActionBusy}
                selectionPlaying={selectionPlaying}
                bulkPlaybackEnabled={bulkPlaybackEnabled}
                handleOpenPlayer={handleOpenPlayer}
                containerMode={containerMode}
                alternatePlayer={alternatePlayer}
                handleOpenAlternatePlayer={handleOpenAlternatePlayer}
                desktopIntegrationEnabled={desktopIntegrationEnabled}
                handleRevealVideoFile={handleRevealVideoFile}
                alternatePlayerLabel={alternatePlayerLabel}
                openTagEditor={openTagEditor}
                openVideoScreenshots={openVideoScreenshots}
                handleOpenScrapeSettings={handleOpenScrapeSettings}
                handleRenameVideo={handleRenameVideo}
                handleDeleteVideo={handleDeleteVideo}
                handleVideoTagClick={handleVideoTagClick}
                waterfallModes={waterfallModes}
                setWaterfallMode={setWaterfallMode}
              />
            )}
          </JavDetailNavigationContext.Provider>
        </StudioDetailNavigationContext.Provider>
      </main>
      {configLoaded && hydrated && javDetailId ? (
        <StudioDetailNavigationContext.Provider value={openStudioDetail}>
          <JavDetailRoute
            key={javDetailId}
            {...javCardActions}
            openFileLabel={alternatePlayerLabel}
            buildJavUrl={buildJavUrl}
            itemId={javDetailId}
            initialItem={javDetailItem}
            onLoaded={cacheJavDetail}
            initialState={javDetailState}
            onStateChange={saveJavDetailState}
            onClose={closeJavDetail}
            onStudioClick={(item) => navigateFromJavDetail(() => handleSelectStudio(item))}
            onSeriesClick={(item) => navigateFromJavDetail(() => handleSelectSeries(item))}
            onPrefixClick={(item) => navigateFromJavDetail(() => handleSelectJavPrefix(item))}
            onIdolClick={(item) => navigateFromJavDetail(() => handleJavIdolClick(item))}
            onTagClick={(item) => navigateFromJavDetail(() => handleJavTagClick(item))}
            onManageVideoTagClick={(item) => navigateFromJavDetail(() => handleVideoTagClick(item))}
          />
        </StudioDetailNavigationContext.Provider>
      ) : null}
      {configLoaded && hydrated && studioDetailId ? (
        <JavStudioDetailModal
          key={studioDetailKey}
          studioId={studioDetailId}
          initialItem={studioDetailItem}
          onLoaded={cacheStudioDetail}
          initialState={studioDetailState}
          onStateChange={saveStudioDetailState}
          onClose={closeStudioDetail}
          onSelectStudio={(studio) =>
            navigateFromStudioDetail(() =>
              handleSelectStudio(studio, { reset: resetStudioDetailFilters })
            )
          }
          onSelectSeries={(series) =>
            navigateFromStudioDetail(() =>
              handleSelectSeries(series, { reset: resetStudioDetailFilters })
            )
          }
          onSelectPrefix={(prefix) =>
            navigateFromStudioDetail(() =>
              handleSelectJavPrefix(prefix, { reset: resetStudioDetailFilters })
            )
          }
          onOpenSeriesFavorites={(series) => handleOpenFavoriteModal('series', series)}
          buildJavUrl={(options) => buildJavUrl({ ...options, reset: resetStudioDetailFilters })}
        />
      ) : null}

      <DownloadView
        open={downloadOpen}
        onClose={() => setDownloadOpen(false)}
        onToast={showToast}
      />

      <JavQueryEditorModal
        open={javQueryEditorOpen}
        onClose={() => setJavQueryEditorOpen(false)}
        onApply={handleApplyJavQuery}
        presets={javFilterPresets}
        onSavePreset={handleSaveJavFilterPreset}
        onDeletePreset={handleDeleteJavFilterPreset}
        search={javSearchTerm}
        idolIds={javIdolIds}
        idolOptions={javIdolFilterOptions}
        tagIds={javTags}
        tagOptions={displayJavTagOptions}
        studioId={javStudioId}
        studioName={javStudioName}
        seriesId={javSeriesId}
        seriesName={javSeriesName}
        prefix={javPrefix}
        soloOnly={javSoloOnly}
        actorCounts={javActorCounts}
        movieType={javMovieType}
        preferChineseName={configFlag(config?.jav_idol_prefer_chinese_name)}
        showSimplifiedTags={configFlag(config?.jav_tag_show_simplified)}
        favoriteGroupId={javFavoriteGroupId}
        favoriteRatingEnabled={javFavoriteRatingEnabled}
        favoriteRatingMin={javFavoriteRatingMin}
        favoriteRatingMax={javFavoriteRatingMax}
        watched={javWatched}
        favoriteOnly={javFavoriteOnly}
        favoriteExclude={javFavoriteExclude}
        favoriteActress={javFavoriteActress}
        favoriteActressExclude={javFavoriteActressExclude}
        workAgeEnabled={javWorkAgeEnabled}
        workAgeMin={javWorkAgeMin}
        workAgeMax={javWorkAgeMax}
        orgasmMin={javOrgasmMin}
      />

      <VideoScreenshotsModal
        video={screenshotsVideo}
        playerHotkeys={config?.player_hotkeys}
        allowSetCover={screenshotsAllowSetCover}
        onClose={() => setScreenshotsVideo(null)}
        onPlayAtTime={playVideoFromTime}
        onCoverChanged={handleVideoCoverChanged}
      />

      <PlayerModal
        video={playerVideo}
        playlist={playerPlaylist}
        currentIndex={playerIndex}
        onSelectVideo={selectPlayerVideo}
        startTime={playerStartTime}
        resumePlayback={configFlag(config?.browser_player_resume_playback, true)}
        subtitleEnabled={configFlag(config?.subtitle_auto_download)}
        hotkeys={config?.player_hotkeys}
        showHotkeyHint={configFlag(config?.browser_player_show_hotkey_hint, true)}
        onClose={closePlayer}
      />

      <VideoScrapeModal
        open={Boolean(scrapeSettingsVideo)}
        video={scrapeSettingsVideo}
        saving={scrapeSettingsSaving}
        onClose={() => {
          if (!scrapeSettingsSaving) setScrapeSettingsVideo(null)
        }}
        onSave={handleSaveScrapeSettings}
        onFetchPossibleCodes={handleFetchScrapePossibleCodes}
        onManualScrape={handleManualScrape}
        onLinkExistingJav={handleLinkExistingJav}
      />

      {displaySettingsTab && (
        <DisplaySettings
          onClose={() => setDisplaySettingsTab(null)}
          onError={showCenterToast}
          onWaterfallChange={setWaterfallMode}
          initialTab={displaySettingsTab}
        />
      )}

      <JavVideoPickerModal
        open={javVideoPickerOpen}
        title={javVideoPickerTitle}
        onClose={closeJavVideoPicker}
        item={javVideoPickerItem}
        choices={javVideoChoices}
        emptyText={javVideoPickerEmptyText}
        action={javVideoPickerAction}
        buildVideoFullPath={buildVideoFullPath}
        isVideoOpenable={isVideoOpenable}
        onSelectVideo={handleSelectJavVideo}
      />

      <JavFavoriteModal
        open={idolFavoriteModalOpen}
        entityType={favoriteModalEntityType}
        idol={idolFavoriteModalItem}
        groups={favoriteGroupsByType?.[favoriteModalEntityType] || []}
        selectedIds={idolFavoriteSelectedIds}
        loading={
          idolFavoriteModalLoading ||
          Boolean(favoriteGroupsLoadingByType?.[favoriteModalEntityType])
        }
        saving={idolFavoriteModalSaving}
        error={idolFavoriteModalError || favoriteGroupsErrorByType?.[favoriteModalEntityType] || ''}
        onClose={handleCloseIdolFavoriteModal}
        onCreateGroup={(name) => handleCreateFavoriteGroup(name, favoriteModalEntityType)}
        onSave={handleSaveIdolFavoriteGroups}
        preferChineseName={configFlag(config?.jav_idol_prefer_chinese_name)}
      />

      <JavFavoriteManageModal
        open={idolFavoriteManageOpen}
        entityType={favoriteManageEntityType}
        groups={favoriteGroupsByType?.[favoriteManageEntityType] || []}
        selectedGroupId={activeFavoriteGroupId(favoriteManageEntityType)}
        initialEditGroupId={idolFavoriteManageEditGroupId}
        loading={Boolean(favoriteGroupsLoadingByType?.[favoriteManageEntityType])}
        onClose={() => {
          setIdolFavoriteManageOpen(false)
          setIdolFavoriteManageEditGroupId(null)
        }}
        onCreateGroup={(name) => handleCreateFavoriteGroup(name, favoriteManageEntityType)}
        onReorderGroups={handleReorderIdolFavoriteGroups}
        onRenameGroup={handleRenameIdolFavoriteGroup}
        onDeleteGroup={handleDeleteIdolFavoriteGroup}
        onLoadGroupIdols={handleLoadIdolFavoriteGroupIdols}
        onReorderGroupIdols={handleReorderIdolFavoriteGroupIdols}
        onRemoveGroupIdols={handleRemoveIdolFavoriteGroupIdols}
        preferChineseName={configFlag(config?.jav_idol_prefer_chinese_name)}
      />

      <JavVideoPickerModal
        open={locationPickerOpen}
        title={
          locationPickerAction === 'reveal'
            ? zh('选择定位文件', 'Choose a file to reveal')
            : locationPickerAction === 'open'
              ? alternatePlayer === 'mpv'
                ? zh('选择使用MPV播放器播放的文件', 'Choose a file to play with MPV player')
                : alternatePlayer === 'system'
                  ? zh('选择使用系统播放器播放的文件', 'Choose a file to play with system player')
                  : zh('选择使用网页播放器播放的文件', 'Choose a file to play in the web player')
              : defaultPlayer === 'system'
                ? zh('选择使用系统播放器播放的文件', 'Choose a file to play with system player')
                : defaultPlayer === 'browser'
                  ? zh('选择使用网页播放器播放的文件', 'Choose a file to play in the web player')
                  : zh('选择使用MPV播放器播放的文件', 'Choose a file to play with MPV player')
        }
        onClose={closeLocationPicker}
        item={locationPickerItem}
        choices={locationPickerChoices}
        emptyText={zh('暂无可用文件', 'No available files')}
        action={locationPickerAction}
        buildVideoFullPath={buildVideoFullPath}
        isVideoOpenable={isVideoOpenable}
        onSelectVideo={handleSelectVideoLocation}
      />

      <JavSelectionOpsModal
        open={javSelection.opsOpen}
        busy={javSelection.busy}
        onClose={javSelection.closeOps}
        items={javSelection.selectedList}
        bulkPlaybackEnabled={bulkPlaybackEnabled}
        playing={javSelection.playing}
        onRemoveSelected={javSelection.remove}
        onPlaySelected={javSelection.playSelected}
        onOpenTags={javSelection.openTags}
        onOpenFavorites={javSelection.openFavorites}
      />

      <JavSelectionFavoritesModal
        open={javSelection.favoritesOpen}
        selectedCount={javSelection.count}
        groups={favoriteGroupsByType?.jav || []}
        selectedIds={javSelection.favoriteChoices}
        onToggleChoice={javSelection.toggleFavorite}
        onCreateGroup={(name) => handleCreateFavoriteGroup(name, 'jav')}
        onClose={javSelection.closeFavorites}
        onConfirm={javSelection.applyFavorites}
        onReload={() => loadJavFavoriteGroups('jav', { force: true })}
        loading={Boolean(favoriteGroupsLoadingByType?.jav)}
        saving={javSelection.favoritesSaving}
        loadError={favoriteGroupsErrorByType?.jav}
        error={javSelection.favoriteError}
      />

      <JavSelectionTagsModal
        open={javSelection.tagsOpen}
        selectedCount={javSelection.count}
        tags={displayJavTagOptions.filter(isUserJavTag)}
        selectedIds={javSelection.tagChoices}
        onToggleChoice={javSelection.toggleTag}
        onClose={javSelection.closeTags}
        onConfirm={javSelection.applyTags}
        saving={javSelection.saving}
      />

      <SelectionOpsModal
        open={selectionOpsOpen}
        onClose={() => setSelectionOpsOpen(false)}
        selectedList={selectedList}
        selectedCount={selectedCount}
        selectedJavCount={selectedJavIds.length}
        bulkPlaybackEnabled={bulkPlaybackEnabled}
        playing={selectionPlaying}
        deleting={selectionDeleting}
        onRemoveSelected={handleRemoveSelectedVideo}
        onPlaySelected={handlePlaySelection}
        onOpenTags={() => {
          loadTags()
          setSelectionTagAction('add')
          setSelectionTagChoices([])
          setSelectionTagsOpen(true)
        }}
        onOpenJavTags={() => {
          loadJavTags()
          setSelectionJavTagChoices([])
          setSelectionJavTagsOpen(true)
        }}
        onOpenRemoveTags={() => {
          loadTags()
          setSelectionTagAction('remove')
          setSelectionTagChoices([])
          setSelectionTagsOpen(true)
        }}
        onDeleteSelected={handleDeleteSelection}
      />

      <SelectionTagsModal
        open={selectionTagsOpen}
        onClose={handleSelectionTagsClose}
        tags={tags}
        action={selectionTagAction}
        selectedChoices={selectionTagChoices}
        onToggleChoice={handleSelectionTagChoiceToggle}
        onConfirm={handleApplySelectionTags}
        confirmDisabled={!selectionTagChoices.length || selectedVideoIds.size === 0}
      />

      <SelectionJavTagsModal
        open={selectionJavTagsOpen}
        items={selectedList}
        tags={displayJavTagOptions.filter((tag) => isUserJavTag(tag))}
        selectedIds={selectionJavTagChoices}
        onToggleChoice={handleSelectionJavTagChoiceToggle}
        onCreateTag={async (name) => {
          const tag = await createJavTag(name)
          await loadJavTags({ force: true })
          return tag
        }}
        onClose={handleSelectionJavTagsClose}
        onConfirm={handleApplySelectionJavTags}
        saving={selectionJavTagSaving}
      />

      <TagPickerModal
        open={Boolean(tagPickerFor)}
        tags={tags}
        selectedIds={tagPickerSelected}
        onToggleChoice={handleTagPickerToggle}
        onCreateTag={createTag}
        onClose={handleTagPickerClose}
        onSave={handleApplyTags}
        saveDisabled={!tagPickerDirty}
      />

      <VideoTagManager
        open={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        tagModalApplyMode={tagModalApplyMode}
      />
      <JavTagManager
        open={javTagModalOpen}
        onClose={() => setJavTagModalOpen(false)}
        displayJavTagOptions={displayJavTagOptions}
        applyJavTagFilter={(ids) => applyJavTagFilter(ids, { reset: true })}
      />
      <GlobalSettings
        onToast={showToast}
        open={globalSettingsOpen}
        initialSection={settingsInitialSection}
        onClose={() => {
          setGlobalSettingsOpen(false)
          setSettingsInitialSection('')
        }}
      />
      <DirectoryScanStatus
        onManage={() => {
          setSettingsInitialSection('directories')
          setGlobalSettingsOpen(true)
        }}
      />
      <Toast
        key={toastId}
        open={Boolean(toastMessage)}
        message={toastMessage}
        duration={toastDuration}
        onClose={closeToast}
      />
      <Toast
        centered
        open={Boolean(centerToastMessage)}
        message={centerToastMessage}
        onClose={closeCenterToast}
      />
    </div>
  )
}
