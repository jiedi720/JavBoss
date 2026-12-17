import { favoriteGroupFilters } from '@/features/favorites/filterState'
import { getSeriesDisplayName, preferChineseSeries } from '@/features/jav/titleTranslation'
import { useStore } from '@/store'
import { useShallow } from 'zustand/react/shallow'
import { useState, useCallback, useEffect, useMemo } from 'react'
import { withJavTagDisplayName } from '@/utils/javTag'
import { configFlag } from '@/utils/config'
import { resolveJavIdols, fetchJavTagMergeLogs } from '@/features/jav/api'
import { generateRandomSeed } from '@/utils/urlState'
import {
  IDOL_PROFILE_FILTER_DEFINITIONS,
  normalizeIdolProfileFilters,
  normalizeJavActorCounts,
  normalizeJavMovieType,
  normalizeFavoriteRating,
  normalizeJavWatched,
  normalizeJavOrgasmMin,
  normalizeWorkAge,
  createDefaultIdolProfileFilters,
} from '@/constants/jav'
import { zh } from '@/utils/i18n'
import { getIdolDisplayName } from '@/utils/javIdol'
import { filterPinScope } from '@/state/pinnedFilters'
import { isActorListTab, actorTerms } from '@/utils/actorTabs'

// 合并记录只在选中的标签查不到名字时才拉一次，之后整个会话复用。
// 缓存挂在函数对象上，避免模块级可变绑定。
function loadJavMergeLogs() {
  if (!loadJavMergeLogs.promise) {
    loadJavMergeLogs.promise = fetchJavTagMergeLogs({ limit: 100 }).catch(() => {
      loadJavMergeLogs.promise = null
      return []
    })
  }
  return loadJavMergeLogs.promise
}

function parseMergeSources(log) {
  try {
    const payload = JSON.parse(log.payload || '{}')
    return Array.isArray(payload.sources) ? payload.sources : []
  } catch {
    return []
  }
}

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
    searchTerm,
    javSearchTerm,
    javTagOptions,
    config,
    idolItems,
    seriesItems,
    javItems,
    javTab,
    javIdolIds,
    videoTagIds,
    randomMode,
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
    javWatched,
    javWorkAgeEnabled,
    javWorkAgeMin,
    javWorkAgeMax,
    javOrgasmMin,
    javRandomMode,
  } = useStore(
    useShallow((state) => ({
      searchTerm: state.searchTerm,
      javSearchTerm: state.javSearchTerm,
      javTagOptions: state.javTagOptions,
      config: state.config,
      idolItems: state.idolItems,
      seriesItems: state.seriesItems,
      javItems: state.javItems,
      javTab: state.javTab,
      javIdolIds: state.javIdolIds,
      videoTagIds: state.videoTagIds,
      randomMode: state.randomMode,
      javTags: state.javTags,
      javStudioId: state.javStudioId,
      javStudioName: state.javStudioName,
      javSeriesId: state.javSeriesId,
      javSeriesName: state.javSeriesName,
      javPrefix: state.javPrefix,
      javSoloOnly: state.javSoloOnly,
      javActorCounts: state.javActorCounts,
      javMovieType: state.javMovieType,
      javFavoriteRatingEnabled: state.javFavoriteRatingEnabled,
      javFavoriteRatingMin: state.javFavoriteRatingMin,
      javFavoriteRatingMax: state.javFavoriteRatingMax,
      javWatched: state.javWatched,
      javWorkAgeEnabled: state.javWorkAgeEnabled,
      javWorkAgeMin: state.javWorkAgeMin,
      javWorkAgeMax: state.javWorkAgeMax,
      javOrgasmMin: state.javOrgasmMin,
      javRandomMode: state.javRandomMode,
    }))
  )
  const favoriteFilter = favoriteGroupFilters[javTab]
  const { favoriteGroupId, favoriteGroupName } = useStore(
    useShallow((state) => {
      const filter = favoriteGroupFilters[state.javTab]
      const id = filter ? state[filter.field] : null
      return {
        favoriteGroupId: id,
        favoriteGroupName: filter
          ? state.favoriteGroupsByType[filter.type]?.find((group) => Number(group.id) === id)?.name
          : '',
      }
    })
  )
  const videoTags = useStore((state) => state.tags)
  const [javResolvedIdols, setJavResolvedIdols] = useState({})
  const pinnedFilters = useStore((state) => state.pinnedFilters[filterPinScope(state)])
  const toggleFilterPin = useStore((state) => state.toggleFilterPin)

  const handleVideoTagClick = useCallback(
    (name) => {
      if (!name) return
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        searchTerm: '',
        videoTagIds: [name],
        videoTempSort: '',
        randomMode: false,
        page: 1,
      })
    },
    [saveScrollBeforeUrlStateChange]
  )

  const applyJavTagFilter = useCallback(
    (tagIds, { reset = false } = {}) => {
      const clean = Array.from(
        new Set(
          (tagIds || [])
            .map((id) => Number.parseInt(String(id), 10))
            .filter((value) => Number.isFinite(value) && value > 0)
        )
      )
      saveScrollBeforeUrlStateChange()
      // 已经选了收藏夹时，标签筛选只在当前收藏夹及已有条件上继续叠加，不再把收藏夹/其他条件清掉。
      if (reset && Number(useStore.getState().javFavoriteGroupId) > 0) {
        useStore.getState().applyFilterSelection({
          viewMode: 'jav',
          videoTempSort: '',
          javTab: 'list',
          javTempSort: '',
          idolTempSort: '',
          javRandomMode: false,
          javRandomSeed: null,
          javTags: clean,
          javPage: 1,
        })
        return
      }
      useStore.getState().applyFilterSelection(
        {
          viewMode: 'jav',
          videoTempSort: '',
          javTab: 'list',
          ...(reset ? { javFavoriteGroupId: null } : {}),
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
          javActorCounts: [],
          javMovieType: '',
          javWatched: '',
          javFavoriteOnly: false,
          javFavoriteExclude: false,
          javFavoriteActress: false,
          javFavoriteActressExclude: false,
          javWorkAgeEnabled: false,
          javWorkAgeMin: 18,
          javWorkAgeMax: 60,
          javOrgasmMin: 0,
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
        },
        { resetPins: reset }
      )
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
    resolveJavIdols(missingIds)
      .then((items) => {
        if (cancelled) return
        const loaded = {}
        for (const idol of items || []) {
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
    useStore.getState().updateQuery({
      viewMode: 'jav',
      javTab: 'list',
      videoTempSort: '',
      javTempSort: '',
      idolTempSort: '',
      javRandomMode: true,
      javRandomSeed: generateRandomSeed(),
      javPage: 1,
    })
  }, [])
  const handleVideoRandomClick = useCallback(() => {
    useStore.getState().updateQuery({
      viewMode: 'video',
      videoTempSort: '',
      randomMode: true,
      randomSeed: generateRandomSeed(),
      page: 1,
    })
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

  // 选中的标签 id 在标签表里查不到，说明这个标签后来被删除或并入了别的标签。
  // 能查回合并记录的自动改指向主标签，查不回的至少别只甩一个裸数字。
  // 必须放在 updateJavFilters 之后：这个 hook 里都是 const，引用后声明的常量会在
  // 首次渲染就抛「Cannot access before initialization」，整页白屏。
  const javMissingTagIds = useMemo(() => {
    if (!(displayJavTagOptions || []).length) return []
    return [...new Set((javTags || []).map(Number).filter((id) => !javTagNameMap.has(id)))]
  }, [displayJavTagOptions, javTagNameMap, javTags])

  const [javMergedTags, setJavMergedTags] = useState(() => new Map())

  useEffect(() => {
    if (!javMissingTagIds.length) return undefined
    let cancelled = false
    loadJavMergeLogs().then((logs) => {
      if (cancelled) return
      const next = new Map()
      ;(logs || []).forEach((log) => {
        if (Number(log.undone)) return
        parseMergeSources(log).forEach((source) => {
          const id = Number(source.id)
          if (!javMissingTagIds.includes(id)) return
          next.set(id, {
            name: source.name,
            targetId: Number(log.target_tag_id),
            targetName: log.target_name,
          })
        })
      })
      if (next.size) setJavMergedTags((prev) => new Map([...prev, ...next]))
    })
    return () => {
      cancelled = true
    }
  }, [javMissingTagIds])

  useEffect(() => {
    if (!javMergedTags.size) return
    const current = (javTags || []).map(Number)
    const remapped = [...new Set(current.map((id) => javMergedTags.get(id)?.targetId ?? id))]
    const changed = remapped.length !== current.length || remapped.some((id, index) => id !== current[index])
    if (changed) updateJavFilters({ javTags: remapped })
  }, [javMergedTags, javTags, updateJavFilters])

  const handleFavoriteRatingEnabledChange = useCallback(
    (enabled) => {
      updateJavFilters({ javFavoriteRatingEnabled: Boolean(enabled) })
    },
    [updateJavFilters]
  )

  const handleFavoriteRatingRangeChange = useCallback(
    (range) => {
      if (!Array.isArray(range) || range.length !== 2) return
      const min = Number(range[0])
      const max = Number(range[1])
      if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return
      updateJavFilters({
        javFavoriteRatingMin: min,
        javFavoriteRatingMax: max,
      })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteOnlyChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        javFavoriteOnly: enabled,
        javFavoriteExclude: false,
        javRandomMode: false,
        javRandomSeed: null,
      })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteExcludeChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        javFavoriteExclude: enabled,
        ...(enabled ? { javFavoriteOnly: false } : {}),
        javRandomMode: false,
        javRandomSeed: null,
      })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteActressChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        javFavoriteActress: enabled,
        ...(enabled ? { javFavoriteActressExclude: false } : {}),
      })
    },
    [updateJavFilters]
  )

  const handleJavFavoriteActressExcludeChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        javFavoriteActressExclude: enabled,
        ...(enabled ? { javFavoriteActress: false } : {}),
      })
    },
    [updateJavFilters]
  )

  const handleIdolFavoriteChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        idolFavorite: enabled,
        idolFavoriteExclude: false,
        idolPage: 1,
      })
    },
    [updateJavFilters]
  )

  const handleIdolFavoriteExcludeChange = useCallback(
    (value) => {
      const enabled = Boolean(value)
      updateJavFilters({
        idolFavoriteExclude: enabled,
        ...(enabled ? { idolFavorite: false } : {}),
        idolPage: 1,
      })
    },
    [updateJavFilters]
  )

  const handleIdolFavoriteGroupChange = useCallback(
    (groupId) => {
      const parsed = Number(groupId)
      updateJavFilters({
        idolFavoriteGroupId: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
        idolPage: 1,
        idolTempSort: '',
      })
    },
    [updateJavFilters]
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
      videoTagIds.forEach((id) => {
        const name = videoTags.find((tag) => Number(tag.id) === Number(id))?.name
        items.push({
          key: `video-tag-${id}`,
          label: name
            ? zh(`标签: ${name}`, `Tag: ${name}`)
            : zh(`标签已删除 (#${id})`, `Tag deleted (#${id})`),
          onRemove: () =>
            updateVideoFilters({ videoTagIds: videoTagIds.filter((tag) => tag !== id) }),
        })
      })
      if (randomMode) {
        items.push({
          key: 'video-random',
          label: zh('随机', 'Random'),
          onRemove: () => updateVideoFilters({ randomMode: false, randomSeed: null }),
        })
      }
      return items
    }

    if (javTab !== 'list') return []

    const items = []
    if (favoriteFilter && favoriteGroupId) {
      const name = favoriteGroupName || `#${favoriteGroupId}`
      items.push({
        key: 'favorite-group',
        label: zh(`收藏夹: ${name}`, `Favorite group: ${name}`),
        onRemove: () =>
          updateJavFilters({ [favoriteFilter.field]: null, [favoriteFilter.page]: 1 }),
      })
    }
    const activeSearch = String(javSearchTerm || '').trim()
    if (activeSearch) {
      items.push({
        key: 'jav-search',
        label: zh(`搜索: ${activeSearch}`, `Search: ${activeSearch}`),
        onRemove: () => {
          setJavSearchInput('')
          updateJavFilters({ javSearchTerm: '' })
        },
      })
    }

    javIdolIds.forEach((id) => {
      const idol = javIdolOptionMap.get(Number(id))
      const name = idol
        ? getIdolDisplayName(idol, configFlag(config?.jav_idol_prefer_chinese_name))
        : `#${id}`
      items.push({
        key: `jav-idol-${id}`,
        label: zh(
          `${actorTerms(idol?.gender).zhNoun}: ${name}`,
          `${actorTerms(idol?.gender).enSingularCap}: ${name}`
        ),
        onRemove: () =>
          updateJavFilters({
            javIdolIds: javIdolIds.filter((item) => Number(item) !== Number(id)),
          }),
      })
    })
    javTags.forEach((id) => {
      const known = javTagNameMap.get(Number(id))
      const merged = javMergedTags.get(Number(id))
      items.push({
        key: `jav-tag-${id}`,
        label: known
          ? zh(`标签: ${known}`, `Tag: ${known}`)
          : merged
            ? zh(`标签: ${merged.name}（已并入 ${merged.targetName}）`, `Tag: ${merged.name} (merged into ${merged.targetName})`)
            : zh(`标签已删除 (#${id})`, `Tag deleted (#${id})`),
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
        onRemove: () => updateJavFilters({ javSeriesId: null, javSeriesName: '' }),
      })
    }
    if (javPrefix) {
      items.push({
        key: 'jav-prefix',
        label: zh(`番号: ${javPrefix}`, `Code: ${javPrefix}`),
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
        onRemove: () => updateJavFilters({ javMovieType: '' }),
      })
    }
    if (javActorCounts?.length) {
      items.push({
        key: 'jav-actor-counts',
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
        onRemove: () => updateJavFilters({ javSoloOnly: false }),
      })
    }
    if (javWatched) {
      items.push({
        key: 'jav-watched',
        label: javWatched === 'watched' ? zh('已看', 'Watched') : zh('未看', 'Unwatched'),
        onRemove: () => updateJavFilters({ javWatched: '' }),
      })
    }
    // 拍摄年龄只在编辑弹窗里可见，没有 chip 时用户会以为预设没生效。
    if (javWorkAgeEnabled) {
      items.push({
        key: 'jav-work-age',
        label: zh(`拍摄年龄: ${javWorkAgeMin}–${javWorkAgeMax}`, `Age at shooting: ${javWorkAgeMin}-${javWorkAgeMax}`),
        onRemove: () => updateJavFilters({ javWorkAgeEnabled: false }),
      })
    }
    // 高潮次数下限：0 = 不限所以不显示 chip，>0 时必须能看到并一键取消。
    if (javOrgasmMin > 0) {
      items.push({
        key: 'jav-orgasm',
        label: zh(`高潮次数 ≥ ${javOrgasmMin}`, `Orgasm count ≥ ${javOrgasmMin}`),
        onRemove: () => updateJavFilters({ javOrgasmMin: 0 }),
      })
    }
    if (javFavoriteRatingEnabled) {
      const formatRating = (value) => {
        const rating = Number(value)
        return Number.isInteger(rating) ? String(rating) : rating.toFixed(1)
      }
      const range = `${formatRating(javFavoriteRatingMin)}–${formatRating(javFavoriteRatingMax)}`
      items.push({
        key: 'jav-favorite-rating',
        label: zh(`喜爱度: ${range}`, `Favorite rating: ${range}`),
        onRemove: () => updateJavFilters({ javFavoriteRatingEnabled: false }),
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
    favoriteFilter,
    favoriteGroupId,
    favoriteGroupName,
    config,
    seriesItems,
    javItems,
    isJavMode,
    javFavoriteRatingEnabled,
    javFavoriteRatingMax,
    javFavoriteRatingMin,
    javIdolIds,
    javIdolOptionMap,
    javPrefix,
    javRandomMode,
    javSearchTerm,
    javSeriesId,
    javSeriesName,
    javSoloOnly,
    javActorCounts,
    javMovieType,
    javStudioId,
    javStudioName,
    javTab,
    javTagNameMap,
    javWatched,
    javWorkAgeEnabled,
    javWorkAgeMin,
    javWorkAgeMax,
    javOrgasmMin,
    javTags,
    randomMode,
    searchTerm,
    videoTagIds,
    videoTags,
    setJavSearchInput,
    setSearchInput,
    updateJavFilters,
    updateVideoFilters,
  ])

  const handleClearActiveFilters = useCallback(() => {
    if (!isJavMode) {
      updateVideoFilters({
        videoTagIds: [],
        searchTerm: '',
        randomMode: false,
        randomSeed: null,
      })
      setSearchInput(useStore.getState().searchTerm)
      return
    }
    const updates = {
      javSearchTerm: '',
      ...(favoriteFilter ? { [favoriteFilter.field]: null } : {}),
    }
    if (javTab === 'list') {
      Object.assign(updates, {
        javIdolIds: [],
        javTags: [],
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javPrefix: '',
        javSoloOnly: false,
        javActorCounts: [],
        javMovieType: '',
        javWatched: '',
        javFavoriteOnly: false,
        javFavoriteExclude: false,
        javFavoriteActress: false,
        javFavoriteActressExclude: false,
        javWorkAgeEnabled: false,
        javWorkAgeMin: 18,
        javWorkAgeMax: 60,
        javOrgasmMin: 0,
        javFavoriteRatingEnabled: false,
        javFavoriteRatingMin: 0.5,
        javFavoriteRatingMax: 5,
        javRandomMode: false,
        javRandomSeed: null,
      })
    } else if (isActorListTab(javTab)) {
      Object.assign(updates, {
        idolPage: 1,
        idolFavorite: false,
        idolFavoriteExclude: false,
        idolProfileFilters: createDefaultIdolProfileFilters(),
      })
    } else if (javTab === 'studio') {
      Object.assign(updates, { studioPage: 1, studioMovieType: '' })
    } else {
      Object.assign(updates, { seriesPage: 1 })
    }
    updateJavFilters(updates)
    setJavSearchInput(useStore.getState().javSearchTerm)
  }, [
    favoriteFilter,
    isJavMode,
    javTab,
    setJavSearchInput,
    setSearchInput,
    updateJavFilters,
    updateVideoFilters,
  ])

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

  const handleApplyJavTags = useCallback(
    (tagIds) => {
      saveScrollBeforeUrlStateChange()
      useStore.getState().updateQuery({
        javTags: [...new Set(tagIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))],
        javPage: 1,
      })
    },
    [saveScrollBeforeUrlStateChange]
  )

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
      let nextFavoriteRatingMin = normalizeFavoriteRating(query?.favoriteRatingMin, 0.5)
      let nextFavoriteRatingMax = normalizeFavoriteRating(query?.favoriteRatingMax, 5)
      if (nextFavoriteRatingMin > nextFavoriteRatingMax) {
        nextFavoriteRatingMin = 0.5
        nextFavoriteRatingMax = 5
      }
      // A preset saved before a filter existed must not silently clear it, so
      // fields the query does not carry keep the current value.
      const currentState = useStore.getState()
      const hasOwn = (key) => Object.prototype.hasOwnProperty.call(query || {}, key)
      const nextFavoriteGroupId = hasOwn('favoriteGroupId')
        ? Number(query?.favoriteGroupId) > 0
          ? Number(query.favoriteGroupId)
          : null
        : currentState.javFavoriteGroupId ?? null
      const nextFavoriteOnly = hasOwn('favoriteOnly')
        ? Boolean(query?.favoriteOnly)
        : Boolean(currentState.javFavoriteOnly)
      const nextFavoriteExclude = hasOwn('favoriteExclude')
        ? Boolean(query?.favoriteExclude)
        : Boolean(currentState.javFavoriteExclude)
      const nextFavoriteActress = hasOwn('favoriteActress')
        ? Boolean(query?.favoriteActress)
        : Boolean(currentState.javFavoriteActress)
      const nextFavoriteActressExclude = hasOwn('favoriteActressExclude')
        ? Boolean(query?.favoriteActressExclude)
        : Boolean(currentState.javFavoriteActressExclude)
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
        javSoloOnly: hasOwn('soloOnly') ? Boolean(query?.soloOnly) : currentState.javSoloOnly,
        javActorCounts: normalizeJavActorCounts(query?.actorCounts),
        javMovieType: normalizeJavMovieType(query?.movieType),
        javWatched: normalizeJavWatched(query?.watched),
        javFavoriteOnly: nextFavoriteOnly && !nextFavoriteExclude,
        javFavoriteExclude: nextFavoriteExclude && !nextFavoriteOnly,
        javFavoriteActress: nextFavoriteActress && !nextFavoriteActressExclude,
        javFavoriteActressExclude: nextFavoriteActressExclude && !nextFavoriteActress,
        javFavoriteGroupId: nextFavoriteGroupId,
        javWorkAgeEnabled: Boolean(query?.workAge?.enabled ?? query?.workAgeEnabled),
        javWorkAgeMin: normalizeWorkAge(query?.workAge?.min ?? query?.workAgeMin, 18),
        javWorkAgeMax: normalizeWorkAge(query?.workAge?.max ?? query?.workAgeMax, 60),
        // 老预设里没有这个键，缺省时保留当前值，别顺手把用户的次数下限清成 0。
        javOrgasmMin: hasOwn('orgasmMin')
          ? normalizeJavOrgasmMin(query.orgasmMin)
          : normalizeJavOrgasmMin(currentState.javOrgasmMin),
        javFavoriteRatingEnabled: nextFavoriteRatingEnabled,
        javFavoriteRatingMin: nextFavoriteRatingMin,
        javFavoriteRatingMax: nextFavoriteRatingMax,
        idolFavoriteGroupId: null,
        javPage: 1,
        idolPage: 1,
        studioPage: 1,
        seriesPage: 1,
      })
      setJavSearchInput(useStore.getState().javSearchTerm)
      setJavQueryEditorOpen(false)
    },
    [saveScrollBeforeUrlStateChange, setJavQueryEditorOpen, setJavSearchInput]
  )
  return {
    handleVideoTagClick,
    handleApplyJavTags,
    applyJavTagFilter,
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
    activeFilterItems: activeFilterItems.map((item) => ({
      ...item,
      pinned: Boolean(pinnedFilters?.[item.key]),
      onTogglePin: () => {
        toggleFilterPin(item.key)
        if (item.key === 'jav-search') setJavSearchInput(useStore.getState().javSearchTerm)
        if (item.key === 'video-search') setSearchInput(useStore.getState().searchTerm)
      },
      onRemove: pinnedFilters?.[item.key] ? undefined : item.onRemove,
    })),
    handleClearActiveFilters,
    submitSearch,
    submitJavSearch,
    handleApplyJavQuery,
  }
}
