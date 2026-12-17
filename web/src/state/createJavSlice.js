import { javFilterParams, updateJavItem } from '@/features/jav/api'
import { javQuery, javQueryKey } from '@/query/listQueries'
import { getSeriesDisplayName, preferChineseSeries } from '@/features/jav/titleTranslation'
import { mergeJavItem, mergeJavIdol } from '@/features/jav/entityUpdates'
import {
  JAV_PAGE_SIZE,
  JAV_GRID_COLUMNS_AUTO,
  JAV_TITLE_MAX_ROWS_DEFAULT,
  JAV_IDOL_TAG_MAX_ROWS_DEFAULT,
  JAV_TAG_MAX_ROWS_DEFAULT,
  normalizeSeed,
  generateSeed,
} from '@/state/model'
import { normalizeJavSort } from '@/constants/jav'
import { SORT_SCOPES, clearSortPreference, writeSortPreference } from '@/utils/sortPreference'

export function createJavSlice({ set, get, lists }) {
  return {
    javVideoDeletions: {},
    removeJavVideos: (id, videoIds) => {
      const removedVideos = new Set(videoIds.map(Number))
      get().invalidateFavoriteRequests()
      set((state) => {
        const selectedVideoIds = new Set(state.selectedVideoIds)
        const selectedVideoMeta = { ...state.selectedVideoMeta }
        for (const [key, meta] of Object.entries(selectedVideoMeta)) {
          if (removedVideos.has(Number(meta.video_id))) {
            selectedVideoIds.delete(key)
            delete selectedVideoMeta[key]
          }
        }
        return {
          javVideoDeletions: {
            ...state.javVideoDeletions,
            [id]: [...(state.javVideoDeletions[id] || []), ...removedVideos],
          },
          selectedVideoIds,
          selectedVideoMeta,
        }
      })
      const refreshed = Object.entries(lists).map(([name, list]) =>
        list.reconcile(
          name === 'jav'
            ? (item) => Number(item.id) === Number(id)
            : name === 'video'
              ? (video) => removedVideos.has(Number(video.id))
              : undefined
        )
      )
      void get().loadJavTags({ force: true })
      void get().loadTags({ force: true })
      void get().loadJavFavoriteGroups('jav', { force: true })
      return Promise.all(refreshed)
    },
    saveJavItem: async (id, payload) => {
      const state = get()
      const filters = javFilterParams(javQuery(state)).toString()
      const { matches_filter: matches, ...updated } = await updateJavItem(id, payload, filters)
      const current = get()
      const sameList = javQueryKey(state) === javQueryKey(current)
      const remove = sameList && matches === false
      if (sameList && (!filters || matches === true)) {
        // The save response is a complete record. Cleared associations may be omitted.
        set({ javItems: current.javItems.map((item) => (item.id === updated.id ? updated : item)) })
      }
      void lists.jav.reconcile(remove ? (item) => item.id === updated.id : undefined, {
        silent: true,
        // Refill the original waterfall range even if the edit removed a card.
        range: current.javItems.length,
      })
      return updated
    },
    patchJavItem: (updated) =>
      set((state) => ({ javItems: mergeJavItem(state.javItems, updated) })),
    patchJavIdol: (updated) =>
      set((state) => ({ javItems: mergeJavIdol(state.javItems, updated) })),
    setJavError: (message) => set({ javError: message }),
    videoHideJav: false,
    javSort: 'recent',
    javSortRules: [],
    javTempSort: '',
    javRandomMode: false,
    javRandomSeed: null,
    javPage: 1,
    javPageSize: JAV_PAGE_SIZE,
    javGridColumns: JAV_GRID_COLUMNS_AUTO,
    javTitleMaxRows: JAV_TITLE_MAX_ROWS_DEFAULT,
    javIdolTagMaxRows: JAV_IDOL_TAG_MAX_ROWS_DEFAULT,
    javTagMaxRows: JAV_TAG_MAX_ROWS_DEFAULT,
    setJavGridColumns: (columns) => {
      const n = Math.floor(Number(columns))
      const next = Number.isFinite(n) && n > 0 ? Math.min(n, 12) : JAV_GRID_COLUMNS_AUTO
      set({ javGridColumns: next })
    },
    setJavPageSize: (size) => {
      const next = Math.max(1, Math.floor(Number(size) || JAV_PAGE_SIZE))
      get().updateQuery({
        javPageSize: next,
        javTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javPage: 1,
      })
    },
    javSearchTerm: '',
    javIdolIds: [],
    javTags: [],
    javStudioId: null,
    javStudioName: '',
    javSeriesId: null,
    javSeriesName: '',
    javPrefix: '',
    javSoloOnly: false,
    // '' = any, 'watched' = 看过, 'unwatched' = 没看过
    javWatched: '',
    // 高潮次数下限（0 = 不限），对应 page query key orgasmMin / URL orgasm_min
    javOrgasmMin: 0,
    // 只看收藏夹里的作品 / 排除收藏过的作品
    javFavoriteOnly: false,
    javFavoriteExclude: false,
    javFavoriteActress: false,
    javFavoriteActressExclude: false,
    // 拍摄时女优年龄区间（按作品发售年 - 女优出生年）
    javWorkAgeEnabled: false,
    javWorkAgeMin: 18,
    javWorkAgeMax: 60,
    javActorCounts: [],
    javMovieType: '',
    javItems: [],
    javTotal: 0,
    javLoading: false,
    javLoadingMore: false,
    javError: null,
    // Upstream v2.2.0 idol sidebar selection; reuse dev's own query/navigation sync.
    selectJavSidebarIdol: ({ id }) => get().selectJavIdol(id),
    selectJavIdol: (id) =>
      get().updateQuery({
        viewMode: 'jav',
        videoTempSort: '',
        javTab: 'list',
        javTempSort: '',
        idolTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javIdolIds: [id],
        javPrefix: '',
        javTags: [],
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javSoloOnly: false,
        javWatched: '',
        javFavoriteOnly: false,
        javFavoriteExclude: false,
        javFavoriteActress: false,
        javFavoriteActressExclude: false,
        javWorkAgeEnabled: false,
        javWorkAgeMin: 18,
        javWorkAgeMax: 60,
        javOrgasmMin: 0,
        javActorCounts: [],
        javMovieType: '',
        javFavoriteRatingEnabled: false,
        javFavoriteRatingMin: 0.5,
        javFavoriteRatingMax: 5,
        idolFavoriteGroupId: null,
        javSearchTerm: '',
        javPage: 1,
        idolPage: 1,
        studioPage: 1,
        seriesPage: 1,
      }),
    setJavSort: (order) => {
      const normalized = normalizeJavSort(order)
      // A new configured default replaces whatever was remembered last time.
      clearSortPreference(SORT_SCOPES.jav)
      get().updateQuery({
        javSort: normalized,
        javTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javPage: 1,
      })
    },
    setJavTempSort: (order) => {
      const normalized = normalizeJavSort(order, '')
      // Empty values come from navigation resets; only real picks are remembered.
      if (normalized) writeSortPreference(SORT_SCOPES.jav, normalized)
      get().updateQuery({ javTempSort: normalized, javRandomMode: false, javRandomSeed: null, javPage: 1 })
    },
    clearJavRandom: () => get().updateQuery({ javTempSort: '', javRandomMode: false, javRandomSeed: null }),
    setJavIdolIds: (idolIds) => {
      const clean = Array.from(
        new Set(
          (idolIds || [])
            .map((id) => Number.parseInt(String(id), 10))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      )
      get().updateQuery({
        javIdolIds: clean,
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javPrefix: '',
        javTempSort: '',
        javPage: 1,
      })
    },
    setJavTags: (tags) => {
      const clean = Array.from(
        new Set(
          (tags || [])
            .map((t) => Number.parseInt(String(t), 10))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      )
      get().updateQuery({
        javTags: clean,
        javStudioId: null,
        javStudioName: '',
        javSeriesId: null,
        javSeriesName: '',
        javPrefix: '',
        javTempSort: '',
        javPage: 1,
      })
    },
    setJavStudio: (studio) => {
      const id = Number(studio?.id)
      if (!Number.isFinite(id) || id <= 0) {
        get().updateQuery({ javStudioId: null, javStudioName: '', javPage: 1 })
        return
      }
      get().updateQuery({
        javStudioId: id,
        javStudioName: String(studio?.name || '').trim(),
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
        javIdolIds: [],
        javTags: [],
        javTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javPage: 1,
      })
    },
    setJavSeries: (series) => {
      const id = Number(series?.id)
      if (!Number.isFinite(id) || id <= 0) {
        get().updateQuery({ javSeriesId: null, javSeriesName: '', javPage: 1 })
        return
      }
      get().updateQuery({
        javSeriesId: id,
        javSeriesName: getSeriesDisplayName(series, preferChineseSeries(get().config)),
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
        javStudioId: null,
        javStudioName: '',
        javPrefix: '',
        javIdolIds: [],
        javTags: [],
        javTempSort: '',
        javRandomMode: false,
        javRandomSeed: null,
        javPage: 1,
      })
    },
    setJavPage: (p) => {
      const state = get()
      get().updateQuery({ javPage: state.javRandomMode ? 1 : p })
    },
    setJavSearchTerm: (value, options = {}) => {
      const { resetPage = true } = options
      const trimmed = (value || '').trim()
      const state = get()
      if (trimmed === state.javSearchTerm) {
        if (resetPage && state.javPage !== 1) {
          get().updateQuery({
            javTempSort: '',
            idolTempSort: '',
            javPage: 1,
            idolPage: 1,
            studioPage: 1,
            seriesPage: 1,
          })
        }
        return
      }
      const next = { javSearchTerm: trimmed, javTempSort: '', idolTempSort: '' }
      if (resetPage) {
        next.javPage = 1
        next.idolPage = 1
        next.studioPage = 1
        next.seriesPage = 1
      }
      get().updateQuery(next)
    },
    loadJavs: lists.jav.load,
    loadMoreJavs: lists.jav.loadMore,
    loadJavRandom: async (seed) => {
      const nextSeed = normalizeSeed(seed) ?? generateSeed()
      get().updateQuery({ javTempSort: '', javRandomMode: true, javRandomSeed: nextSeed, javPage: 1 })
    },
  }
}