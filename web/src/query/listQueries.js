import {
  normalizeIdolProfileFilters,
  normalizeIdolSortForGender,
  normalizeJavOrgasmMin,
  resolveJavSort,
} from '@/constants/jav'
import { SORT_SCOPES, readSortPreference } from '@/utils/sortPreference'

export const directoryScopeKey = (state) =>
  (state.directories || [])
    .map(
      (directory) =>
        `${directory.id}:${directory.enabled !== false ? 1 : 0}:${directory.is_delete ? 1 : 0}`
    )
    .sort()
    .join(',')

export function videoQuery(state) {
  return {
    limit: state.pageSize,
    offset: state.randomMode ? 0 : (state.page - 1) * state.pageSize,
    tags: state.selectedTags || [],
    search: state.searchTerm || '',
    directoryId: state.videoDirectoryId || null,
    subdirectory: state.videoSubdirectory || '',
    sort: state.randomMode
      ? 'random'
      : state.videoTempSort || readSortPreference(SORT_SCOPES.video) || state.sortOrder,
    seed: state.randomMode ? state.randomSeed : null,
    hideJav: state.videoHideJav,
    favoriteGroupId: state.videoFavoriteGroupId || null,
    favoriteRatingEnabled: state.videoFavoriteRatingEnabled,
    favoriteRatingMin: state.videoFavoriteRatingMin,
    favoriteRatingMax: state.videoFavoriteRatingMax,
  }
}

export function javQuery(state) {
  return {
    limit: state.javPageSize,
    offset: state.javRandomMode ? 0 : (state.javPage - 1) * state.javPageSize,
    search: state.javSearchTerm || '',
    idolIds: state.javIdolIds || [],
    tagIds: state.javTags || [],
    studioId: state.javStudioId,
    seriesId: state.javSeriesId,
    prefix: state.javPrefix,
    soloOnly: state.javSoloOnly,
    watched: state.javWatched || '',
    orgasmMin: normalizeJavOrgasmMin(state.javOrgasmMin),
    actorCounts: state.javActorCounts,
    movieType: state.javMovieType,
    favoriteRatingEnabled: state.javFavoriteRatingEnabled,
    favoriteRatingMin: state.javFavoriteRatingMin,
    favoriteRatingMax: state.javFavoriteRatingMax,
    favoriteGroupId: state.javFavoriteGroupId,
    favoriteOnly: Boolean(state.javFavoriteOnly),
    favoriteExclude: !state.javFavoriteOnly && Boolean(state.javFavoriteExclude),
    favoriteActress: Boolean(state.javFavoriteActress),
    favoriteActressExclude:
      !state.javFavoriteActress && Boolean(state.javFavoriteActressExclude),
    workAgeEnabled: Boolean(state.javWorkAgeEnabled),
    workAgeMin: state.javWorkAgeMin,
    workAgeMax: state.javWorkAgeMax,
    sort: resolveJavSort(state).sort,
    seed: state.javRandomMode ? state.javRandomSeed : null,
  }
}

export function idolQuery(state) {
  // The same list resource serves both tabs; gender is part of the query key
  // so switching tabs always refetches the right actors.
  const actorGender = state.javTab === 'actor' ? 'male' : 'female'
  const actorScope = actorGender === 'male' ? SORT_SCOPES.idolMale : SORT_SCOPES.idol
  // A favorite group keeps its own manual order, so the remembered list sort
  // only applies to the normal actor list.
  const remembered = state.idolFavoriteGroupId
    ? ''
    : readSortPreference(actorScope) || state.idolSort
  return {
    limit: state.idolPageSize,
    offset: (state.idolPage - 1) * state.idolPageSize,
    search: state.javSearchTerm || '',
    sort: normalizeIdolSortForGender(state.idolTempSort || remembered, actorGender),
    favoriteGroupId: state.idolFavoriteGroupId,
    soloOnly: state.idolSoloOnly,
    profileFilters: normalizeIdolProfileFilters(state.idolProfileFilters),
    retired: state.idolRetired || '',
    favorite: Boolean(state.idolFavorite),
    favoriteExclude: !state.idolFavorite && Boolean(state.idolFavoriteExclude),
    gender: actorGender,
  }
}

export const studioQuery = (state) => ({
  limit: state.studioPageSize,
  offset: (state.studioPage - 1) * state.studioPageSize,
  search: state.javSearchTerm || '',
  favoriteGroupId: state.studioFavoriteGroupId,
  sort: state.studioTempSort || readSortPreference(SORT_SCOPES.studio) || state.studioSort,
  movieType: state.studioMovieType,
})
export const seriesQuery = (state) => ({
  limit: state.seriesPageSize,
  offset: (state.seriesPage - 1) * state.seriesPageSize,
  search: state.javSearchTerm || '',
  favoriteGroupId: state.seriesFavoriteGroupId,
  sort: state.seriesTempSort || readSortPreference(SORT_SCOPES.series) || state.seriesSort,
})

export const listQueryKey = (query, state) =>
  JSON.stringify([directoryScopeKey(state), query(state)])
export const videoQueryKey = (state) => listQueryKey(videoQuery, state)
export const javQueryKey = (state) => listQueryKey(javQuery, state)
export const idolQueryKey = (state) => listQueryKey(idolQuery, state)
export const studioQueryKey = (state) => listQueryKey(studioQuery, state)
export const seriesQueryKey = (state) => listQueryKey(seriesQuery, state)
