import {
  isActorListTab,
  actorTerms,
  ACTOR_GENDER_FEMALE,
  ACTOR_GENDER_MALE,
} from '@/utils/actorTabs'
import { getSeriesDisplayName, preferChineseSeries } from '@/features/jav/titleTranslation'
import { useStore } from '@/store'
import { useShallow } from 'zustand/react/shallow'
import { useState, useCallback, useEffect, useMemo } from 'react'
import { withJavTagDisplayName } from '@/utils/javTag'
import { configFlag } from '@/utils/config'
import { resolveJavIdols } from '@/features/jav/api'
import { generateRandomSeed } from '@/utils/urlState'
import {
  IDOL_PROFILE_FILTER_DEFINITIONS,
  normalizeIdolProfileFilters,
  normalizeJavActorCounts,
  normalizeJavMovieType,
  createDefaultIdolProfileFilters,
} from '@/constants/jav'
import { zh } from '@/utils/i18n'
import { getIdolDisplayName } from '@/utils/javIdol'
import { takeIdolJumpOrigin } from '@/navigation/idolJumpOrigin'

export default function useLibraryFilters({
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
}) {
  const {
    setSearchTerm,
    setSelectedTags,
    searchTerm,
    javSearchTerm,
    javTagOptions,
    config,
    idolItems,
    seriesItems,
    javItems,
    javTab,
    javIdolIds,
    loadJavRandom,
    selectedTags,
    randomMode,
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
    javFavoriteOnly,
    javFavoriteActress,
    javRandomMode,
    videoFavoriteRatingEnabled,
    videoFavoriteRatingMin,
    videoFavoriteRatingMax,
  } = useStore(
    useShallow((state) => ({
      setSearchTerm: state.setSearchTerm,
      setSelectedTags: state.setSelectedTags,
      searchTerm: state.searchTerm,
      javSearchTerm: state.javSearchTerm,
      javTagOptions: state.javTagOptions,
      config: state.config,
      idolItems: state.idolItems,
      seriesItems: state.seriesItems,
      javItems: state.javItems,
      javTab: state.javTab,
      javIdolIds: state.javIdolIds,
      loadJavRandom: state.loadJavRandom,
      selectedTags: state.selectedTags,
      randomMode: state.randomMode,
      javTags: state.javTags,
      javStudioId: state.javStudioId,
      javStudioName: state.javStudioName,
      javSeriesId: state.javSeriesId,
      javSeriesName: state.javSeriesName,
      javPrefix: state.javPrefix,
      javSoloOnly: state.javSoloOnly,
      javWatched: state.javWatched,
      javActorCounts: state.javActorCounts,
      javMovieType: state.javMovieType,
      javFavoriteRatingEnabled: state.javFavoriteRatingEnabled,
      javFavoriteOnly: Boolean(state.javFavoriteOnly),
      javFavoriteActress: Boolean(state.javFavoriteActress),
      javFavoriteRatingMin: state.javFavoriteRatingMin,
      javFavoriteRatingMax: state.javFavoriteRatingMax,
      javRandomMode: state.javRandomMode,
      videoFavoriteRatingEnabled: state.videoFavoriteRatingEnabled,
      videoFavoriteRatingMin: state.videoFavoriteRatingMin,
      videoFavoriteRatingMax: state.videoFavoriteRatingMax,
    }))
  )
  const [javResolvedIdols, setJavResolvedIdols] = useState({})

  const handleVideoTagClick = useCallback(
    (name) => {
      if (!name) return
      saveScrollBeforeUrlStateChange()
      setSearchTerm('', { resetPage: false, triggerLoad: false })
      setSelectedTags([name])
    },
    [saveScrollBeforeUrlStateChange, setSearchTerm, setSelectedTags]
  )

  const applyJavTagFilter = useCallback(
    (tagIds) => {
      const clean = Array.from(
        new Set(
          (tagIds || [])
            .map((id) => Number.parseInt(String(id), 10))
            .filter((value) => Number.isFinite(value) && value > 0)
        )
      )
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        viewMode: 'jav',
        videoTempSort: '',
        javTab: 'list',
        javTempSort: '',
        idolTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javIdolIds: [],
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javPrefix: '',
        javSoloOnly: false,
        javWatched: '',
        javActorCounts: [],
        javMovieType: '',
        javFavoriteRatingEnabled: false,
        javFavoriteRatingMin: 0.5,
        javFavoriteRatingMax: 5,
        idolFavoriteGroupId: null,
        javTags: clean,
        javSearchTerm: '',
        javPage: 1,
        idolPage: 1,
        studioPage: 1,
        seriesPage: 1,
      })
    },
    [saveScrollBeforeUrlStateChange]
  )

  useEffect(() => {
    setSearchInput(searchTerm)
  }, [searchTerm, setSearchInput])

  useEffect(() => {
    setJavSearchInput(javSearchTerm)
  }, [javSearchTerm, setJavSearchInput])

  const displayJavTagOptions = useMemo(
    () =>
      (javTagOptions || []).map((tag) =>
        withJavTagDisplayName(tag, configFlag(config?.jav_tag_show_simplified))
      ),
    [config?.jav_tag_show_simplified, javTagOptions]
  )

  const javTagNameMap = useMemo(
    () => new Map(displayJavTagOptions.map((tag) => [tag.id, tag.name])),
    [displayJavTagOptions]
  )

  const javIdolOptionMap = useMemo(() => {
    const map = new Map()
    const addIdol = (idol) => {
      const id = Number(idol?.id)
      if (!Number.isFinite(id) || id <= 0 || map.has(id)) return
      map.set(id, idol)
    }
    Object.values(javResolvedIdols || {}).forEach(addIdol)
    ;(idolItems || []).forEach(addIdol)
    ;(javItems || []).forEach((item) => {
      ;(item?.idols || []).forEach(addIdol)
    })
    return map
  }, [idolItems, javItems, javResolvedIdols])

  const javIdolFilterOptions = useMemo(
    () => Array.from(javIdolOptionMap.values()),
    [javIdolOptionMap]
  )

  useEffect(() => {
    setJavResolvedIdols({})
  }, [directoryStateKey])

  useEffect(() => {
    if (!isJavMode || javTab !== 'list' || javIdolIds.length === 0) return undefined
    const missingIds = javIdolIds
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0 && !javIdolOptionMap.has(id))
    if (missingIds.length === 0) return undefined

    let cancelled = false
    // A filter id can come from either the actress or the actor page, so resolve
    // both genders; the resolved gender also decides the filter chip label.
    Promise.all([
      resolveJavIdols(missingIds, ACTOR_GENDER_FEMALE),
      resolveJavIdols(missingIds, ACTOR_GENDER_MALE),
    ])
      .then(([femaleItems, maleItems]) => {
        if (cancelled) return
        const loaded = {}
        for (const idol of [...(femaleItems || []), ...(maleItems || [])]) {
          const id = Number(idol?.id)
          if (Number.isFinite(id) && id > 0) loaded[id] = idol
        }
        if (Object.keys(loaded).length > 0) {
          setJavResolvedIdols((current) => ({ ...current, ...loaded }))
        }
      })
      .catch((err) => {
        console.warn('resolve jav idol names failed', err)
      })

    return () => {
      cancelled = true
    }
  }, [isJavMode, javTab, javIdolIds, javIdolOptionMap, directoryStateKey])

  const searchHref = buildVideoUrl({
    search: searchInput,
    page: 1,
    tempSort: '',
  })

  const javSearchHref = buildJavUrl({
    search: javSearchInput,
    page: 1,
    tab: javTab,
    tempSort: '',
  })

  const handleJavRandomClick = useCallback(() => {
    const nextSeed = generateRandomSeed()
    useStore.getState().updateQuery({
      viewMode: 'jav',
      videoTempSort: '',
      javTab: 'list',
      idolTempSort: '',
      idolFavoriteGroupId: null,
      idolPage: 1,
      studioPage: 1,
      seriesPage: 1,
    })
    loadJavRandom(nextSeed)
  }, [loadJavRandom])

  const handleVideoRandomClick = useCallback(() => {
    const nextSeed = generateRandomSeed()
    useStore.getState().updateQuery({ viewMode: 'video' })
    useStore.getState().loadRandom(nextSeed)
  }, [])

  const updateVideoFilters = useCallback(
    (updates) => {
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        videoTempSort: '',
        page: 1,
        ...updates,
      })
    },
    [saveScrollBeforeUrlStateChange]
  )

  const updateJavFilters = useCallback(
    (updates) => {
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        javTempSort: '',
        idolTempSort: '',
        javPage: 1,
        ...updates,
      })
    },
    [saveScrollBeforeUrlStateChange]
  )

  const handleFavoriteRatingEnabledChange = useCallback(
    (enabled) => {
      if (!isJavMode) {
        updateVideoFilters({ videoFavoriteRatingEnabled: Boolean(enabled) })
        return
      }
      updateJavFilters({ javFavoriteRatingEnabled: Boolean(enabled) })
    },
    [isJavMode, updateJavFilters, updateVideoFilters]
  )

  const handleFavoriteRatingRangeChange = useCallback(
    (range) => {
      if (!Array.isArray(range) || range.length !== 2) return
      const min = Number(range[0])
      const max = Number(range[1])
      if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return
      // 0 表示「从未评分」，0–0 就是只看没有喜爱度的作品，照原样存。
      if (!isJavMode) {
        updateVideoFilters({
          videoFavoriteRatingEnabled: true,
          videoFavoriteRatingMin: min,
          videoFavoriteRatingMax: max,
        })
        return
      }
      updateJavFilters({
        javFavoriteRatingMin: min,
        javFavoriteRatingMax: max,
      })
    },
    [isJavMode, updateJavFilters, updateVideoFilters]
  )

  const handleIdolProfileFilterChange = useCallback(
    (key, updates) => {
      if (!IDOL_PROFILE_FILTER_DEFINITIONS.some((definition) => definition.key === key)) return
      const current = normalizeIdolProfileFilters(useStore.getState().idolProfileFilters)
      const next = normalizeIdolProfileFilters({
        ...current,
        [key]: { ...current[key], ...(updates || {}) },
      })
      updateJavFilters({ idolProfileFilters: next, idolPage: 1 })
    },
    [updateJavFilters]
  )

  const handleIdolRetiredChange = useCallback(
    (value) => {
      updateJavFilters({ idolRetired: value || '', idolPage: 1 })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteChange = useCallback(
    (value) => {
      updateJavFilters({ javFavoriteOnly: Boolean(value), javPage: 1 })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteActressChange = useCallback(
    (value) => {
      updateJavFilters({ javFavoriteActress: Boolean(value), javPage: 1 })
    },
    [updateJavFilters]
  )

  const handleIdolFavoriteChange = useCallback(
    (value) => {
      updateJavFilters({ idolFavorite: Boolean(value), idolPage: 1 })
    },
    [updateJavFilters]
  )

  const activeFilterItems = useMemo(() => {
    if (!isJavMode) {
      const items = []
      const activeSearch = String(searchTerm || '').trim()
      if (activeSearch) {
        items.push({
          key: 'video-search',
          label: zh(`搜索: ${activeSearch}`, `Search: ${activeSearch}`),
          onRemove: () => {
            setSearchInput('')
            updateVideoFilters({ searchTerm: '' })
          },
        })
      }
      selectedTags.forEach((name) => {
        items.push({
          key: `video-tag-${name}`,
          label: zh(`标签: ${name}`, `Tag: ${name}`),
          onRemove: () =>
            updateVideoFilters({ selectedTags: selectedTags.filter((tag) => tag !== name) }),
        })
      })
      if (videoFavoriteRatingEnabled) {
        const formatRating = (value) => {
          const rating = Number(value)
          return Number.isInteger(rating) ? String(rating) : rating.toFixed(1)
        }
        const range = `${formatRating(videoFavoriteRatingMin)}–${formatRating(videoFavoriteRatingMax)}`
        items.push({
          key: 'video-favorite-rating',
          label: zh(`喜爱度: ${range}`, `Favorite rating: ${range}`),
          onRemove: () =>
            updateVideoFilters({
              videoFavoriteRatingEnabled: false,
              videoFavoriteRatingMin: 0.5,
              videoFavoriteRatingMax: 5,
            }),
        })
      }
      if (randomMode) {
        items.push({
          key: 'video-random',
          label: zh('随机', 'Random'),
          onRemove: () => updateVideoFilters({ randomMode: false, randomSeed: null }),
        })
      }
      return items
    }

    const items = []
    if (isActorListTab(javTab)) return items
    const activeSearch = String(javSearchTerm || '').trim()
    if (activeSearch) {
      items.push({
        key: 'jav-search',
        label: zh(`搜索: ${activeSearch}`, `Search: ${activeSearch}`),
        pin: { field: 'javSearchTerm', value: activeSearch, label: zh(`搜索: ${activeSearch}`, `Search: ${activeSearch}`) },
        onRemove: () => {
          setJavSearchInput('')
          updateJavFilters({
            javSearchTerm: '',
            ...(isActorListTab(javTab)
              ? { idolPage: 1 }
              : javTab === 'studio'
                ? { studioPage: 1 }
                : javTab === 'series'
                  ? { seriesPage: 1 }
                  : {}),
          })
        },
      })
    }
    if (javTab !== 'list') return items

    javIdolIds.forEach((id) => {
      const idol = javIdolOptionMap.get(Number(id))
      const name = idol
        ? getIdolDisplayName(idol, configFlag(config?.jav_idol_prefer_chinese_name))
        : `#${id}`
      const terms = actorTerms(idol?.gender)
      items.push({
        key: `jav-idol-${id}`,
        label: zh(`${terms.zhNoun}: ${name}`, `${terms.enSingularCap}: ${name}`),
        pin: {
          field: 'idolIds',
          value: Number(id),
          label: zh(`${terms.zhNoun}: ${name}`, `${terms.enSingularCap}: ${name}`),
        },
        onRemove: () => {
          const nextIdolIds = javIdolIds.filter((item) => Number(item) !== Number(id))
          // Removing the last actor filter takes the user back to the actor list
          // they jumped in from, restored with the filters it was showing.
          const origin = nextIdolIds.length === 0 ? takeIdolJumpOrigin() : null
          updateJavFilters(
            origin
              ? { ...(origin.filters || {}), javIdolIds: [], javTab: origin.tab }
              : { javIdolIds: nextIdolIds }
          )
        },
      })
    })
    javTags.forEach((id) => {
      const name = javTagNameMap.get(id) || `#${id}`
      items.push({
        key: `jav-tag-${id}`,
        label: zh(`标签: ${name}`, `Tag: ${name}`),
        pin: { field: 'tagIds', value: Number(id), label: zh(`标签: ${name}`, `Tag: ${name}`) },
        onRemove: () =>
          updateJavFilters({ javTags: javTags.filter((item) => Number(item) !== Number(id)) }),
      })
    })
    if (javStudioId !== null) {
      const name =
        javStudioName || (javStudioId === 0 ? zh('未知片商', 'Unknown studio') : `#${javStudioId}`)
      items.push({
        key: 'jav-studio',
        label: zh(`片商: ${name}`, `Studio: ${name}`),
        pin: { field: 'studio', value: Number(javStudioId), label: name },
        onRemove: () => updateJavFilters({ javStudioId: null, javStudioName: '' }),
      })
    }
    if (javSeriesId) {
      const series =
        seriesItems.find((item) => Number(item.id) === Number(javSeriesId)) ||
        javItems.find((item) => Number(item.series?.id) === Number(javSeriesId))?.series
      const name =
        getSeriesDisplayName(series, preferChineseSeries(config)) ||
        javSeriesName ||
        `#${javSeriesId}`
      items.push({
        key: 'jav-series',
        label: zh(`系列: ${name}`, `Series: ${name}`),
        pin: { field: 'series', value: Number(javSeriesId), label: name },
        onRemove: () => updateJavFilters({ javSeriesId: null, javSeriesName: '' }),
      })
    }
    if (javPrefix) {
      items.push({
        key: 'jav-prefix',
        label: zh(`番号: ${javPrefix}`, `Code: ${javPrefix}`),
        pin: { field: 'javPrefix', value: javPrefix, label: zh(`番号: ${javPrefix}`, `Code: ${javPrefix}`) },
        onRemove: () => updateJavFilters({ javPrefix: '' }),
      })
    }
    if (javMovieType) {
      const labels = {
        censored: zh('有码', 'Censored'),
        uncensored: zh('无码', 'Uncensored'),
        unknown: zh('未知', 'Unknown'),
      }
      items.push({
        key: 'jav-movie-type',
        label: zh(`影片类型: ${labels[javMovieType]}`, `Movie type: ${labels[javMovieType]}`),
        pin: { field: 'javMovieType', value: javMovieType, label: zh(`影片类型: ${labels[javMovieType]}`, `Movie type: ${labels[javMovieType]}`) },
        onRemove: () => updateJavFilters({ javMovieType: '' }),
      })
    }
    if (javActorCounts?.length) {
      items.push({
        key: 'jav-actor-counts',
        pin: { field: 'javActorCounts', value: javActorCounts, label: zh(`女优数量: ${javActorCounts.join('、')}`, `Actress count: ${javActorCounts.join(',')}`) },
        label: zh(
          `女优数量: ${javActorCounts.map((count) => (count === 0 ? '无女优' : `${count} 人`)).join('、')}`,
          `Actress count: ${javActorCounts.map((count) => (count === 0 ? 'No actresses' : count)).join(', ')}`
        ),
        onRemove: () => updateJavFilters({ javActorCounts: [], javSoloOnly: false }),
      })
    } else if (javSoloOnly) {
      items.push({
        key: 'jav-solo',
        label: zh('单体作品', 'Solo works'),
        pin: { field: 'javSoloOnly', value: true, label: zh('单体作品', 'Solo works') },
        onRemove: () => updateJavFilters({ javSoloOnly: false }),
      })
    }
    if (javWatched) {
      items.push({
        key: 'jav-watched',
        label: javWatched === 'watched' ? zh('看过', 'Watched') : zh('没看过', 'Not watched'),
        onRemove: () => updateJavFilters({ javWatched: '' }),
      })
    }
    if (javFavoriteRatingEnabled) {
      const formatRating = (value) => {
        const rating = Number(value)
        return Number.isInteger(rating) ? String(rating) : rating.toFixed(1)
      }
      const onlyUnrated = Number(javFavoriteRatingMin) === 0 && Number(javFavoriteRatingMax) === 0
      const range = onlyUnrated
        ? zh('无喜爱度', 'Unrated')
        : `${formatRating(javFavoriteRatingMin)}–${formatRating(javFavoriteRatingMax)}`
      items.push({
        key: 'jav-favorite-rating',
        label: zh(`喜爱度: ${range}`, `Favorite rating: ${range}`),
        // Also reset the range: leaving 0–0 behind kept re-enabling the filter
        // the next time the URL was rebuilt.
        onRemove: () =>
          updateJavFilters({
            javFavoriteRatingEnabled: false,
            javFavoriteRatingMin: 0.5,
            javFavoriteRatingMax: 5,
          }),
      })
    }
    if (javFavoriteActress) {
      items.push({
        key: 'jav-favorite-actress',
        label: zh('收藏女优作品', 'Fav actress works'),
        onRemove: () => updateJavFilters({ javFavoriteActress: false }),
      })
    }
    if (javFavoriteOnly) {
      items.push({
        key: 'jav-favorite-only',
        label: zh('只看收藏', 'Favorites only'),
        onRemove: () => updateJavFilters({ javFavoriteOnly: false }),
      })
    }
    if (javRandomMode) {
      items.push({
        key: 'jav-random',
        label: zh('随机', 'Random'),
        onRemove: () => updateJavFilters({ javRandomMode: false, javRandomSeed: null }),
      })
    }
    return items
  }, [
    config,
    seriesItems,
    javItems,
    isJavMode,
    javFavoriteRatingEnabled,
    javFavoriteRatingMax,
    javFavoriteRatingMin,
    javFavoriteOnly,
    javFavoriteActress,
    javIdolIds,
    javIdolOptionMap,
    javPrefix,
    javRandomMode,
    javSearchTerm,
    javSeriesId,
    javSeriesName,
    javSoloOnly,
    javWatched,
    javActorCounts,
    javMovieType,
    javStudioId,
    javStudioName,
    javTab,
    javTagNameMap,
    javTags,
    randomMode,
    searchTerm,
    selectedTags,
    setJavSearchInput,
    setSearchInput,
    updateJavFilters,
    updateVideoFilters,
    videoFavoriteRatingEnabled,
    videoFavoriteRatingMax,
    videoFavoriteRatingMin,
  ])

  const handleClearActiveFilters = useCallback(() => {
    if (!isJavMode) {
      setSearchInput('')
      updateVideoFilters({
        selectedTags: [],
        searchTerm: '',
        randomMode: false,
        randomSeed: null,
        videoFavoriteRatingEnabled: false,
        videoFavoriteRatingMin: 0.5,
        videoFavoriteRatingMax: 5,
        videoFavoriteGroupId: null,
      })
      return
    }
    setJavSearchInput('')
    const updates = { javSearchTerm: '' }
    if (javTab === 'list') {
      const origin = takeIdolJumpOrigin()
      Object.assign(updates, {
        javIdolIds: [],
        javTags: [],
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javPrefix: '',
        javSoloOnly: false,
        javWatched: '',
        javActorCounts: [],
        javMovieType: '',
        javFavoriteRatingEnabled: false,
        javFavoriteRatingMin: 0.5,
        javFavoriteRatingMax: 5,
        javFavoriteOnly: false,
        javFavoriteActress: false,
        javFavoriteGroupId: null,
        javRandomMode: false,
        javRandomSeed: null,
      })
      if (origin) {
        // The filter that brought the user here came from an actor list, so
        // clearing everything also returns them to that list — keeping the
        // search, page and profile filters it was showing at the time.
        Object.assign(updates, origin.filters || {}, { javTab: origin.tab })
      }
    } else if (isActorListTab(javTab)) {
      Object.assign(updates, {
        idolPage: 1,
        idolProfileFilters: createDefaultIdolProfileFilters(),
        // 收藏夹筛选和「只看收藏」也算筛选条件，清空时必须一起清掉。
        idolFavoriteGroupId: null,
        idolFavorite: false,
        idolRetired: '',
      })
    } else if (javTab === 'studio') {
      Object.assign(updates, { studioPage: 1, studioFavoriteGroupId: null })
    } else {
      Object.assign(updates, { seriesPage: 1, seriesFavoriteGroupId: null })
    }
    updateJavFilters(updates)
  }, [isJavMode, javTab, setJavSearchInput, setSearchInput, updateJavFilters, updateVideoFilters])

  const submitSearch = (e) => {
    e?.preventDefault()
    const nextSearch = (searchInput || '').trim()
    useStore.getState().updateQuery({
      viewMode: 'video',
      searchTerm: nextSearch,
      videoTempSort: '',
      page: 1,
    })
  }

  const submitJavSearch = (e) => {
    e?.preventDefault()
    useStore.getState().updateQuery({
      viewMode: 'jav',
      videoTempSort: '',
      javTempSort: '',
      idolTempSort: '',
      javSearchTerm: (javSearchInput || '').trim(),
      javPage: 1,
      idolPage: 1,
      studioPage: 1,
      seriesPage: 1,
    })
  }

  // 输入即搜：停止输入 350ms 自动应用搜索结果；放大镜/回车仍然是「锁定并提交」。
  useEffect(() => {
    const input = isJavMode ? javSearchInput : searchInput
    const nextSearch = String(input || '').trim()
    const currentSearch = String((isJavMode ? javSearchTerm : searchTerm) || '').trim()
    if (nextSearch === currentSearch) return undefined
    const timer = window.setTimeout(() => {
      if (isJavMode) {
        useStore.getState().updateQuery({
          viewMode: 'jav',
          videoTempSort: '',
          javTempSort: '',
          idolTempSort: '',
          javSearchTerm: nextSearch,
          javPage: 1,
          idolPage: 1,
          studioPage: 1,
          seriesPage: 1,
        })
      } else {
        useStore.getState().updateQuery({
          viewMode: 'video',
          searchTerm: nextSearch,
          videoTempSort: '',
          page: 1,
        })
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [isJavMode, javSearchInput, searchInput, javSearchTerm, searchTerm])

  const handleApplyJavQuery = useCallback(
    (query) => {
      const nextSearch = String(query?.search || '').trim()
      const nextIdolIds = Array.from(
        new Set(
          (query?.idolIds || [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      )
      const nextTags = Array.from(
        new Set(
          (query?.tagIds || [])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      )
      const nextStudioId = Number(query?.studio?.id)
      const hasStudio = Number.isFinite(nextStudioId) && nextStudioId >= 0
      const nextStudioName = hasStudio ? String(query?.studio?.name || '').trim() : ''
      const nextSeriesId = Number(query?.series?.id)
      const hasSeries = Number.isFinite(nextSeriesId) && nextSeriesId > 0
      const nextSeriesName = hasSeries
        ? getSeriesDisplayName(query?.series, preferChineseSeries(useStore.getState().config))
        : ''
      const nextPrefix = String(query?.prefix || '')
        .trim()
        .toUpperCase()
      const nextFavoriteRatingEnabled = Boolean(query?.favoriteRatingEnabled)
      const normalizeFavoriteRating = (value, fallback) => {
        const parsed = Number(value)
        if (!Number.isFinite(parsed)) return fallback
        return Math.min(5, Math.max(0, Math.round(parsed * 2) / 2))
      }
      let nextFavoriteRatingMin = normalizeFavoriteRating(query?.favoriteRatingMin, 0.5)
      let nextFavoriteRatingMax = normalizeFavoriteRating(query?.favoriteRatingMax, 5)
      if (nextFavoriteRatingMin > nextFavoriteRatingMax) {
        nextFavoriteRatingMin = 0.5
        nextFavoriteRatingMax = 5
      }
      const currentState = useStore.getState()
      const hasOwn = (key) => Object.prototype.hasOwnProperty.call(query || {}, key)
      const nextFavoriteGroupId = hasOwn('favoriteGroupId')
        ? Number(query?.favoriteGroupId) > 0
          ? Number(query.favoriteGroupId)
          : null
        : currentState.javFavoriteGroupId ?? null
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        viewMode: 'jav',
        videoTempSort: '',
        javTab: 'list',
        javTempSort: '',
        idolTempSort: '',
        javSearchTerm: nextSearch,
        javIdolIds: nextIdolIds,
        javTags: nextTags,
        javStudioId: hasStudio ? nextStudioId : null,
        javStudioName: nextStudioName,
        javSeriesId: hasSeries ? nextSeriesId : null,
        javSeriesName: nextSeriesName,
        javPrefix: nextPrefix,
        javSoloOnly: Boolean(query?.soloOnly),
        javActorCounts: normalizeJavActorCounts(query?.actorCounts),
        javMovieType: normalizeJavMovieType(query?.movieType),
        javWatched:
          query?.watched === 'watched' || query?.watched === 'unwatched' ? query.watched : '',
        javFavoriteOnly: hasOwn('favoriteOnly')
          ? Boolean(query?.favoriteOnly)
          : currentState.javFavoriteOnly,
        javFavoriteActress: hasOwn('favoriteActress')
          ? Boolean(query?.favoriteActress)
          : currentState.javFavoriteActress,
        javFavoriteGroupId: nextFavoriteGroupId,
        javWorkAgeEnabled: Boolean(query?.workAge?.enabled ?? query?.workAgeEnabled),
        javWorkAgeMin: Number(query?.workAge?.min ?? query?.workAgeMin) || 18,
        javWorkAgeMax: Number(query?.workAge?.max ?? query?.workAgeMax) || 60,
        javFavoriteRatingEnabled: nextFavoriteRatingEnabled,
        javFavoriteRatingMin: nextFavoriteRatingMin,
        javFavoriteRatingMax: nextFavoriteRatingMax,
        idolFavoriteGroupId: null,
        javPage: 1,
        idolPage: 1,
        studioPage: 1,
        seriesPage: 1,
      })
      setJavSearchInput(nextSearch)
      setJavQueryEditorOpen(false)
    },
    [saveScrollBeforeUrlStateChange, setJavQueryEditorOpen, setJavSearchInput]
  )
  return {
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
  }
}