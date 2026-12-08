import { isActorListTab } from '@/utils/actorTabs'
import { useShallow } from 'zustand/react/shallow'
import { useStore, videoSelectionKey } from '@/store'
import { useState, useEffect, useCallback } from 'react'
import useApplicationData from '@/query/useApplicationData'
import useLibraryRoute from '@/navigation/useLibraryRoute'
import useListDisplay from '@/query/useListDisplay'
import useWebHotkeys from '@/navigation/useWebHotkeys'
import BackToTopButton from '@/shared/ui/BackToTopButton'
import JavTagFilter from '@/features/jav/components/JavTagFilter'
import { pinnedList } from '@/state/pinnedBridge'
import useLibraryFilters from '@/navigation/useLibraryFilters'
import useNotifications from '@/features/notifications/hooks/useNotifications'
import useVideoTagEditor from '@/features/tags/hooks/useVideoTagEditor'
import useVideoOperations from '@/features/video/hooks/useVideoOperations'
import usePlayback from '@/features/playback/hooks/usePlayback'
import useVideoSelection from '@/features/video/hooks/useVideoSelection'
import useFavoriteGroups from '@/features/favorites/hooks/useFavoriteGroups'
import useContentRestoration from '@/navigation/useContentRestoration'
import useSectionNavigation from '@/navigation/useSectionNavigation'
import useDocumentTitle from '@/shared/hooks/useDocumentTitle'
import { buildLibraryPageTitle, formatPageTitle } from '@/navigation/pageTitle'
import useJavSelection from '@/features/jav/hooks/useJavSelection'
import useDescriptionBackfill from '@/features/jav/hooks/useDescriptionBackfill'
import JavVideoDuplicatesModal from '@/features/jav/components/JavVideoDuplicatesModal'
import SideTabs from '@/app/layout/SideTabs'
import GlobalSearchModal from '@/app/layout/GlobalSearchModal'
import JavStatsPage from '@/features/jav/components/JavStatsPage'
import JavHistoryView from '@/features/jav/components/JavHistoryView'
import { JavVideoManagerModal } from '@/features/jav/components/JavVideoManagerModal'
import TopBar from '@/app/layout/TopBar'
import {
  createDefaultIdolProfileFilters,
  normalizeIdolProfileFilters,
  isUserJavTag,
} from '@/constants/jav'
import { StudioDetailNavigationContext } from '@/navigation/studioDetailNavigation'
import { JavDetailNavigationContext } from '@/navigation/javDetailNavigation'
import { IdolDetailNavigationContext } from '@/navigation/idolDetailNavigation'
import JavRoute from '@/routes/JavRoute'
import VideoRoute from '@/routes/VideoRoute'
import JavDetailRoute from '@/features/jav/components/JavDetailRoute'
import JavStudioDetailModal from '@/features/jav/components/JavStudioDetailModal'
import DownloadView from '@/features/downloads/components/DownloadView'
import JavQueryEditorModal from '@/features/jav/components/JavQueryEditorModal'
import {
  readFilterPresets,
  upsertFilterPreset,
  removeFilterPreset,
} from '@/features/jav/filterPresets'
import { configFlag } from '@/utils/config'
import { getErrorMessage } from '@/utils/errors'
import VideoScreenshotsModal from '@/features/video/components/VideoScreenshotsModal'
import PlayerModal from '@/features/playback/components/PlayerModal'
import VideoScrapeSettingsModal from '@/features/video/components/VideoScrapeSettingsModal'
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
import { createJavTag, fetchJavItem } from '@/features/jav/api'
import TagPickerModal from '@/features/tags/components/TagPickerModal'
import JavTagManager from '@/features/tags/components/JavTagManager'
import GlobalSettings from '@/features/settings/components/GlobalSettings'
import Toast from '@/shared/ui/Toast'

// 清空搜索时把 URL 里的 search 参数一并去掉，避免导航恢复时又把它写回状态。
function stripSearchParam(navigate) {
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('search')) return
    url.searchParams.delete('search')
    const next = `${url.pathname}${url.search}`
    if (typeof navigate === 'function') navigate(next, { replace: true })
    else window.history.replaceState(window.history.state, '', next)
  } catch {
    /* 忽略 */
  }
}

import { useNavigate } from 'react-router-dom'

export default function App() {
  const navigate = useNavigate()
  useDescriptionBackfill()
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
    javWatched,
    javActorCounts,
    javMovieType,
    javFavoriteRatingEnabled,
    javFavoriteRatingMin,
    javFavoriteRatingMax,
    videoFavoriteRatingEnabled,
    videoFavoriteRatingMin,
    videoFavoriteRatingMax,
    javFavoriteGroupId,
    javItems,
    loadJavTags,
    idolProfileFilters,
    idolRetired: javIdolRetired,
    idolFavorite: javIdolFavorite,
    javFavoriteOnly: javFavoriteOnlyState,
    javFavoriteActress: javFavoriteActressState,
    javWorkAgeEnabled: javWorkAgeEnabledState,
    javWorkAgeMin: javWorkAgeMinState,
    javWorkAgeMax: javWorkAgeMaxState,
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
      javWatched: s.javWatched,
      javActorCounts: s.javActorCounts,
      javMovieType: s.javMovieType,
      javFavoriteRatingEnabled: s.javFavoriteRatingEnabled,
      javFavoriteRatingMin: s.javFavoriteRatingMin,
      javFavoriteRatingMax: s.javFavoriteRatingMax,
      videoFavoriteRatingEnabled: s.videoFavoriteRatingEnabled,
      videoFavoriteRatingMin: s.videoFavoriteRatingMin,
      videoFavoriteRatingMax: s.videoFavoriteRatingMax,
      javFavoriteGroupId: s.javFavoriteGroupId,
      javItems: s.javItems,
      loadJavTags: s.loadJavTags,
      idolProfileFilters: s.idolProfileFilters,
      idolRetired: s.idolRetired || '',
      idolFavorite: Boolean(s.idolFavorite),
      javFavoriteOnly: Boolean(s.javFavoriteOnly),
      javFavoriteActress: Boolean(s.javFavoriteActress),
      javWorkAgeEnabled: Boolean(s.javWorkAgeEnabled),
      javWorkAgeMin: s.javWorkAgeMin,
      javWorkAgeMax: s.javWorkAgeMax,
      favoriteGroupsByType: s.favoriteGroupsByType,
      favoriteGroupsLoadingByType: s.favoriteGroupsLoadingByType,
      favoriteGroupsErrorByType: s.favoriteGroupsErrorByType,
      loadJavFavoriteGroups: s.loadJavFavoriteGroups,
    }))
  )

  const [tagModalOpen, setTagModalOpen] = useState(false)

  const [displaySettingsTab, setDisplaySettingsTab] = useState(null)
  const [globalSettingsOpen, setGlobalSettingsOpen] = useState(false)
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [videoDuplicatesOpen, setVideoDuplicatesOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  // 历史页 / 统计页各自的搜索词（顶部搜索框在这两页只搜本页内容）
  const [historyQuery, setHistoryQuery] = useState('')
  const [statsQuery, setStatsQuery] = useState('')
  const [statsOpen, setStatsOpen] = useState(() => {
    try {
      return window.localStorage.getItem('javboss.statsOpen') === '1'
    } catch {
      return false
    }
  })
  // Remember the stats view only when the user switches in or out of it, so a
  // reload lands back on the same page instead of always the JAV list.
  const rememberStatsOpen = (open) => {
    setStatsOpen(open)
    try {
      window.localStorage.setItem('javboss.statsOpen', open ? '1' : '0')
    } catch {
      // Private mode: the flag simply is not remembered.
    }
  }
  const [javTagModalOpen, setJavTagModalOpen] = useState(false)

  const [javQueryEditorOpen, setJavQueryEditorOpen] = useState(false)
  // 固定筛选：只影响请求参数，不动筛选状态
  const pinnedJavFilters = useStore(useShallow((state) => pinnedList(state, 'jav')))
  const togglePinnedFilter = useStore((state) => state.togglePinnedFilter)
  const pinnedJavItems = pinnedJavFilters.map((pin) => ({
    key: `pin-${pin.field}-${pin.value}`,
    field: pin.field,
    value: pin.value,
    label: pin.label || `${pin.field}: ${pin.value}`,
    onRemove: () => togglePinnedFilter('jav', pin),
  }))
  const [javFilterPresets, setJavFilterPresets] = useState(() => readFilterPresets())
  // 悬浮卡里的「视频管理」：在 App 层弹管理弹层，播放历史/统计页也能用
  const [hoverVideoManagerItem, setHoverVideoManagerItem] = useState(null)
  // 删除视频后 store 里的 javItems 已经同步，弹层里这份是打开时的快照，重新拉一次
  useEffect(() => {
    const id = Number(hoverVideoManagerItem?.id)
    if (!id) return undefined
    let cancelled = false
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.javContentVersion === prev.javContentVersion) return
      fetchJavItem(id)
        .then((fresh) => {
          if (!cancelled) setHoverVideoManagerItem(fresh)
        })
        .catch(() => {})
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [hoverVideoManagerItem?.id])

  const [searchInput, setSearchInput] = useState('')
  const [javSearchInput, setJavSearchInput] = useState('')

  const { configLoaded, directoryStateKey } = useApplicationData()

  const {
    hydrated,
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
  } = useLibraryRoute({ setJavSearchInput, setSearchInput, configLoaded })
  const { waterfallModes, forceReloadVideos, forceReloadJavByTab, setWaterfallMode } =
    useListDisplay({ configLoaded, hydrated })

  const isJavMode = viewMode === 'jav'
  useWebHotkeys({ isJavMode, waterfallModes, setJavQueryEditorOpen })

  useEffect(() => {
    if (javTab !== 'download') return
    setDownloadOpen(true)
    useStore.getState().clearLegacyDownloadTab()
  }, [javTab])

  const {
    handleVideoTagClick,
    applyJavTagFilter,
    displayJavTagOptions,
    javIdolFilterOptions,
    searchHref,
    javSearchHref,
    handleJavRandomClick,
    handleVideoRandomClick,
    handleFavoriteRatingEnabledChange,
    handleFavoriteRatingRangeChange,
    handleIdolProfileFilterChange,
    handleIdolRetiredChange,
    handleIdolFavoriteChange,
    handleJavFavoriteChange,
    handleJavFavoriteActressChange,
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

  const buildJavFilterPresetQuery = useCallback(
    () => ({
      search: javSearchTerm,
      prefix: javPrefix,
      idolIds: javIdolIds,
      tagIds: javTags,
      studio:
        javStudioId === null || javStudioId === undefined
          ? null
          : { id: javStudioId, name: javStudioName },
      series: javSeriesId ? { id: javSeriesId, name: javSeriesName } : null,
      soloOnly: javSoloOnly,
      watched: javWatched,
      favoriteRatingEnabled: javFavoriteRatingEnabled,
      favoriteRatingMin: javFavoriteRatingMin,
      favoriteRatingMax: javFavoriteRatingMax,
      favoriteOnly: Boolean(javFavoriteOnlyState),
      favoriteActress: Boolean(javFavoriteActressState),
      favoriteGroupId: Number(javFavoriteGroupId) > 0 ? Number(javFavoriteGroupId) : null,
    }),
    [
      javFavoriteOnlyState,
      javFavoriteActressState,
      javFavoriteGroupId,
      javFavoriteRatingEnabled,
      javFavoriteRatingMax,
      javFavoriteRatingMin,
      javIdolIds,
      javPrefix,
      javSearchTerm,
      javSeriesId,
      javSeriesName,
      javSoloOnly,
      javStudioId,
      javStudioName,
      javTags,
      javWatched,
    ]
  )

  const handleSaveJavFilterPreset = useCallback(
    (name, query) => {
      setJavFilterPresets((current) =>
        upsertFilterPreset(current, name, query || buildJavFilterPresetQuery())
      )
    },
    [buildJavFilterPresetQuery]
  )

  const handleDeleteJavFilterPreset = useCallback((id) => {
    setJavFilterPresets((current) => removeFilterPreset(current, id))
  }, [])

  const handleApplyJavFilterPreset = useCallback(
    (preset) => {
      if (!preset?.query) return
      // Reuse the query-editor apply path so presets and manual edits end up in
      // exactly the same store/URL state.
      handleApplyJavQuery(preset.query)
    },
    [handleApplyJavQuery]
  )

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
    setTagModalOpen(true)
  }, [])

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
  } = useFavoriteGroups({
    isJavMode,
    saveScrollBeforeUrlStateChange,
    setJavSearchInput,
    setSearchInput,
  })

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

  // 检查重复视频弹窗里的「重复」按钮：等同于点自定义标签「重复」
  const handleShowDuplicateTag = useCallback(() => {
    const tag = (displayJavTagOptions || []).find(
      (item) => String(item?.name || '').trim() === '重复'
    )
    setVideoDuplicatesOpen(false)
    if (tag) {
      handleJavTagClick(tag)
      return
    }
    loadJavTags()
      .then(() => {
        const next = (useStore.getState().javTagOptions || []).find(
          (item) => String(item?.name || '').trim() === '重复'
        )
        if (next) handleJavTagClick(next)
      })
      .catch(() => {})
  }, [displayJavTagOptions, handleJavTagClick, loadJavTags])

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

  return (
    <div className="app-shell min-h-screen">
      <JavVideoDuplicatesModal
        open={videoDuplicatesOpen}
        onClose={() => setVideoDuplicatesOpen(false)}
        onShowDuplicateTag={handleShowDuplicateTag}
      />
      <JavVideoManagerModal
        open={Boolean(hoverVideoManagerItem)}
        item={hoverVideoManagerItem}
        openFileLabel={alternatePlayerLabel}
        onClose={() => setHoverVideoManagerItem(null)}
        onPlay={handleOpenPlayer}
        onOpenFile={handleOpenAlternatePlayer}
        onRevealFile={handleRevealVideoFile}
        onOpenTagPicker={openTagEditor}
        onOpenScreenshots={openJavScreenshots}
        onOpenScrapeSettings={handleOpenScrapeSettings}
        onRenameVideo={handleRenameVideo}
        onDeleteVideo={handleDeleteVideo}
        onTagClick={handleVideoTagClick}
      />
      <SideTabs
        activeTab={historyOpen ? 'history' : statsOpen ? 'stats' : isJavMode ? javTab : 'video'}
        buildJavPrefixUrl={(item) =>
          buildJavUrl({
            page: 1,
            tab: 'list',
            search: '',
            idolIds: [],
            tagIds: [],
            studioId: item?.include_studio_filter ? item?.studio_id || 0 : null,
            studioName: item?.include_studio_filter ? item?.studio_name || '' : '',
            seriesId: null,
            prefix: item?.prefix || '',
            soloOnly: false,
            watched: '',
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
        onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
        onOpenDownload={() => setDownloadOpen(true)}
        onOpenStats={() => {
          setHistoryOpen(false)
          rememberStatsOpen(true)
        }}
        onOpenHistory={() => {
          rememberStatsOpen(false)
          setHistoryOpen(true)
        }}
        onOpenGlobalSettings={() => setGlobalSettingsOpen(true)}
        onOpenDisplaySettings={openDisplaySettings}
        onOpenJavTagModal={isJavMode ? handleOpenJavTagModal : handleOpenTagModal}
        onJavPrefixClick={handleSelectJavPrefix}
        onSelectTab={(tab) => {
          setHistoryOpen(false)
          rememberStatsOpen(false)
          handleSelectSideTab(tab)
        }}
        showDirectorySetupHint={showDirectorySetupHint}
      />
      <TopBar
        buildFavoriteGroupUrl={(groupId) => {
          const parsedGroupId = Number(groupId)
          const targetGroupId =
            Number.isFinite(parsedGroupId) && parsedGroupId > 0 ? parsedGroupId : null
          const parsedCurrentGroupId = Number(activeSelectedFavoriteGroupId)
          const currentGroupId =
            Number.isFinite(parsedCurrentGroupId) && parsedCurrentGroupId > 0
              ? parsedCurrentGroupId
              : null
          if (!isJavMode) {
            if (targetGroupId === currentGroupId) {
              return buildVideoUrl({ page: 1 })
            }
            return buildVideoUrl({
              page: 1,
              search: '',
              tagIds: [],
              directoryId: null,
              subdirectory: '',
              random: false,
              tempSort: '',
              favoriteGroupId: targetGroupId,
              favoriteRatingEnabled: false,
            })
          }
          if (targetGroupId === currentGroupId) {
            // 再点一次已选中的收藏夹 = 取消筛选
            return buildJavUrl({
              page: 1,
              tab: javTab,
              favoriteGroupId: null,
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
            watched: '',
            actorCounts: [],
            movieType: '',
            favoriteRatingEnabled: false,
            idolProfileFilters: createDefaultIdolProfileFilters(),
            idolRetired: '',
            idolFavorite: false,
            favoriteOnly: false,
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
        favoriteRatingEnabled={isJavMode ? javFavoriteRatingEnabled : videoFavoriteRatingEnabled}
        favoriteRatingMin={isJavMode ? javFavoriteRatingMin : videoFavoriteRatingMin}
        favoriteRatingMax={isJavMode ? javFavoriteRatingMax : videoFavoriteRatingMax}
        idolProfileFilters={idolProfileFilters}
        filterItems={
          activeSelectedFavoriteGroupId && activeFavoriteGroups.find((g) => Number(g.id) === Number(activeSelectedFavoriteGroupId))
            ? [
                ...activeFilterItems,
                {
                  key: 'jav-favorite-group',
                  label: `收藏夹: ${
                    activeFavoriteGroups.find((g) => Number(g.id) === Number(activeSelectedFavoriteGroupId))?.name || ''
                  }`,
                  pin: {
                    field: 'favoriteGroupId',
                    value: Number(activeSelectedFavoriteGroupId),
                    label:
                      activeFavoriteGroups.find((g) => Number(g.id) === Number(activeSelectedFavoriteGroupId))
                        ?.name || '',
                  },
                  onRemove: () => handleFavoriteGroupSelect(activeFavoriteEntityType, null),
                },
              ]
            : activeFilterItems
        }
        hasActiveControlFilter={
          (!isJavMode && videoFavoriteRatingEnabled) ||
          (isJavMode &&
            ((javTab === 'list' &&
              (javFavoriteRatingEnabled ||
                javFavoriteActressState ||
                javFavoriteOnlyState ||
                Boolean(activeSelectedFavoriteGroupId))) ||
              (isActorListTab(javTab) &&
                (Boolean(String(javSearchTerm || '').trim()) ||
                  // 只在收藏夹 / 只看收藏 时也要能一键清空，否则上方不出现「清空」。
                  Boolean(javIdolFavorite) ||
                  Boolean(activeSelectedFavoriteGroupId) ||
                  Object.values(normalizeIdolProfileFilters(idolProfileFilters)).some(
                    (value) => value.enabled
                  ))) ||
              ((javTab === 'studio' || javTab === 'series') &&
                Boolean(activeSelectedFavoriteGroupId))))
        }
        isJavMode={isJavMode}
        javFilterPresets={isJavMode ? javFilterPresets : []}
        javSearchHref={javSearchHref}
        javSearchInput={historyOpen ? historyQuery : statsOpen ? statsQuery : javSearchInput}
        javTab={javTab}
        statsOpen={statsOpen}
        onOpenVideoDuplicates={() => setVideoDuplicatesOpen(true)}
        pinnedItems={isJavMode && javTab === 'list' ? pinnedJavItems : []}
        onTogglePin={(pin, label) => togglePinnedFilter('jav', { ...pin, label })}
        javTagFilter={
          isJavMode && javTab === 'list' ? (
            <JavTagFilter onApply={applyJavTagFilter} />
          ) : null
        }
        onClearFilters={handleClearActiveFilters}
        onFavoriteGroupSelect={(groupId) =>
          handleFavoriteGroupSelect(activeFavoriteEntityType, groupId)
        }
        onFavoriteRatingEnabledChange={handleFavoriteRatingEnabledChange}
        onFavoriteRatingRangeChange={handleFavoriteRatingRangeChange}
        onIdolProfileFilterChange={handleIdolProfileFilterChange}
        idolRetired={javIdolRetired}
        onIdolRetiredChange={handleIdolRetiredChange}
        idolFavorite={javIdolFavorite}
        onIdolFavoriteChange={handleIdolFavoriteChange}
        javFavorite={javFavoriteOnlyState}
        javFavoriteActress={javFavoriteActressState}
        onJavFavoriteActressChange={handleJavFavoriteActressChange}
        onJavFavoriteChange={handleJavFavoriteChange}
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
        onApplyJavFilterPreset={
          isJavMode && javTab === 'list' ? handleApplyJavFilterPreset : null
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
        historyOpen={historyOpen}
        onSearchInputChange={(value) => {
          if (historyOpen) return setHistoryQuery(value)
          if (statsOpen) return setStatsQuery(value)
          // 清空输入框时必须同时清掉导航里的搜索字段，否则固定项会把旧条件一直带着。
          if (useStore.getState().viewMode === 'jav') {
            setJavSearchInput(value)
            if (value === '') {
              useStore.getState().setJavSearchTerm('')
              stripSearchParam(navigate)
            }
            return
          }
          setSearchInput(value)
          if (value === '') {
            useStore.getState().updateQuery({ searchTerm: '' })
            stripSearchParam(navigate)
          }
        }}
        onSubmitSearch={historyOpen || statsOpen ? () => {} : isJavMode ? submitJavSearch : submitSearch}
        searchHref={searchHref}
        searchInput={historyOpen ? historyQuery : statsOpen ? statsQuery : searchInput}
        selectedCount={isJavMode ? javSelection.count : selectedCount}
        selectedFavoriteGroupId={activeSelectedFavoriteGroupId}
      />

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

            {historyOpen ? (
              <JavHistoryView
                query={historyQuery}
                cardActions={{ ...javCardActions, onOpenVideoManager: setHoverVideoManagerItem }}
                onOpenItem={openJavDetail}
                onOpenIdol={(idol) => {
                  setHistoryOpen(false)
                  handleSelectIdol(idol)
                }}
                onOpenStudio={(studio) => {
                  setHistoryOpen(false)
                  handleSelectStudio(studio)
                }}
                onOpenSeries={(series) => {
                  setHistoryOpen(false)
                  handleSelectSeries(series)
                }}
                onOpenTag={(tag) => {
                  setHistoryOpen(false)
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
                  rememberStatsOpen(false)
                  handleSelectIdol(idol)
                }}
              >
                <JavStatsPage
                  query={statsQuery}
                  cardActions={{ ...javCardActions, onOpenVideoManager: setHoverVideoManagerItem }}
                  onOpenStudio={(studio) => {
                    rememberStatsOpen(false)
                    handleSelectStudio(studio)
                  }}
                  onOpenSeries={(series) => {
                    rememberStatsOpen(false)
                    handleSelectSeries(series)
                  }}
                  onOpenTag={(tag) => {
                    rememberStatsOpen(false)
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
      <BackToTopButton
        enabled={
          !historyOpen &&
          !statsOpen &&
          !globalSettingsOpen &&
          !downloadOpen &&
          !javDetailId
        }
      />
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
          onSelectStudio={(studio) => navigateFromStudioDetail(() => handleSelectStudio(studio))}
          onSelectSeries={(series) => navigateFromStudioDetail(() => handleSelectSeries(series))}
          onSelectPrefix={(prefix) => navigateFromStudioDetail(() => handleSelectJavPrefix(prefix))}
          onOpenSeriesFavorites={(series) => handleOpenFavoriteModal('series', series)}
          buildJavUrl={buildJavUrl}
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
        watched={javWatched}
        actorCounts={javActorCounts}
        movieType={javMovieType}
        preferChineseName={configFlag(config?.jav_idol_prefer_chinese_name)}
        showSimplifiedTags={configFlag(config?.jav_tag_show_simplified)}
        favoriteGroupId={javFavoriteGroupId}
        favoriteOnly={javFavoriteOnlyState}
        favoriteActress={javFavoriteActressState}
        favoriteRatingEnabled={javFavoriteRatingEnabled}
        favoriteRatingMin={javFavoriteRatingMin}
        favoriteRatingMax={javFavoriteRatingMax}
        workAgeEnabled={javWorkAgeEnabledState}
        workAgeMin={javWorkAgeMinState}
        workAgeMax={javWorkAgeMaxState}
        presets={javFilterPresets}
        onSavePreset={handleSaveJavFilterPreset}
        onDeletePreset={handleDeleteJavFilterPreset}
      />

      <VideoScreenshotsModal
        video={screenshotsVideo}
        playerHotkeys={config?.player_hotkeys}
        allowSetCover={screenshotsAllowSetCover}
        onClose={() => setScreenshotsVideo(null)}
        onPlayAtTime={playVideoFromTime}
        onCoverChanged={handleVideoCoverChanged}
      />

      <GlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onOpenJav={(item) => openJavDetail(item)}
        onOpenIdol={(idol) => {
          setHistoryOpen(false)
          handleSelectIdol(idol)
        }}
        onOpenStudio={(studio) => handleSelectStudio(studio)}
        onOpenSeries={(series) => handleSelectSeries(series)}
        onOpenTag={(tag) => handleJavTagClick(tag)}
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

      <VideoScrapeSettingsModal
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

      <JavTagManager
        open={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        displayJavTagOptions={displayJavTagOptions}
        applyJavTagFilter={(tagIds) => {
          const ids = new Set((tagIds || []).map(Number))
          const names = (displayJavTagOptions || [])
            .filter((tag) => ids.has(Number(tag.id)))
            .map((tag) => tag.name)
          useStore.getState().setSelectedTags(names)
        }}
      />
      <JavTagManager
        open={javTagModalOpen}
        onClose={() => setJavTagModalOpen(false)}
        displayJavTagOptions={displayJavTagOptions}
        applyJavTagFilter={applyJavTagFilter}
      />
      <GlobalSettings
        onToast={showToast}
        open={globalSettingsOpen}
        onClose={() => setGlobalSettingsOpen(false)}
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