import { apiFetch, jsonHeaders, apiError } from '@/api/client'
import { fetchLibraryMutation } from '@/query/libraryInvalidation'
import { zh } from '@/utils/i18n'
import { ACTOR_GENDER_FEMALE, isMaleActor } from '@/utils/actorTabs'

export { ACTOR_GENDER_FEMALE, ACTOR_GENDER_MALE, isMaleActor } from '@/utils/actorTabs'

// Female and male actors share the jav_idol table. The backend exposes two
// dedicated route groups so a female endpoint can never create a male actor.
export function javActorBase(gender) {
  return isMaleActor(gender) ? '/jav/actors' : '/jav/idols'
}

export async function updateJavMetadataBatch(ids, changes) {
  const res = await fetchLibraryMutation('/jav/items', {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ ...changes, ids }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export function translateJavTitles(ids, options) {
  return translateTexts('/jav/title-translation/items', ids, options)
}

export function translateJavSeriesNames(ids, options) {
  return translateTexts('/jav/series-translation/items', ids, options)
}

async function translateTexts(path, ids, { onItem = () => {} } = {}) {
  const res = await apiFetch(path, {
    method: 'POST',
    headers: { ...jsonHeaders, Accept: 'application/x-ndjson' },
    body: JSON.stringify({ ids }),
  })
  if (!res.ok) throw await apiError(res)
  const result = { items: [], error: null }
  const accept = (event) => {
    if (event.item) {
      result.items.push(event.item)
      onItem(event.item)
    }
    if (event.error_zh || event.error_en) {
      result.error ||= new Error(zh(event.error_zh, event.error_en))
    }
    return event.done === true
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const incomplete = () =>
    new Error(
      zh(
        '翻译连接中断，请重试未完成的内容。',
        'Translation connection interrupted; retry unfinished items.'
      )
    )
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let end
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end).trim()
        buffer = buffer.slice(end + 1)
        if (!line) continue
        let event
        try {
          event = JSON.parse(line)
        } catch {
          throw incomplete()
        }
        if (accept(event)) return result
      }
      if (done || buffer.length > 131072) throw result.error || incomplete()
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function fetchTitleTranslationModels({ signal, provider, profile, discover } = {}) {
  const res = await apiFetch('/jav/title-translation/models', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ provider, profile, discover }),
    signal,
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function translateJavTitle(id, { title, thinking } = {}) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/title-translation`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ title, thinking }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// Saves a single scraped field by key; used by the rescrape table and by the
// manual synopsis editor on the detail page.
export async function applyJavField(id, key, value, source = '') {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/rescrape/apply-field`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ key, value, source }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// 字段锁定：锁定后刮削不会覆盖该字段。
export async function getJavFieldLocks(id) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/field-locks`)
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data?.locked_fields) ? data.locked_fields : []
}

export async function setJavFieldLock(id, field, locked) {
  const res = await apiFetch(
    `/jav/items/${encodeURIComponent(id)}/field-locks/${encodeURIComponent(field)}`,
    { method: 'PUT', headers: jsonHeaders, body: JSON.stringify({ locked }) },
  )
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data?.locked_fields) ? data.locked_fields : []
}

// Translates the scraped synopsis. The server caches the result and returns the
// stored translation until the source text changes, unless force is set.
export async function translateJavDescription(id, { force = false, provider = '', model = '', signal } = {}) {
  const payload = { force }
  if (provider) payload.provider = provider
  if (model) payload.model = model
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/description-translation`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
    signal,
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function testTitleTranslationModels({ provider, profile, prompt, title }) {
  const res = await apiFetch('/jav/title-translation/test-models', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ provider, profile, prompt, title }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function testTitleTranslation({ provider, profile, prompt, title }) {
  const res = await apiFetch('/jav/title-translation/test', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ provider, profile, prompt, title }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function previewTitleTranslationBatch(
  scope = 'missing',
  { signal, target = 'title' } = {}
) {
  const res = await apiFetch(
    `/jav/${target === 'series' ? 'series' : 'title'}-translation/batch/preview?scope=${encodeURIComponent(scope)}`,
    { cache: 'no-store', signal }
  )
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function stopTitleTranslationBatch(target = 'title') {
  const res = await apiFetch(`/jav/${target === 'series' ? 'series' : 'title'}-translation/batch`, {
    method: 'DELETE',
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function startTitleTranslationBatch(
  scope = 'missing',
  confirmOverwrite = false,
  target = 'title'
) {
  const res = await apiFetch(`/jav/${target === 'series' ? 'series' : 'title'}-translation/batch`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ scope, confirm_overwrite: confirmOverwrite }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function fetchTitleTranslationBatch({ signal, target = 'title' } = {}) {
  const res = await apiFetch(`/jav/${target === 'series' ? 'series' : 'title'}-translation/batch`, {
    signal,
    cache: 'no-store',
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export const javIdolResolveInFlight = new Map()

export const javSampleImagesResolveInFlight = new Map()

export async function startVideoScrape(videoId, locationId) {
  const res = await apiFetch(`/videos/${videoId}/scrape`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ location_id: locationId }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function updateVideoJavScrapeSettings(videoId, { mode = 'auto', code = '' } = {}) {
  const res = await apiFetch(`/videos/${videoId}/jav-scrape`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ mode, code }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchVideoJavScrapePossibleCodes(videoId, locationId) {
  const query = locationId ? `?location_id=${locationId}` : ''
  const res = await apiFetch(`/videos/${videoId}/jav-scrape/possible-codes${query}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function manualVideoJavScrape(videoId, locationId, info) {
  const res = await apiFetch(`/videos/${videoId}/jav-scrape/manual`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ ...(info || {}), location_id: locationId }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function linkVideoToExistingJav(videoId, locationId, code) {
  const res = await apiFetch(`/videos/${videoId}/jav-scrape/link`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ location_id: locationId, code }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavItem(id) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}`)
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// 高潮次数记账：后端做累加并回权威值 {count, last_at}，前端只发增量。
export async function bumpJavOrgasm(id, delta) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/orgasm`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ delta }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

// 手动修改「最近一次高潮」时间：只传时间戳（秒），不改次数。
export async function setJavOrgasmAt(id, at) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/orgasm`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ at }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

// The JAV list filters, without pagination or sorting. Saving an item sends the
// same filters so the backend can report whether it still belongs to the list.
export function javFilterParams({
  search = '',
  idolIds = [],
  tagIds = [],
  studioId = null,
  seriesId = null,
  prefix = '',
  soloOnly = false,
  watched = '',
  actorCounts = [],
  movieType = '',
  favoriteRatings = [],
  favoriteRatingEnabled = false,
  favoriteRatingMin = 0.5,
  favoriteRatingMax = 5,
  favoriteGroupId = null,
  favoriteOnly = false,
  favoriteExclude = false,
  favoriteActress = false,
  favoriteActressExclude = false,
  workAgeEnabled = false,
  workAgeMin = 18,
  workAgeMax = 60,
  orgasmMin = 0,
} = {}) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (idolIds.length) params.set('idol_ids', idolIds.join(','))
  if (tagIds.length) params.set('tag_ids', tagIds.join(','))
  if (studioId !== null && studioId !== undefined) params.set('studio_id', String(studioId))
  if (seriesId) params.set('series_id', String(seriesId))
  if (prefix) params.set('prefix', prefix)
  if (movieType) params.set('movie_type', movieType)
  if (actorCounts.length) params.set('actor_counts', actorCounts.join(','))
  else if (soloOnly) params.set('solo', '1')
  if (watched) params.set('watched', watched)
  if (favoriteRatings.length) params.set('favorite_ratings', favoriteRatings.join(','))
  else if (favoriteRatingEnabled) {
    params.set('favorite_rating_min', String(favoriteRatingMin))
    params.set('favorite_rating_max', String(favoriteRatingMax))
  }
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  if (favoriteOnly) params.set('favorite_only', '1')
  else if (favoriteExclude) params.set('favorite_exclude', '1')
  if (favoriteActress) params.set('favorite_actress', '1')
  else if (favoriteActressExclude) params.set('favorite_actress_exclude', '1')
  if (workAgeEnabled) {
    params.set('work_age_min', String(workAgeMin))
    params.set('work_age_max', String(workAgeMax))
  }
  // 高潮次数下限：0 = 不限，不发参数（后端语义是 count >= N）
  if (Number(orgasmMin) > 0) params.set('orgasm_min', String(Math.floor(Number(orgasmMin))))
  return params
}

export async function fetchJavs({
  limit = 25,
  offset = 0,
  sort = '',
  seed = null,
  signal,
  ...filters
} = {}) {
  const params = javFilterParams(filters)
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  if (sort) params.set('sort', sort)
  if (seed != null) params.set('seed', String(seed))
  const res = await apiFetch(`/jav?${params.toString()}`, { signal })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavFilterOptions({
  search = '',
  idolIds = [],
  tagIds = [],
  studioId = null,
  seriesId = null,
  prefix = '',
  soloOnly = false,
  watched = '',
  actorCounts = [],
  movieType = '',
  favoriteRatings = [],
  favoriteRatingEnabled = false,
  favoriteRatingMin = 0.5,
  favoriteRatingMax = 5,
  favoriteGroupId = null,
  favoriteOnly = false,
  favoriteExclude = false,
  favoriteActress = false,
  favoriteActressExclude = false,
  workAgeEnabled = false,
  workAgeMin = 18,
  workAgeMax = 60,
  orgasmMin = 0,
  prefixSearch = '',
  idolSearch = '',
  tagSearch = '',
  studioSearch = '',
  seriesSearch = '',
  optionLimit = 120,
  signal,
} = {}) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (idolIds.length) params.set('idol_ids', idolIds.join(','))
  if (tagIds.length) params.set('tag_ids', tagIds.join(','))
  if (studioId !== null && studioId !== undefined) params.set('studio_id', String(studioId))
  if (seriesId != null) params.set('series_id', String(seriesId))
  if (prefix) params.set('prefix', prefix)
  if (movieType) params.set('movie_type', movieType)
  if (actorCounts.length) params.set('actor_counts', actorCounts.join(','))
  else if (soloOnly) params.set('solo', '1')
  if (watched) params.set('watched', watched)
  if (favoriteRatings.length) params.set('favorite_ratings', favoriteRatings.join(','))
  else if (favoriteRatingEnabled) {
    params.set('favorite_rating_min', String(favoriteRatingMin))
    params.set('favorite_rating_max', String(favoriteRatingMax))
  }
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  if (favoriteOnly) params.set('favorite_only', '1')
  else if (favoriteExclude) params.set('favorite_exclude', '1')
  if (favoriteActress) params.set('favorite_actress', '1')
  else if (favoriteActressExclude) params.set('favorite_actress_exclude', '1')
  if (workAgeEnabled) {
    params.set('work_age_min', String(workAgeMin))
    params.set('work_age_max', String(workAgeMax))
  }
  // 候选集与「共 N 部」要和列表同口径，否则次数筛选下候选数会骗人
  if (orgasmMin > 0) params.set('orgasm_min', String(orgasmMin))
  if (prefixSearch) params.set('prefix_search', prefixSearch)
  if (idolSearch) params.set('idol_search', idolSearch)
  if (tagSearch) params.set('tag_search', tagSearch)
  if (studioSearch) params.set('studio_search', studioSearch)
  if (seriesSearch) params.set('series_search', seriesSearch)
  params.set('option_limit', String(optionLimit))
  const res = await apiFetch(`/jav/filter-options?${params.toString()}`, { signal })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export function resolveJavSampleImages(id, { refresh = false } = {}) {
  const javId = Number(id)
  if (!Number.isFinite(javId) || javId <= 0) return Promise.resolve([])
  // 不再缓存解析结果：剧照会随来源变化，缓存会让弹窗一直显示旧图
  const existing = javSampleImagesResolveInFlight.get(javId)
  if (existing) return existing

  const url = `/jav/items/${encodeURIComponent(javId)}/sample-images`
  const request = apiFetch(refresh ? `${url}?refresh=1` : url, {
    method: 'POST',
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      const images = Array.isArray(payload?.sample_images) ? payload.sample_images : []
      // 重新获取必须拿到真正的新剧照，占位符或空列表都算没找到
      if (refresh && (!images.length || images[0]?.detail_url === ':not_found')) {
        throw new Error(zh('未找到可用的剧照', 'No stills found'))
      }
      return images
    })
    .finally(() => {
      javSampleImagesResolveInFlight.delete(javId)
    })
  javSampleImagesResolveInFlight.set(javId, request)
  return request
}

export async function fetchJavPrefixes() {
  const res = await apiFetch('/jav/prefixes')
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavTagFilterOptions({
  signal,
  sort = '',
  seed = null,
  limit = 25,
  search = '',
  idolIds = [],
  tagIds = [],
  studioId = null,
  seriesId = null,
  prefix = '',
  soloOnly = false,
  watched = '',
  actorCounts = [],
  movieType = '',
  favoriteRatings = [],
  favoriteRatingEnabled = false,
  favoriteRatingMin = 0.5,
  favoriteRatingMax = 5,
  favoriteGroupId = null,
  favoriteOnly = false,
  favoriteExclude = false,
  favoriteActress = false,
  favoriteActressExclude = false,
} = {}) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (idolIds.length) params.set('idol_ids', idolIds.join(','))
  if (tagIds.length) params.set('tag_ids', tagIds.join(','))
  if (studioId !== null && studioId !== undefined) params.set('studio_id', String(studioId))
  if (seriesId) params.set('series_id', String(seriesId))
  if (prefix) params.set('prefix', prefix)
  if (movieType) params.set('movie_type', movieType)
  if (actorCounts.length) params.set('actor_counts', actorCounts.join(','))
  else if (soloOnly) params.set('solo', '1')
  if (watched) params.set('watched', watched)
  if (favoriteRatings.length) params.set('favorite_ratings', favoriteRatings.join(','))
  else if (favoriteRatingEnabled) {
    params.set('favorite_rating_min', String(favoriteRatingMin))
    params.set('favorite_rating_max', String(favoriteRatingMax))
  }
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  if (favoriteOnly) params.set('favorite_only', '1')
  else if (favoriteExclude) params.set('favorite_exclude', '1')
  if (favoriteActress) params.set('favorite_actress', '1')
  else if (favoriteActressExclude) params.set('favorite_actress_exclude', '1')
  if (sort) params.set('sort', sort)
  if (seed != null) params.set('seed', String(seed))
  params.set('limit', String(limit))
  const res = await apiFetch(`/jav/tag-options?${params.toString()}`, { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// 已删文件的记录：这些作品不在任何列表里（1 星清理删了文件、或片源目录被停用），
// 只有全局搜索会把它们单独列出来。
export async function fetchJavRemovedIdols({ search = '', limit = 8, signal } = {}) {
  const params = new URLSearchParams({ limit: String(limit) })
  if (search.trim()) params.set('search', search.trim())
  const res = await apiFetch(`/jav/idols/removed?${params.toString()}`, { signal })
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data?.items) ? data.items : []
}

export async function fetchJavDeletedRecords({ search = '', limit = 12, signal } = {}) {
  const params = new URLSearchParams({ limit: String(limit) })
  if (search.trim()) params.set('search', search.trim())
  const res = await apiFetch(`/jav/deleted-records?${params.toString()}`, { signal })
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data?.items) ? data.items : []
}

// 标签合并记录：被并入其它标签的旧标签已从标签表里删掉，筛选条件里残留的旧 id
// 只能靠这份记录还原成「原名（已并入 主标签）」并改指向主标签。
export async function fetchJavTagMergeLogs({ limit = 100, signal } = {}) {
  const res = await apiFetch(`/jav/tags/merge-logs?limit=${limit}`, { signal })
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []
}

export async function fetchJavTags() {
  const res = await apiFetch('/jav/tags')
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function setJavTagFavorite(tagId, isFavorite) {
  const res = await apiFetch(`/jav/tags/${tagId}/favorite`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ is_favorite: Boolean(isFavorite) }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function fetchJavTagCategories() {
  const res = await apiFetch('/jav/tag-categories')
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function updateJavCover(code, url) {
  const res = await apiFetch(`/jav/${encodeURIComponent(code)}/cover`, {
    method: 'PUT',
    headers: jsonHeaders,
    body: JSON.stringify({ url }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function deleteJavVideos(id) {
  const res = await apiFetch(`/jav/items/${encodeURIComponent(id)}/videos`, { method: 'DELETE' })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function updateJavItem(id, payload, filters = '') {
  const res = await apiFetch(
    `/jav/items/${encodeURIComponent(id)}${filters ? `?${filters}` : ''}`,
    {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify(payload || {}),
    }
  )
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

// 1 星清理（手动强制·不看时段）：只读预览 / 触发 / 轮询，清理由宿主脚本完成。
export async function fetchOneStarCleanupPreview({ signal } = {}) {
  const res = await apiFetch('/jav/maintenance/1star-cleanup/preview', { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function triggerOneStarCleanup({ signal } = {}) {
  const res = await apiFetch('/jav/maintenance/1star-cleanup/trigger', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ confirm: true }),
    signal,
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function fetchOneStarCleanupStatus({ signal } = {}) {
  const res = await apiFetch('/jav/maintenance/1star-cleanup/status', { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function createJavTag(name) {
  const res = await apiFetch('/jav/tags', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function createJavScrapedTag(name) {
  const res = await apiFetch('/jav/tags/scraped', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function organizeJavTags() {
  const res = await apiFetch('/jav/tags/organize', { method: 'POST' })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function createJavTagCategory(name) {
  const res = await apiFetch('/jav/tag-categories', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function reorderJavTagCategories(categoryIds) {
  const res = await apiFetch('/jav/tag-categories/order', {
    method: 'PUT',
    headers: jsonHeaders,
    body: JSON.stringify({ category_ids: categoryIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function setJavTagCategoryLock(id, locked) {
  const res = await apiFetch(`/jav/tag-categories/${id}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ locked: Boolean(locked) }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function renameJavTagCategory(id, name) {
  const res = await apiFetch(`/jav/tag-categories/${id}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function deleteJavTagCategory(id) {
  const res = await apiFetch(`/jav/tag-categories/${id}`, { method: 'DELETE' })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function reorderJavTags(tagIds) {
  const res = await apiFetch('/jav/tags/order', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function mergeJavTags(tagIds, targetTagId) {
  const res = await apiFetch('/jav/tags/merge', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds, target_tag_id: targetTagId }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function listJavTagMergeLogs(limit = 20) {
  const res = await apiFetch(`/jav/tags/merge-logs?limit=${limit}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function undoJavTagMerge(logId) {
  const res = await apiFetch('/jav/tags/merge/undo', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ log_id: logId }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function listJavTagAliases(tagId = 0) {
  const res = await apiFetch(`/jav/tags/aliases${tagId ? `?tag_id=${tagId}` : ''}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function addJavTagAliases(tagId, aliases) {
  const res = await apiFetch('/jav/tags/aliases', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_id: tagId, aliases }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function deleteJavTagAlias(aliasId) {
  const res = await apiFetch(`/jav/tags/aliases/${aliasId}`, { method: 'DELETE' })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function assignJavTagsCategory(tagIds, categoryId) {
  const res = await apiFetch('/jav/tags/category', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds, category_id: categoryId }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function renameJavTag(id, name) {
  const res = await apiFetch(`/jav/tags/${id}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function setJavTagColor(id, color) {
  const res = await apiFetch(`/jav/tags/${id}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ color }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function listJavTagSnapshots() {
  const res = await apiFetch('/jav/tags/snapshots')
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function createJavTagSnapshot(name) {
  const res = await apiFetch('/jav/tags/snapshots', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function restoreJavTagSnapshot(id) {
  const res = await apiFetch(`/jav/tags/snapshots/${id}/restore`, { method: 'POST' })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function deleteJavTagSnapshot(id) {
  const res = await apiFetch(`/jav/tags/snapshots/${id}`, { method: 'DELETE' })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function setJavTagsColor(tagIds, color) {
  const res = await apiFetch('/jav/tags/color', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds, color }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function deleteJavTag(id) {
  const res = await apiFetch(`/jav/tags/${id}`, { method: 'DELETE' })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function deleteJavTagsBatch(tagIds) {
  const res = await apiFetch('/jav/tags/batch_delete', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function replaceJavTagsForItems(javIds, tagIds) {
  const res = await apiFetch('/jav/tags/replace', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ jav_ids: javIds, tag_ids: tagIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export function addJavTagToJavs(tagId, javIds) {
  return addJavTagsToJavs([tagId], javIds)
}

export async function addJavTagsToJavs(tagIds, javIds) {
  const res = await apiFetch('/jav/tags/add', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_ids: tagIds, jav_ids: javIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function removeJavTagFromJavs(tagId, javIds) {
  const res = await apiFetch('/jav/tags/remove', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ tag_id: tagId, jav_ids: javIds }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function fetchJavIdols({
  limit = 25,
  offset = 0,
  search = '',
  sort = '',
  favoriteGroupId = null,
  profileFilters = {},
  retired = '',
  favorite = false,
  favoriteExclude = false,
  gender = ACTOR_GENDER_FEMALE,
  soloOnly = true,
  signal,
} = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  params.set('solo', soloOnly ? '1' : '0')
  if (search) params.set('search', search)
  if (sort) params.set('sort', sort)

  for (const key of ['height', 'age', 'cup', 'bust', 'waist', 'hips']) {
    const value = profileFilters?.[key]
    if (!value?.enabled) continue
    params.set(`idol_${key}_min`, String(value.min))
    params.set(`idol_${key}_max`, String(value.max))
  }
  if (retired === 'retired') params.set('idol_retired', '1')
  else if (retired === 'active') params.set('idol_retired', '0')
  if (favorite) params.set('idol_favorite', '1')
  else if (favoriteExclude) params.set('idol_favorite_exclude', '1')
  // 收藏夹筛选：漏了这一步，点收藏夹就会「URL 带了参数、列表还是全部女优」。
  const groupId = Number(favoriteGroupId)
  if (Number.isFinite(groupId) && groupId > 0) params.set('favorite_group_id', String(groupId))
  const res = await apiFetch(`${javActorBase(gender)}?${params.toString()}`, { signal })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavFilterPresets(signal) {
  const response = await apiFetch('/jav/filter-presets', { signal })
  if (!response.ok) throw await apiError(response)
  return response.json()
}

export async function saveJavFilterPreset(id, changes) {
  const response = await apiFetch(id ? `/jav/filter-presets/${id}` : '/jav/filter-presets', {
    method: id ? 'PATCH' : 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(changes),
  })
  if (!response.ok) throw await apiError(response)
}

export async function deleteJavFilterPreset(id) {
  const response = await apiFetch(`/jav/filter-presets/${id}`, { method: 'DELETE' })
  if (!response.ok) throw await apiError(response)
}

export async function fetchJavEditOptions({ signal } = {}) {
  const res = await apiFetch('/jav/edit-options', { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function createJavIdol(name, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(javActorBase(gender), {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function deleteJavIdol(id, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  if (!res.ok) {
    throw await apiError(res)
  }
}

export async function lookupAvdanyuActors(keyword) {
  const res = await apiFetch(`/jav/avdanyu/lookup?keyword=${encodeURIComponent(keyword)}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavIdolOptions({
  limit = 25,
  offset = 0,
  search = '',
  gender = ACTOR_GENDER_FEMALE,
} = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  if (search) params.set('search', search)
  const res = await apiFetch(`${javActorBase(gender)}/options?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function mergeJavIdols({
  canonicalId,
  mergeIds = [],
  gender = ACTOR_GENDER_FEMALE,
} = {}) {
  const res = await apiFetch(`${javActorBase(gender)}/merge`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      canonical_id: canonicalId,
      merge_ids: mergeIds,
    }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function updateJavIdol(id, payload, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavIdolCoverOptions(id, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}/cover-options`)
  if (!res.ok) {
    throw await apiError(res)
  }
  const data = await res.json()
  return Array.isArray(data?.items) ? data.items : []
}

export async function updateJavIdolCover(
  id,
  { javId = 0, cropLeft = 0.53, cropTop = null } = {},
  gender = ACTOR_GENDER_FEMALE
) {
  const payload = { jav_id: javId, crop_left: cropLeft }
  if (Number.isFinite(cropTop)) payload.crop_top = cropTop
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}/cover`, {
    method: 'PUT',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function uploadJavIdolCover(id, file, gender = ACTOR_GENDER_FEMALE) {
  const form = new FormData()
  form.append('file', file)
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}/cover/upload`, {
    method: 'PUT',
    body: form,
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function updateJavIdolCoverURL(id, url, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}/cover/url`, {
    method: 'PUT',
    headers: jsonHeaders,
    body: JSON.stringify({ url }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavStudios({
  limit = 25,
  offset = 0,
  search = '',
  favoriteGroupId = null,
  sort = '',
  movieType = '',
  signal,
} = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  if (search) params.set('search', search)
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  if (movieType) params.set('movie_type', movieType)
  if (sort) params.set('sort', sort)
  const res = await apiFetch(`/jav/studios?${params.toString()}`, { signal })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export function fetchJavStudioOptions(options) {
  return fetchJavNameOptions('/jav/studios/options', options)
}

export function fetchJavSeriesOptions(options) {
  return fetchJavNameOptions('/jav/series/options', options)
}

async function fetchJavNameOptions(path, { limit = 25, offset = 0, search = '' } = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  if (search) params.set('search', search)
  const res = await apiFetch(`${path}?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function mergeJavStudios({ canonicalId, mergeIds = [] } = {}) {
  const res = await apiFetch('/jav/studios/merge', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      canonical_id: canonicalId,
      merge_ids: mergeIds,
    }),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function updateJavStudio(id, payload) {
  const res = await apiFetch(`/jav/studios/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavStudioJavDBURL({ studioId = null } = {}) {
  const params = new URLSearchParams()
  params.set('studio_id', String(studioId || ''))
  const res = await apiFetch(`/jav/studios/javdb-url?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  const data = await res.json()
  return data?.url || ''
}

export async function fetchJavStudioPreview(id) {
  const res = await apiFetch(`/jav/studios/${encodeURIComponent(id)}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavSeries({
  limit = 25,
  offset = 0,
  search = '',
  favoriteGroupId = null,
  sort = '',
  signal,
} = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  params.set('offset', String(offset))
  if (search) params.set('search', search)
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  if (sort) params.set('sort', sort)
  const res = await apiFetch(`/jav/series?${params.toString()}`, { signal })
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavSeriesJavDBURL({ seriesId = null } = {}) {
  const params = new URLSearchParams()
  params.set('series_id', String(seriesId || ''))
  const res = await apiFetch(`/jav/series/javdb-url?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  const data = await res.json()
  return data?.url || ''
}

export async function fetchJavSeriesPreview(id) {
  const res = await apiFetch(`/jav/series/${encodeURIComponent(id)}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavIdolPreview(id, gender = ACTOR_GENDER_FEMALE) {
  const res = await apiFetch(`${javActorBase(gender)}/${encodeURIComponent(id)}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  return res.json()
}

export async function fetchJavIdolJavDBURL({ code = '', name = '' } = {}) {
  const params = new URLSearchParams()
  params.set('code', code)
  params.set('name', name)
  const res = await apiFetch(`/jav/idols/javdb-url?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  const data = await res.json()
  return data?.url || ''
}

export async function fetchJavJavDBURL({ code = '' } = {}) {
  const params = new URLSearchParams()
  params.set('code', code)
  const res = await apiFetch(`/jav/javdb-url?${params.toString()}`)
  if (!res.ok) {
    throw await apiError(res)
  }
  const data = await res.json()
  return data?.url || ''
}

export async function resolveJavIdols(ids = [], gender = ACTOR_GENDER_FEMALE) {
  const clean = Array.from(
    new Set(
      (ids || [])
        .map((id) => Number.parseInt(String(id), 10))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  ).sort((a, b) => a - b)
  if (!clean.length) return []
  const key = `${javActorBase(gender)}:${clean.join(',')}`
  if (javIdolResolveInFlight.has(key)) {
    return javIdolResolveInFlight.get(key)
  }
  const params = new URLSearchParams()
  params.set('ids', clean.join(','))
  const request = apiFetch(`${javActorBase(gender)}/resolve?${params.toString()}`)
    .then(async (res) => {
      if (!res.ok) {
        throw await apiError(res)
      }
      const data = await res.json()
      // The label endpoint serializes a summary, but only queries names and aliases.
      // Other fields contain zero values that must never replace a profile.
      return (Array.isArray(data?.items) ? data.items : []).map(({ id, name, aliases }) => ({
        id,
        name,
        aliases: aliases ?? [],
      }))
    })
    .finally(() => {
      javIdolResolveInFlight.delete(key)
    })
  javIdolResolveInFlight.set(key, request)
  return request
}

export async function translateJavSeriesName(id, { name, thinking } = {}) {
  const res = await apiFetch(`/jav/series/${encodeURIComponent(id)}/name-translation`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ name, thinking }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function updateJavSeriesTranslation(
  id,
  { original_name, original_zh_name, name, zh_name }
) {
  const res = await apiFetch(`/jav/series/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ original_name, original_zh_name, name, zh_name }),
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// Actress lookup by work code and profile fill. The lookup reads the credit list
// of the work page (AV Wiki); the fill writes a previewed profile onto an idol and
// can link that idol to the work being viewed.
export async function lookupJavActresses(code, { signal } = {}) {
  const params = new URLSearchParams({ code: String(code || '').trim() })
  const res = await apiFetch(`/jav/actress-lookup?${params.toString()}`, { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function fetchJavActressProfile(name, { source = '', signal } = {}) {
  const params = new URLSearchParams({ name: String(name || '').trim() })
  if (source) params.set('source', source)
  const res = await apiFetch(`/jav/actress-profile?${params.toString()}`, { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function fillJavActressProfile(
  { javId = 0, idolId = 0, name = '', overwrite = false, profile = null } = {},
  { signal } = {}
) {
  const res = await apiFetch('/jav/actress-fill', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      jav_id: Number(javId) || 0,
      idol_id: Number(idolId) || 0,
      name: String(name || '').trim(),
      overwrite: Boolean(overwrite),
      ...(profile ? { profile } : {}),
    }),
    signal,
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// Bulk rescrape for the selection dialog: streams one event per item so the
// caller can render progress and abort the run.
export async function bulkRescrapeJav(ids, scope, { signal, onEvent } = {}) {
  const res = await apiFetch('/jav/bulk-rescrape/stream', {
    method: 'POST',
    headers: { ...jsonHeaders, Accept: 'application/x-ndjson' },
    body: JSON.stringify({ ids, scope }),
    signal,
  })
  if (!res.ok) throw await apiError(res)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        onEvent?.(JSON.parse(trimmed))
      } catch {
        // Ignore malformed lines; the stream keeps going.
      }
    }
  }
}
// Upstream v2.2.0: JAV list idol sidebar data source.
export async function fetchJavIdolSidebar({ search = '', favoriteGroupId, soloOnly = true, signal } = {}) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (favoriteGroupId) params.set('favorite_group_id', String(favoriteGroupId))
  params.set('solo', soloOnly ? '1' : '0')
  const query = params.size ? `?${params.toString()}` : ''
  const res = await apiFetch(`/jav/idols/sidebar${query}`, { signal })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

// Clears every studio row and alias; the backend rebuilds them from the library.
export async function rebuildJavStudios() {
  const res = await fetchLibraryMutation('/jav/studios/rebuild', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ confirm: true }),
  })
  if (!res.ok) throw await apiError(res)
}

export async function scrapeRequest(path, options = {}) {
  const res = await apiFetch('/jav/scrape/' + path, { cache: 'no-store', ...options })
  if (!res.ok) throw await apiError(res)
  return res.status === 204 ? null : res.json()
}

export async function fetchFeaturedMoments(options = {}) {
  const res = await apiFetch('/jav/featured-moments', { cache: 'no-store', ...options })
  if (!res.ok) throw await apiError(res)
  const data = await res.json()
  return Array.isArray(data?.items) ? data.items : []
}
