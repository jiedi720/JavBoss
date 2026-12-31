import { isActorListTab } from '@/utils/actorTabs'
import {
  createDefaultIdolProfileFilters,
  IDOL_PROFILE_FILTER_DEFINITIONS,
  normalizeIdolProfileFilters,
  normalizeIdolSort,
  normalizeJavSort,
  normalizeJavActorCounts,
  normalizeJavMovieType,
  normalizeJavOrgasmMin,
  JAV_FAVORITE_RATINGS,
} from '@/constants/jav'
import { normalizeVideoSort } from '@/constants/video'

// The studio tab reuses movie_type but only distinguishes censored/uncensored.
function movieTypeForTab(tab, value) {
  if (tab === 'studio') return ['censored', 'uncensored'].includes(value) ? value : ''
  return tab === 'list' ? normalizeJavMovieType(value) : ''
}

const RANDOM_SEED_MAX = 2147483646

const clampSeed = (seed) => {
  const n = Number(seed)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.min(Math.floor(n), RANDOM_SEED_MAX)
}

const parseIds = (raw) =>
  (raw || '')
    .split(',')
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((id) => Number.isFinite(id) && id > 0)

const parsePositiveInt = (raw) => {
  const value = Number.parseInt(String(raw || '').trim(), 10)
  return Number.isFinite(value) && value > 0 ? value : null
}

const parseNonNegativeInt = (raw) => {
  const value = Number.parseInt(String(raw || '').trim(), 10)
  return Number.isFinite(value) && value >= 0 ? value : null
}

const parseJavPrefix = (raw) => {
  const value = String(raw || '')
    .trim()
    .toUpperCase()
  return /^[A-Z0-9]+$/.test(value) ? value : ''
}

// Watch-state filter: '' (any), 'watched' (already watched) or 'unwatched'.
const parseJavWatched = (raw) => {
  switch (
    String(raw || '')
      .trim()
      .toLowerCase()
  ) {
    case '1':
    case 'watched':
      return 'watched'
    case '0':
    case 'unwatched':
      return 'unwatched'
    default:
      return ''
  }
}

const parseFavoriteRating = (raw) => {
  const text = String(raw ?? '').trim()
  // A missing parameter must stay "not set": Number('') is 0, which used to turn
  // an absent range into a 0–0 filter that the user could not switch off.
  if (text === '') return null
  const value = Number(text)
  // 0 is a valid lower bound: it lets the range include works that were never
  // rated, which is what "0 – 0.5" means.
  if (!Number.isFinite(value) || value < 0 || value > 5 || !Number.isInteger(value * 2)) {
    return null
  }
  return value
}

const parseFavoriteRatings = (sp) => {
  if (sp.has('favorite_ratings')) {
    const values = sp
      .get('favorite_ratings')
      .split(',')
      .map(Number)
    return JAV_FAVORITE_RATINGS.filter((rating) => values.includes(rating))
  }
  const min = parseFavoriteRating(sp.get('favorite_rating_min'))
  const max = parseFavoriteRating(sp.get('favorite_rating_max'))
  if (min === null || max === null || min > max) return []
  return JAV_FAVORITE_RATINGS.filter((rating) => rating >= min && rating <= max)
}

const parseIdolProfileFilters = (sp) => {
  const filters = createDefaultIdolProfileFilters()
  for (const definition of IDOL_PROFILE_FILTER_DEFINITIONS) {
    const rawMin = sp.get(`idol_${definition.key}_min`)
    const rawMax = sp.get(`idol_${definition.key}_max`)
    if (rawMin == null && rawMax == null) continue
    const min = Number(rawMin)
    const max = Number(rawMax)
    if (
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min < definition.min ||
      max > definition.max ||
      min > max
    ) {
      continue
    }
    filters[definition.key] = { enabled: true, min, max }
  }
  return filters
}

const parseIntSafe = (val, def = 1) => {
  const n = Number.parseInt(val || '', 10)
  return Number.isFinite(n) && n > 0 ? n : def
}

export const parseUrlState = (searchString = window.location.search, options = {}) => {
  const sp = new URLSearchParams(searchString)
  const defaultView = options.defaultView === 'jav' ? 'jav' : 'video'
  const rawView = sp.get('view')
  const view = rawView === 'jav' ? 'jav' : rawView === 'video' ? 'video' : defaultView
  const videoTempSort = normalizeVideoSort((sp.get('temp_sort') || '').trim(), '')
  const favoriteRatingMin = parseFavoriteRating(sp.get('favorite_rating_min'))
  const favoriteRatingMax = parseFavoriteRating(sp.get('favorite_rating_max'))
  // 0 = 从未评分；0–0 是合法且常用的「只看没有喜爱度的作品」，不能再被当成无效值丢掉。
  const favoriteRatingEnabled =
    favoriteRatingMin !== null && favoriteRatingMax !== null && favoriteRatingMin <= favoriteRatingMax

  const video = {
    page: parseIntSafe(sp.get('page'), 1),
    search: (sp.get('search') || '').trim(),
    tempSort: videoTempSort,
    directoryId: parsePositiveInt(sp.get('directory_id')),
    subdirectory: sp.get('subdirectory') || '',
    tagIds: parseIds(sp.get('tag_ids')),
    random: sp.get('random') === '1',
    seed: clampSeed(sp.get('seed')),
    favoriteGroupId: parsePositiveInt(sp.get('favorite_group_id')),
    favoriteRatingEnabled,
    favoriteRatingMin: favoriteRatingEnabled ? favoriteRatingMin : 0.5,
    favoriteRatingMax: favoriteRatingEnabled ? favoriteRatingMax : 5,
  }

  const rawJavTab = sp.get('tab')
  const javTab =
    ['download', 'idol', 'actor', 'studio', 'series', 'stats', 'history', 'featured'].includes(
      rawJavTab
    )
      ? rawJavTab
      : 'list'
  const rawJavTempSort = (sp.get('temp_sort') || '').trim()
  const javTempSort = isActorListTab(javTab)
    ? normalizeIdolSort(rawJavTempSort, '')
    : normalizeJavSort(rawJavTempSort, '')

  const jav = {
    tab: javTab,
    page: parseIntSafe(sp.get('page'), 1),
    search: (sp.get('search') || '').trim(),
    idolIds: parseIds(sp.get('idol_ids')),
    tagIds: parseIds(sp.get('tag_ids')),
    studioId: sp.get('studio_unknown') === '1' ? 0 : parseNonNegativeInt(sp.get('studio_id')),
    studioName: (sp.get('studio_name') || '').trim(),
    seriesId: parsePositiveInt(sp.get('series_id')),
    seriesName: (sp.get('series_name') || '').trim(),
    prefix: parseJavPrefix(sp.get('prefix')),
    soloOnly: sp.get('solo') === '1',
    watched: parseJavWatched(sp.get('watched')),
    // 只输出扁平键（与 queryState 的 javFields 同名），不再另发一个对象形状。
    orgasmMin: normalizeJavOrgasmMin(sp.get('orgasm_min')),
    favoriteOnly: sp.get('favorite_only') === '1',
    favoriteExclude: sp.get('favorite_only') !== '1' && sp.get('favorite_exclude') === '1',
    favoriteActress: sp.get('favorite_actress') === '1',
    favoriteActressExclude:
      sp.get('favorite_actress') !== '1' && sp.get('favorite_actress_exclude') === '1',
    // Only the flat trio is published. A stale `workAge` object survives the
    // page-state spread, and the URL builder would then keep re-emitting the
    // old range — which made the chip impossible to switch off.
    ...(() => {
      const min = Number(sp.get('work_age_min'))
      const max = Number(sp.get('work_age_max'))
      const valid =
        Number.isFinite(min) && Number.isFinite(max) && min >= 18 && max <= 90 && min <= max
      return valid
        ? { workAgeEnabled: true, workAgeMin: min, workAgeMax: max }
        : { workAgeEnabled: false, workAgeMin: 18, workAgeMax: 60 }
    })(),
    actorCounts: normalizeJavActorCounts((sp.get('actor_counts') || '').split(',')),
    movieType: movieTypeForTab(javTab, sp.get('movie_type')),
    favoriteRatings: javTab === 'list' ? parseFavoriteRatings(sp) : [],
    favoriteGroupId: parsePositiveInt(sp.get('favorite_group_id')),
    idolFavoriteGroupId: parsePositiveInt(sp.get('favorite_group_id')),
    idolFavorite: sp.get('idol_favorite') === '1',
    idolFavoriteExclude:
      sp.get('idol_favorite') !== '1' && sp.get('idol_favorite_exclude') === '1',
    idolRetired: (() => {
      const raw = String(sp.get('idol_retired') || '').trim()
      return raw === '1' ? 'retired' : raw === '0' ? 'active' : ''
    })(),
    idolProfileFilters: isActorListTab(javTab)
      ? parseIdolProfileFilters(sp)
      : createDefaultIdolProfileFilters(),
    tempSort: javTempSort,
    random: sp.get('random') === '1',
    seed: clampSeed(sp.get('seed')),
  }

  return { view, video, jav }
}

export const buildUrlFromState = (state, basePath = window.location.pathname) => {
  const sp = new URLSearchParams()
  if (state.view === 'jav') {
    sp.set('view', 'jav')
    if (
      state.jav.tab === 'idol' ||
      state.jav.tab === 'actor' ||
      state.jav.tab === 'studio' ||
      state.jav.tab === 'series' ||
      state.jav.tab === 'download' ||
      state.jav.tab === 'stats' ||
      state.jav.tab === 'history' ||
      state.jav.tab === 'featured'
    ) {
      sp.set('tab', state.jav.tab)
    }
    if (state.jav.search) sp.set('search', state.jav.search)
    if (state.jav.tab === 'list' && state.jav.idolIds?.length) {
      sp.set('idol_ids', state.jav.idolIds.join(','))
    }
    if (state.jav.tab === 'list' && state.jav.tagIds?.length) {
      sp.set('tag_ids', state.jav.tagIds.join(','))
    }
    if (
      state.jav.tab === 'list' &&
      state.jav.studioId !== null &&
      state.jav.studioId !== undefined
    ) {
      sp.set('studio_id', String(state.jav.studioId))
      if (state.jav.studioName) sp.set('studio_name', state.jav.studioName)
    }
    if (state.jav.tab === 'list' && state.jav.seriesId) {
      sp.set('series_id', String(state.jav.seriesId))
      if (state.jav.seriesName) sp.set('series_name', state.jav.seriesName)
    }
    if (state.jav.tab === 'list' && state.jav.prefix) {
      sp.set('prefix', state.jav.prefix)
    }
    const movieType = movieTypeForTab(state.jav.tab, state.jav.movieType)
    if (movieType) sp.set('movie_type', movieType)
    if (state.jav.tab === 'list' && state.jav.actorCounts?.length) {
      sp.set('actor_counts', normalizeJavActorCounts(state.jav.actorCounts).join(','))
    } else if (state.jav.tab === 'list' && state.jav.soloOnly) {
      sp.set('solo', '1')
    }
    if (state.jav.tab === 'list' && state.jav.favoriteActress) {
      sp.set('favorite_actress', '1')
    } else if (state.jav.tab === 'list' && state.jav.favoriteActressExclude) {
      sp.set('favorite_actress_exclude', '1')
    }
    if (state.jav.tab === 'list' && state.jav.favoriteOnly) {
      sp.set('favorite_only', '1')
    } else if (state.jav.tab === 'list' && state.jav.favoriteExclude) {
      sp.set('favorite_exclude', '1')
    }
    // The navigation layer keeps flat query fields; older callers pass a
    // workAge object. Accept either so the range survives a URL round trip.
    const workAgeDraft =
      state.jav.workAgeEnabled !== undefined
        ? state.jav.workAgeEnabled
          ? { min: state.jav.workAgeMin, max: state.jav.workAgeMax }
          : null
        : state.jav.workAge?.enabled
          ? state.jav.workAge
          : null
    if (state.jav.tab === 'list' && workAgeDraft) {
      sp.set('work_age_min', String(workAgeDraft.min))
      sp.set('work_age_max', String(workAgeDraft.max))
    }
    if (state.jav.tab === 'list' && state.jav.watched) {
      sp.set('watched', state.jav.watched)
    }
    // 高潮次数下限只认扁平键（导航层存的就是 orgasmMin），0 = 不限不写进 URL。
    if (state.jav.tab === 'list') {
      const orgasmMin = normalizeJavOrgasmMin(state.jav.orgasmMin)
      if (orgasmMin > 0) sp.set('orgasm_min', String(orgasmMin))
    }
    // 0–0 = 只看没有喜爱度的作品，是正常筛选，必须保留进 URL。
    if (state.jav.tab === 'list' && state.jav.favoriteRatings?.length) {
      sp.set('favorite_ratings', state.jav.favoriteRatings.join(','))
    }
    if (
      (state.jav.tab === 'list' ||
        state.jav.tab === 'idol' ||
        state.jav.tab === 'actor' ||
        state.jav.tab === 'studio' ||
        state.jav.tab === 'series') &&
      state.jav.favoriteGroupId
    ) {
      sp.set('favorite_group_id', String(state.jav.favoriteGroupId))
    }
    if (isActorListTab(state.jav.tab)) {
      if (state.jav.idolFavorite) sp.set('idol_favorite', '1')
      else if (state.jav.idolFavoriteExclude) sp.set('idol_favorite_exclude', '1')
      if (state.jav.idolRetired === 'retired') sp.set('idol_retired', '1')
      else if (state.jav.idolRetired === 'active') sp.set('idol_retired', '0')
      const profileFilters = normalizeIdolProfileFilters(state.jav.idolProfileFilters)
      for (const definition of IDOL_PROFILE_FILTER_DEFINITIONS) {
        const value = profileFilters[definition.key]
        if (!value.enabled) continue
        sp.set(`idol_${definition.key}_min`, String(value.min))
        sp.set(`idol_${definition.key}_max`, String(value.max))
      }
    }
    if (
      (state.jav.tab === 'list' || isActorListTab(state.jav.tab)) &&
      !state.jav.random &&
      state.jav.tempSort
    ) {
      sp.set('temp_sort', state.jav.tempSort)
    }
    if (state.jav.tab === 'list' && state.jav.random) {
      sp.set('random', '1')
      if (state.jav.seed) sp.set('seed', String(state.jav.seed))
    } else {
      sp.set('page', String(state.jav.page || 1))
    }
    const query = sp.toString()
    return `${basePath}${query ? `?${query}` : ''}`
  }

  sp.set('view', 'video')
  if (state.video.search) sp.set('search', state.video.search)
  if (state.video.directoryId) {
    sp.set('directory_id', String(state.video.directoryId))
    if (state.video.subdirectory) sp.set('subdirectory', state.video.subdirectory)
  }
  if (!state.video.random && state.video.tempSort) sp.set('temp_sort', state.video.tempSort)
  if (state.video.tagIds?.length) {
    sp.set('tag_ids', [...state.video.tagIds].sort((a, b) => a - b).join(','))
  }
  if (state.video.favoriteGroupId) {
    sp.set('favorite_group_id', String(state.video.favoriteGroupId))
  }
  if (state.video.favoriteRatingEnabled && Number(state.video.favoriteRatingMax) > 0) {
    sp.set('favorite_rating_min', String(state.video.favoriteRatingMin))
    sp.set('favorite_rating_max', String(state.video.favoriteRatingMax))
  }
  if (state.video.random) {
    sp.set('random', '1')
    if (state.video.seed) sp.set('seed', String(state.video.seed))
  } else {
    sp.set('page', String(state.video.page || 1))
  }
  const query = sp.toString()
  return `${basePath}${query ? `?${query}` : ''}`
}

export const normalizeUrlStateFromStore = (store, tagsByName) => {
  const selectedIds = Array.isArray(tagsByName)
    ? []
    : store.selectedTags
        .map((name) => tagsByName.get(name))
        .filter((id) => Number.isFinite(id) && id > 0)

  return {
    view: store.viewMode === 'jav' ? 'jav' : 'video',
    video: {
      page: store.randomMode ? 1 : store.page,
      search: (store.searchTerm || '').trim(),
      directoryId: store.videoDirectoryId || null,
      subdirectory: store.videoSubdirectory || '',
      tempSort: store.randomMode ? '' : store.videoTempSort || '',
      tagIds: selectedIds,
      random: store.randomMode,
      seed: store.randomMode ? store.randomSeed : null,
      favoriteGroupId: store.videoFavoriteGroupId || null,
      favoriteRatingEnabled: Boolean(store.videoFavoriteRatingEnabled),
      favoriteRatingMin: store.videoFavoriteRatingMin ?? 0.5,
      favoriteRatingMax: store.videoFavoriteRatingMax ?? 5,
    },
    jav: {
      tab:
        store.javTab === 'download'
          ? 'download'
          : store.javTab === 'idol'
            ? 'idol'
            : store.javTab === 'actor'
              ? 'actor'
              : store.javTab === 'studio'
                ? 'studio'
                : store.javTab === 'series'
                  ? 'series'
                  : 'list',
      page: isActorListTab(store.javTab)
        ? store.idolPage
        : store.javTab === 'studio'
          ? store.studioPage
          : store.javTab === 'series'
            ? store.seriesPage
            : store.javRandomMode
              ? 1
              : store.javPage,
      search: (store.javSearchTerm || '').trim(),
      idolIds: store.javIdolIds || [],
      tagIds: store.javTags || [],
      studioId: store.javStudioId ?? null,
      studioName: (store.javStudioName || '').trim(),
      seriesId: store.javSeriesId || null,
      seriesName: (store.javSeriesName || '').trim(),
      prefix: store.javPrefix || '',
      soloOnly: Boolean(store.javSoloOnly),
      watched: store.javWatched || '',
      orgasmMin: normalizeJavOrgasmMin(store.javOrgasmMin),
      favoriteOnly: Boolean(store.javFavoriteOnly),
      favoriteExclude: !store.javFavoriteOnly && Boolean(store.javFavoriteExclude),
      favoriteActress: Boolean(store.javFavoriteActress),
      favoriteActressExclude:
        !store.javFavoriteActress && Boolean(store.javFavoriteActressExclude),
      workAgeEnabled: Boolean(store.javWorkAgeEnabled),
      workAgeMin: store.javWorkAgeMin || 18,
      workAgeMax: store.javWorkAgeMax || 60,
      actorCounts: normalizeJavActorCounts(store.javActorCounts),
      movieType:
        store.javTab === 'studio'
          ? normalizeJavMovieType(store.studioMovieType)
          : normalizeJavMovieType(store.javMovieType),
      favoriteRatings: Array.isArray(store.javFavoriteRatings) ? store.javFavoriteRatings : [],
      favoriteGroupId: isActorListTab(store.javTab)
        ? store.idolFavoriteGroupId || null
        : store.javTab === 'studio'
          ? store.studioFavoriteGroupId || null
          : store.javTab === 'series'
            ? store.seriesFavoriteGroupId || null
            : store.javFavoriteGroupId || null,
      idolFavoriteGroupId: isActorListTab(store.javTab) ? store.idolFavoriteGroupId || null : null,
      idolFavorite: isActorListTab(store.javTab) ? Boolean(store.idolFavorite) : false,
      idolFavoriteExclude:
        isActorListTab(store.javTab) && !store.idolFavorite
          ? Boolean(store.idolFavoriteExclude)
          : false,
      idolProfileFilters: isActorListTab(store.javTab)
        ? normalizeIdolProfileFilters(store.idolProfileFilters)
        : createDefaultIdolProfileFilters(),
      idolRetired: isActorListTab(store.javTab) ? store.idolRetired || '' : '',
      tempSort:
        store.javTab === 'list' && !store.javRandomMode
          ? store.javTempSort || ''
          : isActorListTab(store.javTab)
            ? store.idolTempSort || ''
            : '',
      random: store.javTab === 'list' && store.javRandomMode,
      seed: store.javTab === 'list' && store.javRandomMode ? store.javRandomSeed : null,
    },
  }
}

export const generateRandomSeed = () => Math.floor(Math.random() * RANDOM_SEED_MAX) + 1
