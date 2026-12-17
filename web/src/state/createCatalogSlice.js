import { mergeJavItem } from '@/features/jav/entityUpdates'
import { JAV_PAGE_SIZE, JAV_STUDIO_PAGE_SIZE, JAV_SERIES_PAGE_SIZE } from '@/state/model'
import {
  createDefaultIdolProfileFilters,
  normalizeIdolSort,
  normalizeIdolProfileFilters,
  normalizeSeriesSort,
  normalizeStudioSort,
} from '@/constants/jav'
import { SORT_SCOPES, clearSortPreference, writeSortPreference } from '@/utils/sortPreference'

export function createCatalogSlice({ set, get, lists }) {
  return {
    idolPage: 1,
    idolPageSize: JAV_PAGE_SIZE,
    idolSort: 'work',
    idolTempSort: '',
    idolProfileFilters: createDefaultIdolProfileFilters(),
    idolFavorite: false,
    idolFavoriteExclude: false,
    idolItems: [],
    idolTotal: 0,
    idolLoading: false,
    idolLoadingMore: false,
    idolError: null,
    studioPage: 1,
    studioPageSize: JAV_STUDIO_PAGE_SIZE,
    studioSort: 'work',
    studioTempSort: '',
    studioItems: [],
    studioTotal: 0,
    studioLoading: false,
    studioLoadingMore: false,
    studioError: null,
    patchJavSeries: (updated) =>
      set((state) => ({
        seriesItems: mergeJavItem(state.seriesItems, updated),
        javItems: state.javItems.map((item) =>
          Number(item.series?.id) === Number(updated.id)
            ? { ...item, series: { ...item.series, ...updated } }
            : item
        ),
        studioItems: state.studioItems.map((item) => ({
          ...item,
          series: mergeJavItem(item.series, updated),
        })),
      })),
    seriesPage: 1,
    seriesPageSize: JAV_SERIES_PAGE_SIZE,
    seriesSort: 'work',
    seriesTempSort: '',
    seriesItems: [],
    seriesTotal: 0,
    seriesLoading: false,
    seriesLoadingMore: false,
    seriesError: null,
    setIdolPageSize: (size) => {
      const next = Math.max(1, Math.floor(Number(size) || JAV_PAGE_SIZE))
      get().updateQuery({ idolPageSize: next, idolPage: 1, studioPage: 1, seriesPage: 1 })
    },
    setStudioPageSize: (size) => {
      const next = Math.max(1, Math.floor(Number(size) || JAV_STUDIO_PAGE_SIZE))
      get().updateQuery({ studioPageSize: next, studioPage: 1 })
    },
    setSeriesPageSize: (size) => {
      const next = Math.max(1, Math.floor(Number(size) || JAV_SERIES_PAGE_SIZE))
      get().updateQuery({ seriesPageSize: next, seriesPage: 1 })
    },
    setIdolSort: (sort) => {
      const normalized = normalizeIdolSort(sort)
      clearSortPreference(SORT_SCOPES.idol)
      get().updateQuery({ idolSort: normalized, idolTempSort: '', idolPage: 1 })
    },
    setIdolTempSort: (sort, gender) => {
      const normalized = normalizeIdolSort(sort, '')
      if (normalized) {
        // Male and female lists offer different orders, so each keeps its own.
        writeSortPreference(gender === 'male' ? SORT_SCOPES.idolMale : SORT_SCOPES.idol, normalized)
      }
      get().updateQuery({ idolTempSort: normalized })
    },
    setIdolProfileFilters: (value) => {
      get().updateQuery({ idolProfileFilters: normalizeIdolProfileFilters(value), idolPage: 1 })
    },
    setIdolPage: (p) => get().updateQuery({ idolPage: p }),
    setStudioSort: (sort) => {
      clearSortPreference(SORT_SCOPES.studio)
      get().updateQuery({ studioSort: normalizeStudioSort(sort), studioTempSort: '', studioPage: 1 })
    },
    setStudioTempSort: (sort) => {
      const normalized = normalizeStudioSort(sort, '')
      if (normalized) writeSortPreference(SORT_SCOPES.studio, normalized)
      set({ studioTempSort: normalized })
    },
    setSeriesSort: (sort) => {
      clearSortPreference(SORT_SCOPES.series)
      get().updateQuery({ seriesSort: normalizeSeriesSort(sort), seriesTempSort: '', seriesPage: 1 })
    },
    setSeriesTempSort: (sort) => {
      const normalized = normalizeSeriesSort(sort, '')
      if (normalized) writeSortPreference(SORT_SCOPES.series, normalized)
      set({ seriesTempSort: normalized })
    },
    setStudioPage: (p) => get().updateQuery({ studioPage: p }),
    setSeriesPage: (p) => get().updateQuery({ seriesPage: p }),
    loadJavIdols: lists.idol.load,
    loadMoreJavIdols: lists.idol.loadMore,
    loadJavStudios: lists.studio.load,
    loadMoreJavStudios: lists.studio.loadMore,
    loadJavSeries: lists.series.load,
    loadMoreJavSeries: lists.series.loadMore,
  }
}
